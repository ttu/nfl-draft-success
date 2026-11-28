#!/usr/bin/env npx tsx
/**
 * Build public/data/roster-building/: for every team-season, who took the
 * snaps, how each player was acquired (drafted / undrafted / trade / free
 * agent), what he cost against the cap, estimated dead money, and the trades.
 *
 * Sources (nflverse): snap_counts, players.csv, draft_picks.csv, nfldata
 * trades.csv, and OverTheCap contracts (historical_contracts.parquet — the
 * CSV copy is stale since 2022).
 *
 * Run: npx tsx scripts/generate-roster-building.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { parquetReadObjects } from 'hyparquet';
import { normalizeNflverseTeam } from '../src/lib/nflverseFranchise';
import {
  CHANNELS,
  assignChannels,
  buildContractCurve,
  buildStints,
  estimateDeadMoney,
  otcTeamId,
  stintRoleWeight,
  type BuildingPlayerSeason,
  type BuildingSeason,
  type BuildingTeam,
  type BuildingTrade,
  type CapSeason,
  type Channel,
  type ContractSummary,
  type DeadMoneyEntry,
  type RosterBuildingIndex,
  type SnapGameRow,
  type TradeAsset,
} from '../src/lib/rosterBuilding';
import { TEAMS } from '../src/data/teams';
import {
  ageInSeason,
  coachTenures,
  type CoachSeason,
} from '../src/lib/fourTimelines';
import { LATEST_COMPLETED_SEASON } from '../src/lib/seasonInProgress';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';
const TRADES_URL =
  'https://raw.githubusercontent.com/nflverse/nfldata/master/data/trades.csv';
const CONTRACTS_URL = `${BASE}/contracts/historical_contracts.parquet`;
const GAMES_URL =
  'https://github.com/nflverse/nfldata/raw/master/data/games.csv';
/** Output starts here; 2012 snaps are read only to place earlier tenures. */
const FROM = 2013;
const FIRST_SNAP_SEASON = 2012;

type Row = Record<string, string>;

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res;
}

async function fetchCsv(url: string): Promise<Row[]> {
  const text = await (await fetchOk(url)).text();
  return parse(text, { columns: true, skip_empty_lines: true }) as Row[];
}

const num = (s: string | undefined) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};
const int = (s: string | undefined) => {
  const n = parseInt(s ?? '', 10);
  return Number.isFinite(n) ? n : null;
};

async function loadSnaps(): Promise<{ rows: SnapGameRow[]; to: number }> {
  const rows: SnapGameRow[] = [];
  let to = FIRST_SNAP_SEASON;
  // Full seasons only: a season in progress would skew shares and win rates.
  for (
    let season = FIRST_SNAP_SEASON;
    season <= LATEST_COMPLETED_SEASON;
    season++
  ) {
    const res = await fetch(`${BASE}/snap_counts/snap_counts_${season}.csv`);
    if (res.status === 404) break;
    if (!res.ok) throw new Error(`HTTP ${res.status}: snap_counts_${season}`);
    const csv = parse(await res.text(), {
      columns: true,
      skip_empty_lines: true,
    }) as Row[];
    let n = 0;
    for (const r of csv) {
      if (r.game_type !== 'REG' || !r.pfr_player_id) continue;
      n++;
      rows.push({
        season,
        week: num(r.week),
        pfrId: r.pfr_player_id,
        team: normalizeNflverseTeam(r.team),
        position: r.position,
        off: num(r.offense_snaps),
        def: num(r.defense_snaps),
        st: num(r.st_snaps),
      });
    }
    if (n > 0) to = season;
    console.log(`  snaps ${season}: ${n} rows`);
  }
  return { rows, to };
}

interface OtcSeason {
  year: string;
  team: string | null;
  cap_number: number | null;
  cap_percent: number | null;
  prorated_bonus: number | null;
}
interface OtcContract {
  team: string | null;
  contract_type: string | null;
  status: string | null;
  year_signed: number | null;
  yrs: number | null;
  guarantees: number | null;
  amount_earned: number | null;
}
interface OtcRow {
  player: string;
  position: string;
  gsis_id: string | null;
  season_history: OtcSeason[] | null;
  contract_history: OtcContract[] | null;
}

