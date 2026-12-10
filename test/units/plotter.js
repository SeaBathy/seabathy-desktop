// The phone's PlotterGpxTest and PlotterLinesTest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlotterGpx, simplify, clip, byTurns, contourAt, parseDepths, depthsText, suggestDepths, contourName, seaLines, MAX_DEPTHS } from '../../src/renderer/fishing/plotterGpx.js';
import { DepthUnit } from '../../src/renderer/nav/units.js';

const line = (n, { km = 2, lat = -27.3 } = {}) => Array.from({ length: n }, (_, k) => [153.3 + (k * (km / 100)) / n, lat + (k % 2 ? 1e-6 : 0)]);
const names = (gpx, tag) => [...gpx.matchAll(new RegExp(`<${tag}[^>]*><name>([^<]*)`, 'g'))].map((m) => m[1]);
const tidy = (runs) => runs.map((r) => r.map((p) => p.map((v) => Math.round(v * 1e9) / 1e9)));
const box = (west, south, east, north) => ({ west, south, east, north });

test('points are waypoints and lines are named tracks', () => {
  const built = buildPlotterGpx(
    [{ name: 'Pinnacle 18 m', lat: -27.25, lng: 153.4, desc: 'Rises 4.2 m & more <check>' }],
    [{ name: '20 m contour', points: [[153.3, -27.3], [153.31, -27.31], [153.32, -27.3]] }, { name: '21.5 °C', points: line(3) }],
    { description: 'From SeaBathy' }
  );
  assert.match(built.gpx, /<wpt lat="-27.250000" lon="153.400000"><name>Pinnacle 18 m<\/name><desc>Rises 4.2 m &amp; more &lt;check&gt;<\/desc>/);
  assert.deepEqual(names(built.gpx, 'trk'), ['20 m contour', '21.5 °C']);
  assert.deepEqual([built.waypoints, built.tracks, built.leftOut], [1, 2, 0]);
  assert.match(built.gpx, /<metadata><desc>From SeaBathy<\/desc><\/metadata>/);
});

test('a second line or point with the same name gets a number', () => {
  const { gpx } = buildPlotterGpx([{ name: 'Ledge 22 m', lat: 0, lng: 0 }, { name: 'ledge 22 m', lat: 0, lng: 0.0001 }], [{ name: '20 m contour', points: line(2) }, { name: '20 m contour', points: line(2, { lat: -27.4 }) }]);
  assert.deepEqual([...names(gpx, 'wpt'), ...names(gpx, 'trk')], ['Ledge 22 m', 'ledge 22 m 2', '20 m contour', '20 m contour 2']);
});

test('a nearly straight line is simplified to its ends, and a corner is kept', () => {
  const straight = line(500);
  assert.deepEqual(simplify(straight, 1), [straight[0], straight[499]]);
  assert.equal(simplify([[153, -27], [153.0005, -27], [153.001, -27], [153.001, -27.0005], [153.001, -27.001]], 5).length, 3);
});

test('the counts are capped and what is left out is counted', () => {
  const many = Array.from({ length: 30 }, (_, k) => ({ name: `Line ${k}`, points: line(50, { lat: -27 - k * 0.01 }) }));
  const points = Array.from({ length: 12 }, (_, k) => ({ name: `P${k}`, lat: -27, lng: 153 + k * 0.001 }));
  const built = buildPlotterGpx(points, many, { maxWaypoints: 10, maxTracks: 20, maxPointsPerTrack: 1000, maxTotalPoints: 5000, toleranceM: 0 });
  assert.deepEqual([built.waypoints, built.tracks, built.leftOut], [10, 20, 12]);
  // Over the total: lines are simplified harder rather than dropped.
  const busy = Array.from({ length: 5 }, (_, k) => ({ name: `Busy ${k}`, points: Array.from({ length: 2000 }, (_x, i) => [153 + i * 1e-5, -27 + k * 0.01 + Math.sin(i * 0.3) * 2e-4]) }));
  const capped = buildPlotterGpx([], busy, { maxPointsPerTrack: 500, maxTotalPoints: 1500, toleranceM: 0.5 });
  assert.equal(capped.tracks, 5);
  assert.ok(capped.trackPoints <= 1500);
  assert.equal(capped.gpx.match(/<trkpt /g).length, capped.trackPoints);
  assert.equal(buildPlotterGpx([], [{ name: 'Dot', points: [[153, -27]] }]).tracks, 0);
});

