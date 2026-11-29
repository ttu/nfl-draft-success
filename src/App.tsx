import {
  findGmBySlug,
  getGmDraftYears,
  getGmStints,
  getGmSummaries,
} from './lib/generalManagers';
import { LATEST_COMPLETED_SEASON } from './lib/seasonInProgress';
import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  lazy,
  Suspense,
  type ReactNode,
} from 'react';
import {
  Routes,
  Route,
  Link,
  useParams,
  useSearchParams,
  useNavigate,
  useMatch,
  useLocation,
  type SetURLSearchParams,
  type NavigateFunction,
} from 'react-router-dom';
import { Masthead, type MastheadTab } from './components/layout/Masthead';
import { Subbar, Chip, YearRangeChips } from './components/layout/Subbar';
import { LoadingSpinner } from './components/layout/LoadingSpinner';
import { DEFAULT_ROLE_FILTER } from './lib/roleFilter';
import {
  loadDataForYears,
  loadDefaultRankings,
  loadDataMeta,
  loadTeamSuccess,
  loadLaggedRankings,
  loadFreeAgentsForYears,
} from './lib/loadData';
import { teamSuccessForWindow, type TeamSuccessData } from './lib/teamSuccess';
import {
  buildCorrelation,
  type CorrelationResult,
} from './lib/draftSuccessCorrelation';
import { LAGGED_WINDOWS } from './lib/laggedWindow';
import { formatDataLastUpdatedDate } from './lib/formatDataLastUpdated';
import { getRosterByDraftYear } from './lib/getRosterByDraftYear';
import { getAnalyticsNeeds } from './lib/analyticsNeeds';
import { getTeamRankSummary } from './lib/getTeamRankSummary';
import { getLeagueContext, type LeagueContext } from './lib/getLeagueContext';
import {
  getLeagueHighlights,
  type LeagueHighlights,
} from './lib/getLeagueHighlights';
import {
  getFreeAgentHighlights,
  type FreeAgentHighlights,
} from './lib/getFreeAgentHighlights';
import {
  getRollingDraftScore,
  type RollingDraftScore,
} from './lib/getRollingDraftScore';
import {
  collectDraftPositions,
  resolveCanonicalPosition,
} from './lib/positionDraft';
import {
  loadRoleFilter,
  saveRoleFilter,
  loadShowDeparted,
  saveShowDeparted,
  loadShowFreeAgents,
  saveShowFreeAgents,
  loadLandingIntroDismissed,
  saveLandingIntroDismissed,
  loadDarkMode,
  saveDarkMode,
} from './lib/storage';
import { TEAMS } from './data/teams';
import { getTeamDepthChartUrl } from './data/teamColors';
import {
  type Acquisition,
  type DraftClass,
  type DefaultRankingsData,
  type LaggedDraftRankingsData,
  type FreeAgentClass,
  type Role,
  ActiveView,
} from './types';
import {
  resolveYearRange,
  clampYear,
  generateYearArray,
} from './lib/yearRange';
import { DRAFT_YEAR_BOUNDS } from './lib/draftYearBounds';
import {
  parsePositionParam,
  determineActiveView,
  isRouteYearValid,
} from './lib/viewRouter';
import {
  resolvePlayerBackTarget,
  resolvePlayerOriginTab,
} from './lib/playerBackTarget';
import { usePreviousLocation } from './lib/usePreviousLocation';
import { buildTeamHref } from './lib/teamHref';
import './App.css';

import type { TeamRanking } from './lib/getRollingDraftScore';

import {
  TeamRankingsView,
  RankingsBoot,
} from './components/views/team/TeamRankingsView';
import { Footer } from './components/layout/Footer';
import { DocumentHead } from './seo';
import type { RosterByDraftYear } from './components/views/team/TeamDetailContent';

const InfoView = lazy(() =>
  import('./components/layout/InfoView').then((m) => ({
    default: m.InfoView,
  })),
);
const TeamDetailContent = lazy(() =>
  import('./components/views/team/TeamDetailContent').then((m) => ({
    default: m.TeamDetailContent,
  })),
);
const YearDraftView = lazy(() =>
  import('./components/views/draft-year/YearDraftView').then((m) => ({
    default: m.YearDraftView,
  })),
);
const PositionDraftView = lazy(() =>
  import('./components/views/position/PositionDraftView').then((m) => ({
    default: m.PositionDraftView,
  })),
);
const PlayerDetailView = lazy(() =>
  import('./components/views/player/PlayerDetailView').then((m) => ({
    default: m.PlayerDetailView,
  })),
);
const HighlightsView = lazy(() =>
  import('./components/views/highlights/HighlightsView').then((m) => ({
    default: m.HighlightsView,
  })),
);
const RosterView = lazy(() =>
  import('./components/views/team/RosterView').then((m) => ({
    default: m.RosterView,
  })),
);
const GmView = lazy(() =>
  import('./components/views/gm/GmView').then((m) => ({
    default: m.GmView,
  })),
);
const GmDetailView = lazy(() =>
  import('./components/views/gm/GmDetailView').then((m) => ({
    default: m.GmDetailView,
  })),
);
const BuildingView = lazy(() =>
  import('./components/views/building/BuildingView').then((m) => ({
    default: m.BuildingView,
  })),
);
const BuildingTeamView = lazy(() =>
  import('./components/views/building/BuildingTeamView').then((m) => ({
    default: m.BuildingTeamView,
  })),
);
const RosterRankingsView = lazy(() =>
  import('./components/views/team/RosterRankingsView').then((m) => ({
    default: m.RosterRankingsView,
  })),
);

const YEAR_MIN = DRAFT_YEAR_BOUNDS.min;
const YEAR_MAX = DRAFT_YEAR_BOUNDS.max;
// Opening range. Deliberately narrower than YEAR_MIN: the older classes are
// there for anyone who widens the range, but a first visit should show the
// window whose picks are still on their rookie deals.
const DEFAULT_YEAR_MIN = 2021;
// The newest draft class (YEAR_MAX) has not played a full season yet, so the
// last *completed* season is the year before it. Drives the "Last 3 yr" preset.
const LATEST_COMPLETED_YEAR = YEAR_MAX - 1;

const validTeamIds = new Set(TEAMS.map((t) => t.id));
const yearBounds = { min: YEAR_MIN, max: YEAR_MAX };
const MIN_DATETIME_ISO = '1970-01-01T00:00:00.000Z';

/** Masthead tab that owns each non-player view. */
const ACTIVE_VIEW_TAB: Record<ActiveView, MastheadTab> = {
  [ActiveView.TeamRankings]: 'rankings',
  [ActiveView.TeamDetail]: 'rankings',
  [ActiveView.DraftYears]: 'year',
  [ActiveView.Position]: 'pos',
  [ActiveView.Highlights]: 'highlights',
  [ActiveView.Roster]: 'rosters',
  [ActiveView.RosterRankings]: 'rosters',
  [ActiveView.Gms]: 'gms',
  [ActiveView.GmDetail]: 'gms',
  [ActiveView.Building]: 'building',
  [ActiveView.BuildingTeam]: 'building',
};

