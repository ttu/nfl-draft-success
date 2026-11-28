export type Role =
  | 'core_starter'
  | 'starter_when_healthy'
  | 'significant_contributor'
  | 'contributor'
  | 'depth'
  | 'non_contributor';

export interface Season {
  year: number;
  gamesPlayed: number;
  /**
   * Team games the season offered. **Zero means the season has not been
   * played** — the row exists only to carry `retained`/`currentTeam` for an
   * upcoming season, sourced from the offseason roster release.
   *
   * Such a row says where a player stands, not how he did: `gamesPlayed` and
   * `snapShare` are zero because nothing has happened, not because he was bad.
   * Anything measuring football must therefore skip it — see
   * `src/lib/seasonPlayed.ts`, which is the only place this rule is spelled out.
   */
  teamGames: number;
  /** Average per-game role share in games with snaps (UI “Snap” column) */
  snapShare: number;
  /**
   * Season load: player snaps ÷ primary team’s full-season snap capacity (K/P/LS
   * include ST in both parts), with injury-report adjustment when available.
   * Traded seasons use games-played ratio in data script. Stored capped at
   * snapShare when computed load would exceed weekly average. Role tiering only;
   * omit in older data.
   */
  cumulativeSnapShare?: number;
  retained: boolean;
  /** Weeks on official injury report (from nflverse injuries data) */
  injuryReportWeeks?: number;
  /**
   * Team games missed after the player's last snap of the season — an injury
   * that ended his year. Present only when non-zero. A player on IR leaves the
   * weekly injury report, so `injuryReportWeeks` misses these seasons entirely;
   * see `src/lib/seasonEndingAbsence.ts`.
   */
  seasonEndingAbsenceGames?: number;
  /**
   * Weeks the player spent on a reserve list — the direct IR measurement, from
   * nflverse weekly rosters. Present only when non-zero, and only from 2016 on.
   *
   * This and `seasonEndingAbsenceGames` are two answers to the same question
   * and are never both present on a season: from 2016 the roster feed is
   * reliable and this field is written, before 2016 it is not and the snap-shape
   * heuristic is. Which one a season carries tells you which era it came from.
   * See `src/lib/reserveWeeks.ts` and `scripts/update-data.ts`.
   *
   * Warning for consumers: this records what the roster feed said, not that the
   * score was adjusted for it. The load forgiveness only applies on seasons
   * scored against a full-season denominator, so a traded or multi-franchise
   * season can carry reserve weeks with no change to its load at all.
   */
  reserveWeeks?: number;
  /**
   * Games the load denominator actually forgave for injury — the authoritative
   * figure, present only when non-zero.
   *
   * `| missedWeeks ∩ (injuryReportWeeks' weeks ∪ reserveWeeks' weeks) |`, from
   * `src/lib/absenceWeeks.ts`. Consumers must read this field rather than
   * recompute anything from `injuryReportWeeks` / `reserveWeeks`: those are
   * counts of documented weeks, not of games lost, and any re-derivation from
   * them will disagree with the score being displayed. Ronnie Stanley 2021
   * carried 6 injury-report weeks and 11 reserve weeks and had 16 games
   * forgiven: the max is 11, and the sum only lands on 17 by counting weeks he
   * was documented but not absent.
   *
   * Absent on seasons not scored against a full-season denominator (traded
   * seasons), where nothing is forgiven however much injury is documented.
   */
  excusedGames?: number;
  /**
   * The franchise's final regular-season game, when a clinched playoff team
   * rested through it. Present only for such seasons.
   *
   * Stored raw so the engine can back it out — every other field on this Season
   * still counts the game. `src/lib/loadData.ts` applies
   * {@link ../lib/restGame.withoutRestGame} on ingest, so app code sees seasons
   * with the game already removed and reads this only to explain the shortened
   * schedule.
   */
  restGame?: RestGameSlice;
  /**
   * Full-season team snap capacity behind `cumulativeSnapShare`, i.e. the
   * denominator that produced it (injury adjustment already applied). Present
   * alongside `restGame`, without which that ratio could not be reopened.
   */
  loadDenominator?: number;
  /** Team abbreviation the player played for (set when retained === false) */
  currentTeam?: string;
}

