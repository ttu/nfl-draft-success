import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TeamDetailContent } from './TeamDetailContent';
import type { TeamDetailContentProps } from './TeamDetailContent';
import type { DraftClass } from '../../../types';
import { DEFAULT_ROLE_FILTER } from '../../../lib/roleFilter';
import {
  makeDraftClass,
  makePick as buildPick,
  makeFreeAgent,
  makeSeason,
} from '../../../test/factories';

const makePick = (overallPick: number, teamId: string, position = 'WR') =>
  buildPick({
    position,
    overallPick,
    teamId,
    seasons: [makeSeason({ year: 2021 })],
  });

const TEAM = 'KC';

const draftClasses: DraftClass[] = [
  makeDraftClass({ year: 2021, picks: [makePick(10, TEAM)] }),
  makeDraftClass({ year: 2022, picks: [makePick(20, TEAM)] }),
];

function renderView(
  overrides: Partial<TeamDetailContentProps> = {},
  initialEntries: string[] = ['/'],
) {
  const props: TeamDetailContentProps = {
    rollingDraftScore: {
      score: 62.5,
      skillScore: 4.2,
      totalPicks: 2,
      scoredPickCount: 2,
      coreStarterRate: 0.5,
      retentionRate: 1,
      coreStarterCount: 1,
      retainedCount: 2,
    },
    yearCount: 2,
    teamRank: { rank: 3, total: 32, rankings: [] },
    onShowRankings: () => {},
    draftClasses,
    selectedTeam: TEAM,
    draftingTeamOnly: true,
    roleFilter: new Set(DEFAULT_ROLE_FILTER),
    setRoleFilter: () => {},
    rosterByDraftYear: [
      { year: 2021, players: [{ pick: makePick(10, TEAM), draftYear: 2021 }] },
      { year: 2022, players: [{ pick: makePick(20, TEAM), draftYear: 2022 }] },
    ],
    depthChartUrl: null,
    showDeparted: false,
    setShowDeparted: () => {},
    showFreeAgents: false,
    setShowFreeAgents: () => {},
    correlationRow: null,
    onShowMethodology: () => {},
    windows: { draftFrom: 2018, draftTo: 2021, winFrom: 2022, winTo: 2025 },
    ...overrides,
  };
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <TeamDetailContent {...props} />
    </MemoryRouter>,
  );
}

describe('TeamDetailContent class cards', () => {
  // jsdom does not implement scrollIntoView, so stub it on the prototype.
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it('scrolls to the matching roster year when a class card is clicked', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    renderView();

    fireEvent.click(screen.getByRole('button', { name: /2022 draft class/i }));

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    const scrolledEl = scrollSpy.mock.instances[0] as HTMLElement;
    expect(scrolledEl.id).toBe('roster-year-2022');
  });

  it('names the GM who ran each class', () => {
    renderView();

    const card = screen.getByRole('button', { name: /2021 draft class/i });
    expect(card).toHaveTextContent('GM Brett Veach');
  });

  it('activates the jump with keyboard (Enter)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    renderView();

    fireEvent.keyDown(
      screen.getByRole('button', { name: /2021 draft class/i }),
      { key: 'Enter' },
    );

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    const scrolledEl = scrollSpy.mock.instances[0] as HTMLElement;
    expect(scrolledEl.id).toBe('roster-year-2021');
  });
});

