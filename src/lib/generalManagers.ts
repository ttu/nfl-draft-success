/**
 * Who ran each team's draft, and how their picks turned out.
 *
 * No nflverse feed carries front-office data, so `src/data/general-managers.json`
 * is hand-maintained (see its `note`). Tenures are by draft year, inclusive.
 *
 * Over slot here is centred on each draft year's league mean before it is
 * averaged: the slot baseline is fitted across all years, and raw over slot
 * drifts from about −15 (2013 classes) to +8 (2022), which would otherwise
 * rank every long-tenured GM below every recent hire on era alone.
 */

import gmData from '../data/general-managers.json';
import type { DraftClass } from '../types';
import { getPlayerDraftScore, pickHasSeasonSnapData } from './getPlayerRole';
import { getAcquisitionOverSlot } from './overSlot';
import { getDraftClassMetrics } from './getDraftClassMetrics';
import { getTeamRankSummary } from './getTeamRankSummary';
import { TEAMS } from '../data/teams';

export interface GmTenure {
  teamId: string;
  name: string;
  /** First draft year run, inclusive. */
  from: number;
  /** Last draft year run, inclusive. */
  to: number;
}

/** Draft figures for a run of tenures (one stint, or a whole career). */
export interface GmFigures {
  /** Draft classes in the loaded data. */
  classes: number;
  /** Classes with {@link MATURE_SEASONS}+ completed seasons — the scored ones. */
  matureClasses: number;
  /** Scored picks across the mature classes. */
  picks: number;
  /** Mean per-pick draft score (0–100), or null without mature picks. */
  meanScore: number | null;
  /** Mean draft-year-adjusted over slot, or null without mature picks. */
  overSlot: number | null;
  /** Standard error of {@link overSlot}; null below two picks. */
  overSlotSe: number | null;
  /** At least {@link MIN_JUDGED_CLASSES} mature classes: enough to read. */
  judged: boolean;
}

/** One GM's run at one team, with the drafts it produced. */
export interface GmStint extends GmTenure, GmFigures {}

/** One GM across every team they ran, tenures oldest first. */
export interface GmSummary extends GmFigures {
  name: string;
  tenures: GmTenure[];
}

/** Completed seasons before a class counts — younger classes swing too much. */
export const MATURE_SEASONS = 2;

/** Mature classes before a stint's figure is read rather than shown as anecdote. */
export const MIN_JUDGED_CLASSES = 3;

export const GM_TENURES: readonly GmTenure[] = gmData.tenures;

/** Name of whoever ran `teamId`'s draft in `year`, if tracked. */
export function getGeneralManager(
  teamId: string,
  year: number,
): string | undefined {
  return GM_TENURES.find(
    (t) => t.teamId === teamId && year >= t.from && year <= t.to,
  )?.name;
}

/** URL slug for a GM's page, e.g. `bill-o-brien`. */
export function gmSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The GM name a slug points at, if any. */
export function findGmBySlug(slug: string): string | undefined {
  return GM_TENURES.find((t) => gmSlug(t.name) === slug)?.name;
}

/** One draft a GM ran, with where the class ranked league-wide that year. */
export interface GmDraftYear {
  year: number;
  teamId: string;
  /** Picks the team made (including ones awaiting season data). */
  picks: number;
  /** Class score (0–100), or null with no scored pick yet. */
  score: number | null;
  /** 1-based rank of the class among all teams' classes that year. */
  rank: number | null;
  /** Teams ranked. */
  total: number;
  /** Has {@link MATURE_SEASONS}+ completed seasons; younger ranks still move. */
  mature: boolean;
}

/**
 * Every loaded draft `name` ran, across all their teams, oldest first. The rank
 * is the Rankings page's own, restricted to that one draft year.
 */
export function getGmDraftYears(
  draftClasses: DraftClass[],
  name: string,
  {
    latestCompletedSeason,
    draftingTeamOnly = false,
  }: { latestCompletedSeason: number; draftingTeamOnly?: boolean },
): GmDraftYear[] {
  const options = { draftingTeamOnly };
  const tenures = GM_TENURES.filter((t) => t.name === name);
  return [...draftClasses]
    .sort((a, b) => a.year - b.year)
    .flatMap((dc) => {
      const tenure = tenures.find((t) => dc.year >= t.from && dc.year <= t.to);
      if (!tenure) return [];
      const metrics = getDraftClassMetrics(dc, tenure.teamId, options);
      const scored = metrics.totalPicks - metrics.awaitingDataCount > 0;
      const summary = scored
        ? getTeamRankSummary([dc], TEAMS, tenure.teamId, options)
        : null;
      return [
        {
          year: dc.year,
          teamId: tenure.teamId,
          picks: metrics.totalPicks,
          score: scored ? metrics.draftScore : null,
          rank: summary?.rank ?? null,
          total: TEAMS.length,
          mature: dc.year <= latestCompletedSeason - MATURE_SEASONS + 1,
        },
      ];
    });
}