async function loadContracts(): Promise<OtcRow[]> {
  const buf = await (await fetchOk(CONTRACTS_URL)).arrayBuffer();
  const rows = (await parquetReadObjects({
    file: buf,
    columns: [
      'player',
      'position',
      'gsis_id',
      'season_history',
      'contract_history',
    ],
  })) as OtcRow[];
  // One row per contract, each repeating the player's full history: keep one.
  const byGsis = new Map<string, OtcRow>();
  for (const r of rows) {
    if (!r.gsis_id) continue;
    const prev = byGsis.get(r.gsis_id);
    if (
      !prev ||
      (r.season_history?.length ?? 0) > (prev.season_history?.length ?? 0)
    )
      byGsis.set(r.gsis_id, r);
  }
  return [...byGsis.values()];
}

interface Entry {
  season: number;
  team: string;
  firstWeek: number;
  roleWeight: number | null;
  scrimmageSnaps: number;
  capPct: number | null;
  capM: number | null;
  rookieDeal: boolean;
  partSeason: boolean;
  channel?: Channel;
}

interface Person {
  id: string;
  name: string;
  position: string;
  draftTeam: string | null;
  undrafted: boolean;
  birthDate: string;
  entries: Map<string, Entry>;
}

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** Everyone seen in any source, keyed by pfr id (or `g:<gsis>`). */
class People {
  readonly byId = new Map<string, Person>();
  readonly pfrByGsis = new Map<string, string>();

  get(id: string): Person {
    let p = this.byId.get(id);
    if (!p) {
      p = {
        id,
        name: id,
        position: '',
        draftTeam: null,
        undrafted: false,
        birthDate: '',
        entries: new Map(),
      };
      this.byId.set(id, p);
    }
    return p;
  }

  entry(p: Person, season: number, team: string): Entry {
    const key = `${season}|${team}`;
    let e = p.entries.get(key);
    if (!e) {
      e = {
        season,
        team,
        firstWeek: 0,
        roleWeight: null,
        scrimmageSnaps: 0,
        capPct: null,
        capM: null,
        rookieDeal: false,
        partSeason: false,
      };
      p.entries.set(key, e);
    }
    return e;
  }
}

function addPlayers(people: People, players: Row[], picks: Row[]): void {
  for (const r of players) {
    if (!r.pfr_id) continue;
    const p = people.get(r.pfr_id);
    p.name = r.display_name || r.full_name || p.name;
    p.position = r.position;
    p.undrafted = r.draft_year === '' || r.draft_year === 'NA';
    p.birthDate = r.birth_date ?? '';
    if (r.gsis_id) people.pfrByGsis.set(r.gsis_id, r.pfr_id);
  }
  for (const r of picks) {
    if (!r.pfr_player_id) continue;
    const p = people.get(r.pfr_player_id);
    p.draftTeam = normalizeNflverseTeam(r.team);
    p.undrafted = false;
    if (p.name === p.id) p.name = r.pfr_player_name;
    if (r.gsis_id && !people.pfrByGsis.has(r.gsis_id))
      people.pfrByGsis.set(r.gsis_id, r.pfr_player_id);
  }
}

function addSnaps(people: People, rows: SnapGameRow[]): void {
  for (const s of buildStints(rows)) {
    const p = people.get(s.pfrId);
    if (!p.position) p.position = s.position;
    const e = people.entry(p, s.season, s.team);
    e.firstWeek = s.firstWeek;
    e.roleWeight = stintRoleWeight(s);
    e.partSeason = s.partSeason;
    e.scrimmageSnaps = s.scrimmageSnaps;
  }
}

/** League cap per year, recovered from rows carrying both $ and % of cap. */
function leagueCaps(contracts: OtcRow[]): Map<number, number> {
  const ratios = new Map<number, number[]>();
  for (const c of contracts)
    for (const h of c.season_history ?? []) {
      const y = int(h.year);
      // Tiny hits round their percentage too coarsely to divide by.
      if (y == null || !h.cap_percent || (h.cap_number ?? 0) < 2) continue;
      const list = ratios.get(y) ?? [];
      list.push(h.cap_number! / h.cap_percent);
      ratios.set(y, list);
    }
  const caps = new Map<number, number>();
  for (const [y, list] of ratios) {
    list.sort((a, b) => a - b);
    caps.set(y, list[Math.floor(list.length / 2)]);
  }
  return caps;
}

/** The contract covering `year` with `team`, latest signed first. */
function dealFor(
  history: OtcContract[],
  team: string,
  year: number,
): OtcContract | undefined {
  return history
    .filter(
      (k) =>
        otcTeamId(k.team) === team &&
        k.year_signed != null &&
        k.year_signed <= year &&
        year <= k.year_signed + (k.yrs ?? 1) - 1,
    )
    .sort((a, b) => b.year_signed! - a.year_signed!)[0];
}