/**
 * Masthead tab to highlight. Team, roster and player pages are drill-downs,
 * not sections: they keep the tab the reader came from (Position → player →
 * team stays Position). Opened cold, they fall back to their natural owner.
 * The tab is remembered per history entry, so Back restores what it showed.
 */
function useMastheadTab(
  activeView: ActiveView,
  isPlayerView: boolean,
  playerRef: string | null,
): MastheadTab {
  const { key } = useLocation();
  const [tabByEntry, setTabByEntry] = useState<Record<string, MastheadTab>>({});
  const [lastTab, setLastTab] = useState<MastheadTab | null>(null);
  const isDrillDown =
    isPlayerView ||
    activeView === ActiveView.TeamDetail ||
    activeView === ActiveView.Roster;
  const fallback = isPlayerView
    ? resolvePlayerOriginTab(playerRef)
    : ACTIVE_VIEW_TAB[activeView];
  const tab = isDrillDown
    ? (tabByEntry[key] ?? lastTab ?? fallback)
    : ACTIVE_VIEW_TAB[activeView];
  // Render-time state sync (React's "previous render" pattern): no flash.
  if (tab !== lastTab) setLastTab(tab);
  if (tabByEntry[key] !== tab) setTabByEntry((m) => ({ ...m, [key]: tab }));
  return tab;
}

/**
 * Keeps `/position/:position` on a position that actually exists in the loaded
 * draft classes: an empty param goes home, an unrecognised one falls back to QB
 * (or the first available position), preserving the current year range.
 *
 * Waits for data — until classes are loaded there is nothing to validate
 * against, and redirecting early would bounce a legitimate deep link.
 */
function usePositionRedirect({
  isPositionView,
  loading,
  draftClassCount,
  positionParam,
  positionOptions,
  canonicalPosition,
  navigate,
  searchParams,
}: {
  isPositionView: boolean;
  loading: boolean;
  draftClassCount: number;
  positionParam: string | null | undefined;
  positionOptions: string[];
  canonicalPosition: string | null;
  navigate: NavigateFunction;
  searchParams: URLSearchParams;
}): void {
  useLayoutEffect(() => {
    if (!isPositionView || loading || draftClassCount === 0) return;
    if (positionParam == null || positionParam.trim() === '') {
      navigate('/', { replace: true });
      return;
    }
    if (positionOptions.length === 0) return;
    if (canonicalPosition != null) return;

    const fallback = positionOptions.includes('QB') ? 'QB' : positionOptions[0];
    navigate(
      {
        pathname: `/position/${encodeURIComponent(fallback)}`,
        search: searchParams.toString(),
      },
      { replace: true },
    );
  }, [
    isPositionView,
    loading,
    draftClassCount,
    positionParam,
    positionOptions,
    canonicalPosition,
    navigate,
    searchParams,
  ]);
}

/**
 * A pick is always credited to the team that drafted it, never to a later team
 * the player was traded to.
 */
const DRAFTING_TEAM_ONLY = true;

/** Stable empty roster for views that never read one, so memo output is referentially stable. */
const EMPTY_ROSTER: RosterByDraftYear[] = [];

/**
 * Everything derived from the loaded draft classes.
 *
 * Every value here is a whole-league pass over each loaded pick — together
 * tens of milliseconds — so each is both memoized (unrelated state changes,
 * e.g. the dark-mode toggle, must not recompute them) and skipped entirely for
 * views that never read it (see {@link getAnalyticsNeeds}).
 */
function useDraftAnalytics({
  draftClasses,
  freeAgentClasses,
  selectedTeam,
  activeView,
  isPlayerView,
  showDeparted,
  showFreeAgents,
  roleFilter,
}: {
  draftClasses: DraftClass[];
  /** Undrafted players share the roster's year groups — see `getRosterByDraftYear`. */
  freeAgentClasses: FreeAgentClass[];
  selectedTeam: string | null;
  activeView: ActiveView;
  isPlayerView: boolean;
  showDeparted: boolean;
  showFreeAgents: boolean;
  roleFilter: Set<Role>;
}) {
  const draftingTeamOnly = DRAFTING_TEAM_ONLY;
  const hasClasses = draftClasses.length > 0;
  const needs = useMemo(
    () => getAnalyticsNeeds({ activeView, isPlayerView, showFreeAgents }),
    [activeView, isPlayerView, showFreeAgents],
  );

  const rollingDraftScore = useMemo(
    () =>
      needs.rollingDraftScore && hasClasses && selectedTeam
        ? getRollingDraftScore(draftClasses, selectedTeam, { draftingTeamOnly })
        : null,
    [needs, hasClasses, draftClasses, selectedTeam, draftingTeamOnly],
  );

  const teamRank = useMemo(
    () =>
      needs.teamRank
        ? getTeamRankSummary(draftClasses, TEAMS, selectedTeam, {
            draftingTeamOnly,
          })
        : null,
    [needs, draftClasses, selectedTeam, draftingTeamOnly],
  );

  const leagueContext = useMemo(
    () =>
      needs.leagueContext && hasClasses
        ? getLeagueContext(draftClasses, TEAMS, { draftingTeamOnly })
        : undefined,
    [needs, hasClasses, draftClasses, draftingTeamOnly],
  );

  const leagueHighlights = useMemo(
    () =>
      needs.leagueHighlights && hasClasses
        ? getLeagueHighlights(draftClasses, TEAMS, { draftingTeamOnly })
        : null,
    [needs, hasClasses, draftClasses, draftingTeamOnly],
  );

  // Ranked from the free-agent classes alone, so nothing undrafted can reach
  // the draft aggregates above. Null until those classes resolve, which is what
  // keeps the band off the page rather than showing it empty.
  const freeAgentHighlights = useMemo(
    () =>
      needs.freeAgentClasses && freeAgentClasses.length > 0
        ? getFreeAgentHighlights(freeAgentClasses, TEAMS, { draftingTeamOnly })
        : null,
    [needs, freeAgentClasses, draftingTeamOnly],
  );

  const rosterByDraftYear = useMemo(
    () =>
      needs.rosterByDraftYear
        ? getRosterByDraftYear(
            draftClasses,
            freeAgentClasses,
            selectedTeam,
            showDeparted,
            roleFilter,
            draftingTeamOnly,
            showFreeAgents,
          )
        : EMPTY_ROSTER,
    [
      needs,
      draftClasses,
      freeAgentClasses,
      selectedTeam,
      showDeparted,
      showFreeAgents,
      roleFilter,
      draftingTeamOnly,
    ],
  );

  return {
    rollingDraftScore,
    teamRank,
    leagueContext,
    leagueHighlights,
    freeAgentHighlights,
    rosterByDraftYear,
  };
}