/**
 * Every tenure, summarised over the given classes: judged stints first, each
 * group sorted by adjusted over slot (rows without a figure last). Pass all
 * shipped classes: a stint spans years regardless of any year-range selection.
 * Pass `name` to summarise only that GM's stints.
 */
export function getGmStints(
  draftClasses: DraftClass[],
  options: GmFigureOptions,
  name?: string,
): GmStint[] {
  const summarise = gmFigureSummariser(draftClasses, options);
  const tenures = name ? GM_TENURES.filter((t) => t.name === name) : GM_TENURES;
  return sortByOverSlot(tenures.map((t) => ({ ...t, ...summarise([t]) })));
}

/**
 * One row per GM, pooling the picks of every team they ran — the list view,
 * where a GM who moved teams should read as one record, not two.
 */
export function getGmSummaries(
  draftClasses: DraftClass[],
  options: GmFigureOptions,
): GmSummary[] {
  const summarise = gmFigureSummariser(draftClasses, options);
  const byName = new Map<string, GmTenure[]>();
  for (const t of GM_TENURES) {
    byName.set(t.name, [...(byName.get(t.name) ?? []), t]);
  }
  return sortByOverSlot(
    [...byName].map(([name, tenures]) => {
      const ordered = [...tenures].sort((a, b) => a.from - b.from);
      return { name, tenures: ordered, ...summarise(ordered) };
    }),
  );
}

interface GmFigureOptions {
  latestCompletedSeason: number;
  draftingTeamOnly?: boolean;
}

/**
 * Scores every loaded pick once (over slot centred per draft year), and returns
 * a function that summarises any set of tenures from those picks.
 */
function gmFigureSummariser(
  draftClasses: DraftClass[],
  { latestCompletedSeason, draftingTeamOnly = false }: GmFigureOptions,
): (tenures: readonly GmTenure[]) => GmFigures {
  const options = { draftingTeamOnly };
  const lastMatureYear = latestCompletedSeason - MATURE_SEASONS + 1;

  type Scored = { teamId: string; year: number; score: number; over: number };
  const scored: Scored[] = [];
  for (const dc of draftClasses) {
    const yearPicks = dc.picks.filter(pickHasSeasonSnapData);
    const overs = yearPicks.map((p) => getAcquisitionOverSlot(p, options));
    const yearMean = mean(overs);
    yearPicks.forEach((p, i) =>
      scored.push({
        teamId: p.teamId,
        year: dc.year,
        score: getPlayerDraftScore(p, options),
        over: overs[i] - yearMean,
      }),
    );
  }
  const loadedYears = [...new Set(draftClasses.map((dc) => dc.year))];

  return (tenures) => {
    const covers = (teamId: string, year: number) =>
      tenures.some(
        (t) => t.teamId === teamId && year >= t.from && year <= t.to,
      );
    const picks = scored.filter(
      (s) => s.year <= lastMatureYear && covers(s.teamId, s.year),
    );
    const overs = picks.map((s) => s.over);
    const matureClasses = new Set(picks.map((s) => `${s.teamId}-${s.year}`))
      .size;
    return {
      classes: tenures.reduce(
        (n, t) =>
          n + loadedYears.filter((y) => y >= t.from && y <= t.to).length,
        0,
      ),
      matureClasses,
      picks: picks.length,
      meanScore: picks.length ? mean(picks.map((s) => s.score)) : null,
      overSlot: picks.length ? mean(overs) : null,
      overSlotSe: overs.length > 1 ? standardError(overs) : null,
      judged: matureClasses >= MIN_JUDGED_CLASSES,
    };
  };
}

/** Judged rows first, each group by over slot (rows without a figure last). */
function sortByOverSlot<T extends GmFigures & { name: string }>(
  rows: T[],
): T[] {
  return rows.sort(
    (a, b) =>
      Number(b.judged) - Number(a.judged) ||
      (b.overSlot ?? -Infinity) - (a.overSlot ?? -Infinity) ||
      a.name.localeCompare(b.name),
  );
}

function mean(xs: number[]): number {
  return xs.reduce((sum, x) => sum + x, 0) / xs.length;
}

function standardError(xs: number[]): number {
  const m = mean(xs);
  const variance =
    xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(variance / xs.length);
}
