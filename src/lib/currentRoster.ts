import type { Acquisition, DraftClass, FreeAgentClass, Role } from '../types';
import { DRAFT_YEAR_BOUNDS } from './draftYearBounds';
import { getPlayerDraftScore, getPlayerRole } from './getPlayerRole';
import { isUnplayedSeason, playedSeasons } from './seasonPlayed';
import { LATEST_SEASON } from './rookieWindow';
import {
  getPositionGroup,
  POSITION_GROUP_LABELS,
  POSITION_GROUP_ORDER,
  type PositionGroupId,
} from './positionGroup';

/** One tracked player on a team's current roster, drafted or not. */
export interface RosterEntry {
  pick: Acquisition;
  draftYear: number;
  /** Career mean season score (0–100), or undefined when nothing has been played. */
  score: number | undefined;
  /** Career role badge, or undefined when nothing has been played. */
  role: Role | undefined;
  seasonsPlayed: number;
  /** True when he arrived from elsewhere — drafted or signed by another team. */
  acquired: boolean;
}

export interface RosterGroup {
  id: PositionGroupId;
  label: string;
  entries: RosterEntry[];
  meanScore: number | undefined;
}

/**
 * The season `update-data.ts` writes the roster snapshot row for — one past
 * the newest *played* season, not the newest *draft class*.
 *
 * Mirrors the `maxSeason + 1` stamp in `buildRosterSnapshotSeason`
 * (`scripts/update-data.ts`), which that script applies whichever roster
 * release it read — next season's in the offseason, this season's live one
 * during it. The year is the slot reserved for "after everything played",
 * never a claim that the season it names has begun. The two
 * happen to coincide with `DRAFT_YEAR_BOUNDS.max` (the newest draft class)
 * today, but they are different facts and will drift apart the moment a new
 * season's snap counts publish, months before the following April's draft.
 * Anchoring here on `DRAFT_YEAR_BOUNDS.max` instead would, from that moment,
 * read a real *played* row as if it were the forward-looking snapshot — see
 * the regression test in `currentRoster.test.ts` for what that breaks.
 */
export const ROSTER_SEASON = LATEST_SEASON + 1;

/**
 * Team the pick is on today, or `undefined` when he is on no roster at all.
 *
 * Reads the row for {@link ROSTER_SEASON} and nothing else, and only when it
 * is still an unplayed snapshot row (`teamGames === 0` — see
 * `Season.teamGames`), which is what separates the snapshot from a season
 * that has since been played. `update-data.ts` writes that row for every player who
 * is on a roster, so its absence is the statement that he is not — a player
 * whose newest row is last season played football but has since gone
 * unsigned, and taking "latest row" instead would keep him on his old team
 * forever.
 *
 * The one exception is the freshest draft class, whose picks have no rows at
 * all until they play: those are assumed to be with the team that drafted
 * them. That check is genuinely about the newest *draft class*, so it keeps
 * comparing against `DRAFT_YEAR_BOUNDS.max`.
 */
export function getCurrentTeamForPick(pick: Acquisition): string | undefined {
  const current = pick.seasons.find(
    (s) => s.year === ROSTER_SEASON && isUnplayedSeason(s),
  );
  if (current) {
    return current.retained ? pick.teamId : current.currentTeam;
  }
  if (pick.seasons.length === 0 && pick.draftYear === DRAFT_YEAR_BOUNDS.max) {
    return pick.teamId;
  }
  return undefined;
}

/**
 * Whether the data includes the {@link ROSTER_SEASON} snapshot row at all,
 * for anyone.
 *
 * `update-data.ts` writes that row from the newest nflverse roster release it
 * can find, falling back to the in-progress season's when next season's has
 * not published. Only a refresh that finds neither — nflverse down, or a
 * season so new that no roster file exists — produces data with no
 * `ROSTER_SEASON` row for any pick. That is a different situation from a team
 * with no tracked draftees, and callers should say so rather than claiming an
 * empty roster.
 */
export function hasRosterSnapshot(draftClasses: DraftClass[]): boolean {
  return draftClasses.some((dc) =>
    dc.picks.some((pick) => pick.seasons.some((s) => s.year === ROSTER_SEASON)),
  );
}