function capSeasons(c: OtcRow): Array<CapSeason & { pct: number | null }> {
  const out: Array<CapSeason & { pct: number | null }> = [];
  for (const h of c.season_history ?? []) {
    const year = int(h.year);
    const team = otcTeamId(h.team);
    if (year == null || team == null || !h.cap_number) continue;
    out.push({
      year,
      team,
      capNumber: h.cap_number,
      proratedBonus: h.prorated_bonus ?? 0,
      pct: h.cap_percent,
    });
  }
  return out;
}

function draftInfoFromOtc(p: Person, history: OtcContract[]): void {
  if (p.draftTeam != null) return;
  const drafted = history.find((h) => h.contract_type === 'Drafted');
  if (drafted) p.draftTeam = otcTeamId(drafted.team);
  else if (history.some((h) => h.contract_type === 'UDFA')) p.undrafted = true;
}

function addCapRows(
  people: People,
  p: Person,
  c: OtcRow,
  rows: Array<CapSeason & { pct: number | null }>,
  caps: Map<number, number>,
  to: number,
): void {
  for (const h of rows) {
    if (h.year > to) continue;
    const e = people.entry(p, h.year, h.team);
    const cap = caps.get(h.year);
    const deal = dealFor(c.contract_history ?? [], h.team, h.year);
    e.capM = h.capNumber;
    e.capPct = h.pct ?? (cap ? h.capNumber / cap : null);
    e.rookieDeal =
      deal?.contract_type === 'Drafted' || deal?.contract_type === 'UDFA';
  }
}

function deadMoneyFor(
  p: Person,
  c: OtcRow,
  rows: CapSeason[],
  caps: Map<number, number>,
  to: number,
): Array<DeadMoneyEntry & { team: string }> {
  const out: Array<DeadMoneyEntry & { team: string }> = [];
  for (const k of c.contract_history ?? []) {
    const team = otcTeamId(k.team);
    if (!team || k.year_signed == null || k.yrs == null) continue;
    const summary: ContractSummary = {
      team,
      type: k.contract_type ?? '',
      status: k.status ?? '',
      yearSigned: k.year_signed,
      years: k.yrs,
      guarantees: k.guarantees ?? 0,
      earned: k.amount_earned ?? 0,
    };
    const dead = estimateDeadMoney(summary, rows);
    const cap = dead ? caps.get(dead.season) : undefined;
    if (!dead || !cap || dead.season < FROM || dead.season > to) continue;
    out.push({
      team,
      season: dead.season,
      name: p.name,
      amountM: round(dead.amount, 2),
      capPct: round(dead.amount / cap),
    });
  }
  return out;
}

/** Cap rows onto timelines; returns estimated dead money by team. */
function addContracts(
  people: People,
  contracts: OtcRow[],
  to: number,
): Map<string, DeadMoneyEntry[]> {
  const caps = leagueCaps(contracts);
  const deadByTeam = new Map<string, DeadMoneyEntry[]>();
  for (const c of contracts) {
    const id = people.pfrByGsis.get(c.gsis_id!) ?? `g:${c.gsis_id}`;
    const p = people.get(id);
    if (p.name === id) p.name = c.player;
    if (!p.position) p.position = c.position;
    draftInfoFromOtc(p, c.contract_history ?? []);
    const rows = capSeasons(c);
    addCapRows(people, p, c, rows, caps, to);
    for (const { team, ...d } of deadMoneyFor(p, c, rows, caps, to)) {
      const list = deadByTeam.get(team) ?? [];
      list.push(d);
      deadByTeam.set(team, list);
    }
  }
  return deadByTeam;
}

const sortedEntries = (p: Person) =>
  [...p.entries.values()].sort(
    (a, b) => a.season - b.season || a.firstWeek - b.firstWeek,
  );

function addChannels(people: People, trades: Row[]): void {
  const tradesIn = new Map<string, Array<{ team: string; season: number }>>();
  for (const t of trades) {
    if (!t.pfr_id || t.pick_season) continue;
    const list = tradesIn.get(t.pfr_id) ?? [];
    list.push({
      team: normalizeNflverseTeam(t.received),
      season: num(t.season),
    });
    tradesIn.set(t.pfr_id, list);
  }
  for (const p of people.byId.values()) {
    const timeline = sortedEntries(p);
    const channels = assignChannels(timeline, {
      draftTeam: p.draftTeam,
      undrafted: p.undrafted,
      tradesIn: tradesIn.get(p.id) ?? [],
    });
    timeline.forEach((e, i) => (e.channel = channels[i]));
  }
}

