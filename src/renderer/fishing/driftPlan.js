// The sums behind the drift planner, as on the phone (fishing/DriftPlan.kt), without its GPS test
// drift. A boat with its engine off drifts with the wind and the current: started that far up-drift
// of a mark, the drift carries it over the top. Bearings are true degrees, speeds m/s.

/**
 * A small boat with no sea anchor drifts downwind at about this share of the wind speed (its
 * leeway), on top of the current. Hulls and windage differ a lot, so this is only a rough guide.
 */
const LEEWAY = 0.035;
/** Slower than this (under 0.05 kn) there is no drift to plan with. */
export const MIN_SPEED_MS = 0.025;
/** The mark counts as passed over within this distance of it. */
export const MARK_RADIUS_M = 20;
/** How far up-drift to start, offered as minutes of drift. */
export const LEAD_CHOICES_S = [60, 120, 180, 300, 600];
export const DEFAULT_LEAD_S = 180;

const EARTH_M = 6371008.8;
const RAD = Math.PI / 180;
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const turn = (degrees) => ((degrees % 360) + 360) % 360;

/** The compass point for a bearing: N, NNE, NE... */
export const compass = (degrees) => POINTS[Math.trunc((turn(degrees) + 11.25) / 22.5) % 16];

/** The point [metres] from a start along a great-circle bearing, as [lat, lng]. */
export function destination(lat, lng, bearing, metres) {
  const d = metres / EARTH_M;
  const b = bearing * RAD;
  const p1 = lat * RAD;
  const p2 = Math.asin(Math.min(1, Math.max(-1, Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b))));
  const l2 = lng * RAD + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / RAD, ((l2 / RAD + 540) % 360) - 180];
}

/**
 * A rough drift from a forecast: the current plus [leeway] of the wind, each given as its east and
 * north parts the way it is going (not where the wind comes from).
 */
export function estimateDrift([currentEast, currentNorth], [windEast, windNorth], leeway = LEEWAY) {
  const east = currentEast + leeway * windEast;
  const north = currentNorth + leeway * windNorth;
  return { speedMs: Math.hypot(east, north), towardsDegrees: turn(Math.atan2(east, north) / RAD) };
}

/**
 * Where to start a drift over a mark: [leadSeconds] of drift up-drift of it. [end] is as far past the
 * mark, where the drift line stops. Null when there is no drift to speak of.
 */
export function planDrift(lat, lng, { speedMs, towardsDegrees }, leadSeconds = DEFAULT_LEAD_S) {
  if (!(speedMs >= MIN_SPEED_MS) || !Number.isFinite(towardsDegrees)) return null;
  const leadMetres = speedMs * leadSeconds;
  const upDriftDegrees = turn(towardsDegrees + 180);
  return {
    start: destination(lat, lng, upDriftDegrees, leadMetres),
    end: destination(lat, lng, towardsDegrees, leadMetres),
    upDriftDegrees, leadMetres, leadSeconds, overMarkSeconds: (2 * MARK_RADIUS_M) / speedMs
  };
}