describe('TeamDetailContent side-rail breakdowns', () => {
  const sideRailClasses: DraftClass[] = [
    makeDraftClass({
      year: 2021,
      picks: [
        makePick(1, TEAM, 'WR'),
        makePick(2, TEAM, 'CB'),
        makePick(3, TEAM, 'EDGE'),
        makePick(4, TEAM, 'P'),
        makePick(5, 'SF', 'WR'), // another team — must be excluded
      ],
    }),
  ];

  it('renders the "Where the picks went" unit split for team picks only', () => {
    renderView({ draftClasses: sideRailClasses });

    const card = screen.getByText('Where the picks went').closest('.side-card');
    expect(card).not.toBeNull();
    const scope = within(card as HTMLElement);
    // Offense (1 WR), Defense (CB + EDGE = 2), Special teams (1 P)
    expect(scope.getByText('Offense').parentElement).toHaveTextContent('1');
    expect(scope.getByText('Defense').parentElement).toHaveTextContent('2');
    expect(scope.getByText('Special teams').parentElement).toHaveTextContent(
      '1',
    );
  });

  it('renders the "Picks by position" breakdown', () => {
    renderView({ draftClasses: sideRailClasses });

    const card = screen.getByText('Picks by position').closest('.side-card');
    expect(card).not.toBeNull();
    const scope = within(card as HTMLElement);
    expect(scope.getByText('WR')).toBeInTheDocument();
    expect(scope.getByText('CB')).toBeInTheDocument();
    expect(scope.getByText('EDGE')).toBeInTheDocument();
    expect(scope.getByText('P')).toBeInTheDocument();
  });

  it('shows the depth-chart CTA in the summary when a URL is provided', () => {
    renderView({ depthChartUrl: 'https://example.com/depth' });

    const link = screen.getByRole('link', {
      name: /open external depth chart/i,
    });
    expect(link).toHaveAttribute('href', 'https://example.com/depth');
  });

  it('links the team hero to the current roster', () => {
    renderView();
    const link = screen.getByRole('link', { name: /Current roster/ });
    expect(link.getAttribute('href')).toBe(`/roster/${TEAM}`);
  });

  it('preserves the current year-range query string in the current-roster link', () => {
    renderView({}, [`/${TEAM}?from=2020&to=2025`]);
    const link = screen.getByRole('link', { name: /Current roster/ });
    expect(link.getAttribute('href')).toBe(`/roster/${TEAM}?from=2020&to=2025`);
  });
});

describe('TeamDetailContent validation card', () => {
  const correlationRow = {
    teamId: TEAM,
    seasons: 5,
    score: 45.2,
    overSlot: -2.5,
    wins: 60,
    losses: 24,
    ties: 0,
    winPct: 0.7142857,
    playoffApps: 5,
    sbApps: 0,
    sbWins: 0,
    scorePercentile: 40,
    overSlotPercentile: 6,
    winPctPercentile: 100,
  };

  it('is omitted when the team has no correlation row', () => {
    renderView({ correlationRow: null });
    expect(screen.queryByText(/draft, then winning/i)).not.toBeInTheDocument();
  });

  it('shows both percentile bars and the outcome counts', () => {
    renderView({ correlationRow });

    const card = screen
      .getByText(/draft, then winning/i)
      .closest('.side-card') as HTMLElement;
    const scope = within(card);
    expect(scope.getByText(/Over slot '18–'21/)).toBeInTheDocument();
    expect(scope.getByText(/−2\.5 · 6th pct/)).toBeInTheDocument();
    expect(scope.getByText(/Win rate '22–'25/)).toBeInTheDocument();
    expect(scope.getByText(/71% · 100th pct/)).toBeInTheDocument();
    expect(scope.getByText('5/5')).toBeInTheDocument();
  });

  it('reads a big win-over-draft gap as winning beyond draft returns', () => {
    renderView({ correlationRow });
    expect(
      screen.getByText(/winning beyond what its draft returns/i),
    ).toBeInTheDocument();
  });

  it('follows the gap read with what the record produced', () => {
    renderView({ correlationRow });
    const card = screen
      .getByText(/draft, then winning/i)
      .closest('.side-card') as HTMLElement;
    const beats = card.querySelectorAll('.validation-card__take');
    expect(beats).toHaveLength(2);
    expect(beats[1].textContent).toMatch(/5 of those 5 seasons/);
  });

  it('opens the methodology from the card link', () => {
    const onShowMethodology = vi.fn();
    renderView({ correlationRow, onShowMethodology });
    fireEvent.click(
      screen.getByRole('button', { name: /see all 32 teams in methodology/i }),
    );
    expect(onShowMethodology).toHaveBeenCalledTimes(1);
  });
});

