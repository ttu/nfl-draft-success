import { Link } from 'react-router-dom';
import {
  MATURE_SEASONS,
  MIN_JUDGED_CLASSES,
  gmSlug,
  type GmSummary,
  type GmTenure,
} from '../../../lib/generalManagers';
import { formatOverSlot } from '../../../lib/formatOverSlot';
import { TeamLogo, teamColor } from '../../design/Primitives';
import { StatBlock } from '../../design/StatBlock';

interface GmViewProps {
  /** One row per GM, already sorted (see `getGmSummaries`). */
  gms: GmSummary[];
}

/** Above/below slot by more than two standard errors: unlikely to be luck. */
function clearSign(s: GmSummary): 1 | -1 | 0 {
  if (!s.judged || s.overSlot == null || s.overSlotSe == null) return 0;
  if (Math.abs(s.overSlot) <= 2 * s.overSlotSe) return 0;
  return s.overSlot > 0 ? 1 : -1;
}

/**
 * Every GM since the first tracked draft, one row each across all their teams:
 * the classes run and how the picks played against their draft slot. A
 * descriptive board rather than a ranking — with ~7 picks a class, most GMs sit
 * within noise of each other, and the table says so instead of numbering them.
 */
export function GmView({ gms }: GmViewProps) {
  return (
    <section className="rankings-view" aria-label="General managers">
      <GmHero gms={gms} />
      <div className="divider-em" />
      <div className="rankings-table-wrap">
        <table className="rankings-table gm-board">
          <GmTableHead />
          <GmGroup gms={gms.filter((s) => s.judged)} />
          <GmGroup
            gms={gms.filter((s) => !s.judged)}
            heading={`Fewer than ${MIN_JUDGED_CLASSES} scored drafts`}
          />
        </table>
      </div>
      <div className="rankings-foot">
        <div className="rankings-foot__text">
          Classes count once they have {MATURE_SEASONS} completed seasons. Over
          slot is each pick&rsquo;s score minus what its draft slot predicts,
          centred on that draft year&rsquo;s league average so an older class is
          not marked down for its era. &ldquo;±&rdquo; is one standard error;
          only a figure more than two of them from zero is marked clear, and
          only for a GM with {MIN_JUDGED_CLASSES}+ scored classes &mdash;
          shorter ones are listed after, as anecdote. Where the titled GM did
          not hold draft control, the person who did is listed.
        </div>
      </div>
    </section>
  );
}

/** A run of rows, optionally under a heading row; nothing when empty. */
function GmGroup({ gms, heading }: { gms: GmSummary[]; heading?: string }) {
  if (gms.length === 0) return null;
  return (
    <tbody>
      {heading && (
        <tr className="gm-board__group">
          {/* One cell per column, not a colSpan: narrow screens hide some
              columns, and a span would hold them open. The text overflows
              into the empty cells beside it. */}
          <th scope="rowgroup">{heading}</th>
          <td className="gm-board__team" />
          <td />
          <td className="gm-board__score" />
          <td />
        </tr>
      )}
      {gms.map((s) => (
        <GmRow key={s.name} s={s} />
      ))}
    </tbody>
  );
}

function GmTableHead() {
  return (
    <thead>
      <tr>
        <th>GM</th>
        <th className="gm-board__col-team gm-board__team">Team</th>
        <th className="gm-board__col-drafts">Drafts</th>
        <th className="right gm-board__col-score gm-board__score">Score</th>
        <th className="right gm-board__col-over">Over slot</th>
      </tr>
    </thead>
  );
}

function GmHero({ gms }: { gms: GmSummary[] }) {
  const stintCount = gms.reduce((n, s) => n + s.tenures.length, 0);
  const judged = gms.filter((s) => s.judged);
  const above = judged.filter((s) => clearSign(s) === 1).length;
  const below = judged.filter((s) => clearSign(s) === -1).length;

  return (
    <section className="page-hero" aria-label="General managers summary">
      <div className="page-hero__grid">
        <div>
          <div className="kicker" style={{ marginBottom: 12 }}>
            General managers · all 32 teams
          </div>
          <h1 className="page-hero__headline">
            Who ran the draft, and <em>how it went</em>.
          </h1>
          <p className="page-hero__lede">
            Every GM since the first tracked draft, with the classes they
            produced &mdash; at every team &mdash; scored against their draft
            slots. Most sit within noise of one another: a class is only about
            seven picks, so a few hits or misses swing a GM&rsquo;s number a
            long way.
          </p>
        </div>
        <StatBlock
          label="GMs tracked"
          value={String(gms.length)}
          sub={`${stintCount} team stints`}
        />
        <StatBlock
          label="Clearly above slot"
          value={String(above)}
          sub={`of ${judged.length} judged GMs`}
          accent
        />
        <StatBlock
          label="Clearly below slot"
          value={String(below)}
          sub={`of ${judged.length} judged GMs`}
        />
      </div>
    </section>
  );
}

function GmRow({ s }: { s: GmSummary }) {
  const from = s.tenures[0].from;
  const to = s.tenures[s.tenures.length - 1].to;
  const sign = clearSign(s);
  return (
    <tr className={s.judged ? undefined : 'gm-board__row--unjudged'}>
      <td>
        <Link className="gm-board__name" to={`/gm/${gmSlug(s.name)}`}>
          {s.name}
        </Link>
        <div className="gm-board__team-inline gm-board__sub mono">
          {teamIds(s.tenures).join(' · ')}
        </div>
      </td>
      <td className="gm-board__team">
        <GmTeams teamIds={teamIds(s.tenures)} />
      </td>
      <td>
        <div className="mono tnum">{from === to ? from : `${from}–${to}`}</div>
        <div className="gm-board__sub mono">
          {s.matureClasses} of {s.classes} scored · {s.picks} picks
        </div>
      </td>
      <td className="right gm-board__score">
        <span className="mono tnum">
          {s.meanScore == null ? '—' : s.meanScore.toFixed(1)}
        </span>
      </td>
      <td className="right">
        {s.overSlot == null ? (
          <span className="gm-board__sub mono">Too recent</span>
        ) : (
          <>
            <span className="score-big">{formatOverSlot(s.overSlot)}</span>
            {s.overSlotSe != null && (
              <div className="gm-board__sub mono">
                {s.judged ? `±${s.overSlotSe.toFixed(1)}` : 'Too few drafts'}
                {sign !== 0 && (
                  <span
                    className={`gm-board__clear gm-board__clear--${sign > 0 ? 'up' : 'down'}`}
                  >
                    {sign > 0 ? 'clear +' : 'clear −'}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </td>
    </tr>
  );
}

/** Teams in the order first run, each once (a GM can run one team twice). */
function teamIds(tenures: GmTenure[]): string[] {
  return [...new Set(tenures.map((t) => t.teamId))];
}

/** Each team the GM ran, linked, stacked in the order they ran them. */
function GmTeams({ teamIds }: { teamIds: string[] }) {
  return (
    <div className="gm-board__teams">
      {teamIds.map((id) => (
        <Link key={id} className="team-row" to={`/${id}`}>
          <span
            className="team-row__bar"
            style={{ background: teamColor(id), width: 5 }}
          />
          <TeamLogo teamId={id} size={24} ring={false} />
          <span className="team-row__id">{id}</span>
        </Link>
      ))}
    </div>
  );
}
