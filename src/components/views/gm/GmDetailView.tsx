import { Link } from 'react-router-dom';
import {
  MATURE_SEASONS,
  type GmDraftYear,
  type GmStint,
} from '../../../lib/generalManagers';
import { formatOrdinal } from '../../../lib/formatOrdinal';
import { formatOverSlot } from '../../../lib/formatOverSlot';
import { TEAMS } from '../../../data/teams';
import { TeamLogo, teamColor } from '../../design/Primitives';
import { StatBlock } from '../../design/StatBlock';

interface GmDetailViewProps {
  name: string;
  /** Every loaded draft the GM ran, oldest first (see `getGmDraftYears`). */
  years: GmDraftYear[];
  /** The GM's stints, one per team run. */
  stints: GmStint[];
}

const teamName = (id: string) => TEAMS.find((t) => t.id === id)?.name ?? id;

const yearSpan = (from: number, to: number) =>
  from === to ? String(from) : `${from}–${to}`;

/** One GM's career: the teams run and where each draft class ranked that year. */
export function GmDetailView({ name, years, stints }: GmDetailViewProps) {
  const ordered = [...stints].sort((a, b) => a.from - b.from);
  return (
    <section className="rankings-view" aria-label={`${name}, general manager`}>
      <GmDetailHero name={name} years={years} stints={ordered} />
      <div className="divider-em" />
      <div className="rankings-table-wrap">
        <h2 className="gm-detail__h2">Teams</h2>
        <ul className="gm-detail__teams" aria-label="Teams">
          {ordered.map((s) => (
            <GmStintItem key={`${s.teamId}-${s.from}`} s={s} />
          ))}
        </ul>
        <h2 className="gm-detail__h2">Draft by draft</h2>
        <table className="rankings-table gm-board gm-detail__years">
          <GmYearsHead />
          <tbody>
            {[...years].reverse().map((y) => (
              <GmYearRow key={y.year} y={y} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="rankings-foot">
        <div className="rankings-foot__text">
          Rank is where the class&rsquo;s score placed among all {TEAMS.length}{' '}
          teams&rsquo; classes that year &mdash; the Rankings page narrowed to a
          single draft. Classes marked early have fewer than {MATURE_SEASONS}{' '}
          completed seasons, so their rank can still move a long way.
        </div>
      </div>
    </section>
  );
}

function GmDetailHero({ name, years, stints }: GmDetailViewProps) {
  const ranked = years.filter((y) => y.mature && y.rank != null);
  const best = ranked.reduce<GmDraftYear | undefined>(
    (b, y) => (b == null || y.rank! < b.rank! ? y : b),
    undefined,
  );
  const avgRank = ranked.length
    ? ranked.reduce((sum, y) => sum + y.rank!, 0) / ranked.length
    : undefined;
  const teamCount = new Set(stints.map((s) => s.teamId)).size;

  return (
    <section className="page-hero" aria-label={`${name} summary`}>
      <div className="page-hero__grid">
        <div>
          <div className="kicker" style={{ marginBottom: 12 }}>
            General manager · {teamCount} team{teamCount === 1 ? '' : 's'}
          </div>
          <h1 className="page-hero__headline">{name}</h1>
          <p className="page-hero__lede">
            {years.length} draft{years.length === 1 ? '' : 's'} run for{' '}
            {stints
              .map((s) => `${teamName(s.teamId)} (${yearSpan(s.from, s.to)})`)
              .join(', ')}
            .
          </p>
        </div>
        <StatBlock
          label="Drafts ranked"
          value={String(ranked.length)}
          sub={`of ${years.length} · ${MATURE_SEASONS}+ seasons in`}
        />
        <StatBlock
          label="Average rank"
          value={avgRank == null ? '—' : avgRank.toFixed(1)}
          sub={`of ${TEAMS.length} teams`}
        />
        <StatBlock
          label="Best class"
          value={best ? formatOrdinal(best.rank!) : '—'}
          sub={best ? `${best.year} ${best.teamId}` : 'none ranked yet'}
          accent
        />
      </div>
    </section>
  );
}

function GmStintItem({ s }: { s: GmStint }) {
  return (
    <li className="gm-detail__team">
      <span
        className="team-row__bar"
        style={{ background: teamColor(s.teamId), width: 5 }}
      />
      <TeamLogo teamId={s.teamId} size={30} ring={false} />
      <div className="gm-detail__team-text">
        <Link className="team-row__link" to={`/${s.teamId}`}>
          <div className="team-row__id">{s.teamId}</div>
          <div className="team-row__name">{teamName(s.teamId)}</div>
        </Link>
        <div className="gm-board__sub mono">
          {yearSpan(s.from, s.to)} · {s.classes} draft
          {s.classes === 1 ? '' : 's'}
          {s.judged && s.overSlot != null && s.overSlotSe != null
            ? ` · ${formatOverSlot(s.overSlot)} ±${s.overSlotSe.toFixed(1)} over slot`
            : ''}
        </div>
      </div>
    </li>
  );
}

function GmYearsHead() {
  return (
    <thead>
      <tr>
        <th className="gm-detail__col-year">Draft</th>
        <th className="gm-detail__col-team">Team</th>
        <th className="right gm-detail__col-picks gm-detail__picks">Picks</th>
        <th className="right gm-detail__col-score">Class score</th>
        <th className="right">Rank</th>
      </tr>
    </thead>
  );
}

function GmYearRow({ y }: { y: GmDraftYear }) {
  return (
    <tr>
      <td>
        <Link
          className="gm-detail__year"
          to={`/${y.teamId}?from=${y.year}&to=${y.year}`}
        >
          {y.year}
        </Link>
      </td>
      <td>
        <span className="team-row">
          <span
            className="team-row__bar"
            style={{ background: teamColor(y.teamId), width: 5 }}
          />
          <span className="team-row__id">{y.teamId}</span>
        </span>
      </td>
      <td className="right mono tnum gm-detail__picks">{y.picks}</td>
      <td className="right mono tnum">
        {y.score == null ? '—' : y.score.toFixed(1)}
      </td>
      <td className="right">
        {y.rank == null ? (
          <span className="gm-board__sub mono">—</span>
        ) : (
          <>
            <span className="score-big">{formatOrdinal(y.rank)}</span>
            <span className="gm-board__sub mono"> of {y.total}</span>
            {!y.mature && <div className="gm-board__sub mono">early</div>}
          </>
        )}
      </td>
    </tr>
  );
}
