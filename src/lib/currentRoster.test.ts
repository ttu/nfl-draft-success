import { describe, it, expect } from 'vitest';
import { DRAFT_YEAR_BOUNDS } from './draftYearBounds';
import {
  getCurrentTeamForPick,
  getCurrentRoster,
  groupRosterByPosition,
  rosterMeanScore,
  rosterCoreScore,
  ROSTER_CORE_SIZE,
  hasRosterSnapshot,
  ROSTER_SEASON,
} from './currentRoster';
import {
  makeDraftClass,
  makeFreeAgent,
  makePick,
  makeSeason,
} from '../test/factories';
import { stampFreeAgentYear } from './freeAgentClass';
import { isDraftPick } from './acquisition';

// The roster snapshot row is written for ROSTER_SEASON — one past the newest
// PLAYED season — which is not the newest draft class. The two coincided until
// 2026's snap counts published; fixtures keyed to DRAFT_YEAR_BOUNDS.max broke
// the moment they drifted apart.
const CURRENT = ROSTER_SEASON;

/** The synthetic "where he stands" row update-data writes for the season ahead. */
const upcoming = (overrides: { retained: boolean; currentTeam?: string }) =>
  makeSeason({
    year: CURRENT,
    gamesPlayed: 0,
    teamGames: 0,
    snapShare: 0,
    ...overrides,
  });

describe('getCurrentTeamForPick', () => {
  it('returns the drafting team when the current-season row is retained', () => {
    const pick = makePick({
      teamId: 'BUF',
      seasons: [
        makeSeason({ year: CURRENT - 1 }),
        upcoming({ retained: true }),
      ],
    });
    expect(getCurrentTeamForPick(pick)).toBe('BUF');
  });

  it('returns the new team when the current-season row shows a move', () => {
    const pick = makePick({
      teamId: 'JAX',
      seasons: [upcoming({ retained: false, currentTeam: 'BUF' })],
    });
    expect(getCurrentTeamForPick(pick)).toBe('BUF');
  });

  it('returns undefined when the current-season row names no team', () => {
    const pick = makePick({
      teamId: 'JAX',
      seasons: [upcoming({ retained: false })],
    });
    expect(getCurrentTeamForPick(pick)).toBeUndefined();
  });

  it('returns undefined for a player whose newest row is last season', () => {
    // Played in the league last year, on nobody's roster now: without this the
    // page would show retired veterans as current players.
    const pick = makePick({
      teamId: 'ARI',
      draftYear: CURRENT - 10,
      seasons: [makeSeason({ year: CURRENT - 1, retained: true })],
    });
    expect(getCurrentTeamForPick(pick)).toBeUndefined();
  });

  it('places a rookie with no season rows on his drafting team', () => {
    // Keyed to the newest DRAFT CLASS, which is what that exception tests —
    // not the roster snapshot year the fixtures above use.
    const pick = makePick({
      teamId: 'KC',
      draftYear: DRAFT_YEAR_BOUNDS.max,
      seasons: [],
    });
    expect(getCurrentTeamForPick(pick)).toBe('KC');
  });

  it('does not place an older pick with no season rows on any roster', () => {
    const pick = makePick({
      teamId: 'KC',
      draftYear: DRAFT_YEAR_BOUNDS.max - 3,
      seasons: [],
    });
    expect(getCurrentTeamForPick(pick)).toBeUndefined();
  });

  it('ignores a ROSTER_SEASON row that is already a played season, not a roster snapshot', () => {
    // Once the pipeline actually plays ROSTER_SEASON, its row for this pick
    // stops being the forward-looking snapshot and becomes ordinary season
    // data (teamGames > 0). That must not be read as "still on this roster" —
    // see the regression this constant exists to prevent, in the doc comment
    // on getCurrentTeamForPick.
    const pick = makePick({
      teamId: 'ARI',
      draftYear: CURRENT - 5,
      seasons: [
        makeSeason({
          year: ROSTER_SEASON,
          teamGames: 12,
          gamesPlayed: 10,
          snapShare: 0.5,
          retained: true,
        }),
      ],
    });
    expect(getCurrentTeamForPick(pick)).toBeUndefined();
  });
});

