import { describe, it, expect } from 'vitest';
import {
  GM_TENURES,
  getGeneralManager,
  getGmStints,
  MIN_JUDGED_CLASSES,
  findGmBySlug,
  getGmDraftYears,
  getGmSummaries,
  gmSlug,
  type GmStint,
} from './generalManagers';
import { TEAMS } from '../data/teams';
import { DRAFT_YEAR_BOUNDS } from './draftYearBounds';
import {
  makeDepthSeason,
  makeDraftClass,
  makePick,
  makeSeason,
} from '../test/factories';

const career = (draftYear: number, season = makeSeason) =>
  [0, 1, 2, 3].map((i) => season({ year: draftYear + i }));

const stint = (stints: GmStint[], name: string, teamId: string) =>
  stints.find((s) => s.name === name && s.teamId === teamId)!;

describe('GM_TENURES (shipped data)', () => {
  it('names exactly one GM for every team in every shipped draft year', () => {
    for (const team of TEAMS) {
      for (
        let year = DRAFT_YEAR_BOUNDS.min;
        year <= DRAFT_YEAR_BOUNDS.max;
        year++
      ) {
        const matches = GM_TENURES.filter(
          (t) => t.teamId === team.id && year >= t.from && year <= t.to,
        );
        expect(matches, `${team.id} ${year}`).toHaveLength(1);
      }
    }
  });

  it('only uses known team ids', () => {
    const ids = new Set(TEAMS.map((t) => t.id));
    for (const t of GM_TENURES) expect(ids.has(t.teamId), t.teamId).toBe(true);
  });
});

describe('getGeneralManager', () => {
  it('returns who ran that team’s draft that year', () => {
    expect(getGeneralManager('KC', 2017)).toBe('John Dorsey');
    expect(getGeneralManager('KC', 2018)).toBe('Brett Veach');
  });

  it('returns undefined outside the tracked data', () => {
    expect(getGeneralManager('KC', 1999)).toBeUndefined();
    expect(getGeneralManager('XXX', 2018)).toBeUndefined();
  });
});

describe('getGmStints', () => {
  // 2018: KC (Veach) drafts a starter, BUF (Beane) a depth player at the same slot.
  const classes = [
    makeDraftClass({
      year: 2018,
      picks: [
        makePick({ overallPick: 10, teamId: 'KC', seasons: career(2018) }),
        makePick({
          overallPick: 11,
          teamId: 'BUF',
          seasons: career(2018, makeDepthSeason),
        }),
      ],
    }),
    // Too recent to judge: counted as a class, kept out of the figures.
    makeDraftClass({
      year: 2025,
      picks: [
        makePick({
          overallPick: 5,
          teamId: 'KC',
          seasons: [makeDepthSeason({ year: 2025 })],
        }),
      ],
    }),
  ];
  const stints = getGmStints(classes, { latestCompletedSeason: 2025 });

  it('returns one row per tenure', () => {
    expect(stints).toHaveLength(GM_TENURES.length);
  });

  it("returns only the named GM's stints, with the same figures", () => {
    const dorsey = getGmStints(
      classes,
      { latestCompletedSeason: 2025 },
      'John Dorsey',
    );
    expect(dorsey.map((s) => s.teamId).sort()).toEqual(['CLE', 'KC']);
    expect(dorsey).toEqual(stints.filter((s) => s.name === 'John Dorsey'));
  });

  it('centres over slot on the league mean of each draft year', () => {
    const veach = stint(stints, 'Brett Veach', 'KC');
    const beane = stint(stints, 'Brandon Beane', 'BUF');
    expect(veach.overSlot).toBeGreaterThan(0);
    expect(veach.overSlot!).toBeCloseTo(-beane.overSlot!, 6);
  });

  it('counts recent classes but leaves them out of the scores', () => {
    const veach = stint(stints, 'Brett Veach', 'KC');
    expect(veach.classes).toBe(2);
    expect(veach.matureClasses).toBe(1);
    expect(veach.picks).toBe(1);
    expect(veach.meanScore).toBeGreaterThan(
      stint(stints, 'Brandon Beane', 'BUF').meanScore!,
    );
  });

  it('has no spread from a single pick, and no figures without picks', () => {
    expect(stint(stints, 'Brett Veach', 'KC').overSlotSe).toBeNull();
    const dorsey = stint(stints, 'John Dorsey', 'KC');
    expect(dorsey.classes).toBe(0);
    expect(dorsey.overSlot).toBeNull();
    expect(dorsey.meanScore).toBeNull();
  });

  it('judges a stint only from enough mature classes', () => {
    expect(MIN_JUDGED_CLASSES).toBe(3);
    expect(stint(stints, 'Brett Veach', 'KC').judged).toBe(false);
    const threeClasses = getGmStints(
      [2018, 2019, 2020].map((year) =>
        makeDraftClass({
          year,
          picks: [makePick({ teamId: 'KC', seasons: career(year) })],
        }),
      ),
      { latestCompletedSeason: 2025 },
    );
    expect(stint(threeClasses, 'Brett Veach', 'KC').judged).toBe(true);
  });

  it('puts judged stints first, each group sorted by over slot', () => {
    const mixed = getGmStints(
      [
        ...[2018, 2019, 2020].map((year) =>
          makeDraftClass({
            year,
            picks: [
              makePick({
                teamId: 'KC',
                seasons: career(year, makeDepthSeason),
              }),
              makePick({
                overallPick: 2,
                teamId: 'BUF',
                seasons: career(year),
              }),
            ],
          }),
        ),
        // One great class for a one-year stint must not outrank a judged one.
        makeDraftClass({
          year: 2013,
          picks: [makePick({ teamId: 'TB', seasons: career(2013) })],
        }),
      ],
      { latestCompletedSeason: 2025 },
    );
    expect(mixed.slice(0, 2).map((s) => s.name)).toEqual([
      'Brandon Beane',
      'Brett Veach',
    ]);
    expect(mixed[2].name).toBe('Mark Dominik');
  });

  it('sorts by over slot, rows without a figure last', () => {
    expect(stints[0].name).toBe('Brett Veach');
    expect(stints[1].name).toBe('Brandon Beane');
    expect(stints.slice(2).every((s) => s.overSlot === null)).toBe(true);
  });
});

