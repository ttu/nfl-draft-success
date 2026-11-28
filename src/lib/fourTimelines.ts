/**
 * "Four timelines": a team contends when its quarterback, coaching, core
 * talent and cap are all good in the same seasons. This module turns the
 * roster-building data into one cell per timeline per season.
 */
import type { BuildingPlayerSeason, BuildingSeason } from './rosterBuilding';

export interface CoachSeason {
  name: string;
  /** Year of his tenure with this team (1 = first season). */
  year: number;
}

/**
 * Head coach per `team|season` with his tenure year. The season's coach is
 * the one who coached most of its games, so an interim stint doesn't count.
 * Tenure counts consecutive seasons as that team's coach in the rows given.
 */
export function coachTenures(
  games: Array<{ season: number; team: string; coach: string }>,
): Map<string, CoachSeason> {
  const counts = new Map<string, Map<string, number>>();
  for (const g of games) {
    if (!g.coach) continue;
    const k = `${g.team}|${g.season}`;
    const m = counts.get(k) ?? new Map<string, number>();
    m.set(g.coach, (m.get(g.coach) ?? 0) + 1);
    counts.set(k, m);
  }
  const main = [...counts]
    .map(([k, m]) => {
      const [team, season] = k.split('|');
      const name = [...m].sort((a, b) => b[1] - a[1])[0][0];
      return { team, season: Number(season), name };
    })
    .sort((a, b) => a.team.localeCompare(b.team) || a.season - b.season);

  const out = new Map<string, CoachSeason>();
  for (const { team, season, name } of main) {
    const prev = out.get(`${team}|${season - 1}`);
    out.set(`${team}|${season}`, {
      name,
      year: prev?.name === name ? prev.year + 1 : 1,
    });
  }
  return out;
}

/** Age on 1 September of `season`; null when the birth date is unknown. */
export function ageInSeason(birthDate: string, season: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hadBirthday = mo < 9 || (mo === 9 && d <= 1);
  return season - y - (hadBirthday ? 0 : 1);
}

export type TimelineState = 'on' | 'mid' | 'off';

export interface TimelineCell {
  state: TimelineState;
  /** Short main text: a surname, a count, a share. */
  label: string;
  detail: string;
}

export interface TimelineSeason {
  year: number;
  qb: TimelineCell;
  coach: TimelineCell;
  core: TimelineCell;
  cap: TimelineCell;
  /** How many of the four are 'on' (0–4). */
  aligned: number;
}

/**
 * Cut-offs, set from the 2013–2025 league spread (416 team-seasons): a core of
 * 19+ full-season starters is the top quarter, 15 or fewer the bottom; dead
 * money under 5% is below the median, 10%+ the top quarter. QB price is shown
 * but not judged: champions paid their QB anywhere from 0.5% to 17% of the cap.
 */
const CORE_ON = 19;
const CORE_MID = 16;
const DEAD_ON = 0.05;
const DEAD_MID = 0.1;

const share = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

function surname(name: string): string {
  const parts = name
    .split(' ')
    .filter((w) => !/^(Jr\.?|Sr\.?|II|III|IV)$/.test(w));
  return parts.at(-1) ?? name;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function starterQb(s: BuildingSeason): BuildingPlayerSeason | undefined {
  return s.players
    .filter((p) => p.position === 'QB')
    .reduce<BuildingPlayerSeason | undefined>(
      (best, p) => (!best || p.snapShare > best.snapShare ? p : best),
      undefined,
    );
}

/**
 * `years` counts seasons in a row as the starter; `openStart` means the run
 * began in the first season of data, so it may be longer than counted.
 */
function qbCell(
  qb: BuildingPlayerSeason | undefined,
  years: number,
  openStart: boolean,
): TimelineCell {
  if (!qb) return { state: 'off', label: '–', detail: 'no QB' };
  const fullTime = qb.roleWeight === 4;
  const settled = years >= 2 || openStart;
  let state: TimelineState = 'off';
  if (fullTime) state = settled ? 'on' : 'mid';
  return {
    state,
    label: surname(qb.name),
    detail: `yr ${years}${openStart ? '+' : ''}${qb.rookieDeal ? ' rookie' : ''}`,
  };
}

function coachCell(coach: CoachSeason | null): TimelineCell {
  if (!coach) return { state: 'off', label: '–', detail: '' };
  return {
    state: coach.year >= 2 ? 'on' : 'mid',
    label: surname(coach.name),
    detail: `yr ${coach.year}`,
  };
}

function coreCell(s: BuildingSeason): TimelineCell {
  const core = s.players.filter((p) => p.roleWeight === 4 && !p.partSeason);
  const age = median(core.flatMap((p) => (p.age == null ? [] : [p.age])));
  let state: TimelineState = 'off';
  if (core.length >= CORE_ON) state = 'on';
  else if (core.length >= CORE_MID) state = 'mid';
  return {
    state,
    label: String(core.length),
    detail: age == null ? 'starters' : `age ${age}`,
  };
}

function capCell(
  s: BuildingSeason,
  qb: BuildingPlayerSeason | undefined,
): TimelineCell {
  let state: TimelineState = 'off';
  if (s.deadCapPct < DEAD_ON) state = 'on';
  else if (s.deadCapPct < DEAD_MID) state = 'mid';
  return {
    state,
    label: `${share(s.deadCapPct)} dead`,
    detail: qb?.capPct == null ? '' : `QB ${share(qb.capPct)}`,
  };
}

/** One cell per timeline per season (seasons in year order). */
export function fourTimelines(seasons: BuildingSeason[]): TimelineSeason[] {
  let prevQb: string | null = null;
  let qbYears = 0;
  let openStart = true;
  return seasons.map((s, i) => {
    const qb = starterQb(s);
    const same = qb != null && qb.id === prevQb;
    qbYears = same ? qbYears + 1 : 1;
    openStart = i === 0 || (same && openStart);
    prevQb = qb?.id ?? null;
    const cells = {
      qb: qbCell(qb, qbYears, openStart),
      coach: coachCell(s.coach),
      core: coreCell(s),
      cap: capCell(s, qb),
    };
    const aligned = Object.values(cells).filter((c) => c.state === 'on').length;
    return { year: s.year, ...cells, aligned };
  });
}
