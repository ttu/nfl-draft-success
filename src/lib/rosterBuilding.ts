/**
 * Roster building: how each team acquired the players who took its snaps,
 * what they cost against the cap, and the trades behind them.
 *
 * Pure helpers used by `scripts/generate-roster-building.ts`, plus the shape
 * of `public/data/roster-building.json` the UI reads. See
 * `docs/superpowers/specs/2026-11-24-roster-building-design.md`.
 */
import { classifyRole } from './classifyRole';
import type { CoachSeason } from './fourTimelines';
import { isSpecialTeamsSpecialistPosition } from './perGameSnapShare';
import { normalizeSnapShareForPosition } from './positionBaseline';
import { ROLE_SCORE_WEIGHTS } from './roleWeights';
import {
  seasonFinish,
  type SeasonFinish,
  type TeamSuccessData,
} from './teamSuccess';

export type Channel = 'drafted' | 'undrafted' | 'trade' | 'free_agent';
export const CHANNELS: Channel[] = [
  'drafted',
  'undrafted',
  'trade',
  'free_agent',
];
export const CHANNEL_LABEL: Record<Channel, string> = {
  drafted: 'Drafted',
  undrafted: 'Undrafted',
  trade: 'Trade',
  free_agent: 'Free agent',
};

// ---------------------------------------------------------------- JSON shape

export interface BuildingPlayerSeason {
  /** pfr id when known (links to /player/:id), else `g:<gsis>`. */
  id: string;
  name: string;
  position: string;
  channel: Channel;
  /** Share of the team's scrimmage snaps this season (0–1). */
  snapShare: number;
  /** Season role weight 0–4; null when he took no snaps. */
  roleWeight: number | null;
  /** Cap hit as a share of the cap (0–1); null when OTC has no row. */
  capPct: number | null;
  /** Cap hit, $M. */
  capM: number | null;
  /** On a rookie-scale (Drafted/UDFA) deal this season. */
  rookieDeal: boolean;
  /** With the team for only part of its season (traded or claimed). */
  partSeason?: boolean;
  /** Age on 1 September of the season, when the birth date is known. */
  age?: number;
}

export interface DeadMoneyEntry {
  season: number;
  name: string;
  /** Approximate dead money, $M. Always an estimate. */
  amountM: number;
  /** Approximate share of that season's cap. */
  capPct: number;
}

export interface BuildingSeason {
  year: number;
  /** Share of scrimmage snaps by channel; sums to ~1. */
  snapsByChannel: Record<Channel, number>;
  /** Share of the cap by channel (whole cap, incl. zero-snap players). */
  capByChannel: Record<Channel, number>;
  /** Estimated dead money charged this season, share of cap. */
  deadCapPct: number;
  /** Head coach for most of the season, with his tenure year. */
  coach: CoachSeason | null;
  players: BuildingPlayerSeason[];
}

export interface TradeAssetPlayer {
  kind: 'player';
  id: string;
  name: string;
}
export interface TradeAssetPick {
  kind: 'pick';
  season: number;
  round: number;
  overall: number | null;
  /** Player taken with the pick, once used. */
  id: string | null;
  name: string | null;
}
export type TradeAsset = (TradeAssetPlayer | TradeAssetPick) & {
  /** What the asset produced for the team that ended up with it. */
  seasons: number;
  avgRoleWeight: number | null;
  avgCapPct: number | null;
};

export interface BuildingTrade {
  id: string;
  date: string;
  season: number;
  partners: string[];
  out: TradeAsset[];
  in: TradeAsset[];
}

export interface BuildingTeam {
  teamId: string;
  seasons: BuildingSeason[];
  trades: BuildingTrade[];
  deadMoney: DeadMoneyEntry[];
}

/** Expected role weight at a cap-share bucket, from veteran deals league-wide. */
export interface ContractCurveBucket {
  /** Lower bound of the bucket, share of cap. */
  minCapPct: number;
  expectedRoleWeight: number;
  n: number;
}

/** `roster-building/index.json`: league summary; detail is per team file. */
export interface RosterBuildingIndex {
  from: number;
  to: number;
  curve: ContractCurveBucket[];
  teams: Array<{
    teamId: string;
    seasons: Array<Omit<BuildingSeason, 'players'>>;
  }>;
}

// ---------------------------------------------------------------- team names

