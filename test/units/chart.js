// The phone's ChartLevelsTest, ChartTilesTest and CoastlineTest, for the parts Desktop has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SpecError, SHALLOW, WHITE, defaultsFor, normalised, lineDepths, plan, colourAt, parseCustom, label, soundingLabel, hex } from '../../src/renderer/chart/levels.js';
import { canvasPixel, firstAbove, lookFor, looksInland, ringOnTile, segments, smoothed, soundings } from '../../src/renderer/chart/tiles.js';
import { isLand, parseLand, ringsNear, worldX, worldY } from '../../src/renderer/chart/coastline.js';
import { chartGeoJson, readRange } from '../../src/renderer/features/chart.js';

/** The soft style in metres, its fine lines waiting until zoomed in close. */
const spec = (changes = {}) => ({ ...defaultsFor('METRES'), fineLines: 'CLOSE', ...changes });
const oneTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

// ---------------------------------------------------------------- the lines

test('auto is a line every metre in the shallows, and widens as on a paper chart', () => {
  assert.deepEqual(lineDepths(spec(), 70), [...oneTo(50), 55, 60, 65, 70]);
  const deep = lineDepths(spec(), 1200);
  for (const [there, not] of [[210, 205], [550, 510], [1100, 1050]]) assert.ok(deep.includes(there) && !deep.includes(not));
});

test('a spacing gives its multiples, and a list exactly its depths', () => {
  assert.deepEqual(lineDepths(spec({ lines: '5' }), 22), [5, 10, 15, 20]);
  assert.deepEqual(lineDepths(spec({ lines: '2, 5, 10, 20, 50' }), 30), [2, 5, 10, 20]);
  assert.deepEqual(lineDepths(spec({ lines: '10 5;2m' }), 30), [2, 5, 10]);
  assert.ok(lineDepths(spec({ lines: '2', widerInDeep: false }), 80).includes(62));
  assert.deepEqual(lineDepths(spec({ lines: '5', linesFrom: 10, linesTo: 30 }), 100), [10, 15, 20, 25, 30]);
  assert.deepEqual(lineDepths(defaultsFor('FEET'), 16), [5, 10, 15]);
  assert.deepEqual(lineDepths(defaultsFor('FATHOMS'), 3.5), [1, 2, 3]);
});

test('settings that cannot make a chart say why', () => {
  for (const lines of ['five', '0', '-2', 'm']) assert.throws(() => lineDepths(spec({ lines }), 50), (e) => e instanceof SpecError && e.message.startsWith('Lines every'));
  assert.throws(() => lineDepths(spec({ lines: '0.1', widerInDeep: false }), 1000), /wider spacing/);
  assert.throws(() => lookFor(spec(), 30, 2), /no water/);
});

test('every 5 m is bold, and so are the wider lines in deep water', () => {
  const { levels } = plan(spec(), -2, 70);
  const at = (d) => levels.find((l) => l.depth === d);
  assert.deepEqual([5, 3, 55, 0].map((d) => at(d).bold), [true, false, true, true]);
  assert.deepEqual([3, 5].map((d) => at(d).fine), [true, false]);
});

// ---------------------------------------------------------------- the colours

test('the soft style steps at every line and is white from 20 m', () => {
  const { bands, levels } = plan(spec(), -3, 40);
  assert.deepEqual(bands.slice(0, 3), [{ from: -Infinity, colour: 0xffef73 }, { from: 0, colour: 0x9ccd00 }, { from: 1.5, colour: 0x20b4fc }]);
  assert.deepEqual(bands.at(-1), { from: 20, colour: WHITE });
  const reds = bands.filter((b) => b.from >= 1.5).map((b) => b.colour >> 16);
  assert.deepEqual(reds, [...reds].sort((a, b) => a - b));
  for (const band of bands.slice(1)) assert.ok(levels.some((l) => l.depth === band.from), `no line at ${band.from}`);
});

test('the paper style has its four bands, each on a line', () => {
  const { bands, levels } = plan(spec({ colours: 'PAPER', lines: '5' }), 0.5, 30);
  assert.deepEqual(bands.slice(1).map((b) => b.from), [0, 1.5, 2, 5, 10]);
  assert.equal(colourAt(bands, 25), 0xd4eaee);
  assert.ok(levels.some((l) => l.depth === 2));
  assert.equal(bands[0].colour, null); // no ground above zero, so no land colour
});

