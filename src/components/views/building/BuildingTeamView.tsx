import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TEAMS } from '../../../data/teams';
import {
  loadRosterBuildingIndex,
  loadRosterBuildingTeam,
  loadTeamSuccess,
} from '../../../lib/loadData';
import {
  CHANNEL_LABEL,
  averageChannelShares,
  judgeContracts,
  type BuildingTeam,
  type BuildingTrade,
  type DeadMoneyEntry,
  type JudgedContract,
  type RosterBuildingIndex,
  type TradeAsset,
  finishBySeason,
  winPctBySeason,
} from '../../../lib/rosterBuilding';
import type { TeamSuccessData } from '../../../lib/teamSuccess';
import { fourTimelines } from '../../../lib/fourTimelines';
import { TeamLogo } from '../../design/Primitives';
import { LoadingSpinner } from '../../layout/LoadingSpinner';
import { TimelineGrid } from './TimelineGrid';
import {
  CapStackChart,
  ChannelLegend,
  SnapAreaChart,
  ValueBars,
} from './BuildingCharts';

const pct = (v: number | null, digits = 0) =>
  v == null ? '—' : `${(v * 100).toFixed(digits)}%`;
const CONTRACT_ROWS = 8;

/**
 * How one team built its roster: where its snaps came from each season, what
 * each acquisition channel cost against the cap, its best and worst veteran
 * contracts, its trades side by side, and its cap structure with estimated
 * dead money.
 */
