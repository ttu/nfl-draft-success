import type {
  DataMeta,
  DraftClass,
  DefaultRankingsData,
  FreeAgentClass,
  LaggedDraftRankingsData,
} from '../types';
import type { TeamSuccessData } from './teamSuccess';
import type { BuildingTeam, RosterBuildingIndex } from './rosterBuilding';
import { stampDraftYear } from './draftClass';
import { stampFreeAgentYear, type RawFreeAgentClass } from './freeAgentClass';
import { LATEST_SEASON } from './rookieWindow';

/**
 * Completed and in-flight loads, keyed by data file.
 *
 * Every file under `public/data/` is a build-time static artifact, so a load
 * never needs repeating within a session. Without this, changing the year range
 * refetched *and* re-parsed each draft class (~2.8 MB across the full window),
 * and returning to a range already visited paid the whole cost again.
 */
const cache = new Map<string, Promise<unknown>>();

/**
 * Serves `key` from cache, otherwise runs `load` and caches the promise —
 * caching the promise rather than the value means concurrent callers share one
 * request instead of racing duplicates.
 *
 * A rejected load is evicted, so a failure (offline, transient 5xx) does not
 * pin itself in the cache and doom every later attempt to replay it.
 */
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Promise<T> | undefined;
  if (hit) return hit;

  const pending = load().catch((err: unknown) => {
    cache.delete(key);
    throw err;
  });
  cache.set(key, pending);
  return pending;
}

/**
 * Clears the load cache. Test-only: each case stubs `fetch` afresh, and a cache
 * surviving between them would serve the previous case's stub.
 */
export function resetDataCache(): void {
  cache.clear();
}

/**
 * Fetch a JSON file from `public/data/`. Uses `import.meta.env.BASE_URL` for
 * GitHub Pages subpath deployment.
 */
async function fetchData(file: string): Promise<Response> {
  const base = import.meta.env.BASE_URL;
  return fetch(`${base}data/${file}`);
}

/** Fetch a data file as JSON, throwing `Failed to load {label}: {status}`. */
async function fetchJson<T>(file: string, label: string): Promise<T> {
  const res = await fetchData(file);
  if (!res.ok) {
    throw new Error(`Failed to load ${label}: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Load draft data for a given year from public/data/draft-{year}.json.
 */
export async function loadData(year: string): Promise<DraftClass> {
  return cached(`draft-${year}`, async () =>
    stampDraftYear(
      await fetchJson<DraftClass>(
        `draft-${year}.json`,
        `draft data for ${year}`,
      ),
    ),
  );
}

/**
 * Load draft data for multiple years in parallel. Years already loaded resolve
 * from cache, so widening a range only pays for the years it adds.
 */
export async function loadDataForYears(years: number[]): Promise<DraftClass[]> {
  const results = await Promise.all(years.map((y) => loadData(String(y))));
  return [...results].sort((a, b) => a.year - b.year);
}

/**
 * Load the undrafted free-agent class for a year from
 * `public/data/fa-{year}.json`.
 *
 * A separate file from `draft-{year}.json` on purpose: the draft payload and
 * its load path stay untouched, and this is fetched only by views that show
 * it. A free agent's class year is the season he debuted, not the year he
 * signed, so `fa-{year}` and `draft-{year}` for the same year do not describe
 * the same population.
 *
 * A missing file (404) resolves to an empty class rather than rejecting: the
 * app's year range routinely includes the current year, and there is no
 * `fa-{year}.json` for it until a season's worth of snaps exists to publish.
 * `loadFreeAgentsForYears` uses `Promise.all`, which would otherwise fail the
 * whole batch over one year with no data yet. Any other failure — a network
 * error, or a malformed body for a year that does exist — still propagates,
 * so a real breakage is not disguised as an empty cohort.
 */
export async function loadFreeAgentClass(
  year: string,
): Promise<FreeAgentClass> {
  return cached(`fa-${year}`, async () => {
    const res = await fetchData(`fa-${year}.json`);
    if (res.status === 404) {
      return { year: Number(year), freeAgents: [] };
    }
    if (!res.ok) {
      throw new Error(
        `Failed to load free agent data for ${year}: ${res.status}`,
      );
    }
    return stampFreeAgentYear((await res.json()) as RawFreeAgentClass);
  });
}

/**
 * Load free-agent classes for multiple years in parallel, oldest first.
 *
 * Years past the newest played season are resolved to an empty class without a
 * request. A class file is only written once there are snaps to publish, so
 * `fa-{latestSeason + 1}.json` never exists — and the app's year range reaches
 * the newest *draft* class, a year further on. Asking for it anyway made the
 * feature depend on the host answering 404: a dev server (and any host with an
 * SPA fallback) answers 200 with `index.html`, which throws on parse and, via
 * the `Promise.all` below, took every other year down with it. That is what
 * left an out-of-range free agent's page loading forever.
 *
 * The 404 tolerance in {@link loadFreeAgentClass} stays as the second line of
 * defence, for a deploy caught mid-refresh.
 */
export async function loadFreeAgentsForYears(
  years: number[],
): Promise<FreeAgentClass[]> {
  const results = await Promise.all(
    years.map((y) =>
      y > LATEST_SEASON
        ? Promise.resolve<FreeAgentClass>({ year: y, freeAgents: [] })
        : loadFreeAgentClass(String(y)),
    ),
  );
  return [...results].sort((a, b) => a.year - b.year);
}

/**
 * Load pre-computed default rankings (generated at build time).
 */
export async function loadDefaultRankings(): Promise<DefaultRankingsData> {
  return cached('default-rankings', () =>
    fetchJson<DefaultRankingsData>('default-rankings.json', 'default rankings'),
  );
}

/**
 * Load pre-computed draft scores for the fixed lagged draft window (2018–2021),
 * joined at runtime to the later win rate for the correlation view.
 */
export async function loadLaggedRankings(): Promise<LaggedDraftRankingsData> {
  return cached('lagged-draft-rankings', () =>
    fetchJson<LaggedDraftRankingsData>(
      'lagged-draft-rankings.json',
      'lagged draft rankings',
    ),
  );
}

/**
 * Load pre-computed team-success outcomes (real win rate, playoff and Super
 * Bowl results per team) generated at data-update time.
 */
export async function loadTeamSuccess(): Promise<TeamSuccessData> {
  return cached('team-success', () =>
    fetchJson<TeamSuccessData>('team-success.json', 'team success data'),
  );
}

/**
 * When draft data was last regenerated (nflverse pull). Optional for older deploys.
 */
export async function loadDataMeta(): Promise<DataMeta | null> {
  return cached('data-meta', async () => {
    const res = await fetchData('data-meta.json');
    if (!res.ok) {
      return null;
    }
    return res.json() as Promise<DataMeta>;
  });
}

/** Roster-building league summary (`roster-building/index.json`). */
export async function loadRosterBuildingIndex(): Promise<RosterBuildingIndex> {
  return cached('roster-building', () =>
    fetchJson<RosterBuildingIndex>(
      'roster-building/index.json',
      'roster building data',
    ),
  );
}

/** One team's roster-building detail (`roster-building/{teamId}.json`). */
export async function loadRosterBuildingTeam(
  teamId: string,
): Promise<BuildingTeam> {
  return cached(`roster-building/${teamId}`, () =>
    fetchJson<BuildingTeam>(
      `roster-building/${teamId}.json`,
      `roster building data for ${teamId}`,
    ),
  );
}
