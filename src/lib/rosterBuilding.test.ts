import { describe, expect, it } from 'vitest';
import {
  assignChannels,
  averageChannelShares,
  judgeContracts,
  buildContractCurve,
  valueOverExpected,
  buildStints,
  estimateDeadMoney,
  otcTeamId,
  stintRoleWeight,
  type SnapGameRow,
} from './rosterBuilding';

const row = (o: Partial<SnapGameRow>): SnapGameRow => ({
  season: 2022,
  week: 1,
  pfrId: 'A',
  team: 'SF',
  position: 'WR',
  off: 0,
  def: 0,
  st: 0,
  ...o,
});

describe('otcTeamId', () => {
  it('maps OTC nicknames, including old names, to franchise ids', () => {
    expect(otcTeamId('49ers')).toBe('SF');
    expect(otcTeamId('Redskins')).toBe('WAS');
    expect(otcTeamId('Commanders')).toBe('WAS');
    expect(otcTeamId('Raiders')).toBe('LV');
    expect(otcTeamId('Oilers')).toBeNull();
    expect(otcTeamId(null)).toBeNull();
  });
});

describe('buildStints', () => {
  it('splits a mid-season trade into one stint per team', () => {
    const rows = [
      row({ pfrId: 'CMC', team: 'CAR', week: 1, off: 50 }),
      row({ pfrId: 'CMC', team: 'CAR', week: 6, off: 50 }),
      row({ pfrId: 'CMC', team: 'SF', week: 7, off: 40 }),
      row({ pfrId: 'QB1', team: 'CAR', week: 1, off: 60 }),
      row({ pfrId: 'QB1', team: 'CAR', week: 6, off: 60 }),
    ];
    const stints = buildStints(rows);
    const cmc = stints.filter((s) => s.pfrId === 'CMC');
    expect(cmc.map((s) => [s.team, s.firstWeek, s.lastWeek])).toEqual([
      ['CAR', 1, 6],
      ['SF', 7, 7],
    ]);
    // Denominator covers only the weeks of his stint: 100 of 120 team snaps.
    const car = cmc.find((s) => s.team === 'CAR')!;
    expect(car.offShare).toBeCloseTo(100 / 120);
    expect(car.teamGames).toBe(2);
  });

  it('charges a single-team player the full team season', () => {
    const rows = [
      row({ pfrId: 'QB', week: 1, off: 60 }),
      row({ pfrId: 'QB', week: 2, off: 60 }),
      row({ pfrId: 'WR', week: 2, off: 30 }),
    ];
    const wr = buildStints(rows).find((s) => s.pfrId === 'WR')!;
    expect(wr.offShare).toBeCloseTo(30 / 120);
    expect(wr.games).toBe(1);
    expect(wr.teamGames).toBe(2);
    expect(wr.partSeason).toBe(false);
  });

  it('charges a traded player the weeks he sat on his new team’s bench', () => {
    // Dobbs: ARI weeks 1–2, MIN starter week 3, benched weeks 4–5.
    const rows = [
      row({ pfrId: 'D', team: 'ARI', week: 1, off: 60 }),
      row({ pfrId: 'D', team: 'ARI', week: 2, off: 60 }),
      row({ pfrId: 'D', team: 'MIN', week: 3, off: 60 }),
      ...[1, 2, 3, 4, 5].map((week) =>
        row({ pfrId: 'Q', team: 'MIN', week, off: 60 }),
      ),
    ];
    const stints = buildStints(rows).filter((s) => s.pfrId === 'D');
    const min = stints.find((s) => s.team === 'MIN')!;
    expect(min.teamGames).toBe(3);
    expect(min.offShare).toBeCloseTo(60 / 180);
    expect(min.partSeason).toBe(true);
    // ARI ends where MIN begins.
    expect(stints.find((s) => s.team === 'ARI')!.teamGames).toBe(2);
  });
});

describe('stintRoleWeight', () => {
  it('scores a full-time starter 4 and a deep backup 0', () => {
    const base = {
      pfrId: 'x',
      team: 'SF',
      season: 2022,
      firstWeek: 1,
      lastWeek: 17,
      games: 17,
      teamGames: 17,
      partSeason: false,
      defShare: 0,
      stShare: 0,
      scrimmageSnaps: 0,
    };
    expect(stintRoleWeight({ ...base, position: 'QB', offShare: 1 })).toBe(4);
    expect(stintRoleWeight({ ...base, position: 'QB', offShare: 0.02 })).toBe(
      0,
    );
  });
});

describe('assignChannels', () => {
  const tl = (...entries: Array<[number, string]>) =>
    entries.map(([season, team]) => ({ season, team, firstWeek: 0 }));

  it('drafted player stays drafted while he never leaves', () => {
    const res = assignChannels(tl([2018, 'SF'], [2019, 'SF']), {
      draftTeam: 'SF',
      undrafted: false,
      tradesIn: [],
    });
    expect(res).toEqual(['drafted', 'drafted']);
  });

  it('a traded-for player is trade for the rest of that tenure', () => {
    const res = assignChannels(
      tl([2021, 'CAR'], [2022, 'CAR'], [2022, 'SF'], [2023, 'SF']),
      {
        draftTeam: 'CAR',
        undrafted: false,
        tradesIn: [{ team: 'SF', season: 2022 }],
      },
    );
    expect(res).toEqual(['drafted', 'drafted', 'trade', 'trade']);
  });

  it('undrafted first team is undrafted; later teams without a trade are free agents', () => {
    const res = assignChannels(tl([2019, 'NE'], [2020, 'DAL']), {
      draftTeam: null,
      undrafted: true,
      tradesIn: [],
    });
    expect(res).toEqual(['undrafted', 'free_agent']);
  });

  it('returning to the drafting team later is a free-agent signing', () => {
    const res = assignChannels(tl([2018, 'SF'], [2019, 'DAL'], [2020, 'SF']), {
      draftTeam: 'SF',
      undrafted: false,
      tradesIn: [],
    });
    expect(res).toEqual(['drafted', 'free_agent', 'free_agent']);
  });

  it('ignores a trade made before an earlier stint with another team', () => {
    const res = assignChannels(tl([2018, 'DAL'], [2020, 'SF']), {
      draftTeam: null,
      undrafted: false,
      tradesIn: [{ team: 'SF', season: 2016 }],
    });
    expect(res).toEqual(['free_agent', 'free_agent']);
  });
});

