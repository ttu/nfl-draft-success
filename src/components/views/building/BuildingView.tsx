import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TEAMS } from '../../../data/teams';
import {
  buildCorrelation,
  type CorrelationRow,
} from '../../../lib/draftSuccessCorrelation';
import { formatOverSlot } from '../../../lib/formatOverSlot';
import { LAGGED_WINDOWS, formatYearRange } from '../../../lib/laggedWindow';
import {
  loadLaggedRankings,
  loadRosterBuildingIndex,
  loadTeamSuccess,
} from '../../../lib/loadData';
import {
  CHANNELS,
  CHANNEL_LABEL,
  FINISH_LABEL,
  averageChannelShares,
  finishBySeason,
  type Channel,
  type RosterBuildingIndex,
} from '../../../lib/rosterBuilding';
import {
  teamSuccessForWindow,
  type SeasonFinish,
  type TeamSuccessData,
} from '../../../lib/teamSuccess';
import { TeamLogo } from '../../design/Primitives';
import { LoadingSpinner } from '../../layout/LoadingSpinner';
import { ChannelLegend } from './BuildingCharts';

interface LeagueRow extends CorrelationRow {
  snaps: Record<Channel, number>;
  finishes: Array<{ year: number; finish: SeasonFinish }>;
}

const { draftFrom, draftTo, winFrom, winTo } = LAGGED_WINDOWS;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * League view: every team's drafting against its later winning (the site's
 * existing lagged method, so this cannot contradict the published finding),
 * and where each team's snaps came from over those winning seasons.
 */
export function BuildingView() {
  const [rows, setRows] = useState<LeagueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      loadRosterBuildingIndex(),
      loadTeamSuccess(),
      loadLaggedRankings(),
    ])
      .then(([index, success, lagged]) => {
        if (!live) return;
        const corr = buildCorrelation(
          lagged.rankings,
          teamSuccessForWindow(success.teams, winFrom, winTo),
        );
        setRows(joinRows(corr.rows, index, success));
      })
      .catch((e: unknown) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, []);

  if (error) {
    return (
      <div className="empty-state" role="alert">
        <p className="empty-state__title">Could not load roster data.</p>
        <p>{error}</p>
      </div>
    );
  }
  if (!rows) return <LoadingSpinner message="Loading rosters…" />;

  const winLabel = formatYearRange(winFrom, winTo);
  return (
    <section className="building" aria-label="Roster building">
      <header className="page-hero">
        <div className="kicker" style={{ marginBottom: 12 }}>
          Roster building · all 32 teams
        </div>
        <h1 className="page-hero__headline">
          Who wins, and <em>how they built it</em>.
        </h1>
        <p className="page-hero__lede">
          Drafting is one way to fill a roster. Trades, free agents and
          undrafted signings are the others. Teams above the crowd here win more
          than their drafting suggests. Open a team to see where its snaps and
          its cap went.
        </p>
      </header>

      <div className="building-body">
        <section className="building-section" aria-labelledby="b-league">
          <h2 id="b-league" className="info-section-title">
            Draft over slot {formatYearRange(draftFrom, draftTo)} vs. win rate{' '}
            {winLabel}
          </h2>
          <p className="building-note">
            Ringed: won the Super Bowl in {winLabel}. Win rate is the steadier
            measure of a roster; a title also takes four one-game playoff wins.
          </p>
          <div className="building-scroll">
            <LeagueScatter rows={rows} />
          </div>
        </section>

        <section className="building-section" aria-labelledby="b-table">
          <h2 id="b-table" className="info-section-title">
            Where the snaps came from, {winLabel}
          </h2>
          <ChannelLegend />
          <LeagueTable rows={rows} />
        </section>
      </div>
    </section>
  );
}