const OTC_TEAM: Record<string, string> = {
  Cardinals: 'ARI',
  Falcons: 'ATL',
  Ravens: 'BAL',
  Bills: 'BUF',
  Panthers: 'CAR',
  Bears: 'CHI',
  Bengals: 'CIN',
  Browns: 'CLE',
  Cowboys: 'DAL',
  Broncos: 'DEN',
  Lions: 'DET',
  Packers: 'GB',
  Texans: 'HOU',
  Colts: 'IND',
  Jaguars: 'JAX',
  Chiefs: 'KC',
  Chargers: 'LAC',
  Rams: 'LAR',
  Raiders: 'LV',
  Dolphins: 'MIA',
  Vikings: 'MIN',
  Patriots: 'NE',
  Saints: 'NO',
  Giants: 'NYG',
  Jets: 'NYJ',
  Eagles: 'PHI',
  Steelers: 'PIT',
  '49ers': 'SF',
  Seahawks: 'SEA',
  Buccaneers: 'TB',
  Titans: 'TEN',
  Commanders: 'WAS',
  Redskins: 'WAS',
  Washington: 'WAS',
};

/** OverTheCap team nickname → franchise id; null for defunct/unknown. */
export function otcTeamId(name: string | null | undefined): string | null {
  return (name && OTC_TEAM[name]) ?? null;
}

// ---------------------------------------------------------------- stints

/** One regular-season snap_counts row, team already normalized. */
export interface SnapGameRow {
  season: number;
  week: number;
  pfrId: string;
  team: string;
  position: string;
  off: number;
  def: number;
  st: number;
}

/** A player's time with one team in one season. */
export interface Stint {
  pfrId: string;
  team: string;
  season: number;
  position: string;
  firstWeek: number;
  lastWeek: number;
  games: number;
  /** Team games the denominators cover. */
  teamGames: number;
  /** Covers fewer weeks than the team played (he changed teams). */
  partSeason: boolean;
  offShare: number;
  defShare: number;
  stShare: number;
  /** Offense + defense snaps, for the per-season snap split. */
  scrimmageSnaps: number;
}

/**
 * Aggregate game rows into per (player, team, season) stints.
 *
 * Team snaps per game = the most any player on that team logged in that
 * phase (a QB or lineman plays every offensive snap). A player with one team
 * that season is measured against the full team season; a player who
 * changed teams only against the weeks before he appeared for his next team
 * and after he left his previous one, so he is not charged weeks he was
 * elsewhere but is charged weeks benched or cut.
 * shortcut: no injury adjustment, unlike the draft pipeline — an injured
 * starter reads as a lesser role here.
 */
export function buildStints(rows: SnapGameRow[]): Stint[] {
  const teamWeek = new Map<string, { off: number; def: number; st: number }>();
  const twKey = (season: number, team: string, week: number) =>
    `${season}|${team}|${week}`;
  for (const r of rows) {
    const k = twKey(r.season, r.team, r.week);
    const t = teamWeek.get(k) ?? { off: 0, def: 0, st: 0 };
    t.off = Math.max(t.off, r.off);
    t.def = Math.max(t.def, r.def);
    t.st = Math.max(t.st, r.st);
    teamWeek.set(k, t);
  }
  const weeksByTeam = new Map<string, number[]>();
  for (const k of teamWeek.keys()) {
    const [season, team, week] = k.split('|');
    const key = `${season}|${team}`;
    const list = weeksByTeam.get(key) ?? [];
    list.push(Number(week));
    weeksByTeam.set(key, list);
  }

  interface Acc {
    r: SnapGameRow;
    weeks: number[];
    off: number;
    def: number;
    st: number;
  }
  const acc = new Map<string, Acc>();
  const spansPerPlayerSeason = new Map<string, Array<[number, number]>>();
  for (const r of rows) {
    const k = `${r.pfrId}|${r.team}|${r.season}`;
    const a = acc.get(k) ?? { r, weeks: [], off: 0, def: 0, st: 0 };
    a.weeks.push(r.week);
    a.off += r.off;
    a.def += r.def;
    a.st += r.st;
    acc.set(k, a);
  }
  for (const a of acc.values()) {
    const ps = `${a.r.pfrId}|${a.r.season}`;
    const spans = spansPerPlayerSeason.get(ps) ?? [];
    spans.push([Math.min(...a.weeks), Math.max(...a.weeks)]);
    spansPerPlayerSeason.set(ps, spans);
  }

  const stints: Stint[] = [];
  for (const a of acc.values()) {
    const { pfrId, team, season, position } = a.r;
    const firstWeek = Math.min(...a.weeks);
    const lastWeek = Math.max(...a.weeks);
    const others = spansPerPlayerSeason.get(`${pfrId}|${season}`) ?? [];
    const after = Math.max(
      0,
      ...others.filter(([, l]) => l < firstWeek).map(([, l]) => l),
    );
    const before = Math.min(
      Infinity,
      ...others.filter(([f]) => f > lastWeek).map(([f]) => f),
    );
    const teamWeeks = weeksByTeam.get(`${season}|${team}`) ?? [];
    const weeks = teamWeeks.filter((w) => w > after && w < before);
    let off = 0;
    let def = 0;
    let st = 0;
    for (const w of weeks) {
      const t = teamWeek.get(twKey(season, team, w))!;
      off += t.off;
      def += t.def;
      st += t.st;
    }
    stints.push({
      pfrId,
      team,
      season,
      position,
      firstWeek,
      lastWeek,
      games: new Set(a.weeks).size,
      teamGames: weeks.length,
      partSeason: weeks.length < teamWeeks.length,
      offShare: off > 0 ? a.off / off : 0,
      defShare: def > 0 ? a.def / def : 0,
      stShare: st > 0 ? a.st / st : 0,
      scrimmageSnaps: a.off + a.def,
    });
  }
  return stints;
}