test('the safety depth, the highlight and water left clear', () => {
  const safe = plan(spec({ safetyDepth: 4 }), -1, 30);
  assert.deepEqual([3, 1].map((d) => colourAt(safe.bands, d)), [SHALLOW, 0x9ccd00]);
  assert.notEqual(colourAt(safe.bands, 4.5), SHALLOW);
  assert.ok(safe.levels.find((l) => l.depth === 4).safety);
  const lit = plan(spec({ highlightFrom: 10, highlightTo: 20 }), -1, 40).bands;
  assert.equal(colourAt(lit, 15), 0xffb347);
  assert.notEqual(colourAt(lit, 25), 0xffb347);
  const clear = plan(spec({ lines: '5', linesTo: 20, onlyWithinLines: true }), -1, 60).bands;
  assert.equal(colourAt(clear, 30), null);
  for (const d of [12, 1, 3]) assert.notEqual(colourAt(clear, d), null);
  const none = plan(spec({ areas: false }), -1, 20);
  assert.ok(!none.bands.length && none.levels.length);
});

test('zoomed out the colours step only at the bold lines', () => {
  assert.deepEqual(plan(spec(), -1, 30).zoomedOutBands.filter((b) => b.from >= 1.5).map((b) => b.from), [1.5, 5, 10, 15, 20]);
  assert.equal(plan(spec({ fineLines: 'ALWAYS' }), -1, 30).zoomedOutBands, null);
});

test('custom colours are read, with the drying strip as min', () => {
  assert.deepEqual(parseCustom('min:83B295, 0:73b6ef, 5:#BAD5E1'), { drying: 0x83b295, water: [{ from: 0, colour: 0x73b6ef }, { from: 5, colour: 0xbad5e1 }] });
  for (const bad of ['5-BAD5E1', '5:BAD5', 'deep:BAD5E1']) assert.throws(() => parseCustom(bad), /^Error: Custom colours|Custom colours/);
});

test('depths, ranges and colours are written and read', () => {
  assert.deepEqual([5, 1.5, 0.25].map(label), ['5', '1.5', '0.25']);
  // Soundings to a tenth, never rounded deeper.
  assert.deepEqual([4.39, 5.04, 31.9].map(soundingLabel), ['4.3', '5', '31']);
  assert.equal(hex(0x0a0b0c), '#0A0B0C');
  assert.equal(canvasPixel(0x112233), 0xff332211);
  assert.equal(canvasPixel(null), 0);
  assert.deepEqual(['', '10-20', '30 - 20 m', '15', '5-5', 'deep', '-5'].map(readRange), [[0, 0], [10, 20], [20, 30], [0, 15], null, null, null]);
});

test('a damaged save is put right', () => {
  assert.deepEqual(normalised(undefined), defaultsFor('METRES'));
  const fixed = normalised({ unit: 'FEET', lines: ' ', boldEvery: 0, whiteFrom: null, colours: 'PLAID', smoothing: 9, linesTo: -3, land: false });
  assert.deepEqual(fixed, { ...defaultsFor('FEET'), smoothing: 2, land: false });
});

// ---------------------------------------------------------------- the tiles

const traced = (grid, w, h, heights) => {
  const out = [];
  segments(Float32Array.from(grid), w, h, heights, (...s) => out.push(s));
  return out;
};

test('lines fall where the depth does', () => {
  const slope = traced([-1, -5, -9, -1, -5, -9, -1, -5, -9], 3, 3, [-3]);
  assert.deepEqual(slope.map(([, x1, , x2]) => [x1, x2]), [[0.5, 0.5], [0.5, 0.5]]);
  const many = traced([-1, -2, -1, -2], 2, 2, [-50, -20, -10, -1.5, -0.5, 10]);
  assert.deepEqual(many.map(([k]) => k), [3]);
  assert.deepEqual(traced([-1, NaN, -5, -5], 2, 2, [-3]), []);
  assert.equal(traced([-3, -5, -3, -5], 2, 2, [-3]).length, 1);
  assert.deepEqual([-20, -10, -3, 0].map((v) => firstAbove([-10, -5, -1], v)), [0, 1, 2, 3]);
});

test('at a saddle the middle says which corners join', () => {
  // Top left and bottom right are shallow. With the middle shallow too they join, so each line
  // cuts off a deep corner: one round the top right, one round the bottom left.
  const round = (grid) => traced(grid, 2, 2, [-3]).map(([, x1, y1, x2, y2]) => `${(x1 + x2) / 2 > 0.5 ? 'right' : 'left'} ${(y1 + y2) / 2 > 0.5 ? 'bottom' : 'top'}`).sort();
  assert.deepEqual(round([-1, -4, -4, -1]), ['left bottom', 'right top']);
  assert.deepEqual(round([-1, -9, -9, -1]), ['left top', 'right bottom']);
});

