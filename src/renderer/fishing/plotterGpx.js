// Writes what is on the chart as a GPX 1.1 file a chartplotter can load from an SD card, as on the
// phone (fishing/PlotterGpx.kt, fishing/PlotterLines.kt): points as waypoints, lines as tracks, each
// line its own named track ("20 m contour", "21.5 °C"). Plotters hold only so much, so lines are
// simplified (Douglas-Peucker, in metres) and the counts capped; what had to be left out is counted.
// Lines are lists of [lng, lat].

import { xmlEscape } from '../geo.js';
import { trace, isSpeck, stepFor } from '../map/depthContours.js';

/**
 * What the file may hold. These suit most plotters: a few hundred tracks of up to a couple of
 * thousand points (older Garmin units take 200 saved tracks, Lowrance and Simrad similar), and a
 * thousand waypoints. [toleranceM] is how far a simplified line may stray.
 */
const LIMITS = { maxWaypoints: 1000, maxTracks: 200, maxPointsPerTrack: 2000, maxTotalPoints: 30000, toleranceM: 2 };
const MAX_WIDENINGS = 12;
const METRES_PER_DEGREE = 111195;
/** The most contour depths one export takes. */
export const MAX_DEPTHS = 20;
const rad = (d) => (d * Math.PI) / 180;

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  if (length2 <= 0) return Math.hypot(px - ax, py - ay);
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / length2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The fewest of [points] that stay within [toleranceM] of the line. Ends are kept, so a closed line stays closed. */
export function simplify(points, toleranceM) {
  const n = points.length;
  if (n <= 2 || toleranceM <= 0) return points;
  // Metres on a flat sheet round the line's first point: fine for the few km a screen covers.
  const [lng0, lat0] = points[0];
  const perLng = METRES_PER_DEGREE * Math.cos(rad(lat0));
  const x = points.map((p) => (p[0] - lng0) * perLng);
  const y = points.map((p) => (p[1] - lat0) * METRES_PER_DEGREE);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distanceToSegment(x[i], y[i], x[a], y[a], x[b], y[b]);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > toleranceM) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** The part of a segment inside the box, as the fractions of the way along it where it enters and leaves; null for none. */
function clipSegment([x0, y0], [x1, y1], { west, south, east, north }) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, x0 - west], [dx, east - x0], [-dy, y0 - south], [dy, north - y0]]) {
    if (p === 0) {
      // Parallel to this edge: wholly outside it, or no limit from it.
      if (q < 0) return null;
    } else if (p < 0) {
      t0 = Math.max(t0, q / p);
    } else {
      t1 = Math.min(t1, q / p);
    }
  }
  // Only touching the box at a point (a corner) is not a part of the line inside it.
  return t1 > t0 ? [t0, t1] : null;
}

/**
 * The parts of a line inside the box { west, south, east, north }, cut exactly at its edges, so a
 * long segment crossing the screen with both ends off it is kept too.
 */
export function clip(points, box) {
  const runs = [];
  let run = null;
  for (let i = 0; i < points.length - 1; i++) {
    const part = clipSegment(points[i], points[i + 1], box);
    if (!part) {
      run = null;
      continue;
    }
    const at = (t) => [points[i][0] + t * (points[i + 1][0] - points[i][0]), points[i][1] + t * (points[i + 1][1] - points[i][1])];
    // Joined to the run so far only where this segment starts inside the box, where the last one ended.
    if (!run || part[0] > 0) {
      run = [at(part[0])];
      runs.push(run);
    }
    run.push(at(part[1]));
    if (part[1] < 1) run = null;
  }
  return runs;
}

/** A line's length in metres, near enough to rank lines by. */
function lengthOf(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += Math.hypot((points[i][0] - points[i - 1][0]) * METRES_PER_DEGREE * Math.cos(rad(points[i][1])), (points[i][1] - points[i - 1][1]) * METRES_PER_DEGREE);
  }
  return sum;
}

/** [lines] in the order they are wanted when not all can be kept: one from each group in turn, the longest first. */
export function byTurns(lines) {
  const groups = new Map();
  for (const line of lines) groups.set(line.group, [...(groups.get(line.group) || []), [lengthOf(line.points), line]]);
  for (const queue of groups.values()) queue.sort((a, b) => b[0] - a[0]);
  const out = [];
  for (let k = 0; out.length < lines.length; k++) for (const queue of groups.values()) if (queue[k]) out.push(queue[k][1]);
  return out;
}