/** Season role weight (0–4) for a stint, using the site's role tiers. */
export function stintRoleWeight(s: Stint): number {
  const raw = isSpecialTeamsSpecialistPosition(undefined, s.position)
    ? s.stShare
    : Math.max(s.offShare, s.defShare);
  const tier = isSpecialTeamsSpecialistPosition(undefined, s.position)
    ? raw
    : normalizeSnapShareForPosition(raw, s.position);
  const gamesShare = s.teamGames > 0 ? s.games / s.teamGames : 0;
  return ROLE_SCORE_WEIGHTS[classifyRole(tier, gamesShare, s.position)];
}

// ---------------------------------------------------------------- channels

export interface TimelineEntry {
  season: number;
  team: string;
  /** Week of first snap; 0 when only a cap row places him there. */
  firstWeek: number;
}

export interface ChannelContext {
  /** Franchise that drafted him, if drafted. */
  draftTeam: string | null;
  /** Never drafted (known from players.csv or an OTC UDFA deal). */
  undrafted: boolean;
  /** Trades that sent him to a team. */
  tradesIn: Array<{ team: string; season: number }>;
}

/**
 * Acquisition channel for each timeline entry (entries must be sorted by
 * season, then firstWeek). Channel is how he *arrived* for the current run of
 * consecutive entries with one team, so an extension never changes it:
 * first team & drafted there → drafted; first team & undrafted → undrafted;
 * a trade to this team since his last other-team entry → trade; else free
 * agent (signings, waiver claims, re-signing after leaving).
 */
export function assignChannels(
  timeline: TimelineEntry[],
  ctx: ChannelContext,
): Channel[] {
  const out: Channel[] = [];
  let current: Channel = 'free_agent';
  for (let i = 0; i < timeline.length; i++) {
    const e = timeline[i];
    const prev = timeline[i - 1];
    if (prev && prev.team === e.team) {
      out.push(current);
      continue;
    }
    const first = i === 0;
    if (first && ctx.draftTeam === e.team) current = 'drafted';
    else if (first && ctx.undrafted && ctx.draftTeam == null)
      current = 'undrafted';
    else if (
      ctx.tradesIn.some(
        (t) =>
          t.team === e.team &&
          t.season <= e.season &&
          (prev == null || t.season >= prev.season),
      )
    )
      current = 'trade';
    else current = 'free_agent';
    out.push(current);
  }
  return out;
}

// ---------------------------------------------------------------- dead money

export interface ContractSummary {
  team: string;
  type: string;
  status: string;
  yearSigned: number;
  years: number;
  /** Total guarantees, $M. */
  guarantees: number;
  /** Amount earned on the deal, $M. */
  earned: number;
}

export interface CapSeason {
  year: number;
  team: string;
  capNumber: number;
  proratedBonus: number;
}

const EARLY_END = new Set([
  'Terminated',
  'June 1 Terminated',
  'Traded',
  'Claimed',
]);

/**
 * Approximate dead money when a contract ends before its final year.
 *
 * OverTheCap cap rows stop when a player leaves, so the dead charge is not in
 * the data. Estimate: the last season's prorated bonus for each remaining
 * contract year, plus unpaid guarantees (guarantees − earned) — except on a
 * trade, where guaranteed salary moves with the player. Charged in full to
 * the season after his last one with the team (June-1 splits ignored).
 */
export function estimateDeadMoney(
  c: ContractSummary,
  history: CapSeason[],
): { team: string; season: number; amount: number } | null {
  if (!EARLY_END.has(c.status) || c.type === 'Practice') return null;
  const end = c.yearSigned + c.years - 1;
  const rows = history.filter(
    (h) =>
      h.team === c.team &&
      h.year >= c.yearSigned &&
      h.year <= end &&
      h.capNumber > 0,
  );
  if (rows.length === 0) return null;
  const last = rows.reduce((a, b) => (b.year > a.year ? b : a));
  const remaining = end - last.year;
  if (remaining <= 0) return null;
  const unpaid =
    c.status === 'Traded' ? 0 : Math.max(0, c.guarantees - c.earned);
  const amount = last.proratedBonus * remaining + unpaid;
  if (amount <= 0) return null;
  return { team: c.team, season: last.year + 1, amount };
}

