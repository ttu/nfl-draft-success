import { describe, it, expect } from 'vitest';
import {
  parsePositionParam,
  determineActiveView,
  isRouteYearValid,
} from './viewRouter';
import { ActiveView } from '../types';

describe('parsePositionParam', () => {
  it('returns isPositionView=false when no match', () => {
    expect(parsePositionParam(null)).toEqual({
      isPositionView: false,
      positionParam: undefined,
    });
  });
  it('returns decoded position param', () => {
    expect(parsePositionParam({ params: { position: 'WR' } })).toEqual({
      isPositionView: true,
      positionParam: 'WR',
    });
  });
  it('decodes URL-encoded values', () => {
    expect(
      parsePositionParam({ params: { position: 'OL%20WR' } }).positionParam,
    ).toBe('OL WR');
  });
  it('handles undefined position segment', () => {
    expect(parsePositionParam({ params: {} })).toEqual({
      isPositionView: true,
      positionParam: undefined,
    });
  });
});

describe('determineActiveView', () => {
  it('prefers DraftYears over everything', () => {
    expect(
      determineActiveView({
        isYearView: true,
        isPositionView: true,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.DraftYears);
  });
  it('prefers Position over TeamDetail/Rankings', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: true,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.Position);
  });
  it('prefers Highlights over TeamDetail/Rankings', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        isHighlightsView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.Highlights);
  });
  it('selects the GM detail view on a /gm/:slug route', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        isGmDetailView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.GmDetail);
  });
  it('selects the GMs view on the /gms route', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        isGmsView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.Gms);
  });
  it('selects the roster view when on a roster route', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        isRosterView: true,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.Roster);
  });

  it('lets a year route win over a roster route', () => {
    expect(
      determineActiveView({
        isYearView: true,
        isPositionView: false,
        isRosterView: true,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.DraftYears);
  });

  it('prefers Position and DraftYears over Highlights', () => {
    expect(
      determineActiveView({
        isYearView: true,
        isPositionView: false,
        isHighlightsView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.DraftYears);
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: true,
        isHighlightsView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.Position);
  });
  it('returns TeamDetail when only team is selected', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.TeamDetail);
  });
  it('falls back to TeamRankings', () => {
    expect(
      determineActiveView({
        isYearView: false,
        isPositionView: false,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.TeamRankings);
  });
});

describe('isRouteYearValid', () => {
  const bounds = { min: 2018, max: 2026 };
  it('rejects undefined param', () => {
    expect(isRouteYearValid(undefined, bounds)).toBe(false);
  });
  it('accepts in-bounds integers', () => {
    expect(isRouteYearValid('2020', bounds)).toBe(true);
    expect(isRouteYearValid('2018', bounds)).toBe(true);
    expect(isRouteYearValid('2026', bounds)).toBe(true);
  });
  it('rejects out-of-bounds', () => {
    expect(isRouteYearValid('2017', bounds)).toBe(false);
    expect(isRouteYearValid('2027', bounds)).toBe(false);
  });
  it('rejects non-numeric', () => {
    expect(isRouteYearValid('foo', bounds)).toBe(false);
  });
});

describe('determineActiveView — roster building', () => {
  it('routes /building and /building/:teamId ahead of the team page', () => {
    const base = { isYearView: false, isPositionView: false };
    expect(
      determineActiveView({
        ...base,
        isBuildingView: true,
        hasSelectedTeam: false,
      }),
    ).toBe(ActiveView.Building);
    expect(
      determineActiveView({
        ...base,
        isBuildingTeamView: true,
        hasSelectedTeam: true,
      }),
    ).toBe(ActiveView.BuildingTeam);
  });
});