export function BuildingTeamView({ teamId }: { teamId: string }) {
  const [team, setTeam] = useState<BuildingTeam | null>(null);
  const [index, setIndex] = useState<RosterBuildingIndex | null>(null);
  const [success, setSuccess] = useState<TeamSuccessData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      loadRosterBuildingTeam(teamId),
      loadRosterBuildingIndex(),
      loadTeamSuccess(),
    ])
      .then(([t, i, s]) => {
        if (!live) return;
        setTeam(t);
        setIndex(i);
        setSuccess(s);
      })
      .catch((e: unknown) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [teamId]);

  const years = useMemo(() => team?.seasons.map((s) => s.year) ?? [], [team]);
  const defaultTo = years.at(-1) ?? 0;
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const from = range?.from ?? defaultTo - 3;
  const to = range?.to ?? defaultTo;

  if (error) {
    return (
      <div className="empty-state" role="alert">
        <p className="empty-state__title">Could not load roster data.</p>
        <p>{error}</p>
      </div>
    );
  }
  if (!team || !index) return <LoadingSpinner message="Loading roster…" />;

  const name = TEAMS.find((t) => t.id === teamId)?.name ?? teamId;
  const winPct = winPctBySeason(success, teamId);
  const finish = finishBySeason(success, teamId);
  const rangeFinishes = [...finish]
    .filter(([y]) => y >= from && y <= to)
    .map(([, f]) => f);
  const playoffTrips = rangeFinishes.filter((f) => f !== 'missed').length;
  const titles = rangeFinishes.filter((f) => f === 'champion').length;
  const inRange = team.seasons.filter((s) => s.year >= from && s.year <= to);
  const snaps = averageChannelShares(inRange, from, to, 'snapsByChannel');
  const cap = averageChannelShares(inRange, from, to, 'capByChannel');
  const contracts = judgeContracts(team, index.curve, from, to);
  const trades = team.trades.filter((t) => t.season >= from && t.season <= to);
  const dead = team.deadMoney
    .filter((d) => d.season >= from && d.season <= to && d.amountM >= 0.5)
    .sort((a, b) => b.amountM - a.amountM);
  const rangeWins = [...winPct]
    .filter(([y]) => y >= from && y <= to)
    .map(([, w]) => w);
  const avgWin = rangeWins.length
    ? rangeWins.reduce((a, b) => a + b, 0) / rangeWins.length
    : null;

  return (
    <section className="building" aria-label={`${name} roster building`}>
      <header className="page-hero building-hero">
        <TeamLogo teamId={teamId} size={56} />
        <div>
          <div className="kicker">Roster building · {name}</div>
          <h1 className="page-hero__headline">
            Where the <em>snaps</em> came from.
          </h1>
        </div>
      </header>

      <div className="building-body">
        <section className="building-section" aria-labelledby="b-snaps">
          <h2 id="b-snaps" className="info-section-title">
            Snaps by how players arrived, {years[0]}–{years.at(-1)}
          </h2>
          <p className="building-note">
            Bands: share of offensive and defensive snaps. Line: regular-season
            win rate on the same scale. Below each season: how far it went in
            the playoffs.
          </p>
          <ChannelLegend />
          <div className="building-scroll">
            <SnapAreaChart
              seasons={team.seasons}
              winPct={winPct}
              finish={finish}
            />
          </div>
        </section>

        <section className="building-section" aria-labelledby="b-timelines">
          <h2 id="b-timelines" className="info-section-title">
            The four timelines
          </h2>
          <p className="building-note">
            A team contends when its quarterback, coaching, core talent and cap
            line up in the same seasons. Filled: in place. Tinted: building.
            Outlined: missing. QB: same full-time starter 2+ years (+ when the
            run started before 2013). Coaching: head coach past year 1. Core:
            19+ full-season starters (16–18 building). Cap: estimated dead money
            under 5% (5–10% building). The QB&rsquo;s cap share is shown but not
            judged: champions paid theirs anywhere from 0.5% to 17%.
          </p>
          <TimelineGrid seasons={fourTimelines(team.seasons)} finish={finish} />
        </section>

        <div className="building-range" role="group" aria-label="Season range">
          <span className="kicker">Seasons</span>
          <YearSelect
            label="From"
            value={from}
            years={years.filter((y) => y <= to)}
            onChange={(v) => setRange({ from: v, to })}
          />
          <span aria-hidden="true">–</span>
          <YearSelect
            label="To"
            value={to}
            years={years.filter((y) => y >= from)}
            onChange={(v) => setRange({ from, to: v })}
          />
          <span className="building-note mono">
            win rate {pct(avgWin)} · playoffs {playoffTrips}/
            {rangeFinishes.length}
            {titles > 0 && ` · ${titles} title${titles > 1 ? 's' : ''}`} ·{' '}
            {trades.length} trades
          </span>
        </div>

        <section className="building-section" aria-labelledby="b-value">
          <h2 id="b-value" className="info-section-title">
            Value for money, {from}–{to}
          </h2>
          <p className="building-note">
            Grey: average share of the cap spent on each group. Colour: their
            share of the snaps. Cap covers players OverTheCap lists for the team
            — roughly 85–90% of the real cap.
          </p>
          <ValueBars snaps={snaps} cap={cap} />
          <div className="building-split">
            <ContractTable
              title="Best veteran contracts"
              rows={contracts.slice(0, CONTRACT_ROWS)}
            />
            <ContractTable
              title="Worst veteran contracts"
              rows={contracts.slice(-CONTRACT_ROWS).reverse()}
            />
          </div>
          <p className="building-note">
            Judged against what that share of the cap usually buys league-wide
            (role 0–4: non-contributor to core starter). Rookie deals are left
            out — they would top the list by construction — and so are part
            seasons after a trade or claim, whose cap hit is pro-rated.
          </p>
        </section>

        <section className="building-section" aria-labelledby="b-trades">
          <h2 id="b-trades" className="info-section-title">
            Trades, {from}–{to}
          </h2>
          <p className="building-note">
            What each side produced for the team that ended up with it: seasons,
            average role (0–4) and average cap share. No verdict — judge for
            yourself.
          </p>
          {trades.length === 0 ? (
            <p className="building-note">No trades in these seasons.</p>
          ) : (
            <TradeTable trades={trades} />
          )}
        </section>

        <section className="building-section" aria-labelledby="b-cap">
          <h2 id="b-cap" className="info-section-title">
            Cap by season
          </h2>
          <ChannelLegend dead />
          <div className="building-scroll">
            <CapStackChart seasons={team.seasons} />
          </div>
          <h3 className="building-subtitle">
            Largest estimated dead money, {from}–{to}
          </h3>
          <p className="building-note">
            ≈ Approximate. Not in the source data: estimated as unamortised
            signing bonus plus unpaid guarantees when a deal ended early,
            charged to the following season.
          </p>
          <DeadMoneyTable dead={dead} />
        </section>

        <p className="building-note">
          <Link to="/building">← All teams</Link>
        </p>
      </div>
    </section>
  );
}

