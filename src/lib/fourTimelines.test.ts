import { describe, expect, it } from 'vitest';
import { ageInSeason, coachTenures, fourTimelines } from './fourTimelines';
import type { BuildingPlayerSeason, BuildingSeason } from './rosterBuilding';

const player = (
  o: Partial<BuildingPlayerSeason> & { id: string },
): BuildingPlayerSeason => ({
  name: o.id,
  position: 'WR',
  channel: 'drafted',
  snapShare: 0.03,
  roleWeight: 4,
  capPct: 0.01,
  capM: 2,
  rookieDeal: false,
  age: 26,
  ...o,
});

const zero = { drafted: 0, undrafted: 0, trade: 0, free_agent: 0 };
const season = (
  year: number,
  players: BuildingPlayerSeason[],
  o: Partial<BuildingSeason> = {},
): BuildingSeason => ({
  year,
  snapsByChannel: zero,
  capByChannel: zero,
  deadCapPct: 0.02,
  coach: { name: 'Pete Carroll', year: year - 2009 },
  players,
  ...o,
});

const core = (n: number) =>
  Array.from({ length: n }, (_, i) => player({ id: `c${i}` }));

describe('coachTenures', () => {
  it('counts consecutive seasons and takes the coach with most games', () => {
    const g = (season: number, coach: string, n = 1) =>
      Array.from({ length: n }, () => ({ season, team: 'SEA', coach }));
    const tenures = coachTenures([
      ...g(2012, 'Pete Carroll', 16),
      ...g(2013, 'Pete Carroll', 16),
      // Fired mid-season: the interim coach had fewer games.
      ...g(2014, 'Pete Carroll', 10),
      ...g(2014, 'Interim Guy', 6),
      ...g(2015, 'Mike Macdonald', 17),
    ]);
    expect(tenures.get('SEA|2013')).toEqual({ name: 'Pete Carroll', year: 2 });
    expect(tenures.get('SEA|2014')).toEqual({ name: 'Pete Carroll', year: 3 });
    expect(tenures.get('SEA|2015')).toEqual({
      name: 'Mike Macdonald',
      year: 1,
    });
  });
});

describe('ageInSeason', () => {
  it('is the age on 1 September of the season', () => {
    expect(ageInSeason('1988-11-29', 2013)).toBe(24);
    expect(ageInSeason('1988-08-31', 2013)).toBe(25);
    expect(ageInSeason('', 2013)).toBeNull();
    expect(ageInSeason('NA', 2013)).toBeNull();
  });
});

describe('fourTimelines', () => {
  const wilson = (o: Partial<BuildingPlayerSeason> = {}) =>
    player({
      id: 'WilsRu00',
      name: 'Russell Wilson',
      position: 'QB',
      snapShare: 0.045,
      capPct: 0.005,
      rookieDeal: true,
      ...o,
    });

  it('lights all four when a settled QB, coach, deep core and clean cap line up', () => {
    const [, y2013] = fourTimelines([
      season(2012, [wilson(), ...core(19)]),
      season(2013, [wilson(), ...core(19)]),
    ]);
    expect(y2013.qb).toMatchObject({ state: 'on', label: 'Wilson' });
    expect(y2013.qb.detail).toMatch(/yr 2\+/);
    expect(y2013.coach).toMatchObject({ state: 'on', label: 'Carroll' });
    expect(y2013.core).toMatchObject({ state: 'on', label: '20' });
    expect(y2013.cap.state).toBe('on');
    expect(y2013.aligned).toBe(4);
  });

  it('marks a new QB, a first-year coach, a thin core and heavy dead money', () => {
    const [, y] = fourTimelines([
      season(2017, [wilson()]),
      season(2018, [wilson({ id: 'New', name: 'Joe New' }), ...core(12)], {
        coach: { name: 'Brand New', year: 1 },
        deadCapPct: 0.15,
      }),
    ]);
    expect(y.qb.state).toBe('mid');
    expect(y.coach.state).toBe('mid');
    expect(y.core.state).toBe('off');
    expect(y.cap.state).toBe('off');
    expect(y.aligned).toBe(0);
  });

  it('counts a new starter from his first season', () => {
    const [, , y] = fourTimelines([
      season(2012, [wilson()]),
      season(2013, [wilson({ id: 'Flynn', name: 'Matt Flynn' })]),
      season(2014, [wilson({ id: 'Flynn', name: 'Matt Flynn' })]),
    ]);
    expect(y.qb).toMatchObject({ state: 'on', label: 'Flynn' });
    expect(y.qb.detail).toMatch(/^yr 2 /);
  });

  it('has no QB timeline when no quarterback started all season', () => {
    const [y] = fourTimelines([season(2020, [wilson({ roleWeight: 2 })])]);
    expect(y.qb.state).toBe('off');
  });

  it('leaves part-season players out of the core', () => {
    const [y] = fourTimelines([
      season(2020, [...core(18), player({ id: 'x', partSeason: true })]),
    ]);
    expect(y.core.label).toBe('18');
  });
});
