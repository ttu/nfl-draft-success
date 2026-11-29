import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import type { DraftClass } from './types';
import { makeDraftClass, makePick, makeSeason } from './test/factories';

const CLASSES: DraftClass[] = [
  makeDraftClass({
    year: 2021,
    picks: [
      makePick({
        playerId: 'josh-allen',
        playerName: 'Josh Allen',
        position: 'QB',
        overallPick: 7,
        teamId: 'BUF',
        seasons: [makeSeason({ year: 2021, gamesPlayed: 17, snapShare: 0.9 })],
      }),
    ],
  }),
];

vi.mock('./lib/loadData', () => ({
  loadDataForYears: vi.fn(async (years: number[]) =>
    CLASSES.filter((dc) => years.includes(dc.year)),
  ),
  loadDefaultRankings: vi.fn(async () => ({ rankings: [] })),
  loadTeamSuccess: vi.fn(async () => ({ from: 2018, to: 2025, teams: [] })),
  loadLaggedRankings: vi.fn(async () => ({
    from: 2018,
    to: 2021,
    rankings: [],
  })),
  loadDataMeta: vi.fn(async () => null),
  loadFreeAgentsForYears: vi.fn(async () => []),
}));

const { default: App } = await import('./App');

/** Stands in for in-app links: pushes an arbitrary path. */
function GoProbe() {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <>
      <output data-testid="path">{location.pathname}</output>
      <input
        aria-label="go"
        onChange={(e) => navigate(e.target.value)}
        value=""
      />
      <button type="button" onClick={() => navigate(-1)}>
        history back
      </button>
    </>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GoProbe />
      <App />
    </MemoryRouter>,
  );
}

const go = (to: string) =>
  fireEvent.change(screen.getByLabelText('go'), { target: { value: to } });
const tab = (name: string) =>
  screen
    .getByRole('navigation', { name: 'Primary' })
    .querySelector('button.is-active')?.textContent === name;

describe('masthead keeps the section the reader came from', () => {
  it('highlights Rankings on a team page and opens rankings from it', async () => {
    renderAt('/BUF?from=2021&to=2021');
    await waitFor(() => expect(tab('Rankings')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Rankings' }));
    expect(screen.getByTestId('path').textContent).toBe('/');
  });

  it('keeps Position active through position → player → team', async () => {
    renderAt('/position/QB?from=2021&to=2021');
    await waitFor(() => expect(tab('Position')).toBe(true));

    go('/player/josh-allen?ref=%2Fposition%2FQB&from=2021&to=2021');
    await waitFor(() => expect(tab('Position')).toBe(true));

    go('/BUF?from=2021&to=2021');
    await waitFor(() =>
      expect(screen.getByTestId('path').textContent).toBe('/BUF'),
    );
    expect(tab('Position')).toBe(true);
  });

  it('keeps Rosters active on a team roster and links back to the team', async () => {
    renderAt('/roster/BUF?from=2021&to=2021');
    await waitFor(() => expect(tab('Rosters')).toBe(true));

    fireEvent.click(screen.getByRole('link', { name: 'Buffalo Bills' }));
    expect(screen.getByTestId('path').textContent).toBe('/BUF');
    expect(tab('Rosters')).toBe(true);
  });

  it('restores the tab a drill-down had when the reader goes back to it', async () => {
    renderAt('/roster/BUF?from=2021&to=2021');
    await waitFor(() => expect(tab('Rosters')).toBe(true));

    go('/gms?from=2021&to=2021');
    await waitFor(() => expect(tab('GMs')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'history back' }));
    await waitFor(() =>
      expect(screen.getByTestId('path').textContent).toBe('/roster/BUF'),
    );
    expect(tab('Rosters')).toBe(true);
  });
});