function useResolvedYearRange(
  forcedSingleYear: number | null,
  searchParams: URLSearchParams,
  setSearchParams: SetURLSearchParams,
): { startYear: number; endYear: number } {
  const { range, needsCorrection } = resolveYearRange(
    searchParams.get('from'),
    searchParams.get('to'),
    forcedSingleYear,
    yearBounds,
    { startYear: DEFAULT_YEAR_MIN, endYear: LATEST_COMPLETED_YEAR },
  );
  const correctedRef = useRef(false);
  useEffect(() => {
    if (!needsCorrection || correctedRef.current) return;
    correctedRef.current = true;
    // Merge onto existing params so a range correction never drops unrelated
    // params (e.g. the player detail `ref` origin crumb).
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('from', String(DEFAULT_YEAR_MIN));
        next.set('to', String(LATEST_COMPLETED_YEAR));
        return next;
      },
      // Backfilling the default range corrects the entry the user is already
      // on; pushing would bury the page they came from behind a near-identical
      // URL, so one press of Back appeared to do nothing.
      { replace: true },
    );
  }, [needsCorrection, setSearchParams]);
  return range;
}

/** Dark-mode toggle, persisted to storage and reflected on `<html data-dark>`. */
function useDarkMode(): [boolean, (updater: (v: boolean) => boolean) => void] {
  const [dark, setDark] = useState(() => loadDarkMode());
  useEffect(() => {
    document.documentElement.dataset.dark = String(dark);
    saveDarkMode(dark);
  }, [dark]);
  return [dark, setDark];
}

/**
 * Loads the draft classes for a year range. Uses a monotonic load id so a slow
 * in-flight request can't overwrite the result of a newer one, and only shows
 * the spinner if a load runs longer than 50ms (avoids a flash on fast loads).
 */
function useDraftClassLoader(
  startYear: number,
  endYear: number,
): { draftClasses: DraftClass[]; loading: boolean; error: string | null } {
  const [draftClasses, setDraftClasses] = useState<DraftClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadIdRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let showLoadingId: ReturnType<typeof setTimeout> | null = null;
    const loadId = (loadIdRef.current += 1);
    queueMicrotask(() => setError(null));
    showLoadingId = setTimeout(() => {
      if (!cancelled && loadIdRef.current === loadId) setLoading(true);
    }, 50);
    const years = generateYearArray(startYear, endYear);
    loadDataForYears(years)
      .then((data) => {
        if (!cancelled) setDraftClasses(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (showLoadingId) {
          clearTimeout(showLoadingId);
          showLoadingId = null;
        }
        if (!cancelled && loadIdRef.current === loadId) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (showLoadingId) clearTimeout(showLoadingId);
    };
  }, [startYear, endYear]);

  return { draftClasses, loading, error };
}

/**
 * Loads the undrafted free-agent classes for a year range, when the current
 * view actually reads them (see {@link getAnalyticsNeeds}).
 *
 * Failures are swallowed rather than surfaced: free agents are a side panel,
 * and a deploy whose `fa-{year}.json` files have not been generated yet must
 * still render the draft view it has always rendered.
 *
 * `resolved` is the point of the second return value. An empty list means two
 * different things — "this team signed nobody" and "nothing has arrived yet" —
 * and a consumer that cannot tell them apart states the first while the second
 * is true. Only a fetch that came back with data flips it, so a failure leaves
 * the section unrendered rather than rendering a falsehood about the team.
 */
function useFreeAgentClassLoader(
  startYear: number,
  endYear: number,
  enabled: boolean,
): { classes: FreeAgentClass[]; resolved: boolean } {
  const [loaded, setLoaded] = useState<{
    key: string;
    classes: FreeAgentClass[];
  } | null>(null);

  // Identifies the request whose result is currently held, so a stale result
  // from a previous range (or from before the view stopped needing free
  // agents) reads as unresolved without a synchronous reset in the effect.
  const key = enabled ? `${startYear}-${endYear}` : '';

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadFreeAgentsForYears(generateYearArray(startYear, endYear))
      .then((data) => {
        if (!cancelled) setLoaded({ key, classes: data });
      })
      .catch(() => {
        // Left unresolved on purpose: see the doc comment.
      });
    return () => {
      cancelled = true;
    };
  }, [startYear, endYear, enabled, key]);

  return loaded !== null && loaded.key === key && enabled
    ? { classes: loaded.classes, resolved: true }
    : EMPTY_FREE_AGENT_STATE;
}

/** Nothing loaded, and nothing claimed about why. */
const EMPTY_FREE_AGENT_STATE: {
  classes: FreeAgentClass[];
  resolved: boolean;
} = { classes: [], resolved: false };

/**
 * Resolves the pick or free agent for the player detail view. When the player
 * isn't in the current range's classes, loads every year — draft and free
 * agent alike — on demand so the detail view (and its position cohort) still
 * has data; that all-years set is reset once the player is found in-range
 * again.
 *
 * Free agents are searched after draft classes, so a `playerId` that
 * (improbably) collides between the two populations still resolves to the
 * drafted pick, matching how every other list in the app treats a pick as the
 * primary record and a free agent as the side population.
 *
 * The all-years fallback fetches both populations together, not just
 * draftClasses: `fa-{year}.json` spans the same year range as `draft-{year}
 * .json` (2013–present), so a free agent who debuted outside the currently
 * selected range would otherwise dead-end exactly like the bug this lookup
 * exists to close — just reached by a different door (the year filter instead
 * of a missing search).
 */
/** True when `playerId` is in either population, without caring which. */
function hasPlayer(
  draftClasses: DraftClass[],
  freeAgentClasses: FreeAgentClass[],
  playerId: string,
): boolean {
  const inDraft = draftClasses.some((dc) =>
    dc.picks.some((p) => p.playerId === playerId),
  );
  if (inDraft) return true;
  return freeAgentClasses.some((fc) =>
    fc.freeAgents.some((fa) => fa.playerId === playerId),
  );
}

/**
 * Finds `playerId` among draft classes first, then free-agent classes — see
 * {@link usePlayerLookup} for why that order is deliberate.
 */
function findPlayerInfo(
  draftClasses: DraftClass[],
  freeAgentClasses: FreeAgentClass[],
  playerId: string,
): { pick: Acquisition; draftYear: number } | null {
  for (const dc of draftClasses) {
    const found = dc.picks.find((p) => p.playerId === playerId);
    if (found) return { pick: found, draftYear: dc.year };
  }
  for (const fc of freeAgentClasses) {
    const found = fc.freeAgents.find((fa) => fa.playerId === playerId);
    if (found) return { pick: found, draftYear: fc.year };
  }
  return null;
}

