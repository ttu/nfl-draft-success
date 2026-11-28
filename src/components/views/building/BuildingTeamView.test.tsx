import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BuildingTeamView } from './BuildingTeamView';
import type {
  BuildingSeason,
  BuildingTeam,
  RosterBuildingIndex,
} from '../../../lib/rosterBuilding';

vi.mock('../../../lib/seasonInProgress', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  LATEST_COMPLETED_SEASON: 2023,
}));

const season = (year: number): BuildingSeason => ({
  year,
  snapsByChannel: { drafted: 0.5, undrafted: 0.1, trade: 0.2, free_agent: 0.2 },
  capByChannel: { drafted: 0.3, undrafted: 0.02, trade: 0.25, free_agent: 0.3 },
  deadCapPct: 0.03,
  coach: { name: 'Kyle Shanahan', year: year - 2016 },
  players: [
    {
      id: 'WillTr01',
      name: 'Trent Williams',
      position: 'T',
      channel: 'trade',
      snapShare: 0.05,
      roleWeight: 4,
      capPct: 0.01,
      capM: 2,
      rookieDeal: false,
    },
  ],
});

const team: BuildingTeam = {
  teamId: 'SF',
  seasons: [2020, 2021, 2022, 2023].map(season),
  deadMoney: [
    { season: 2023, name: 'Trey Lance', amountM: 11.1, capPct: 0.05 },
  ],
  trades: [
    {
      id: '1706',
      date: '2022-10-20',
      season: 2022,
      partners: ['CAR'],
      out: [
        {
          kind: 'pick',
          season: 2023,
          round: 2,
          overall: 61,
          id: null,
          name: null,
          seasons: 0,
          avgRoleWeight: null,
          avgCapPct: null,
        },
      ],
      in: [
        {
          kind: 'player',
          id: 'McCaCh01',
          name: 'Christian McCaffrey',
          seasons: 2,
          avgRoleWeight: 3.5,
          avgCapPct: 0.02,
        },
      ],
    },
  ],
};

const index: RosterBuildingIndex = {
  from: 2020,
  to: 2023,
  curve: [{ minCapPct: 0, expectedRoleWeight: 1, n: 10 }],
  teams: [],
};

vi.mock('../../../lib/loadData', () => ({
  loadRosterBuildingTeam: () => Promise.resolve(team),
  loadRosterBuildingIndex: () => Promise.resolve(index),
  loadTeamSuccess: () =>
    Promise.resolve({
      from: 2020,
      to: 2023,
      teams: [
        {
          teamId: 'SF',
          seasons: [
            {
              year: 2022,
              wins: 13,
              losses: 4,
              ties: 0,
              madePlayoffs: true,
              reachedSB: false,
              wonSB: false,
              playoffRound: 'CON',
            },
          ],
        },
      ],
    }),
}));

describe('BuildingTeamView', () => {
  it('shows value for money, trades side by side, and marks dead money as approximate', async () => {
    render(
      <MemoryRouter>
        <BuildingTeamView teamId="SF" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: /Value for money, 2020–2023/,
      }),
    ).toBeInTheDocument();

    expect(screen.getAllByText('CONF').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('heading', { name: 'The four timelines' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Shanahan')).toHaveLength(4);

    const trade = screen.getByText('Christian McCaffrey').closest('tr')!;
    expect(within(trade).getByText('2023 R2 #61')).toBeInTheDocument();
    expect(within(trade).getByText('not used yet')).toBeInTheDocument();
    expect(within(trade).getByText(/2 yr · role 3.5/)).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: /Best veteran contracts/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Trent Williams').length).toBeGreaterThan(0);
    expect(screen.getByText('Trey Lance')).toBeInTheDocument();
    expect(screen.getByText(/≈ Approximate/)).toBeInTheDocument();
  });
});
