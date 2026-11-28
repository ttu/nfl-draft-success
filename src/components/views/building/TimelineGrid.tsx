import type { TimelineCell, TimelineSeason } from '../../../lib/fourTimelines';
import { FINISH_LABEL } from '../../../lib/rosterBuilding';
import type { SeasonFinish } from '../../../lib/teamSuccess';

const ROWS = [
  { key: 'qb', label: 'Quarterback' },
  { key: 'coach', label: 'Coaching' },
  { key: 'core', label: 'Core talent' },
  { key: 'cap', label: 'Cap balance' },
] as const;

const STATE_TEXT = { on: 'in place', mid: 'building', off: 'missing' };

/**
 * Seasons across, the four timelines down: each cell shaded by whether that
 * timeline was in place, with how many lined up and how the season ended.
 */
export function TimelineGrid({
  seasons,
  finish,
}: {
  seasons: TimelineSeason[];
  finish: Map<number, SeasonFinish>;
}) {
  return (
    <div className="building-scroll">
      <table className="building-tl">
        <thead>
          <tr>
            <th scope="col" aria-label="Timeline" />
            {seasons.map((s) => (
              <th key={s.year} scope="col">
                {`'${String(s.year).slice(2)}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {seasons.map((s) => (
                <Cell key={s.year} year={s.year} cell={s[row.key]} />
              ))}
            </tr>
          ))}
          <tr className="building-tl__sum">
            <th scope="row">Lined up</th>
            {seasons.map((s) => (
              <td key={s.year} className={`building-tl__n--${s.aligned}`}>
                {s.aligned}/4
              </td>
            ))}
          </tr>
          <tr className="building-tl__sum">
            <th scope="row">Playoffs</th>
            {seasons.map((s) => (
              <FinishCell key={s.year} finish={finish.get(s.year)} />
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Cell({ year, cell }: { year: number; cell: TimelineCell }) {
  return (
    <td
      className={`building-tl__cell building-tl__cell--${cell.state}`}
      title={`${year}: ${STATE_TEXT[cell.state]}`}
    >
      <span className="building-tl__label">{cell.label}</span>
      <span className="building-tl__detail">{cell.detail}</span>
      <span className="sr-only">{STATE_TEXT[cell.state]}</span>
    </td>
  );
}

function FinishCell({ finish }: { finish: SeasonFinish | undefined }) {
  if (!finish) return <td />;
  return (
    <td title={FINISH_LABEL[finish].long}>
      <span className={`building-finish building-finish--${finish}`}>
        {FINISH_LABEL[finish].short}
      </span>
    </td>
  );
}