function usePlayerLookup(
  isPlayerView: boolean,
  playerId: string | undefined,
  draftClasses: DraftClass[],
  freeAgentClasses: FreeAgentClass[],
): {
  playerLookupClasses: DraftClass[];
  playerInfo: { pick: Acquisition; draftYear: number } | null;
  /** False while the all-years search is still out — see `playerSettled`. */
  playerSettled: boolean;
} {
  const [playerSearchClasses, setPlayerSearchClasses] = useState<
    DraftClass[] | null
  >(null);
  const [playerSearchFreeAgentClasses, setPlayerSearchFreeAgentClasses] =
    useState<FreeAgentClass[] | null>(null);
  // Both all-years fetches have come back (or failed). Until then a miss means
  // "not found yet"; after it, the id matches nobody and the view must say so
  // rather than spin for good.
  const [searchSettled, setSearchSettled] = useState(false);

  useEffect(() => {
    if (!isPlayerView || !playerId) return;
    if (hasPlayer(draftClasses, freeAgentClasses, playerId)) {
      // Player is in the current range: clear any all-years data fetched for a
      // previously-viewed out-of-range player. A one-time reset, not a render loop.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPlayerSearchClasses(null);
      setPlayerSearchFreeAgentClasses(null);
      setSearchSettled(true);
      return;
    }
    let cancelled = false;
    setSearchSettled(false);
    let pending = 2;
    const settle = () => {
      pending -= 1;
      if (pending === 0 && !cancelled) setSearchSettled(true);
    };
    const years = generateYearArray(YEAR_MIN, YEAR_MAX);
    // Two independent fetches, not one `Promise.all`: a free-agent file that
    // fails to parse must not cost the draft lookup its result too — that
    // would reproduce this same dead-end for an ordinary drafted pick, just
    // from a different cause.
    loadDataForYears(years)
      .then((all) => {
        if (!cancelled) setPlayerSearchClasses(all);
      })
      .catch(() => {})
      .finally(settle);
    loadFreeAgentsForYears(years)
      .then((allFreeAgents) => {
        if (!cancelled) setPlayerSearchFreeAgentClasses(allFreeAgents);
      })
      .catch(() => {})
      .finally(settle);
    return () => {
      cancelled = true;
    };
  }, [isPlayerView, playerId, draftClasses, freeAgentClasses]);

  const playerLookupClasses = playerSearchClasses ?? draftClasses;
  const playerLookupFreeAgentClasses =
    playerSearchFreeAgentClasses ?? freeAgentClasses;
  const playerInfo =
    isPlayerView && playerId
      ? findPlayerInfo(
          playerLookupClasses,
          playerLookupFreeAgentClasses,
          playerId,
        )
      : null;

  return { playerLookupClasses, playerInfo, playerSettled: searchSettled };
}

/**
 * Every shipped draft class, loaded only on the roster route.
 *
 * A current roster is a fact about today, not a slice of the year selector, so
 * it cannot be built from the range `useDraftClassLoader` fetched. `loadData`
 * caches per file, so the wider set is paid for once a session.
 */