/** Makes names unique, as some plotters refuse or overwrite a second one with the same name: "Ledge 22 m 2". */
function uniqueNames() {
  const used = new Set();
  return (name) => {
    const base = String(name || '').trim() || 'Mark';
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} ${n}`;
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

/**
 * The file: [points] { name, lat, lng, desc } (the first are kept when there are too many) and
 * [lines] { name, points, desc, group }, those kept chosen by [byTurns].
 * Answers { gpx, waypoints, tracks, trackPoints, leftOut }.
 */
export function buildPlotterGpx(points, lines, { description = '', ...limits } = {}) {
  const { maxWaypoints, maxTracks, maxPointsPerTrack, maxTotalPoints, toleranceM } = { ...LIMITS, ...limits };
  const keptPoints = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).slice(0, maxWaypoints);
  const candidates = lines.filter((l) => l.points.length >= 2);
  const wider = (t) => (t <= 0 ? 1 : t * 2);
  const fit = (line, tolerance) => {
    let out = simplify(line.points, tolerance);
    for (let t = tolerance, tries = 0; out.length > maxPointsPerTrack && tries < MAX_WIDENINGS; tries++) {
      t = wider(t);
      out = simplify(line.points, t);
    }
    return out;
  };
  // The lines to keep, most wanted first; written in the order given.
  const wanted = byTurns(candidates).slice(0, maxTracks);
  let tolerance = Math.max(0, toleranceM);
  let simplified = wanted.map((l) => fit(l, tolerance));
  for (let tries = 0; simplified.reduce((s, p) => s + p.length, 0) > maxTotalPoints && tries < MAX_WIDENINGS; tries++) {
    tolerance = wider(tolerance);
    simplified = wanted.map((l) => fit(l, tolerance));
  }
  // Still too many: the least wanted lines go.
  const chosen = new Map();
  let total = 0;
  wanted.forEach((line, k) => {
    if (total + simplified[k].length > maxTotalPoints) return;
    chosen.set(line, simplified[k]);
    total += simplified[k].length;
  });

  // Six places: about 10 cm.
  const at = (lat, lng) => `lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"`;
  const desc = (d) => (d ? `<desc>${xmlEscape(d)}</desc>` : '');
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="SeaBathy" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
      + 'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">'
  ];
  if (description) out.push(`  <metadata>${desc(description)}</metadata>`);
  const pointName = uniqueNames();
  for (const p of keptPoints) out.push(`  <wpt ${at(p.lat, p.lng)}><name>${xmlEscape(pointName(p.name))}</name>${desc(p.desc)}</wpt>`);
  const trackName = uniqueNames();
  for (const line of candidates) {
    if (!chosen.has(line)) continue;
    out.push(`  <trk><name>${xmlEscape(trackName(line.name))}</name>${desc(line.desc)}`, '    <trkseg>');
    for (const [lng, lat] of chosen.get(line)) out.push(`      <trkpt ${at(lat, lng)}/>`);
    out.push('    </trkseg>', '  </trk>');
  }
  out.push('</gpx>', '');
  return { gpx: out.join('\n'), waypoints: keptPoints.length, tracks: chosen.size, trackPoints: total, leftOut: points.length - keptPoints.length + candidates.length - chosen.size };
}

// ---------------------------------------------------------------- contour depths

const shown = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

/** The lines where a grid { values, cols, rows, lat(row), lng(col) } crosses [depthM] metres below the surface. */
export function contourAt({ values, cols, rows, lat, lng }, depthM) {
  if (!(depthM > 0)) return [];
  // Shifted so the depth wanted is 0, and traced with a step wider than any sea is deep, so 0 is the only level crossed.
  return trace(values.map((v) => v + depthM), cols, rows, 1e6, 0)
    .flatMap(({ lines }) => lines).filter((line) => !isSpeck(line)).map((line) => line.map(([x, y]) => [lng(x), lat(y)]));
}

/** Depths typed in [unit] ("10, 20, 30" or "10 20 30"), as metres: each once, shallowest first. "20m" reads as 20. */
export function parseDepths(text, unit) {
  const depths = text.split(/[,;\s]+/).map((part) => Number.parseFloat(part.replace(/[^\d.]/g, ''))).filter((v) => v > 0 && Number.isFinite(v));
  return [...new Set(depths)].sort((a, b) => a - b).slice(0, MAX_DEPTHS).map((v) => v / unit.perMetre);
}

export const depthsText = (depthsM, unit) => depthsM.map((d) => shown(d * unit.perMetre)).join(', ');
export const contourName = (depthM, unit) => `${shown(depthM * unit.perMetre)} ${unit.label} contour`;

/** Depths to suggest over water from [shallowM] to [deepM]: round numbers of [unit], about six of them. */
export function suggestDepths(shallowM, deepM, unit) {
  if (!(deepM > shallowM) || !(deepM > 0)) return [];
  const from = Math.max(0, shallowM) * unit.perMetre;
  const to = deepM * unit.perMetre;
  // Auto aims at about 16 lines; a plotter wants fewer.
  const auto = stepFor(-to, -from);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => s >= auto && (to - from) / s <= 6) || auto;
  const out = [];
  for (let v = (Math.floor(from / step) + 1) * step; v <= to && out.length < MAX_DEPTHS; v += step) out.push(v / unit.perMetre);
  return out;
}

// ---------------------------------------------------------------- sea conditions

/**
 * The sea conditions' map lines ([data], as drawn: features with "kind" and "label") named for a
 * plotter: "21.5 °C", "Band edge 21.5 °C", "Warm eddy edge +20 cm"; eddy middles as points.
 */
export function seaLines(data, temperatureLabel) {
  const lines = [];
  const points = [];
  for (const { properties: { kind, label = '' }, geometry } of data?.features || []) {
    if (geometry.type === 'LineString') {
      const name = kind === 'temp' || kind === 'minor' ? `${label.replace(/°$/, '').trim()} ${temperatureLabel}`
        : kind === 'band' ? `Band edge ${label.replace('°', ' °')}`
          : /^warm/.test(kind) ? `Warm eddy edge ${label}` : /^cold/.test(kind) ? `Cold eddy edge ${label}` : null;
      if (name && geometry.coordinates.length >= 2) lines.push({ name, points: geometry.coordinates });
    } else if (geometry.type === 'Point' && (kind === 'warm' || kind === 'cold')) {
      points.push({ name: `${kind === 'warm' ? 'Warm' : 'Cold'} eddy ${label.replace(/^[WC]/, '').trim()}`, lat: geometry.coordinates[1], lng: geometry.coordinates[0] });
    }
  }
  return { lines, points };
}
