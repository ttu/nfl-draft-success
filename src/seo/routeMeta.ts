/**
 * Per-route document metadata — title, description, canonical path.
 *
 * Single source of truth for two consumers that must agree, or a shared link
 * renders one card and the indexed page claims another:
 *
 * - `scripts/seo/prerender-routes.ts` bakes it into the static HTML each route
 *   serves, so crawlers see the right head without running the bundle.
 * - `./documentMeta.ts` re-applies it on client-side navigation, so the
 *   head keeps up once the SPA takes over.
 */
import { findGmBySlug } from '../lib/generalManagers';
import { TEAMS } from '../data/teams';
import { DRAFT_YEAR_BOUNDS } from '../lib/draftYearBounds';
import { ROSTER_CORE_SIZE } from '../lib/currentRoster';
import { normalizeDraftPosition } from '../lib/normalizeDraftPosition';

/** Production origin. Canonical and `og:url` are absolute, so they need it. */
export const SITE_ORIGIN = 'https://www.nfldraftsuccess.com';
export const SITE_NAME = 'NFL Draft Success';

export interface RouteMeta {
  title: string;
  description: string;
  /** Root-relative canonical URL: leading slash, no query, no trailing slash. */
  canonicalPath: string;
}

const { min: YEAR_MIN, max: YEAR_MAX } = DRAFT_YEAR_BOUNDS;
const YEAR_SPAN = `${YEAR_MIN}–${YEAR_MAX}`;

export const DEFAULT_ROUTE_META: RouteMeta = {
  title: SITE_NAME,
  description:
    'Compare NFL draft outcomes for all 32 teams. Pick a season span and explore snap share, retention, and rolling scores—by team, draft year, or position.',
  canonicalPath: '/',
};

const teamsById = new Map(TEAMS.map((t) => [t.id, t]));

/** Absolute canonical URL for a path produced by {@link resolveRouteMeta}. */
export function canonicalUrl(canonicalPath: string): string {
  return `${SITE_ORIGIN}${canonicalPath}`;
}

/**
 * Splits a location pathname into decoded segments, tolerating the trailing
 * slash GitHub Pages adds when it serves `<route>/index.html`.
 */