function useRosterClasses(needsRosterClasses: boolean): {
  draftClasses: DraftClass[] | null;
  freeAgentClasses: FreeAgentClass[];
  error: string | null;
} {
  const [rosterClasses, setRosterClasses] = useState<DraftClass[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rosterFreeAgents, setRosterFreeAgents] = useState<FreeAgentClass[]>(
    [],
  );

  useEffect(() => {
    if (!needsRosterClasses) return;
    let cancelled = false;
    const years = generateYearArray(YEAR_MIN, YEAR_MAX);
    // Independent of the draft fetch, as everywhere else: an undrafted class
    // that fails to load must not cost the roster its picks as well.
    loadDataForYears(years)
      .then((all) => {
        if (!cancelled) setRosterClasses(all);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      });
    loadFreeAgentsForYears(years)
      .then((all) => {
        if (!cancelled) setRosterFreeAgents(all);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsRosterClasses]);

  return {
    draftClasses: needsRosterClasses ? rosterClasses : null,
    freeAgentClasses: needsRosterClasses ? rosterFreeAgents : [],
    error: needsRosterClasses ? error : null,
  };
}

type AppRouteParams = {
  teamId?: string;
  draftYear?: string;
  playerId?: string;
};

/** `/gm/:slug`: whether we are on it, and the GM it names (undefined if unknown). */
function useGmRoute() {
  const match = useMatch('/gm/:gmSlug');
  return {
    isGmDetailView: match != null,
    gmName: findGmBySlug(match?.params.gmSlug ?? ''),
  };
}

function AppContent() {
  const {
    teamId,
    draftYear: draftYearParam,
    playerId,
  } = useParams<AppRouteParams>();
  const positionMatch = useMatch('/position/:position');
  const { isPositionView, positionParam } = parsePositionParam(positionMatch);
  const playerMatch = useMatch('/player/:playerId');
  const isPlayerView = !!playerMatch && !!playerId;
  const isHighlightsView = !!useMatch('/highlights');
  const isRosterView = !!useMatch('/roster/:teamId');
  const isRosterRankingsView = !!useMatch('/rosters');
  const isGmsView = !!useMatch('/gms');
  const isBuildingView = !!useMatch('/building');
  const isBuildingTeamView = !!useMatch('/building/:teamId');
  const { isGmDetailView, gmName } = useGmRoute();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const routeYearValid = isRouteYearValid(draftYearParam, yearBounds);
  const isYearView = draftYearParam !== undefined && routeYearValid;
  const forcedSingleYear = isYearView ? parseInt(draftYearParam, 10) : null;

  const selectedTeam = teamId && validTeamIds.has(teamId) ? teamId : null;

  const activeView = determineActiveView({
    isYearView,
    isPositionView,
    isHighlightsView,
    isRosterRankingsView,
    isGmsView,
    isGmDetailView,
    isRosterView,
    isBuildingView,
    isBuildingTeamView,
    hasSelectedTeam: selectedTeam != null,
  });

  const [dark, setDark] = useDarkMode();

  useLayoutEffect(() => {
    if (draftYearParam !== undefined && !routeYearValid) {
      navigate(`/year/${LATEST_COMPLETED_YEAR}`, { replace: true });
    }
  }, [draftYearParam, routeYearValid, navigate]);

  useLayoutEffect(() => {
    if ((isRosterView || isBuildingTeamView) && selectedTeam == null) {
      navigate('/', { replace: true });
    }
  }, [isRosterView, isBuildingTeamView, selectedTeam, navigate]);

  const {
    draftClasses: rosterClasses,
    freeAgentClasses: rosterFreeAgentClasses,
    error: rosterError,
  } = useRosterClasses(
    isRosterView || isRosterRankingsView || isGmsView || isGmDetailView,
  );

  const { startYear, endYear } = useResolvedYearRange(
    forcedSingleYear,
    searchParams,
    setSearchParams,
  );
  const yearCount = endYear - startYear + 1;

  const [roleFilter, setRoleFilter] = useState<Set<Role>>(() => {
    const stored = loadRoleFilter();
    return (
      stored?.length ? new Set(stored) : new Set(DEFAULT_ROLE_FILTER)
    ) as Set<Role>;
  });
  const [showFreeAgents, setShowFreeAgents] = useState(() =>
    loadShowFreeAgents(),
  );
  const { draftClasses, loading, error } = useDraftClassLoader(
    startYear,
    endYear,
  );
  const { classes: freeAgentClasses, resolved: freeAgentClassesResolved } =
    useFreeAgentClassLoader(
      startYear,
      endYear,
      getAnalyticsNeeds({ activeView, isPlayerView, showFreeAgents })
        .freeAgentClasses,
    );
  const [defaultRankings, setDefaultRankings] =
    useState<DefaultRankingsData | null>(null);
  const [teamSuccessData, setTeamSuccessData] =
    useState<TeamSuccessData | null>(null);
  const [laggedRankings, setLaggedRankings] =
    useState<LaggedDraftRankingsData | null>(null);
  const [showLandingIntro, setShowLandingIntro] = useState(
    () => !loadLandingIntroDismissed(),
  );
  const [showInfoView, setShowInfoView] = useState(false);

  /**
   * Who reads the draft↔win correlation: the team detail view's row, and the
   * methodology modal's validation section.
   *
   * The modal used to be left out, and it fails silently — `correlation` stays
   * null and `ValidationSection` renders nothing at all, so opening Info from
   * the rankings page (where most readers are) simply had no "does drafting
   * predict winning?" section, scatter and coefficients included, with no gap
   * or error to suggest one was missing.
   *
   * Still deliberately not fetched on first paint: these two files are ~28 KB
   * that the rankings page's first paint would otherwise compete for and never
   * spend. Opening the modal is what arms it.
   */
  const needsCorrelation =
    (!isPlayerView && activeView === ActiveView.TeamDetail) || showInfoView;

  const [dataLastUpdatedDate, setDataLastUpdatedDate] = useState(() =>
    formatDataLastUpdatedDate(MIN_DATETIME_ISO),
  );
  const [showDeparted, setShowDeparted] = useState(() => loadShowDeparted());

  const { playerLookupClasses, playerInfo, playerSettled } = usePlayerLookup(
    isPlayerView,
    playerId,
    draftClasses,
    freeAgentClasses,
  );

  const positionOptions = useMemo(
    () => collectDraftPositions(draftClasses),
    [draftClasses],
  );

  const canonicalPosition =
    positionParam != null && positionOptions.length > 0
      ? resolveCanonicalPosition(positionOptions, positionParam)
      : null;

  usePositionRedirect({
    isPositionView,
    loading,
    draftClassCount: draftClasses.length,
    positionParam,
    positionOptions,
    canonicalPosition,
    navigate,
    searchParams,
  });

  useEffect(() => {
    saveRoleFilter(Array.from(roleFilter));
  }, [roleFilter]);
  useEffect(() => {
    saveShowDeparted(showDeparted);
  }, [showDeparted]);
  useEffect(() => {
    saveShowFreeAgents(showFreeAgents);
  }, [showFreeAgents]);
  useEffect(() => {
    loadDefaultRankings()
      .then(setDefaultRankings)
      .catch(() => {});
  }, []);
  // Correlation sources feed the team detail view alone. Fetching them on mount
  // put ~28 KB in front of the draft classes on every other view — bandwidth the
  // rankings page's first paint was competing for and never spent.
  useEffect(() => {
    if (!needsCorrelation) return;
    loadTeamSuccess()
      .then(setTeamSuccessData)
      .catch(() => {});
    loadLaggedRankings()
      .then(setLaggedRankings)
      .catch(() => {});
  }, [needsCorrelation]);

  useEffect(() => {
    let cancelled = false;
    void loadDataMeta().then((meta) => {
      if (cancelled || !meta?.lastUpdated) return;
      const label = formatDataLastUpdatedDate(meta.lastUpdated);
      if (label) setDataLastUpdatedDate(label);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Only the handlers passed to the memoized views below are wrapped in
  // useCallback — a fresh closure per render would defeat their prop
  // comparison. The rest feed the subbar and masthead, which render inline
  // and so gain nothing from a stable identity.
  const handleYearRangeChange = (range: [number, number]) => {
    if (isYearView) {
      if (range[0] === range[1]) {
        navigate(`/year/${range[0]}`);
      } else {
        navigate(`/?from=${range[0]}&to=${range[1]}`);
      }
      return;
    }
    setSearchParams({ from: String(range[0]), to: String(range[1]) });
  };

  const draftPickYear = clampYear(
    isYearView ? (forcedSingleYear as number) : endYear,
    yearBounds,
  );

  const handleDraftPickYear = (year: number) => {
    navigate(`/year/${year}`);
  };

  const handleDismissLandingIntro = () => {
    setShowLandingIntro(false);
    saveLandingIntroDismissed(true);
  };

  const handleTeamSelect = useCallback(
    (team: string) => {
      navigate(buildTeamHref(team, { from: startYear, to: endYear }));
    },
    [navigate, startYear, endYear],
  );

  const handleShowRankings = useCallback(() => {
    navigate(`/?from=${startYear}&to=${endYear}`);
  }, [navigate, startYear, endYear]);

  const handleShowRosters = useCallback(() => {
    navigate(`/rosters?from=${startYear}&to=${endYear}`);
  }, [navigate, startYear, endYear]);

  const previousLocation = usePreviousLocation();

  const playerBackTarget = resolvePlayerBackTarget(
    searchParams.get('ref'),
    TEAMS,
    { from: startYear, to: endYear },
  );

  // When the crumb points at the entry we pushed from, retrace that step for
  // real so the origin list reopens where it was left, rather than pushing a
  // duplicate entry that lands at the top. Shared links and player-to-player
  // hops have no such entry and still push.
  const isRetracingPush = previousLocation === playerBackTarget.to;

  const handlePlayerBack = () => {
    if (isRetracingPush) navigate(-1);
    else navigate(playerBackTarget.to);
  };

  const handlePositionChange = useCallback(
    (pos: string) => {
      const search =
        searchParams.toString() ||
        new URLSearchParams({
          from: String(startYear),
          to: String(endYear),
        }).toString();
      navigate({
        pathname: `/position/${encodeURIComponent(pos)}`,
        search,
      });
    },
    [navigate, searchParams, startYear, endYear],
  );

  const handleShowMethodology = useCallback(() => {
    setShowInfoView(true);
  }, [setShowInfoView]);
  const handleToggleDark = () => setDark((v) => !v);

  const {
    rollingDraftScore,
    teamRank,
    leagueContext,
    leagueHighlights,
    freeAgentHighlights,
    rosterByDraftYear,
  } = useDraftAnalytics({
    draftClasses,
    freeAgentClasses,
    selectedTeam,
    activeView,
    isPlayerView,
    showDeparted,
    showFreeAgents,
    roleFilter,
  });

  // Lagged draft-score↔win-rate correlation: each team's 2018–2021 draft score
  // against its 2022–2025 win rate (the seasons that followed). Fixed windows,
  // independent of the year selector — a draft class needs time to affect the
  // standings, and a concurrent window is confounded. Null until both
  // pre-computed sources load.
  const correlation = useMemo<CorrelationResult | null>(() => {
    if (!laggedRankings || !teamSuccessData) return null;
    const success = teamSuccessForWindow(
      teamSuccessData.teams,
      LAGGED_WINDOWS.winFrom,
      LAGGED_WINDOWS.winTo,
    );
    if (success.length === 0) return null;
    return buildCorrelation(laggedRankings.rankings, success);
  }, [laggedRankings, teamSuccessData]);

  const correlationRow =
    (selectedTeam &&
      correlation?.rows.find((r) => r.teamId === selectedTeam)) ||
    null;

  const selectedTeamData = selectedTeam
    ? TEAMS.find((t) => t.id === selectedTeam)
    : undefined;
  const depthChartUrl =
    selectedTeam && selectedTeamData
      ? getTeamDepthChartUrl(selectedTeam, selectedTeamData.name)
      : null;

  const activeTab = useMastheadTab(
    activeView,
    isPlayerView,
    searchParams.get('ref'),
  );

  return (
    <main className="app">
      <DocumentHead playerName={playerInfo?.pick.playerName} />
      <Masthead
        active={activeTab}
        dataLastUpdatedDate={dataLastUpdatedDate}
        fallbackRange={{ from: startYear, to: endYear }}
        onShowInfo={handleShowMethodology}
        dark={dark}
        onToggleDark={handleToggleDark}
        teamId={selectedTeam ?? undefined}
      />

      {renderSubbar({
        activeView,
        isPlayerView,
        from: startYear,
        to: endYear,
        min: YEAR_MIN,
        max: YEAR_MAX,
        onRangeChange: handleYearRangeChange,
        draftPickYear,
        onDraftPickYear: handleDraftPickYear,
        selectedTeam,
        selectedTeamName: selectedTeamData?.name,
        onShowRankings: handleShowRankings,
        onShowRosters: handleShowRosters,
        canonicalPosition,
        playerName: playerInfo?.pick.playerName,
        playerBackLabel: playerBackTarget.label,
        onPlayerBack: handlePlayerBack,
        gmName,
      })}

      {showLandingIntro &&
        activeView === ActiveView.TeamRankings &&
        !isPlayerView && (
          <div className="site-intro">
            <span className="kicker">Welcome</span>
            <span className="site-intro__text">
              Compare every NFL draft pick by snap share, retention and a draft
              success score. Click a team to dive in.
            </span>
            <button
              type="button"
              className="site-intro__dismiss"
              onClick={handleDismissLandingIntro}
            >
              Got it ✕
            </button>
          </div>
        )}

      <div className="app-main">
        {renderMainContent({
          activeView,
          isPlayerView,
          loading,
          defaultRankings,
          yearCount,
          selectedTeam,
          handleTeamSelect,
          handleShowRankings,
          teamRank,
          leagueContext,
          leagueHighlights,
          freeAgentHighlights,
          rollingDraftScore,
          draftClasses,
          playerLookupClasses,
          draftingTeamOnly: DRAFTING_TEAM_ONLY,
          roleFilter,
          setRoleFilter,
          rosterByDraftYear,
          depthChartUrl,
          showDeparted,
          setShowDeparted,
          showFreeAgents,
          setShowFreeAgents,
          correlationRow,
          onShowMethodology: handleShowMethodology,
          canonicalPosition,
          startYear,
          endYear,
          positionOptions,
          handlePositionChange,
          playerInfo,
          playerSettled,
          rosterClasses,
          rosterFreeAgentClasses,
          rosterError,
          gmName,
          freeAgentClasses,
          freeAgentClassesResolved,
        })}
      </div>

      {showInfoView && (
        <Suspense fallback={null}>
          <InfoView
            onClose={() => setShowInfoView(false)}
            dataLastUpdatedDate={dataLastUpdatedDate}
            correlation={correlation}
            windows={LAGGED_WINDOWS}
          />
        </Suspense>
      )}
      {(error ?? rosterError) && (
        <div role="alert" className="app-error">
          {error ?? rosterError}
        </div>
      )}
      <Footer />
    </main>
  );
}

interface SubbarArgs {
  activeView: ActiveView;
  isPlayerView: boolean;
  from: number;
  to: number;
  min: number;
  max: number;
  onRangeChange: (r: [number, number]) => void;
  draftPickYear: number;
  onDraftPickYear: (y: number) => void;
  selectedTeam: string | null;
  selectedTeamName: string | undefined;
  onShowRankings: () => void;
  /** Up one level from a team's roster: the league-wide board. */
  onShowRosters: () => void;
  /** GM named by a `/gm/:slug` route, for its crumb. */
  gmName?: string;
  canonicalPosition: string | null;
  playerName?: string;
  playerBackLabel?: string;
  onPlayerBack?: () => void;
}

/** `Rankings / General managers`, or `GMs / {name}` on a GM's own page. */
function renderGmSubbar(
  gmName: string | undefined,
  onShowRankings: () => void,
) {
  if (gmName === undefined) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">General managers</span>
      </Subbar>
    );
  }
  return (
    <Subbar>
      <Link className="subbar__crumb" to="/gms">
        ← GMs
      </Link>
      <span className="subbar__slash">/</span>
      <span className="subbar__crumb-active">{gmName}</span>
    </Subbar>
  );
}

function renderSubbar(a: SubbarArgs) {
  const {
    activeView,
    isPlayerView,
    from,
    to,
    min,
    max,
    onRangeChange,
    draftPickYear,
    onDraftPickYear,
    selectedTeam,
    selectedTeamName,
    onShowRankings,
    onShowRosters,
    canonicalPosition,
    playerName,
    playerBackLabel,
    onPlayerBack,
  } = a;
  if (isPlayerView) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onPlayerBack}>
          ← {playerBackLabel ?? 'Rankings'}
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">{playerName ?? 'Player'}</span>
      </Subbar>
    );
  }
  if (activeView === ActiveView.TeamRankings) {
    return (
      <Subbar>
        <YearRangeChips
          from={from}
          to={to}
          min={min}
          max={max}
          latestCompletedYear={LATEST_COMPLETED_YEAR}
          onChange={onRangeChange}
        />
      </Subbar>
    );
  }
  if (activeView === ActiveView.Highlights) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">Highlights</span>
        <span className="subbar__sp" />
        <YearRangeChips
          from={from}
          to={to}
          min={min}
          max={max}
          latestCompletedYear={LATEST_COMPLETED_YEAR}
          onChange={onRangeChange}
        />
      </Subbar>
    );
  }
  if (activeView === ActiveView.RosterRankings) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">Current rosters</span>
      </Subbar>
    );
  }
  if (activeView === ActiveView.Gms || activeView === ActiveView.GmDetail) {
    return renderGmSubbar(a.gmName, onShowRankings);
  }
  if (activeView === ActiveView.Building) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">Roster building</span>
      </Subbar>
    );
  }
  if (activeView === ActiveView.BuildingTeam) {
    return (
      <Subbar>
        <Link className="subbar__crumb" to="/building">
          ← Roster building
        </Link>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">
          {a.selectedTeamName ?? a.selectedTeam}
        </span>
      </Subbar>
    );
  }
  if (activeView === ActiveView.Roster) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRosters}>
          ← Rosters
        </button>
        <span className="subbar__slash">/</span>
        <Link
          className="subbar__crumb"
          to={`/${selectedTeam}?from=${from}&to=${to}`}
        >
          {selectedTeamName ?? selectedTeam}
        </Link>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">Roster</span>
      </Subbar>
    );
  }
  if (activeView === ActiveView.TeamDetail) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">
          {selectedTeamName ?? selectedTeam}
        </span>
        <span className="subbar__sp" />
        <YearRangeChips
          from={from}
          to={to}
          min={min}
          max={max}
          latestCompletedYear={LATEST_COMPLETED_YEAR}
          onChange={onRangeChange}
        />
      </Subbar>
    );
  }
  if (activeView === ActiveView.DraftYears) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">Draft Year</span>
        <span className="subbar__sp" />
        <span className="subbar__label">Year</span>
        {generateYearArray(min, max).map((y) => (
          <Chip
            key={y}
            on={y === draftPickYear}
            onClick={() => onDraftPickYear(y)}
          >
            {y}
          </Chip>
        ))}
      </Subbar>
    );
  }
  if (activeView === ActiveView.Position) {
    return (
      <Subbar>
        <button className="subbar__crumb" onClick={onShowRankings}>
          ← Rankings
        </button>
        <span className="subbar__slash">/</span>
        <span className="subbar__crumb-active">
          Position{canonicalPosition ? ` · ${canonicalPosition}` : ''}
        </span>
        <span className="subbar__sp" />
        <YearRangeChips
          from={from}
          to={to}
          min={min}
          max={max}
          latestCompletedYear={LATEST_COMPLETED_YEAR}
          onChange={onRangeChange}
        />
      </Subbar>
    );
  }
}