describe('gmSlug / findGmBySlug', () => {
  it('builds a URL-safe slug from the name', () => {
    expect(gmSlug('Brett Veach')).toBe('brett-veach');
    expect(gmSlug("Bill O'Brien")).toBe('bill-o-brien');
    expect(gmSlug('Kwesi Adofo-Mensah')).toBe('kwesi-adofo-mensah');
  });

  it('round-trips every shipped GM, with no two names sharing a slug', () => {
    const names = [...new Set(GM_TENURES.map((t) => t.name))];
    for (const name of names) expect(findGmBySlug(gmSlug(name))).toBe(name);
    expect(new Set(names.map(gmSlug)).size).toBe(names.length);
  });

  it('returns undefined for an unknown slug', () => {
    expect(findGmBySlug('nobody-here')).toBeUndefined();
  });
});

describe('getGmDraftYears', () => {
  const classes = [
    makeDraftClass({
      year: 2017,
      picks: [makePick({ teamId: 'KC', seasons: career(2017) })],
    }),
    makeDraftClass({
      year: 2018,
      picks: [
        makePick({ overallPick: 10, teamId: 'CLE', seasons: career(2018) }),
        makePick({
          overallPick: 11,
          teamId: 'KC',
          seasons: career(2018, makeDepthSeason),
        }),
      ],
    }),
    makeDraftClass({ year: 2019, picks: [] }),
    makeDraftClass({
      year: 2026,
      picks: [makePick({ teamId: 'KC' })],
    }),
  ];
  const opts = { latestCompletedSeason: 2025 };

  it('lists every loaded draft the GM ran, across teams, oldest first', () => {
    const years = getGmDraftYears(classes, 'John Dorsey', opts);
    expect(years.map((y) => [y.year, y.teamId])).toEqual([
      [2017, 'KC'],
      [2018, 'CLE'],
      [2019, 'CLE'],
    ]);
  });

  it('ranks the class among all teams that year', () => {
    const [, cle2018] = getGmDraftYears(classes, 'John Dorsey', opts);
    expect(cle2018.rank).toBe(1);
    expect(cle2018.total).toBe(TEAMS.length);
    expect(cle2018.picks).toBe(1);
    expect(cle2018.score).toBeGreaterThan(0);
    const veach2018 = getGmDraftYears(classes, 'Brett Veach', opts)[0];
    expect(veach2018.rank).toBe(2);
  });

  it('has no score or rank for a draft without scored picks', () => {
    const years = getGmDraftYears(classes, 'Brett Veach', opts);
    const y2019 = years.find((y) => y.year === 2019)!;
    expect(y2019).toMatchObject({ picks: 0, score: null, rank: null });
    const y2026 = years.find((y) => y.year === 2026)!;
    expect(y2026).toMatchObject({ picks: 1, score: null, rank: null });
  });

  it('counts a class with two completed seasons as judged', () => {
    const matureIn = (year: number) =>
      getGmDraftYears(
        [makeDraftClass({ year, picks: [makePick({ teamId: 'KC' })] })],
        'Brett Veach',
        opts,
      )[0].mature;
    expect(matureIn(2023)).toBe(true);
    expect(matureIn(2024)).toBe(true);
    expect(matureIn(2025)).toBe(false);
  });

  it('marks classes too young to judge', () => {
    const years = getGmDraftYears(classes, 'Brett Veach', opts);
    expect(years.find((y) => y.year === 2018)!.mature).toBe(true);
    expect(years.find((y) => y.year === 2026)!.mature).toBe(false);
  });
});

describe('getGmSummaries', () => {
  const classes = [2016, 2017, 2018, 2019].map((year) =>
    makeDraftClass({
      year,
      picks: [
        makePick({ teamId: 'KC', seasons: career(year) }),
        makePick({
          overallPick: 2,
          teamId: 'CLE',
          seasons: career(year, makeDepthSeason),
        }),
      ],
    }),
  );
  const summaries = getGmSummaries(classes, { latestCompletedSeason: 2025 });

  it('returns one row per GM, however many teams they ran', () => {
    const names = summaries.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(new Set(GM_TENURES.map((t) => t.name)).size);
  });

  it('pools a multi-team GM’s drafts across every team', () => {
    const dorsey = summaries.find((s) => s.name === 'John Dorsey')!;
    expect(dorsey.tenures.map((t) => t.teamId)).toEqual(['KC', 'CLE']);
    // KC 2016–2017 and CLE 2018–2019: four classes, one pick each.
    expect(dorsey.classes).toBe(4);
    expect(dorsey.matureClasses).toBe(4);
    expect(dorsey.picks).toBe(4);
    expect(dorsey.judged).toBe(true);
  });

  it('sorts judged GMs first by over slot, like the stints', () => {
    expect(summaries[0].judged).toBe(true);
    const judged = summaries.filter((s) => s.judged);
    const overs = judged.map((s) => s.overSlot!);
    expect(overs).toEqual([...overs].sort((a, b) => b - a));
  });
});