describe('getCurrentRoster', () => {
  it('includes retained players and players acquired from other teams', () => {
    const classes = [
      makeDraftClass({
        year: CURRENT - 2,
        picks: [
          makePick({
            overallPick: 1,
            teamId: 'BUF',
            seasons: [upcoming({ retained: true })],
          }),
          makePick({
            overallPick: 2,
            teamId: 'JAX',
            seasons: [upcoming({ retained: false, currentTeam: 'BUF' })],
          }),
          makePick({
            overallPick: 3,
            teamId: 'BUF',
            seasons: [upcoming({ retained: false, currentTeam: 'KC' })],
          }),
        ],
      }),
    ];
    const roster = getCurrentRoster(classes, [], 'BUF');
    expect(
      roster.map((e) => (isDraftPick(e.pick) ? e.pick.overallPick : null)),
    ).toEqual([1, 2]);
    expect(roster.map((e) => e.acquired)).toEqual([false, true]);
    expect(roster[0].draftYear).toBe(CURRENT - 2);
  });

  it('scores a career across every team the player suited up for', () => {
    const classes = [
      makeDraftClass({
        year: CURRENT - 3,
        picks: [
          makePick({
            overallPick: 1,
            teamId: 'JAX',
            seasons: [
              makeSeason({ year: CURRENT - 3, retained: true }),
              makeSeason({
                year: CURRENT - 2,
                retained: false,
                currentTeam: 'BUF',
              }),
              upcoming({ retained: false, currentTeam: 'BUF' }),
            ],
          }),
        ],
      }),
    ];
    const [entry] = getCurrentRoster(classes, [], 'BUF');
    expect(entry.seasonsPlayed).toBe(2);
    // Two identical full seasons: the mean is one season's score, not a
    // rookie-window-divided fraction of it.
    expect(entry.score).toBeGreaterThan(80);
    expect(entry.role).toBe('core_starter');
  });

  it('leaves score and role undefined for a player who has not played', () => {
    const classes = [
      makeDraftClass({
        year: DRAFT_YEAR_BOUNDS.max,
        picks: [makePick({ overallPick: 1, teamId: 'BUF', seasons: [] })],
      }),
    ];
    const [entry] = getCurrentRoster(classes, [], 'BUF');
    expect(entry.seasonsPlayed).toBe(0);
    expect(entry.score).toBeUndefined();
    expect(entry.role).toBeUndefined();
  });
});

describe('hasRosterSnapshot', () => {
  it('is true when some pick carries a ROSTER_SEASON row', () => {
    const classes = [
      makeDraftClass({
        year: CURRENT - 2,
        picks: [
          makePick({
            teamId: 'BUF',
            seasons: [
              makeSeason({
                year: ROSTER_SEASON,
                teamGames: 0,
                gamesPlayed: 0,
                snapShare: 0,
                retained: true,
              }),
            ],
          }),
        ],
      }),
    ];
    expect(hasRosterSnapshot(classes)).toBe(true);
  });

  it('is false when no pick has a ROSTER_SEASON row, e.g. an in-season refresh before the roster file publishes', () => {
    const classes = [
      makeDraftClass({
        year: CURRENT - 2,
        picks: [
          makePick({
            teamId: 'BUF',
            seasons: [makeSeason({ year: CURRENT - 1, teamGames: 17 })],
          }),
        ],
      }),
    ];
    expect(hasRosterSnapshot(classes)).toBe(false);
  });
});

describe('rosterMeanScore', () => {
  it('averages scored players and ignores unscored ones', () => {
    const entries = [
      { score: 80 },
      { score: 60 },
      { score: undefined },
    ] as Parameters<typeof rosterMeanScore>[0];
    expect(rosterMeanScore(entries)).toBe(70);
  });

  it('is undefined when nobody has played', () => {
    const entries = [{ score: undefined }] as Parameters<
      typeof rosterMeanScore
    >[0];
    expect(rosterMeanScore(entries)).toBeUndefined();
  });
});

describe('groupRosterByPosition', () => {
  it('orders groups by unit, sorts by score, and drops empty groups', () => {
    const seasons = [
      makeSeason({ year: CURRENT - 1 }),
      upcoming({ retained: true }),
    ];
    const weakSeasons = [
      makeSeason({ year: CURRENT - 1, gamesPlayed: 2, snapShare: 0.1 }),
      upcoming({ retained: true }),
    ];
    const classes = [
      makeDraftClass({
        year: CURRENT - 2,
        picks: [
          makePick({ overallPick: 1, teamId: 'BUF', position: 'CB', seasons }),
          makePick({
            overallPick: 2,
            teamId: 'BUF',
            position: 'QB',
            seasons: weakSeasons,
          }),
          makePick({ overallPick: 3, teamId: 'BUF', position: 'QB', seasons }),
        ],
      }),
      makeDraftClass({
        year: DRAFT_YEAR_BOUNDS.max,
        picks: [
          makePick({
            overallPick: 4,
            teamId: 'BUF',
            position: 'QB',
            seasons: [],
          }),
        ],
      }),
    ];
    const groups = groupRosterByPosition(getCurrentRoster(classes, [], 'BUF'));
    expect(groups.map((g) => g.id)).toEqual(['QB', 'DB']);
    expect(groups[0].label).toBe('Quarterbacks');
    // Best score first; the player awaiting data goes last.
    expect(
      groups[0].entries.map((e) =>
        isDraftPick(e.pick) ? e.pick.overallPick : null,
      ),
    ).toEqual([3, 2, 4]);
    expect(groups[1].meanScore).toBeGreaterThan(80);
  });
});

