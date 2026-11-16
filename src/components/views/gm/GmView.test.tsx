import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GmView } from './GmView';
import type { GmSummary, GmTenure } from '../../../lib/generalManagers';

const tenure = (teamId: string, from: number, to: number): GmTenure => ({
  teamId,
  name: '',
  from,
  to,
});

const gm = (overrides: Partial<GmSummary>): GmSummary => ({
  name: 'Brett Veach',
  tenures: [tenure('KC', 2018, 2026)],
  classes: 9,
  matureClasses: 5,
  picks: 34,
  meanScore: 47.6,
  overSlot: 6.6,
  overSlotSe: 5.1,
  judged: true,
  ...overrides,
});

const gms = [
  gm({
    name: 'Brandon Beane',
    tenures: [tenure('BUF', 2018, 2026)],
    overSlot: 9.5,
    overSlotSe: 3.8,
  }),
  gm({}),
  gm({
    name: 'Dave Gettleman',
    tenures: [tenure('CAR', 2013, 2017), tenure('NYG', 2018, 2021)],
    overSlot: 2.6,
  }),
  gm({
    name: 'Mark Dominik',
    tenures: [tenure('TB', 2013, 2013)],
    classes: 1,
    matureClasses: 1,
    picks: 6,
    overSlot: 30,
    overSlotSe: 4,
    judged: false,
  }),
  gm({
    name: 'Darren Mougey',
    tenures: [tenure('NYJ', 2025, 2026)],
    classes: 2,
    matureClasses: 0,
    picks: 0,
    meanScore: null,
    overSlot: null,
    overSlotSe: null,
    judged: false,
  }),
];

const renderView = () =>
  render(
    <MemoryRouter>
      <GmView gms={gms} />
    </MemoryRouter>,
  );

describe('GmView', () => {
  it('lists every GM once, in the order given', () => {
    renderView();
    const rows = screen
      .getAllByRole('row')
      .slice(1)
      .filter((r) => !r.classList.contains('gm-board__group'));
    expect(rows).toHaveLength(5);
    expect(within(rows[0]).getByText('Brandon Beane')).toBeInTheDocument();
    expect(within(rows[4]).getByText('Darren Mougey')).toBeInTheDocument();
  });

  it('shows team, years, score and over slot with its uncertainty', () => {
    renderView();
    const row = screen.getByText('Brett Veach').closest('tr')!;
    expect(row).toHaveTextContent('KC');
    expect(row).toHaveTextContent('2018–2026');
    expect(row).toHaveTextContent('47.6');
    expect(row).toHaveTextContent('+6.6');
    expect(row).toHaveTextContent('±5.1');
  });

  it('flags only a figure more than two standard errors from zero', () => {
    renderView();
    const beane = screen.getByText('Brandon Beane').closest('tr')!;
    const veach = screen.getByText('Brett Veach').closest('tr')!;
    expect(within(beane).getByText(/clear/i)).toBeInTheDocument();
    expect(within(veach).queryByText(/clear/i)).toBeNull();
  });

  it('marks a GM with too few drafts as unjudged, never clear', () => {
    renderView();
    const row = screen.getByText('Mark Dominik').closest('tr')!;
    expect(row).toHaveTextContent(/too few drafts/i);
    expect(within(row).queryByText(/clear/i)).toBeNull();
  });

  it('heads the unjudged GMs with their own group row', () => {
    renderView();
    const heading = screen.getByRole('rowheader', {
      name: /fewer than 3 scored drafts/i,
    });
    const rows = screen.getAllByRole('row');
    const at = rows.indexOf(heading.closest('tr')!);
    expect(rows[at + 1]).toHaveTextContent('Mark Dominik');
  });

  it('counts only judged GMs in the summary', () => {
    renderView();
    expect(screen.getAllByText('of 3 judged GMs')).toHaveLength(2);
  });

  it('says a GM is too recent instead of printing a figure', () => {
    renderView();
    const row = screen.getByText('Darren Mougey').closest('tr')!;
    expect(row).toHaveTextContent(/too recent/i);
  });

  it('links each GM to their own page', () => {
    renderView();
    expect(screen.getByRole('link', { name: 'Brett Veach' })).toHaveAttribute(
      'href',
      '/gm/brett-veach',
    );
  });

  it('gives a multi-team GM one row naming every team', () => {
    renderView();
    expect(screen.getAllByText('Dave Gettleman')).toHaveLength(1);
    const row = screen.getByText('Dave Gettleman').closest('tr')!;
    expect(within(row).getByRole('link', { name: /CAR/ })).toHaveAttribute(
      'href',
      '/CAR',
    );
    expect(within(row).getByRole('link', { name: /NYG/ })).toHaveAttribute(
      'href',
      '/NYG',
    );
    expect(row).toHaveTextContent('2013–2021');
  });

  it('names a team once when the GM ran it in two spells', () => {
    render(
      <MemoryRouter>
        <GmView
          gms={[
            gm({
              name: 'Howie Roseman',
              tenures: [tenure('PHI', 2013, 2014), tenure('PHI', 2016, 2026)],
            }),
          ]}
        />
      </MemoryRouter>,
    );
    const row = screen.getByText('Howie Roseman').closest('tr')!;
    expect(within(row).getAllByRole('link', { name: /PHI/ })).toHaveLength(1);
  });

  it('links each team to its draft page', () => {
    renderView();
    const row = screen.getByText('Brett Veach').closest('tr')!;
    expect(within(row).getByRole('link', { name: /KC/ })).toHaveAttribute(
      'href',
      '/KC',
    );
  });
});
