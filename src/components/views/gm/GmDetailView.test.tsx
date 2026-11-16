import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GmDetailView } from './GmDetailView';
import type { GmDraftYear, GmStint } from '../../../lib/generalManagers';

const year = (overrides: Partial<GmDraftYear>): GmDraftYear => ({
  year: 2016,
  teamId: 'KC',
  picks: 7,
  score: 41.2,
  rank: 3,
  total: 32,
  mature: true,
  ...overrides,
});

const stint = (overrides: Partial<GmStint>): GmStint => ({
  teamId: 'KC',
  name: 'John Dorsey',
  from: 2013,
  to: 2017,
  classes: 5,
  matureClasses: 5,
  picks: 38,
  meanScore: 35,
  overSlot: 6.1,
  overSlotSe: 4.2,
  judged: true,
  ...overrides,
});

const years = [
  year({}),
  year({ year: 2018, teamId: 'CLE', rank: 1, score: 55 }),
  year({ year: 2019, teamId: 'CLE', rank: 20, mature: false }),
  year({ year: 2026, teamId: 'CLE', score: null, rank: null, mature: false }),
];
const stints = [
  stint({}),
  stint({
    teamId: 'CLE',
    from: 2018,
    to: 2019,
    classes: 2,
    matureClasses: 1,
    judged: false,
  }),
];

const renderView = () =>
  render(
    <MemoryRouter>
      <GmDetailView name="John Dorsey" years={years} stints={stints} />
    </MemoryRouter>,
  );

const rowFor = (y: number) =>
  screen.getByRole('link', { name: String(y) }).closest('tr')!;

describe('GmDetailView', () => {
  it('names the GM', () => {
    renderView();
    expect(
      screen.getByRole('heading', { level: 1, name: /John Dorsey/ }),
    ).toBeInTheDocument();
  });

  it('lists each team the GM ran drafts for, with the years', () => {
    renderView();
    const teams = screen.getByRole('list', { name: /teams/i });
    const items = within(teams).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('KC');
    expect(items[0]).toHaveTextContent('2013–2017');
    expect(items[1]).toHaveTextContent('CLE');
    expect(items[1]).toHaveTextContent('2018–2019');
  });

  it('shows one row per draft with the class rank that year', () => {
    renderView();
    expect(rowFor(2016)).toHaveTextContent('3rd of 32');
    expect(rowFor(2018)).toHaveTextContent('1st of 32');
    expect(rowFor(2018)).toHaveTextContent('CLE');
    expect(rowFor(2018)).toHaveTextContent('55.0');
  });

  it('flags a class too young to judge', () => {
    renderView();
    expect(rowFor(2019)).toHaveTextContent(/early/i);
    expect(rowFor(2016)).not.toHaveTextContent(/early/i);
  });

  it('shows a dash for a class not yet scored', () => {
    renderView();
    expect(rowFor(2026)).toHaveTextContent('—');
    expect(rowFor(2026)).not.toHaveTextContent('of 32');
  });

  it('links each year to that team’s page for that draft', () => {
    renderView();
    expect(screen.getByRole('link', { name: '2018' })).toHaveAttribute(
      'href',
      '/CLE?from=2018&to=2018',
    );
  });

  it('summarises the best class among the judged years', () => {
    renderView();
    const best = screen.getByText('Best class').parentElement!;
    expect(best).toHaveTextContent('1st');
    expect(best).toHaveTextContent('2018 CLE');
  });
});