describe('TeamDetailContent summary card', () => {
  /** The Summary card's paragraphs, in render order. */
  function summaryBeats(): string[] {
    const card = screen
      .getByText('Summary')
      .closest('.side-card') as HTMLElement;
    return [...card.querySelectorAll('.side-card__prose')].map(
      (p) => p.textContent ?? '',
    );
  }

  it('renders one paragraph per narrative beat', () => {
    renderView({
      rollingDraftScore: {
        score: 62.5,
        skillScore: 8.4,
        totalPicks: 63,
        scoredPickCount: 63,
        coreStarterRate: 0.3,
        retentionRate: 0.45,
        coreStarterCount: 19,
        retainedCount: 28,
      },
    });
    const beats = summaryBeats();
    expect(beats.length).toBeGreaterThan(1);
    expect(beats[0]).toContain('19 of 63');
    expect(beats[1]).toContain('+8.4');
  });

  it('renders no prose but keeps the depth-chart link when there is nothing to say', () => {
    renderView({
      depthChartUrl: 'https://example.com/depth',
      rollingDraftScore: {
        score: 0,
        skillScore: 0,
        totalPicks: 0,
        scoredPickCount: 0,
        coreStarterRate: 0,
        retentionRate: 0,
        coreStarterCount: 0,
        retainedCount: 0,
      },
    });
    expect(summaryBeats()).toEqual([]);
    expect(
      screen.getByRole('link', { name: /external depth chart/i }),
    ).toBeInTheDocument();
  });
});

describe('the roster’s undrafted toggle', () => {
  it('offers Show free agents beside Show departed', () => {
    renderView();
    expect(
      screen.getByRole('checkbox', { name: /show departed/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: /show free agents/i }),
    ).toBeInTheDocument();
  });

  it('reflects the current setting', () => {
    renderView({ showFreeAgents: true });
    expect(
      screen.getByRole('checkbox', { name: /show free agents/i }),
    ).toBeChecked();
  });

  it('reports a change without touching the departed setting', () => {
    const setShowFreeAgents = vi.fn();
    const setShowDeparted = vi.fn();
    renderView({ showFreeAgents: false, setShowFreeAgents, setShowDeparted });

    fireEvent.click(
      screen.getByRole('checkbox', { name: /show free agents/i }),
    );

    expect(setShowFreeAgents).toHaveBeenCalledWith(true);
    expect(setShowDeparted).not.toHaveBeenCalled();
  });
});

describe('the roster heading count', () => {
  const withUndrafted = [
    {
      year: 2021,
      players: [
        { pick: makePick(10, TEAM), draftYear: 2021 },
        {
          pick: makeFreeAgent({
            playerId: 'fa-1',
            playerName: 'Undrafted One',
            teamId: TEAM,
            seasons: [makeSeason({ year: 2021 })],
          }),
          draftYear: 2021,
        },
      ],
    },
  ];

  it('counts picks and undrafted separately, as the year headings do', () => {
    renderView({ rosterByDraftYear: withUndrafted });
    const heading = screen.getByRole('heading', {
      name: /Everyone they brought in/i,
    });
    expect(heading).toHaveTextContent(/1 pick/);
    expect(heading).toHaveTextContent(/1 undrafted/);
  });

  it('moves when undrafted players are shown, rather than sitting still', () => {
    // The bug: the total summed picks only, so toggling "Show free agents"
    // left "41 picks" beside a list that had grown by twenty rows.
    const picksOnly = [
      { year: 2021, players: [{ pick: makePick(10, TEAM), draftYear: 2021 }] },
    ];
    const { unmount } = renderView({ rosterByDraftYear: picksOnly });
    const before = screen.getByRole('heading', {
      name: /Everyone they brought in/i,
    }).textContent;
    unmount();

    renderView({ rosterByDraftYear: withUndrafted });
    const after = screen.getByRole('heading', {
      name: /Everyone they brought in/i,
    }).textContent;

    expect(after).not.toEqual(before);
  });

  it('says nothing about undrafted players when none are shown', () => {
    renderView({
      rosterByDraftYear: [
        {
          year: 2021,
          players: [{ pick: makePick(10, TEAM), draftYear: 2021 }],
        },
      ],
    });
    expect(
      screen.getByRole('heading', { name: /Everyone they brought in/i }),
    ).not.toHaveTextContent(/undrafted/i);
  });
});

describe('the year headings', () => {
  it('says "1 pick", not "1 picks", for a one-pick class', () => {
    renderView({
      rosterByDraftYear: [
        {
          year: 2021,
          players: [{ pick: makePick(10, TEAM), draftYear: 2021 }],
        },
      ],
    });

    const head = document.querySelector('.roster-year__head');
    expect(head?.textContent).toContain('1 pick');
    expect(head?.textContent).not.toContain('1 picks');
  });

  it('keeps the plural for a class with more than one pick', () => {
    renderView();

    const head = document.querySelector('.roster-year__head');
    expect(head?.textContent).toContain('1 pick');
  });
});