describe('getCurrentRoster with undrafted players', () => {
  const undraftedClass = (
    year: number,
    members: {
      id: string;
      teamId: string;
      upcoming: ReturnType<typeof upcoming>;
    }[],
  ) =>
    stampFreeAgentYear({
      year,
      freeAgents: members.map((m) =>
        makeFreeAgent({
          playerId: m.id,
          playerName: m.id,
          teamId: m.teamId,
          seasons: [makeSeason({ year }), m.upcoming],
        }),
      ),
    });

  it('lists an undrafted player on the team he is on now', () => {
    const roster = getCurrentRoster(
      [],
      [
        undraftedClass(CURRENT - 2, [
          {
            id: 'Stayed',
            teamId: 'BUF',
            upcoming: upcoming({ retained: true }),
          },
          {
            id: 'Left',
            teamId: 'BUF',
            upcoming: upcoming({ retained: false, currentTeam: 'KC' }),
          },
        ]),
      ],
      'BUF',
    );

    expect(roster.map((e) => e.pick.playerName)).toEqual(['Stayed']);
    expect(isDraftPick(roster[0].pick)).toBe(false);
  });

  it('credits the team he plays for now, not the one that signed him', () => {
    const roster = getCurrentRoster(
      [],
      [
        undraftedClass(CURRENT - 2, [
          {
            id: 'Moved',
            teamId: 'JAX',
            upcoming: upcoming({ retained: false, currentTeam: 'BUF' }),
          },
        ]),
      ],
      'BUF',
    );

    expect(roster).toHaveLength(1);
    // Same rule a traded pick follows: the credit moves with the player.
    expect(roster[0].acquired).toBe(true);
  });

  it('scores him alongside the picks, in one list', () => {
    const roster = getCurrentRoster(
      [
        makeDraftClass({
          year: CURRENT - 2,
          picks: [
            makePick({
              overallPick: 1,
              teamId: 'BUF',
              seasons: [
                makeSeason({ year: CURRENT - 2 }),
                upcoming({ retained: true }),
              ],
            }),
          ],
        }),
      ],
      [
        undraftedClass(CURRENT - 2, [
          {
            id: 'Undrafted',
            teamId: 'BUF',
            upcoming: upcoming({ retained: true }),
          },
        ]),
      ],
      'BUF',
    );

    expect(roster).toHaveLength(2);
    expect(roster.every((e) => e.score !== undefined)).toBe(true);
    expect(rosterMeanScore(roster)).toBeGreaterThan(0);
  });
});

describe('rosterCoreScore', () => {
  const at = (position: string, score: number | undefined) => ({
    pick: { position },
    score,
  });
  type Entries = Parameters<typeof rosterCoreScore>[0];

  it('has 26 lineup slots', () => {
    expect(ROSTER_CORE_SIZE).toBe(26);
  });

  it('takes only the best players up to each position slot count', () => {
    const entries = [
      at('QB', 90),
      at('QB', 10), // backup QB: only one QB slot
      at('WR', 80),
      at('WR', 80),
      at('WR', 80),
      at('WR', 0), // fourth WR: only three WR slots
    ] as Entries;
    expect(rosterCoreScore(entries)).toBe((90 + 80 * 3) / 4);
  });

  it('fills a slot with the next player rather than a deeper group', () => {
    // Eight strong DL do not crowd out the lone LB: DL is capped at four.
    const entries = [
      ...Array.from({ length: 8 }, () => at('DE', 90)),
      at('LB', 30),
    ] as Entries;
    expect(rosterCoreScore(entries)).toBe((90 * 4 + 30) / 5);
  });

  it('skips empty slots and leaves out special teams and unscored players', () => {
    const entries = [
      at('QB', 60),
      at('K', 100),
      at('RB', undefined),
    ] as Entries;
    expect(rosterCoreScore(entries)).toBe(60);
  });

  it('is undefined when nobody has played', () => {
    expect(rosterCoreScore([at('QB', undefined)] as Entries)).toBeUndefined();
  });
});