function ageField(birthDate: string, season: number): { age?: number } {
  const age = ageInSeason(birthDate, season);
  return age == null ? {} : { age };
}

/** Player rows per `team|season`, snap share against the team's total. */
function teamSeasonPlayers(
  people: People,
  to: number,
): Map<string, BuildingPlayerSeason[]> {
  const inRange: Array<[Person, Entry]> = [];
  const totals = new Map<string, number>();
  for (const p of people.byId.values())
    for (const e of p.entries.values()) {
      if (e.season < FROM || e.season > to) continue;
      inRange.push([p, e]);
      const k = `${e.team}|${e.season}`;
      totals.set(k, (totals.get(k) ?? 0) + e.scrimmageSnaps);
    }
  const out = new Map<string, BuildingPlayerSeason[]>();
  for (const [p, e] of inRange) {
    const k = `${e.team}|${e.season}`;
    const total = totals.get(k) ?? 0;
    const list = out.get(k) ?? [];
    list.push({
      id: p.id,
      name: p.name,
      position: p.position,
      channel: e.channel!,
      snapShare: total > 0 ? round(e.scrimmageSnaps / total) : 0,
      roleWeight: e.roleWeight,
      capPct: e.capPct == null ? null : round(e.capPct),
      capM: e.capM == null ? null : round(e.capM, 3),
      rookieDeal: e.rookieDeal,
      ...(e.partSeason && { partSeason: true }),
      ...ageField(p.birthDate, e.season),
    });
    out.set(k, list);
  }
  return out;
}

type Production = Pick<TradeAsset, 'seasons' | 'avgRoleWeight' | 'avgCapPct'>;

const mean = (xs: number[]) =>
  xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length, 3) : null;

/** What a player produced for `team` in the tenure starting at/after `season`. */
function tenure(
  people: People,
  id: string | null,
  team: string,
  season: number,
): Production {
  const p = id ? people.byId.get(id) : undefined;
  const tl = p ? sortedEntries(p) : [];
  const start = tl.findIndex((e) => e.team === team && e.season >= season);
  if (start < 0) return { seasons: 0, avgRoleWeight: null, avgCapPct: null };
  const run: Entry[] = [];
  for (let i = start; i < tl.length && tl[i].team === team; i++)
    run.push(tl[i]);
  return {
    seasons: new Set(run.map((e) => e.season)).size,
    avgRoleWeight: mean(
      run.flatMap((e) => (e.roleWeight == null ? [] : [e.roleWeight])),
    ),
    avgCapPct: mean(run.flatMap((e) => (e.capPct == null ? [] : [e.capPct]))),
  };
}

function tradeAsset(
  people: People,
  picks: Map<string, Row>,
  r: Row,
  season: number,
): TradeAsset {
  const receiver = normalizeNflverseTeam(r.received);
  if (!r.pick_season) {
    return {
      kind: 'player',
      id: r.pfr_id,
      name: r.pfr_name,
      ...tenure(people, r.pfr_id, receiver, season),
    };
  }
  const overall = int(r.pick_number);
  const pick = overall ? picks.get(`${r.pick_season}|${overall}`) : undefined;
  const id = r.pfr_id || pick?.pfr_player_id || null;
  // A pick can be traded again; production counts for whoever used it.
  const drafter = pick ? normalizeNflverseTeam(pick.team) : receiver;
  return {
    kind: 'pick',
    season: num(r.pick_season),
    round: num(r.pick_round),
    overall,
    id,
    name: r.pfr_name || pick?.pfr_player_name || null,
    ...tenure(people, id, drafter, num(r.pick_season)),
  };
}

function buildTrades(
  people: People,
  trades: Row[],
  picks: Row[],
): Map<string, BuildingTrade[]> {
  const pickByOverall = new Map(picks.map((r) => [`${r.season}|${r.pick}`, r]));
  const groups = new Map<string, Row[]>();
  for (const t of trades) {
    if (num(t.season) < FROM || num(t.season) > LATEST_COMPLETED_SEASON)
      continue;
    groups.set(t.trade_id, [...(groups.get(t.trade_id) ?? []), t]);
  }
  const byTeam = new Map<string, BuildingTrade[]>();
  for (const [tradeId, rows] of groups) {
    const season = num(rows[0].season);
    const assets = rows.map((r) => ({
      gave: normalizeNflverseTeam(r.gave),
      received: normalizeNflverseTeam(r.received),
      asset: tradeAsset(people, pickByOverall, r, season),
    }));
    const teams = new Set(assets.flatMap((a) => [a.gave, a.received]));
    for (const team of teams) {
      const list = byTeam.get(team) ?? [];
      list.push({
        id: tradeId,
        date: rows[0].trade_date,
        season,
        partners: [...teams].filter((t) => t !== team),
        out: assets.filter((a) => a.gave === team).map((a) => a.asset),
        in: assets.filter((a) => a.received === team).map((a) => a.asset),
      });
      byTeam.set(team, list);
    }
  }
  return byTeam;
}