interface RenderMainArgs {
  activeView: ActiveView;
  isPlayerView: boolean;
  loading: boolean;
  defaultRankings: DefaultRankingsData | null;
  yearCount: number;
  selectedTeam: string | null;
  handleTeamSelect: (team: string) => void;
  handleShowRankings: () => void;
  teamRank: { rank: number; total: number; rankings: TeamRanking[] } | null;
  leagueContext: LeagueContext | undefined;
  leagueHighlights: LeagueHighlights | null;
  freeAgentHighlights: FreeAgentHighlights | null;
  rollingDraftScore: RollingDraftScore | null;
  draftClasses: DraftClass[];
  // Classes the player pick was resolved from — spans all years when the player
  // sits outside the current range, so the cohort/"ranked by load" list has data.
  playerLookupClasses: DraftClass[];
  draftingTeamOnly: boolean;
  roleFilter: Set<Role>;
  setRoleFilter: (value: Set<Role>) => void;
  rosterByDraftYear: RosterByDraftYear[];
  depthChartUrl: string | null;
  showDeparted: boolean;
  setShowDeparted: (value: boolean) => void;
  showFreeAgents: boolean;
  setShowFreeAgents: (value: boolean) => void;
  correlationRow: CorrelationResult['rows'][number] | null;
  onShowMethodology: () => void;
  canonicalPosition: string | null;
  startYear: number;
  endYear: number;
  positionOptions: string[];
  handlePositionChange: (pos: string) => void;
  playerInfo: { pick: Acquisition; draftYear: number } | null;
  /** Whether the all-years player search has finished — see `usePlayerLookup`. */
  playerSettled: boolean;
  rosterClasses: DraftClass[] | null;
  rosterFreeAgentClasses: FreeAgentClass[];
  /** Set when the roster's full-range load failed; the alert below says why. */
  rosterError: string | null;
  /** GM named by a `/gm/:slug` route; undefined for an unknown slug. */
  gmName: string | undefined;
  // Read by TeamDetailContent's undrafted free-agent section and by
  // YearDraftView's undrafted block. Fetched only for the views that read it.
  freeAgentClasses: FreeAgentClass[];
  /** Whether the free-agent fetch has actually come back — see the loader. */
  freeAgentClassesResolved: boolean;
}