test('smoothing never makes water deeper', () => {
  const bumpy = Float32Array.from([-9, -9, -9, -9, -2, NaN, -9, -9, -9]);
  const out = smoothed(bumpy, 3, 3, 3);
  bumpy.forEach((v, i) => assert.ok(Number.isNaN(v) ? Number.isNaN(out[i]) : out[i] >= v));
  assert.equal(out[4], -2);
  assert.ok(out[0] > -9);
  assert.equal(smoothed(bumpy, 3, 3, 0), bumpy);
});

test('soundings take the shallowest water and skip the shore', () => {
  const grid = new Float32Array(36).fill(-10);
  grid[2 * 6 + 2] = -2; // cell 1, 1 of the part inside the margin
  grid[4 * 6 + 4] = 0.5;
  const found = soundings(grid, 6, 1, 4, 4, 2);
  assert.deepEqual(found.map(({ x, y, height }) => [x, y, height]), [[1, 1, -2], [2, 0, -10], [0, 2, -10]]);
});

// ---------------------------------------------------------------- the coast

const ring = (points) => ({ x: Float64Array.from(points, (p) => p[0]), y: Float64Array.from(points, (p) => p[1]) });
const coast = parseLand(new Uint8Array(readFileSync('src/data/australia_coast.land')));
const onLand = (lng, lat) => isLand(coast, worldX(lng), worldY(lat));

test('the built-in coastline knows land from sea', () => {
  assert.ok(coast.length > 1000);
  // Hobart's city centre and Mackay's are land; Hardy Reef, off the Whitsundays, and the Coral Sea are not.
  assert.deepEqual([[147.3257, -42.8826], [149.1866, -21.1434], [150, -19.75], [152, -18]].map((p) => onLand(...p)), [true, true, false, false]);
  assert.equal(ringsNear(coast, 165, -30, 166, -29).length, 0);
  assert.throws(() => parseLand(new TextEncoder().encode('NOTALAND00000000')), /not a coastline/);
});

test('leaving out far points changes nothing on the tile', () => {
  // A jagged ring far bigger than the tile, crossing it at a slant.
  const points = Array.from({ length: 400 }, (_, i) => {
    const a = (i / 400) * 2 * Math.PI;
    const r = 900 + 180 * Math.sin(17 * a) + 60 * Math.cos(41 * a);
    return [r * Math.cos(a) - 700, r * Math.sin(a) + 60];
  });
  const kept = ringOnTile(ring(points), 1, 0, 0, 256);
  assert.ok(kept.length / 2 < 200);
  const fewer = ring(Array.from({ length: kept.length / 2 }, (_, i) => [kept[2 * i], kept[2 * i + 1]]));
  let inside = 0;
  for (let y = 0.5; y < 256; y += 5) {
    for (let x = 0.5; x < 256; x += 5) {
      const was = isLand([ring(points)], x, y);
      inside += was;
      assert.equal(isLand([fewer], x, y), was);
    }
  }
  assert.ok(inside > 100 && inside < 2500);
});

const model = (west, south, east, north, values, cols, rows) => ({ values: Float32Array.from(values), cols, rows, bbox: [west, south, east, north], crs: { toLonLat: (x, y) => [x, y] } });

test('a dam is told from the sea', () => {
  const at = (west, south, east, north) => looksInland(model(west, south, east, north, new Array(100).fill(-5), 10, 10), { west, south, east, north }, coast);
  assert.equal(at(148.2, -21.2, 148.3, -21.1), true); // inland from Mackay
  assert.equal(at(149.3, -21.2, 149.5, -21.0), false);
});

test('a saved copy has the lines where they are, and the soundings', () => {
  // Depths of 0 to 18 m, 2 m deeper each column eastward.
  const sea = model(150, -20, 151, -19, Array.from({ length: 100 }, (_, i) => -2 * (i % 10)), 10, 10);
  const look = lookFor(spec({ lines: '5', soundings: true, smoothing: 0, dryingStrip: 0 }), 0, -18);
  const { features, credit } = chartGeoJson(look, sea, 'Someone');
  const five = features.find((f) => f.properties.depth === 5);
  assert.ok(five.properties.bold && five.geometry.coordinates.every(([lng]) => Math.abs(lng - 150.3) < 1e-6));
  assert.equal(credit, 'Someone');
  assert.ok(features.some((f) => f.geometry.type === 'Point' && f.properties.sounding > 0));
});