function LeagueTable({ rows }: { rows: LeagueRow[] }) {
  return (
    <div className="building-scroll">
      <table className="rankings-table building-table">
        <thead>
          <tr>
            <th>Team</th>
            <th className="right">Win %</th>
            <th className="right building-optional">Over slot</th>
            <th>Playoffs {formatYearRange(winFrom, winTo)}</th>
            <th>Snap mix</th>
            <th className="right building-optional">Not drafted</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <LeagueRowView key={r.teamId} r={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LeagueRowView({ r }: { r: LeagueRow }) {
  return (
    <tr>
      <td>
        <Link className="building-team" to={`/building/${r.teamId}`}>
          <TeamLogo teamId={r.teamId} size={22} />
          {TEAMS.find((t) => t.id === r.teamId)?.name ?? r.teamId}
        </Link>
      </td>
      <td className="right mono">{pct(r.winPct)}</td>
      <td className="right mono building-optional">
        {formatOverSlot(r.overSlot)}
      </td>
      <td>
        <Finishes finishes={r.finishes} />
      </td>
      <td>
        <MixBar snaps={r.snaps} />
      </td>
      <td className="right mono building-optional">
        {pct(1 - r.snaps.drafted)}
      </td>
    </tr>
  );
}

function joinRows(
  corr: CorrelationRow[],
  index: RosterBuildingIndex,
  success: TeamSuccessData,
): LeagueRow[] {
  return corr
    .map((r) => {
      const seasons =
        index.teams.find((t) => t.teamId === r.teamId)?.seasons ?? [];
      const finishes = [...finishBySeason(success, r.teamId)]
        .filter(([year]) => year >= winFrom && year <= winTo)
        .map(([year, finish]) => ({ year, finish }));
      return {
        ...r,
        snaps: averageChannelShares(seasons, winFrom, winTo, 'snapsByChannel'),
        finishes,
      };
    })
    .sort((a, b) => b.winPct - a.winPct);
}

function Finishes({ finishes }: { finishes: LeagueRow['finishes'] }) {
  return (
    <ol className="building-finishes">
      {finishes.map(({ year, finish }) => (
        <li
          key={year}
          className={`building-finish building-finish--${finish}`}
          title={`${year}: ${FINISH_LABEL[finish].long}`}
        >
          {FINISH_LABEL[finish].short}
          <span className="sr-only">
            {' '}
            {year}: {FINISH_LABEL[finish].long}
          </span>
        </li>
      ))}
    </ol>
  );
}

function MixBar({ snaps }: { snaps: Record<Channel, number> }) {
  return (
    <div
      className="building-mix"
      role="img"
      aria-label={CHANNELS.map(
        (c) => `${CHANNEL_LABEL[c]} ${pct(snaps[c])}`,
      ).join(', ')}
    >
      {CHANNELS.map((c) => (
        <span
          key={c}
          className={`building-fill--${c}`}
          style={{ width: `${snaps[c] * 100}%` }}
        />
      ))}
    </div>
  );
}

const SW = 720;
const SH = 400;
const SP = { l: 44, r: 40, t: 16, b: 34 };

/**
 * Dot positions plus a label baseline per team, nudged down when it would
 * sit on a neighbour's label (labels ~30 units wide, 10 tall).
 */
function placeLabels(
  rows: LeagueRow[],
  x: (v: number) => number,
  y: (v: number) => number,
) {
  const placed: Array<{ r: LeagueRow; cx: number; cy: number; ly: number }> =
    [];
  const byY = [...rows].sort((a, b) => b.winPct - a.winPct);
  for (const r of byY) {
    const cx = x(r.overSlot);
    const cy = y(r.winPct);
    let ly = cy + 3;
    while (
      placed.some((p) => Math.abs(p.cx - cx) < 30 && Math.abs(p.ly - ly) < 10)
    )
      ly += 10;
    placed.push({ r, cx, cy, ly });
  }
  return placed;
}

function titleNote(r: LeagueRow): string {
  const won = r.finishes.filter((f) => f.finish === 'champion');
  return won.length
    ? `, won the Super Bowl ${won.map((f) => f.year).join(', ')}`
    : '';
}

function LeagueScatter({ rows }: { rows: LeagueRow[] }) {
  const xs = rows.map((r) => r.overSlot);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const ys = rows.map((r) => r.winPct);
  const yMin = Math.floor(Math.min(...ys) * 10) / 10;
  const yMax = Math.ceil(Math.max(...ys) * 10) / 10;
  const x = (v: number) =>
    SP.l + ((v - xMin) / (xMax - xMin || 1)) * (SW - SP.l - SP.r);
  const y = (v: number) =>
    SP.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (SH - SP.t - SP.b);
  return (
    <svg
      className="building-chart"
      viewBox={`0 0 ${SW} ${SH}`}
      role="img"
      aria-label="Each team's draft over slot against its later win rate"
    >
      {[0.25, 0.5, 0.75]
        .filter((v) => v >= yMin && v <= yMax)
        .map((v) => (
          <g key={v}>
            <line
              className="building-chart__grid"
              x1={SP.l}
              x2={SW - SP.r}
              y1={y(v)}
              y2={y(v)}
            />
            <text className="building-chart__tick" x={SP.l - 6} y={y(v) + 3}>
              {pct(v)}
            </text>
          </g>
        ))}
      <text
        className="building-chart__axis"
        x={SW / 2}
        y={SH - 6}
        textAnchor="middle"
      >
        draft over slot →
      </text>
      <text
        className="building-chart__axis"
        x={12}
        y={SH / 2}
        transform={`rotate(-90 12 ${SH / 2})`}
        textAnchor="middle"
      >
        win rate →
      </text>
      {placeLabels(rows, x, y).map(({ r, cx, cy, ly }) => (
        <Link key={r.teamId} to={`/building/${r.teamId}`}>
          <g className="building-dot">
            <circle cx={cx} cy={cy} r={4} />
            {r.finishes.some((f) => f.finish === 'champion') && (
              <circle className="building-dot__ring" cx={cx} cy={cy} r={7} />
            )}
            <text x={cx + 9} y={ly}>
              {r.teamId}
            </text>
            <title>
              {r.teamId}: {pct(r.winPct)} wins, over slot{' '}
              {formatOverSlot(r.overSlot)}, {pct(1 - r.snaps.drafted)} of snaps
              not drafted{titleNote(r)}
            </title>
          </g>
        </Link>
      ))}
    </svg>
  );
}