/** Dead end for a player id that matches nobody — a stale or mistyped link. */
function PlayerNotFound() {
  return (
    <div className="empty-state" role="status">
      <p className="empty-state__title">No player here.</p>
      <p>
        That link points at a player this data does not carry — it may be from
        an older run of the site.
      </p>
      <Link to="/">← Back to the rankings</Link>
    </div>
  );
}

function renderPlayerView(a: RenderMainArgs) {
  if (!a.playerInfo) {
    // A miss after the all-years search has settled is not a slow load — the id
    // names nobody, and spinning on forever tells the reader nothing.
    return a.playerSettled ? (
      <PlayerNotFound />
    ) : (
      <LoadingSpinner message="Loading player…" />
    );
  }
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <PlayerDetailView
        pick={a.playerInfo.pick}
        draftYear={a.playerInfo.draftYear}
        draftClasses={a.playerLookupClasses}
        draftingTeamOnly={a.draftingTeamOnly}
      />
    </Suspense>
  );
}

/**
 * The rankings table, showing pre-generated rankings while the real classes
 * load so the page has content immediately. League context only accompanies
 * the computed rankings — it is not part of the pre-generated payload, so the
 * band rides along in its em-dash state rather than popping in later.
 *
 * Before either source is ready, renders the hero with placeholder figures
 * rather than falling through to a spinner: the headline is this page's LCP
 * element, so it belongs in React's first paint, not the re-render after the
 * rankings land.
 */
function renderTeamRankings(a: RenderMainArgs) {
  const precomputed = a.defaultRankings;
  const precomputedMatches =
    precomputed?.from === a.startYear && precomputed?.to === a.endYear;
  const loadingRankings = precomputedMatches
    ? precomputed?.rankings
    : undefined;
  const rankings = a.loading ? loadingRankings : a.teamRank?.rankings;
  if (!rankings) return <RankingsBoot yearCount={a.yearCount} />;

  return (
    <TeamRankingsView
      rankings={rankings}
      yearCount={a.yearCount}
      startYear={a.startYear}
      endYear={a.endYear}
      leagueContext={a.loading ? undefined : a.leagueContext}
      loading={a.loading}
      onTeamSelect={a.handleTeamSelect}
      onBack={a.selectedTeam ? a.handleShowRankings : undefined}
      onShowInfo={a.onShowMethodology}
    />
  );
}