function pathSegments(pathname: string): string[] {
  const withoutQuery = pathname.split(/[?#]/, 1)[0];
  return withoutQuery
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

function teamMeta(teamId: string): RouteMeta | null {
  const team = teamsById.get(teamId);
  if (!team) return null;
  return {
    title: `${team.name} Draft Results | ${SITE_NAME}`,
    description: `How the ${team.name} have drafted since ${YEAR_MIN}: snap share, games played, retention and a rolling draft success score for every pick.`,
    canonicalPath: `/${team.id}`,
  };
}

function rosterMeta(teamId: string): RouteMeta | null {
  const team = teamsById.get(teamId);
  if (!team) return null;
  return {
    title: `${team.name} Current Roster | ${SITE_NAME}`,
    description: `Every ${team.name} player drafted since ${YEAR_MIN} who is on the roster now, with his career average draft success score, role and seasons played.`,
    canonicalPath: `/roster/${team.id}`,
  };
}

function buildingMeta(teamId: string): RouteMeta | null {
  const team = teamsById.get(teamId);
  if (!team) return null;
  return {
    title: `How the ${team.name} Built Their Roster | ${SITE_NAME}`,
    description: `Where the ${team.name}' snaps came from — draft, trades, free agency, undrafted — what each group cost against the cap, and every trade side by side.`,
    canonicalPath: `/building/${team.id}`,
  };
}

const BUILDING_META: RouteMeta = {
  title: `NFL Roster Building: Draft, Trades, Free Agency | ${SITE_NAME}`,
  description: `How all 32 NFL teams built their rosters: share of snaps by draft, trade, free agency and undrafted signings, set against winning.`,
  canonicalPath: '/building',
};

function yearMeta(yearSegment: string): RouteMeta | null {
  if (!/^\d{4}$/.test(yearSegment)) return null;
  const year = Number(yearSegment);
  if (year < YEAR_MIN || year > YEAR_MAX) return null;
  return {
    title: `${year} NFL Draft Class Results | ${SITE_NAME}`,
    description: `Every pick of the ${year} NFL draft, team by team, with snap share, games played, retention and a draft success score.`,
    canonicalPath: `/year/${year}`,
  };
}

function positionMeta(positionSegment: string): RouteMeta | null {
  const position = normalizeDraftPosition(positionSegment);
  if (!position) return null;
  return {
    title: `${position} Draft Picks by Year | ${SITE_NAME}`,
    description: `Every ${position} drafted from ${YEAR_SPAN}, with snap share, retention and draft success scores by class.`,
    canonicalPath: `/position/${encodeURIComponent(position)}`,
  };
}

function playerMeta(playerId: string, playerName?: string): RouteMeta {
  const subject = playerName ?? 'this pick';
  return {
    title: `${playerName ?? 'Player'} Draft Profile | ${SITE_NAME}`,
    description: `Where ${subject} was drafted, snap share by season, role, and how the pick measures up against its draft-slot expectation.`,
    canonicalPath: `/player/${encodeURIComponent(playerId)}`,
  };
}

const HIGHLIGHTS_META: RouteMeta = {
  title: `Draft Steals & Busts | ${SITE_NAME}`,
  description: `The biggest steals and busts of the ${YEAR_SPAN} NFL drafts, plus league-wide leaders in snap share, retention and draft success score.`,
  canonicalPath: '/highlights',
};

const ROSTERS_META: RouteMeta = {
  title: `Current Roster Rankings | ${SITE_NAME}`,
  description: `All 32 NFL rosters ranked by the players they have on them today: the average draft success score of each team's best ${ROSTER_CORE_SIZE}-man lineup of tracked players from ${YEAR_SPAN}.`,
  canonicalPath: '/rosters',
};

const GMS_META: RouteMeta = {
  title: `NFL GM Draft Records | ${SITE_NAME}`,
  description: `Every NFL general manager of the ${YEAR_SPAN} drafts: the classes each one ran and how the picks played against their draft slot.`,
  canonicalPath: '/gms',
};

function gmMeta(slug: string): RouteMeta | null {
  const name = findGmBySlug(slug);
  if (!name) return null;
  return {
    title: `${name} Draft Record | ${SITE_NAME}`,
    description: `Every draft ${name} ran as an NFL general manager, team by team: picks, class score and where each class ranked league-wide that year.`,
    canonicalPath: `/gm/${slug}`,
  };
}

/** Two-segment routes (`/{prefix}/{value}`) resolved from their value. */
const PREFIX_META: Record<
  string,
  ((value: string) => RouteMeta | null) | undefined
> = {
  year: yearMeta,
  position: positionMeta,
  roster: rosterMeta,
  gm: gmMeta,
  building: buildingMeta,
};

/** Single-segment routes with fixed metadata. */
const STATIC_META: Record<string, RouteMeta | undefined> = {
  highlights: HIGHLIGHTS_META,
  rosters: ROSTERS_META,
  gms: GMS_META,
  building: BUILDING_META,
};

/**
 * Metadata for a location pathname. Anything unrecognised — an unknown team, a
 * year outside the published classes, a stray path — falls back to the site
 * defaults rather than inventing a title for a page that does not exist.
 *
 * `playerName` is only known once the draft classes have loaded, so the player
 * route resolves twice: generic first, named after.
 */
export function resolveRouteMeta(
  pathname: string,
  options: { playerName?: string } = {},
): RouteMeta {
  const segments = pathSegments(pathname);

  if (segments.length === 0) return DEFAULT_ROUTE_META;

  if (segments.length === 1) {
    return (
      STATIC_META[segments[0]] ?? teamMeta(segments[0]) ?? DEFAULT_ROUTE_META
    );
  }

  if (segments.length === 2) {
    const [prefix, value] = segments;
    if (prefix === 'player') return playerMeta(value, options.playerName);
    return PREFIX_META[prefix]?.(value) ?? DEFAULT_ROUTE_META;
  }

  return DEFAULT_ROUTE_META;
}