/**
 * Every tracked player currently on `teamId` — drafted by anyone, or undrafted.
 *
 * A roster is a roster: who is here now, however they arrived. Both populations
 * are tested the same way, against the team they are on today rather than the
 * one that acquired them, so a trade or a signing moves the credit with the
 * player.
 *
 * Scores in career mode — the mean of the seasons he actually played, for any
 * team. The question this page asks is how good the player has been, not what
 * his drafting team got out of him, so the rookie-window denominator that
 * `draftingTeamOnly` applies would be the wrong measure here. That also means
 * an undrafted player is scored on the same basis as a pick, which is what lets
 * them share one list and one average.
 */
export function getCurrentRoster(
  draftClasses: DraftClass[],
  freeAgentClasses: FreeAgentClass[],
  teamId: string,
): RosterEntry[] {
  const entries: RosterEntry[] = [];

  const add = (pick: Acquisition, classYear: number) => {
    if (getCurrentTeamForPick(pick) !== teamId) return;
    const seasonsPlayed = playedSeasons(pick).length;
    entries.push({
      pick,
      draftYear: classYear,
      score: seasonsPlayed > 0 ? getPlayerDraftScore(pick) : undefined,
      role: seasonsPlayed > 0 ? getPlayerRole(pick) : undefined,
      seasonsPlayed,
      acquired: pick.teamId !== teamId,
    });
  };

  for (const dc of draftClasses)
    for (const pick of dc.picks) add(pick, dc.year);
  for (const fc of freeAgentClasses)
    for (const player of fc.freeAgents) add(player, fc.year);

  return entries;
}

/** Mean score of the entries that have one; undefined when none have. */
export function rosterMeanScore(
  entries: Pick<RosterEntry, 'score'>[],
): number | undefined {
  const scored = entries.filter(
    (e): e is { score: number } => e.score !== undefined,
  );
  if (scored.length === 0) return undefined;
  return scored.reduce((sum, e) => sum + e.score, 0) / scored.length;
}

/**
 * Lineup slots the roster score counts: roughly 22 starters plus key backups.
 * The tracked roster is ~70 deep (practice squad and reserve included), so a
 * plain mean is dominated by depth players; per-position caps also stop one
 * deep group (eight good DL) from standing in for a missing quarterback.
 * Special teams and unrecognised positions get no slot.
 */
export const ROSTER_CORE_SLOTS: Partial<Record<PositionGroupId, number>> = {
  QB: 1,
  RB: 2,
  WR: 3,
  TE: 2,
  OL: 6,
  DL: 4,
  LB: 3,
  DB: 5,
};

export const ROSTER_CORE_SIZE = Object.values(ROSTER_CORE_SLOTS).reduce(
  (sum, n) => sum + n,
  0,
);

/**
 * Mean score of the best scored player in each {@link ROSTER_CORE_SLOTS} slot;
 * undefined when none have played. An empty slot is skipped rather than scored
 * 0: veterans who entered before the tracked window are invisible here, so an
 * unfilled QB slot more often means an untracked starter than no starter.
 */
export function rosterCoreScore(
  entries: Pick<RosterEntry, 'score' | 'pick'>[],
): number | undefined {
  const used = new Map<PositionGroupId, number>();
  const lineup = entries
    .filter((e) => e.score !== undefined)
    .sort((a, b) => b.score! - a.score!)
    .filter((e) => {
      const group = getPositionGroup(e.pick.position);
      const taken = used.get(group) ?? 0;
      if (taken >= (ROSTER_CORE_SLOTS[group] ?? 0)) return false;
      used.set(group, taken + 1);
      return true;
    });
  return rosterMeanScore(lineup);
}

/**
 * Roster split into position groups in depth-chart order, best score first
 * within each. Players awaiting their first season sort last — they have no
 * score to rank, and a zero would read as a bad one.
 */
export function groupRosterByPosition(entries: RosterEntry[]): RosterGroup[] {
  const byGroup = new Map<PositionGroupId, RosterEntry[]>();
  for (const entry of entries) {
    const id = getPositionGroup(entry.pick.position);
    const list = byGroup.get(id) ?? [];
    list.push(entry);
    byGroup.set(id, list);
  }

  const groups: RosterGroup[] = [];
  for (const id of POSITION_GROUP_ORDER) {
    const list = byGroup.get(id);
    if (!list || list.length === 0) continue;
    // -1 sentinel for "no score yet" relies on scores never being negative
    // (season scores are clamped to 0–100), so it always sorts last.
    list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    groups.push({
      id,
      label: POSITION_GROUP_LABELS[id],
      entries: list,
      meanScore: rosterMeanScore(list),
    });
  }
  return groups;
}