const zero = () =>
  Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<Channel, number>;

function seasonSummary(
  year: number,
  players: BuildingPlayerSeason[],
  dead: DeadMoneyEntry[],
  coach: CoachSeason | null,
): BuildingSeason {
  const snapsByChannel = zero();
  const capByChannel = zero();
  for (const p of players) {
    snapsByChannel[p.channel] += p.snapShare;
    capByChannel[p.channel] += p.capPct ?? 0;
  }
  for (const c of CHANNELS) {
    snapsByChannel[c] = round(snapsByChannel[c]);
    capByChannel[c] = round(capByChannel[c]);
  }
  const deadCapPct = round(
    dead.filter((d) => d.season === year).reduce((a, d) => a + d.capPct, 0),
  );
  return { year, snapsByChannel, capByChannel, deadCapPct, coach, players };
}

function teamFile(
  teamId: string,
  to: number,
  players: Map<string, BuildingPlayerSeason[]>,
  trades: BuildingTrade[],
  deadMoney: DeadMoneyEntry[],
  coaches: Map<string, CoachSeason>,
): BuildingTeam {
  const dead = [...deadMoney].sort(
    (a, b) => a.season - b.season || b.amountM - a.amountM,
  );
  const seasons: BuildingSeason[] = [];
  for (let year = FROM; year <= to; year++) {
    const list = (players.get(`${teamId}|${year}`) ?? [])
      .filter((p) => p.snapShare > 0 || (p.capPct ?? 0) > 0)
      .sort((a, b) => b.snapShare - a.snapShare);
    const coach = coaches.get(`${teamId}|${year}`) ?? null;
    if (list.length > 0) seasons.push(seasonSummary(year, list, dead, coach));
  }
  return {
    teamId,
    seasons,
    trades: [...trades].sort((a, b) => b.date.localeCompare(a.date)),
    deadMoney: dead,
  };
}

/** Every regular-season game's two coaches (games.csv goes back to 1999). */
async function loadCoachGames() {
  const rows = await fetchCsv(GAMES_URL);
  return rows
    .filter((r) => r.game_type === 'REG')
    .flatMap((r) => [
      {
        season: num(r.season),
        team: normalizeNflverseTeam(r.home_team),
        coach: r.home_coach,
      },
      {
        season: num(r.season),
        team: normalizeNflverseTeam(r.away_team),
        coach: r.away_coach,
      },
    ]);
}

async function main() {
  console.log('Fetching players, draft picks, trades...');
  const [players, picks, trades] = await Promise.all([
    fetchCsv(`${BASE}/players/players.csv`),
    fetchCsv(`${BASE}/draft_picks/draft_picks.csv`),
    fetchCsv(TRADES_URL),
  ]);
  const coaches = coachTenures(await loadCoachGames());
  console.log('Fetching snap counts...');
  const { rows: snapRows, to } = await loadSnaps();
  console.log('Fetching contracts...');
  const contracts = await loadContracts();

  const people = new People();
  addPlayers(people, players, picks);
  addSnaps(people, snapRows);
  const deadByTeam = addContracts(people, contracts, to);
  addChannels(people, trades);
  const byTeamSeason = teamSeasonPlayers(people, to);
  const tradesByTeam = buildTrades(people, trades, picks);

  const outDir = path.join(process.cwd(), 'public', 'data', 'roster-building');
  fs.mkdirSync(outDir, { recursive: true });
  const index: RosterBuildingIndex = {
    from: FROM,
    to,
    curve: buildContractCurve([...byTeamSeason.values()].flat()),
    teams: [],
  };
  for (const { id: teamId } of TEAMS) {
    const team = teamFile(
      teamId,
      to,
      byTeamSeason,
      tradesByTeam.get(teamId) ?? [],
      deadByTeam.get(teamId) ?? [],
      coaches,
    );
    fs.writeFileSync(path.join(outDir, `${teamId}.json`), JSON.stringify(team));
    index.teams.push({
      teamId,
      seasons: team.seasons.map(({ players: _p, ...rest }) => rest),
    });
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index));
  console.log(`Wrote ${index.teams.length} teams (${FROM}–${to}) to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