function renderRosterView(a: RenderMainArgs) {
  if (!a.selectedTeam || !a.rosterClasses) {
    if (a.rosterError) return null;
    return <LoadingSpinner message="Loading roster…" />;
  }
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <RosterView
        teamId={a.selectedTeam}
        draftClasses={a.rosterClasses}
        freeAgentClasses={a.rosterFreeAgentClasses}
      />
    </Suspense>
  );
}

function renderRosterRankings(a: RenderMainArgs) {
  if (!a.rosterClasses) {
    if (a.rosterError) return null;
    return <LoadingSpinner message="Loading rosters…" />;
  }
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <RosterRankingsView
        draftClasses={a.rosterClasses}
        freeAgentClasses={a.rosterFreeAgentClasses}
      />
    </Suspense>
  );
}

function renderGms(a: RenderMainArgs) {
  if (!a.rosterClasses) {
    if (a.rosterError) return null;
    return <LoadingSpinner message="Loading draft data…" />;
  }
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <GmView
        gms={getGmSummaries(a.rosterClasses, {
          latestCompletedSeason: LATEST_COMPLETED_SEASON,
          draftingTeamOnly: a.draftingTeamOnly,
        })}
      />
    </Suspense>
  );
}

/** Views that read every shipped class rather than the selected year range. */
const ALL_YEARS_VIEWS: Partial<
  Record<ActiveView, (a: RenderMainArgs) => ReactNode>
> = {
  [ActiveView.RosterRankings]: renderRosterRankings,
  [ActiveView.Roster]: renderRosterView,
  [ActiveView.Gms]: renderGms,
  [ActiveView.GmDetail]: renderGmDetail,
  [ActiveView.Building]: () => (
    <Suspense fallback={<LoadingSpinner />}>
      <BuildingView />
    </Suspense>
  ),
  [ActiveView.BuildingTeam]: (a) => (
    <Suspense fallback={<LoadingSpinner />}>
      <BuildingTeamView key={a.selectedTeam} teamId={a.selectedTeam!} />
    </Suspense>
  ),
};

/** Dead end for a GM slug that matches nobody. */
function GmNotFound() {
  return (
    <div className="empty-state" role="status">
      <p className="empty-state__title">No GM here.</p>
      <p>That link points at a general manager this data does not carry.</p>
      <Link to="/gms">← All general managers</Link>
    </div>
  );
}

function renderGmDetail(a: RenderMainArgs) {
  if (!a.gmName) return <GmNotFound />;
  if (!a.rosterClasses) {
    if (a.rosterError) return null;
    return <LoadingSpinner message="Loading draft data…" />;
  }
  const opts = {
    latestCompletedSeason: LATEST_COMPLETED_SEASON,
    draftingTeamOnly: a.draftingTeamOnly,
  };
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <GmDetailView
        name={a.gmName}
        years={getGmDraftYears(a.rosterClasses, a.gmName, opts)}
        stints={getGmStints(a.rosterClasses, opts, a.gmName)}
      />
    </Suspense>
  );
}

function renderMainContent(a: RenderMainArgs) {
  if (a.isPlayerView) {
    return renderPlayerView(a);
  }
  const allYearsView = ALL_YEARS_VIEWS[a.activeView];
  if (allYearsView) return allYearsView(a);
  if (a.activeView === ActiveView.TeamRankings) {
    const rankingsView = renderTeamRankings(a);
    if (rankingsView) return rankingsView;
  }
  if (
    a.activeView === ActiveView.TeamDetail &&
    !a.loading &&
    a.rollingDraftScore &&
    a.selectedTeam
  ) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <TeamDetailContent
          rollingDraftScore={a.rollingDraftScore}
          yearCount={a.yearCount}
          teamRank={a.teamRank}
          onShowRankings={a.handleShowRankings}
          draftClasses={a.draftClasses}
          selectedTeam={a.selectedTeam}
          draftingTeamOnly={a.draftingTeamOnly}
          roleFilter={a.roleFilter}
          setRoleFilter={a.setRoleFilter}
          rosterByDraftYear={a.rosterByDraftYear}
          depthChartUrl={a.depthChartUrl}
          showDeparted={a.showDeparted}
          setShowDeparted={a.setShowDeparted}
          showFreeAgents={a.showFreeAgents}
          setShowFreeAgents={a.setShowFreeAgents}
          correlationRow={a.correlationRow}
          onShowMethodology={a.onShowMethodology}
          windows={LAGGED_WINDOWS}
        />
      </Suspense>
    );
  }
  if (a.activeView === ActiveView.DraftYears && a.draftClasses.length === 1) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <YearDraftView
          draftClass={a.draftClasses[0]}
          draftingTeamOnly={a.draftingTeamOnly}
          freeAgentClasses={a.freeAgentClasses}
        />
      </Suspense>
    );
  }
  if (a.activeView === ActiveView.Highlights) {
    if (a.leagueHighlights == null) {
      return <LoadingSpinner message="Loading draft data…" />;
    }
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <HighlightsView
          highlights={a.leagueHighlights}
          freeAgentHighlights={a.freeAgentHighlights}
          startYear={a.startYear}
          endYear={a.endYear}
          onTeamSelect={a.handleTeamSelect}
        />
      </Suspense>
    );
  }
  if (
    a.activeView === ActiveView.Position &&
    a.canonicalPosition &&
    a.draftClasses.length > 0
  ) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <PositionDraftView
          position={a.canonicalPosition}
          yearFrom={a.startYear}
          yearTo={a.endYear}
          draftClasses={a.draftClasses}
          draftingTeamOnly={a.draftingTeamOnly}
          positionOptions={a.positionOptions}
          onPositionChange={a.handlePositionChange}
        />
      </Suspense>
    );
  }
  return <LoadingSpinner message="Loading draft data…" />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<AppContent />} />
      <Route path="/position/:position" element={<AppContent />} />
      <Route path="/year/:draftYear" element={<AppContent />} />
      <Route path="/highlights" element={<AppContent />} />
      <Route path="/player/:playerId" element={<AppContent />} />
      <Route path="/rosters" element={<AppContent />} />
      <Route path="/gms" element={<AppContent />} />
      <Route path="/building" element={<AppContent />} />
      <Route path="/building/:teamId" element={<AppContent />} />
      <Route path="/gm/:gmSlug" element={<AppContent />} />
      <Route path="/roster/:teamId" element={<AppContent />} />
      <Route path="/:teamId" element={<AppContent />} />
    </Routes>
  );
}

export default App;