// ---------------------------------------------------------------- contract value

/** Bucket floors (share of cap) for the contract-value curve. */
export const CAP_BUCKETS = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1];

/** Mean role weight per cap bucket over veteran (non-rookie) player-seasons. */
export function buildContractCurve(
  seasons: Array<
    Pick<
      BuildingPlayerSeason,
      'capPct' | 'roleWeight' | 'rookieDeal' | 'partSeason'
    >
  >,
): ContractCurveBucket[] {
  const sums = CAP_BUCKETS.map(() => ({ s: 0, n: 0 }));
  for (const p of seasons) {
    if (p.rookieDeal || p.partSeason || p.capPct == null || p.capPct <= 0)
      continue;
    const i = bucketIndex(p.capPct);
    sums[i].s += p.roleWeight ?? 0;
    sums[i].n += 1;
  }
  return CAP_BUCKETS.map((minCapPct, i) => ({
    minCapPct,
    expectedRoleWeight: sums[i].n ? sums[i].s / sums[i].n : 0,
    n: sums[i].n,
  }));
}

function bucketIndex(capPct: number): number {
  let i = 0;
  while (i + 1 < CAP_BUCKETS.length && capPct >= CAP_BUCKETS[i + 1]) i++;
  return i;
}

/** Role weight above (positive) or below what that cap share usually buys. */
export function valueOverExpected(
  p: Pick<BuildingPlayerSeason, 'capPct' | 'roleWeight'>,
  curve: ContractCurveBucket[],
): number | null {
  if (p.capPct == null || p.capPct <= 0 || curve.length === 0) return null;
  const cap = p.capPct;
  const bucket = curve.reduce((hit, b) => (cap >= b.minCapPct ? b : hit));
  return (p.roleWeight ?? 0) - bucket.expectedRoleWeight;
}

// ---------------------------------------------------------------- UI helpers

/** Mean channel split over the seasons in [from, to]; zeros when none. */
export function averageChannelShares(
  seasons: Array<Omit<BuildingSeason, 'players'>>,
  from: number,
  to: number,
  key: 'snapsByChannel' | 'capByChannel',
): Record<Channel, number> {
  const inRange = seasons.filter((s) => s.year >= from && s.year <= to);
  const out = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<
    Channel,
    number
  >;
  for (const s of inRange) for (const c of CHANNELS) out[c] += s[key][c];
  if (inRange.length > 0) for (const c of CHANNELS) out[c] /= inRange.length;
  return out;
}

export interface JudgedContract extends BuildingPlayerSeason {
  year: number;
  value: number;
}

/**
 * Veteran player-seasons in range, judged against the contract curve, best
 * first. Rookie deals are left out: they would top the list by construction.
 */
export function judgeContracts(
  team: BuildingTeam,
  curve: ContractCurveBucket[],
  from: number,
  to: number,
): JudgedContract[] {
  const out: JudgedContract[] = [];
  for (const s of team.seasons) {
    if (s.year < from || s.year > to) continue;
    for (const p of s.players) {
      // Part seasons pair a pro-rated cap hit with a part-season role.
      if (p.rookieDeal || p.partSeason) continue;
      const value = valueOverExpected(p, curve);
      if (value == null) continue;
      out.push({ ...p, year: s.year, value });
    }
  }
  return out.sort(
    (a, b) => b.value - a.value || (b.capPct ?? 0) - (a.capPct ?? 0),
  );
}

/** Regular-season win rate per year (ties count half). */
export function winPctBySeason(
  data: TeamSuccessData | null,
  teamId: string,
): Map<number, number> {
  const out = new Map<number, number>();
  const team = data?.teams.find((t) => t.teamId === teamId);
  for (const s of team?.seasons ?? []) {
    const games = s.wins + s.losses + s.ties;
    if (games > 0) out.set(s.year, (s.wins + s.ties / 2) / games);
  }
  return out;
}

/** How each season ended, by year. */
export function finishBySeason(
  data: TeamSuccessData | null,
  teamId: string,
): Map<number, SeasonFinish> {
  const team = data?.teams.find((t) => t.teamId === teamId);
  return new Map(team?.seasons.map((s) => [s.year, seasonFinish(s)]));
}

/** Short label and full name for each season finish. */
export const FINISH_LABEL: Record<
  SeasonFinish,
  { short: string; long: string }
> = {
  missed: { short: '–', long: 'missed the playoffs' },
  WC: { short: 'WC', long: 'out in the Wild Card round' },
  DIV: { short: 'DIV', long: 'out in the Divisional round' },
  CON: { short: 'CONF', long: 'lost the conference final' },
  SB: { short: 'SB', long: 'lost the Super Bowl' },
  champion: { short: 'WON', long: 'won the Super Bowl' },
};