/**
 * One player's slice of a rest game: what that game contributed to each of his
 * season totals, so it can be subtracted from every one of them.
 */
export interface RestGameSlice {
  /** 1 when the player logged a snap in it, else 0 */
  playerGames: number;
  /** His per-game role share in it, part of the `snapShare` average */
  playerShareSum: number;
  /** His snaps in it, part of the load numerator */
  playerSnaps: number;
  /**
   * The portion of `loadDenominator` this game contributed. That is the team's
   * capacity for a full-season denominator, but 0 for a traded player's
   * games-played denominator when he did not play it — matching whichever
   * denominator the season actually used.
   */
  teamSnaps: number;
}

export interface DraftPick {
  playerId: string;
  playerName: string;
  position: string;
  round: number;
  overallPick: number;
  teamId: string;
  /**
   * Year the pick was made. Not present in `draft-{year}.json` — stamped from
   * the enclosing class by `stampDraftYear` at parse time, so scoring can size
   * a pick's rookie-contract window without reaching for the class.
   */
  draftYear: number;
  espnId?: string;
  /** NFL headshot URL from nflverse players */
  headshotUrl?: string;
  seasons: Season[];
}

/**
 * A player who debuted undrafted, grouped into the class of the season he
 * first took a snap — not the season he was signed, and not necessarily his
 * `rookie_season`.
 *
 * Deliberately `DraftPick` minus `round` and `overallPick` — the absence of
 * `round` is what {@link isDraftPick} discriminates on, so no `kind` tag is
 * stored and no data migration is needed. `seasons` is the identical shape, so
 * every season-level library (load, role tiering, injury forgiveness, reserve
 * weeks, rest games) applies unchanged.
 */
export interface FreeAgent {
  playerId: string;
  playerName: string;
  position: string;
  teamId: string;
  /**
   * The class year he belongs to: the season he **debuted**, meaning the first
   * season he took a snap. Deliberately *not* his `rookie_season`, which the
   * cohort rule uses only to decide eligibility: the two differ for a player
   * who spent his first year on a practice squad, and `rookie_season` would
   * open his scored window on seasons his team never had him on the field.
   * Named to match `DraftPick.draftYear` because the scoring engine measures
   * elapsed seasons from this field for picks and free agents alike. Stamped
   * from the enclosing class by `stampFreeAgentYear`, not stored in
   * `fa-{year}.json`.
   */
  draftYear: number;
  espnId?: string;
  headshotUrl?: string;
  seasons: Season[];
}

/** One year's undrafted cohort, as stored in `public/data/fa-{year}.json`. */
export interface FreeAgentClass {
  year: number;
  /**
   * Season the generating pipeline wrote season rows out to, when the file
   * came from one. Out-of-league rows through this year are elided on the wire
   * and rebuilt at parse time — see `src/lib/trailingSeasons.ts`.
   */
  seasonsThrough?: number;
  freeAgents: FreeAgent[];
}

/**
 * Any player a team added: drafted or undrafted. The scoring engine operates on
 * this, so the two populations share one implementation of load, role tiering
 * and score, and differ only where they genuinely differ — the contract window
 * and the expectation they are measured against.
 */
export type Acquisition = DraftPick | FreeAgent;

export interface Team {
  id: string;
  name: string;
  abbreviation: string;
}

export interface DraftClass {
  year: number;
  /**
   * Season the generating pipeline wrote season rows out to, when the file
   * came from one. Out-of-league rows through this year are elided on the wire
   * and rebuilt at parse time — see `src/lib/trailingSeasons.ts`.
   */
  seasonsThrough?: number;
  picks: DraftPick[];
}

/** Written by `npm run update-data` as `public/data/data-meta.json` */
export interface DataMeta {
  /** UTC calendar date `YYYY-MM-DD` when draft JSON was last regenerated */
  lastUpdated: string;
}

export interface DefaultRankingsData {
  from: number;
  to: number;
  rankings: Array<{
    teamId: string;
    teamName: string;
    score: number;
    rank: number;
    /** Mean pick score above draft-slot expectation ("over slot"). */
    overSlot: number;
    totalPicks: number;
    coreStarterRate: number;
    retentionRate: number;
  }>;
}

