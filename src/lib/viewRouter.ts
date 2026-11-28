import { ActiveView } from '../types';

/** Decoded `/position/:position` route param, or `undefined` when not on that route. */
export function parsePositionParam(
  match: { params: { position?: string } } | null,
): { isPositionView: boolean; positionParam: string | undefined } {
  if (match == null) {
    return { isPositionView: false, positionParam: undefined };
  }
  const raw = match.params.position;
  return {
    isPositionView: true,
    positionParam: raw != null ? decodeURIComponent(raw) : undefined,
  };
}

/**
 * Selects the active high-level view from route/state signals. Routes are
 * mutually exclusive, and the first match wins, in this order: `/year/:y`,
 * `/position/:p`, `/highlights`, `/rosters`, `/gms`, `/gm/:slug`, `/building`, `/building/:teamId`,
 * `/roster/:teamId`, `/:teamId`. Nothing matched: the team-rankings landing view.
 */
export function determineActiveView({
  isYearView,
  isPositionView,
  isHighlightsView = false,
  isRosterRankingsView = false,
  isGmsView = false,
  isGmDetailView = false,
  isRosterView = false,
  isBuildingView = false,
  isBuildingTeamView = false,
  hasSelectedTeam,
}: {
  isYearView: boolean;
  isPositionView: boolean;
  isHighlightsView?: boolean;
  isRosterRankingsView?: boolean;
  isGmsView?: boolean;
  isGmDetailView?: boolean;
  isRosterView?: boolean;
  isBuildingView?: boolean;
  isBuildingTeamView?: boolean;
  hasSelectedTeam: boolean;
}): ActiveView {
  if (isYearView) return ActiveView.DraftYears;
  if (isPositionView) return ActiveView.Position;
  if (isHighlightsView) return ActiveView.Highlights;
  if (isRosterRankingsView) return ActiveView.RosterRankings;
  if (isGmsView) return ActiveView.Gms;
  if (isGmDetailView) return ActiveView.GmDetail;
  if (isBuildingView) return ActiveView.Building;
  if (isBuildingTeamView && hasSelectedTeam) return ActiveView.BuildingTeam;
  if (isRosterView && hasSelectedTeam) return ActiveView.Roster;
  if (hasSelectedTeam) return ActiveView.TeamDetail;
  return ActiveView.TeamRankings;
}

/** True when the route year param is a valid integer within bounds. */
export function isRouteYearValid(
  draftYearParam: string | undefined,
  bounds: { min: number; max: number },
): boolean {
  if (draftYearParam == null) return false;
  const parsed = parseInt(draftYearParam, 10);
  return (
    Number.isInteger(parsed) && parsed >= bounds.min && parsed <= bounds.max
  );
}