function DeadMoneyTable({ dead }: { dead: DeadMoneyEntry[] }) {
  if (dead.length === 0)
    return <p className="building-note">None estimated.</p>;
  return (
    <table className="rankings-table building-table">
      <thead>
        <tr>
          <th>Season</th>
          <th>Player</th>
          <th className="right">≈ $M</th>
          <th className="right">≈ Cap</th>
        </tr>
      </thead>
      <tbody>
        {dead.slice(0, 12).map((d) => (
          <tr key={`${d.season}-${d.name}`}>
            <td className="mono">{d.season}</td>
            <td>{d.name}</td>
            <td className="right mono">{d.amountM.toFixed(1)}</td>
            <td className="right mono">{pct(d.capPct, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function YearSelect({
  label,
  value,
  years,
  onChange,
}: {
  label: string;
  value: number;
  years: number[];
  onChange: (v: number) => void;
}) {
  return (
    <label className="building-select">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </label>
  );
}

function PlayerName({ id, name }: { id: string | null; name: string }) {
  if (!id || id.startsWith('g:')) return <>{name}</>;
  return <Link to={`/player/${id}`}>{name}</Link>;
}

function ContractTable({
  title,
  rows,
}: {
  title: string;
  rows: JudgedContract[];
}) {
  return (
    <div>
      <h3 className="building-subtitle">{title}</h3>
      <table className="rankings-table building-table">
        <thead>
          <tr>
            <th>Player</th>
            <th className="right">Cap</th>
            <th className="right">Role</th>
            <th className="right">vs usual</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.id}-${r.year}`}>
              <td>
                <PlayerName id={r.id} name={r.name} />
                <div className="building-sub mono">
                  {r.year} · {r.position} · {CHANNEL_LABEL[r.channel]}
                </div>
              </td>
              <td className="right mono">{pct(r.capPct, 1)}</td>
              <td className="right mono">{r.roleWeight ?? 0}</td>
              <td
                className={`right mono ${r.value >= 0 ? 'building-up' : 'building-down'}`}
              >
                {r.value >= 0 ? '+' : '−'}
                {Math.abs(r.value).toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function assetLabel(a: TradeAsset): string {
  if (a.kind === 'player') return a.name;
  const slot = a.overall ? ` #${a.overall}` : '';
  const pick = `${a.season} R${a.round}${slot}`;
  return a.name ? `${pick} → ${a.name}` : pick;
}

function assetLine(a: TradeAsset): string {
  if (a.seasons === 0)
    return a.kind === 'pick' && !a.name ? 'not used yet' : 'no seasons played';
  const role = a.avgRoleWeight == null ? '—' : a.avgRoleWeight.toFixed(1);
  return `${a.seasons} yr · role ${role} · ${pct(a.avgCapPct, 1)} cap`;
}

function assetKey(a: TradeAsset): string {
  // A pick number can repeat in trades.csv (re-traded picks); the name splits them.
  return a.kind === 'player'
    ? a.id
    : `${a.season}-${a.round}-${a.overall}-${a.name}`;
}

/** Stable keys even when trades.csv lists the same asset twice in a trade. */
function withKeys(assets: TradeAsset[]) {
  const seen = new Map<string, number>();
  return assets.map((a) => {
    const base = assetKey(a);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { a, key: `${base}#${n}` };
  });
}

function AssetList({ assets }: { assets: TradeAsset[] }) {
  if (assets.length === 0) return <span className="building-sub">—</span>;
  return (
    <ul className="building-assets">
      {withKeys(assets).map(({ a, key }) => (
        <li key={key}>
          {a.kind === 'player' || a.name ? (
            <PlayerName id={a.id} name={assetLabel(a)} />
          ) : (
            assetLabel(a)
          )}
          <div className="building-sub mono">{assetLine(a)}</div>
        </li>
      ))}
    </ul>
  );
}

function TradeTable({ trades }: { trades: BuildingTrade[] }) {
  return (
    <table className="rankings-table building-table building-trades">
      <thead>
        <tr>
          <th>Date</th>
          <th>Gave</th>
          <th>Got</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((t) => (
          <tr key={t.id}>
            <td className="mono building-date">
              {t.date}
              <div className="building-sub">with {t.partners.join(', ')}</div>
            </td>
            <td>
              <AssetList assets={t.out} />
            </td>
            <td>
              <AssetList assets={t.in} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