/** Pre-computed draft scores for the fixed lagged draft window (2018–2021). */
export interface LaggedDraftRankingsData {
  from: number;
  to: number;
  rankings: Array<{
    teamId: string;
    teamName: string;
    score: number;
    /** Over slot: draft value above what each pick's slot predicted. */
    overSlot: number;
  }>;
}

export interface PositionBaselinesData {
  /** UTC calendar date `YYYY-MM-DD` when baselines were derived. */
  generatedAt: string;
  /** Human-readable description of the derivation method. */
  method: string;
  /** Full-time-starter snap share per draft position label (0–1]. */
  baselines: Record<string, number>;
}

/** Written by `scripts/derive-fa-baseline.ts` as `src/data/fa-baseline.json`. */
export interface FreeAgentBaselineData {
  /** UTC calendar date `YYYY-MM-DD` when the baseline was derived. */
  generatedAt: string;
  /** Human-readable description of the derivation method. */
  method: string;
  /** Earliest mature class year contributing to the fit. */
  matureFrom: number;
  /** Latest mature class year contributing to the fit. */
  matureTo: number;
  /** Number of scored undrafted free agents the baseline was computed from. */
  playerCount: number;
  /** Mean score of the mature undrafted cohort, on the 0–100 scale. */
  expected: number;
}

/**
 * The empirical draft-slot expectation curve, smoothed over `ln(pick)` from
 * mature draft classes (see `scripts/derive-draft-slot-baseline.ts`).
 * Drives the "over slot" residual — a pick's score above what its draft position
 * predicts.
 */
export interface DraftSlotBaselineData {
  /** UTC calendar date `YYYY-MM-DD` when the fit was derived. */
  generatedAt: string;
  /** Human-readable description of the derivation method. */
  method: string;
  /** Earliest mature draft year contributing to the fit. */
  matureFrom: number;
  /** Latest mature draft year contributing to the fit. */
  matureTo: number;
  /** Number of scored picks the fit was computed from. */
  pointCount: number;
  /**
   * The expectation curve as knots in ascending pick order, with non-increasing
   * expected scores. Evaluated by log-space interpolation between knots.
   */
  knots: { overallPick: number; expected: number }[];
}

/**
 * How many games each franchise played in each season, regular plus
 * postseason. Generated by `scripts/update-data.ts`.
 *
 * Exists so the pipeline can stop writing a season row for every year a player
 * spends out of the league: those rows are pure function of his franchise and
 * the year, and are rebuilt at parse time from this table. See
 * `src/lib/trailingSeasons.ts`.
 */
export interface TeamGamesData {
  /** UTC calendar date `YYYY-MM-DD` when the table was written. */
  generatedAt: string;
  /**
   * Keyed by season. `max` is the deepest run any franchise made that year —
   * the fallback for a player no franchise entry covers, matching
   * `resolveTeamGamesDenominator`'s own last resort.
   */
  gamesBySeason: Record<
    string,
    { max: number; byTeam: Record<string, number> }
  >;
}

/**
 * Hand-maintained list of picks held off the "biggest busts" highlight because
 * their career ended for a reason outside football. See
 * `src/lib/bustExclusions.ts` for the scope rules.
 */
export interface BustExclusionsData {
  /** Why this file exists and what belongs in it. */
  note: string;
  exclusions: Array<{
    playerId: string;
    playerName: string;
    /** One of `BUST_EXCLUSION_REASONS`. */
    reason: string;
    /** One-line justification, so entries can be audited in place. */
    detail: string;
  }>;
}

export const ActiveView = {
  TeamDetail: 'teamDetail',
  TeamRankings: 'teamRankings',
  DraftYears: 'draftYears',
  Position: 'position',
  Highlights: 'highlights',
  Roster: 'roster',
  RosterRankings: 'rosterRankings',
  Gms: 'gms',
  GmDetail: 'gmDetail',
  Building: 'building',
  BuildingTeam: 'buildingTeam',
} as const;

export type ActiveView = (typeof ActiveView)[keyof typeof ActiveView];