describe('estimateDeadMoney', () => {
  const history = [
    { year: 2022, team: 'DEN', capNumber: 17, proratedBonus: 10 },
    { year: 2023, team: 'DEN', capNumber: 22, proratedBonus: 12 },
  ];

  it('accelerates remaining proration plus unpaid guarantees after a release', () => {
    const dead = estimateDeadMoney(
      {
        team: 'DEN',
        type: 'Extension',
        status: 'Terminated',
        yearSigned: 2022,
        years: 5,
        guarantees: 160,
        earned: 140,
      },
      history,
    );
    // Ends 2026, last season 2023: 3 years × 12 + (160 − 140).
    expect(dead).toEqual({ team: 'DEN', season: 2024, amount: 56 });
  });

  it('leaves guaranteed salary with the player on a trade', () => {
    const dead = estimateDeadMoney(
      {
        team: 'DEN',
        type: 'Extension',
        status: 'Traded',
        yearSigned: 2022,
        years: 5,
        guarantees: 160,
        earned: 140,
      },
      history,
    );
    expect(dead?.amount).toBe(36);
  });

  it('returns null for expired deals, practice squad deals and full terms', () => {
    const c = {
      team: 'DEN',
      type: 'Extension',
      status: 'Expired',
      yearSigned: 2022,
      years: 2,
      guarantees: 0,
      earned: 0,
    };
    expect(estimateDeadMoney(c, history)).toBeNull();
    expect(
      estimateDeadMoney(
        { ...c, status: 'Terminated', type: 'Practice' },
        history,
      ),
    ).toBeNull();
    expect(
      estimateDeadMoney({ ...c, status: 'Terminated' }, history),
    ).toBeNull();
  });
});

describe('contract curve', () => {
  it('ignores rookie deals and judges a season against its cap bucket', () => {
    const curve = buildContractCurve([
      { capPct: 0.05, roleWeight: 2, rookieDeal: false },
      { capPct: 0.06, roleWeight: 4, rookieDeal: false },
      { capPct: 0.05, roleWeight: 4, rookieDeal: true },
    ]);
    const bucket = curve.find((b) => b.minCapPct === 0.04)!;
    expect(bucket).toMatchObject({ expectedRoleWeight: 3, n: 2 });
    expect(valueOverExpected({ capPct: 0.05, roleWeight: 4 }, curve)).toBe(1);
    expect(
      valueOverExpected({ capPct: null, roleWeight: 4 }, curve),
    ).toBeNull();
  });
});

describe('averageChannelShares', () => {
  it('averages only seasons inside the range', () => {
    const s = (year: number, drafted: number) => ({
      year,
      snapsByChannel: {
        drafted,
        undrafted: 0,
        trade: 1 - drafted,
        free_agent: 0,
      },
      capByChannel: { drafted: 0, undrafted: 0, trade: 0, free_agent: 0 },
      deadCapPct: 0,
      coach: null,
    });
    const avg = averageChannelShares(
      [s(2020, 0.2), s(2021, 0.6), s(2022, 1)],
      2020,
      2021,
      'snapsByChannel',
    );
    expect(avg.drafted).toBeCloseTo(0.4);
    expect(avg.trade).toBeCloseTo(0.6);
  });
});

describe('judgeContracts', () => {
  it('ranks veteran seasons by value over the curve and skips rookie deals', () => {
    const curve = [{ minCapPct: 0, expectedRoleWeight: 2, n: 1 }];
    const p = (name: string, roleWeight: number, rookieDeal = false) => ({
      id: name,
      name,
      position: 'WR',
      channel: 'free_agent' as const,
      snapShare: 0.1,
      roleWeight,
      capPct: 0.01,
      capM: 2,
      rookieDeal,
    });
    const team = {
      teamId: 'SF',
      trades: [],
      deadMoney: [],
      seasons: [
        {
          year: 2024,
          snapsByChannel: { drafted: 0, undrafted: 0, trade: 0, free_agent: 1 },
          capByChannel: { drafted: 0, undrafted: 0, trade: 0, free_agent: 1 },
          deadCapPct: 0,
          coach: null,
          players: [
            p('Bad', 0),
            p('Good', 4),
            p('Rookie', 4, true),
            // Traded in mid-season: pro-rated cap, part-season role.
            { ...p('Dobbs', 4), partSeason: true },
          ],
        },
      ],
    };
    expect(
      judgeContracts(team, curve, 2024, 2024).map((c) => [c.name, c.value]),
    ).toEqual([
      ['Good', 2],
      ['Bad', -2],
    ]);
  });
});