test('lines are cut exactly at the edge of the screen', () => {
  const points = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
  assert.deepEqual(clip(points, box(0.5, -1, 3.5, 1)), [[[0.5, 0], [1, 0], [2, 0], [3, 0], [3.5, 0]]]);
  assert.deepEqual(tidy(clip([[0, 0], [1, 5], [2, 0]], box(-1, -1, 3, 1))), [[[0, 0], [0.2, 1]], [[1.8, 1], [2, 0]]]);
  assert.deepEqual(clip(points, box(10, 10, 11, 11)), []);
  // Both ends off the screen, corner to corner, round it, beside it and touching a corner.
  const screen = box(0, 0, 4, 1);
  assert.deepEqual(tidy(clip([[-1, 0.5], [5, 0.5]], screen)), [[[0, 0.5], [4, 0.5]]]);
  assert.deepEqual(tidy(clip([[-1, -1], [5, 2]], screen)), [[[1, 0], [3, 1]]]);
  assert.deepEqual(clip([[-1, -1], [5, -1], [5, 2], [-1, 2], [-1, -1]], screen), []);
  assert.deepEqual(clip([[-1, 3], [5, 1.5]], screen), []);
  assert.deepEqual(clip([[-1, 1], [1, -1]], screen), []);
  assert.deepEqual(tidy(clip([[1, -1], [3, -1], [3, 2], [1, 2], [1, -1]], screen)), [[[3, 0], [3, 1]], [[1, 1], [1, 0]]]);
});

test("the track cap is shared between kinds of line, so zone edges aren't crowded out", () => {
  const contours = Array.from({ length: 300 }, (_, k) => ({ name: '20 m contour', points: line(5, { lat: -27 - k * 0.001 }), group: 'contours' }));
  const zones = Array.from({ length: 20 }, (_, k) => ({ name: `No-take: Reef ${k}`, points: line(5, { lat: -28 - k * 0.001 }), group: 'zones' }));
  const built = buildPlotterGpx([], [...contours, ...zones], { maxTracks: 200 });
  assert.deepEqual([built.tracks, built.leftOut], [200, 120]);
  const written = names(built.gpx, 'trk').map((n) => n.startsWith('No-take'));
  assert.equal(written.filter(Boolean).length, 20);
  assert.ok(written.indexOf(true) > written.lastIndexOf(false));
  const of = (name, km, group) => ({ name, points: line(3, { km }), group });
  assert.deepEqual(byTurns([of('Short', 0.1, 'a'), of('Long', 5, 'a'), of('Other', 2, 'b')]).map((l) => l.name), ['Long', 'Other', 'Short']);
});

test('a contour is traced at exactly the depth asked for, in degrees', () => {
  const cols = 50;
  const rows = 20;
  const grid = { values: Float32Array.from({ length: cols * rows }, (_, i) => -(5 + (i % cols))), cols, rows, lat: (y) => -27 - y * 1e-3, lng: (x) => 153 + x * 1e-3 };
  const lines = contourAt(grid, 20);
  assert.equal(lines.length, 1);
  for (const [x] of lines[0]) assert.ok(Math.abs(x - 153.015) < 1e-9);
  assert.equal(contourAt(grid, 80).length, 0);
  assert.equal(contourAt(grid, 0).length, 0);
});

test('depths are typed in the depth unit and kept as metres, and suggested in round numbers', () => {
  assert.deepEqual(parseDepths('30, 10;20 20 nonsense', DepthUnit.METRES), [10, 20, 30]);
  assert.deepEqual(parseDepths('20m 40 m', DepthUnit.METRES), [20, 40]);
  const feet = parseDepths('60 ft, 100', DepthUnit.FEET);
  assert.ok(Math.abs(feet[0] - 18.288) < 1e-5);
  assert.equal(depthsText(feet, DepthUnit.FEET), '60, 100');
  assert.deepEqual(parseDepths('', DepthUnit.METRES), []);
  assert.equal(parseDepths(Array.from({ length: 40 }, (_, i) => i + 1).join(), DepthUnit.METRES).length, MAX_DEPTHS);
  assert.deepEqual(suggestDepths(4, 48, DepthUnit.METRES), [10, 20, 30, 40]);
  assert.deepEqual(suggestDepths(120, 900, DepthUnit.METRES), [200, 400, 600, 800]);
  assert.deepEqual(suggestDepths(20, 20, DepthUnit.METRES), []);
  assert.equal(contourName(18.288, DepthUnit.FEET), '60 ft contour');
});

test("the sea conditions' lines are named for a plotter", () => {
  const f = (kind, label, coordinates, type = 'LineString') => ({ type: 'Feature', properties: { kind, label }, geometry: { type, coordinates } });
  const two = [[153.1, -27.1], [153.2, -27.2]];
  const { lines, points } = seaLines({ features: [f('temp', '21.5°', two), f('minor', '21.25°', two), f('band', '22.0°C', two), f('cold_light', '-20 cm', two), f('warm', 'W +25', [153.3, -27.3], 'Point'), f('temp', '20°', [two[0]])] }, '°C');
  assert.deepEqual(lines.map((l) => l.name), ['21.5 °C', '21.25 °C', 'Band edge 22.0 °C', 'Cold eddy edge -20 cm']);
  assert.deepEqual(points, [{ name: 'Warm eddy +25', lat: -27.3, lng: 153.3 }]);
});
