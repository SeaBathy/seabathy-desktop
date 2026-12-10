// The phone's StructureFinderTest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findStructure, describeMark, markName, depthBands, inBand, roundingStep, Kind } from '../../src/renderer/fishing/structureFinder.js';
import { DepthUnit } from '../../src/renderer/nav/units.js';

const size = 160;
const lat = (y) => -27 - y * 1e-4;
const lng = (x) => 150 + x * 1e-4;
const col = (m) => (m.lng - 150) / 1e-4;
const row = (m) => (-27 - m.lat) / 1e-4;
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} is not within ${d} of ${b}`);
const grid = (depth, side = size) => Float32Array.from({ length: side * side }, (_, i) => depth(i % side, Math.floor(i / side)));
const bump = (x, y, cx, cy, height, sigma) => height * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma * sigma));
const find = (values, options, side = size, cell = 10) => findStructure({ values, cols: side, rows: side, cellX: cell, cellY: cell, lat, lng }, options);
/** The same numbers every run. */
function random(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

test('a bump on a flat seabed is a pinnacle, with its top and how far it rises', () => {
  const { marks } = find(grid((x, y) => -30 + bump(x, y, 60, 80, 5, 3)));
  assert.equal(marks.length, 1);
  const [m] = marks;
  assert.equal(m.kind, Kind.PINNACLE);
  near(col(m), 60, 0.5);
  near(row(m), 80, 0.5);
  near(m.depthM, 25, 0.01);
  near(m.reliefM, 5, 0.8);
  assert.equal(describeMark(m, DepthUnit.METRES), `Pinnacle, rises ${m.reliefM.toFixed(1)} m, top 25 m`);
});

test('a dip is a hole', () => {
  const { marks: [m, ...rest] } = find(grid((x, y) => -30 - bump(x, y, 100, 50, 4, 3)));
  assert.equal(rest.length, 0);
  assert.equal(m.kind, Kind.HOLE);
  near(col(m), 100, 0.5);
  near(m.depthM, 34, 0.01);
});

test('a step between two levels is one ledge, and its top edge is no pinnacle', () => {
  const r = random(7);
  const { marks } = find(grid((x) => (x < 80 ? -20 : x > 81 ? -30 : -20 - ((x - 79) * 10) / 3) + (r() - 0.5) * 0.1));
  assert.equal(marks.length, 1);
  const [m] = marks;
  assert.equal(m.kind, Kind.LEDGE);
  near(col(m), 80.5, 3);
  near(m.reliefM, 10, 1.5);
  near(m.depthM, 20, 0.5);
  near(m.otherDepthM, 30, 0.5);
  assert.ok(m.lengthM > 1000);
});

test('noise on a flat or evenly sloping seabed finds nothing', () => {
  const r = random(1);
  assert.equal(find(grid(() => -30 + (r() - 0.5) * 0.8)).marks.length, 0);
  assert.equal(find(grid((x) => -10 - x * 0.3 + (r() - 0.5) * 0.6)).marks.length, 0);
});

test('a bump too small for the depth or the rounding is left out, and so is one bad sounding', () => {
  assert.equal(find(grid((x, y) => -60 + bump(x, y, 80, 80, 1.2, 3))).marks.length, 0);
  const rounded = grid((x, y) => Math.round(-20 + bump(x, y, 80, 80, 1.4, 3)));
  assert.equal(find(rounded).marks.length, 0);
  assert.equal(roundingStep(rounded, size, size), 1);
  const spike = grid(() => -30);
  spike[80 * size + 80] = -20;
  assert.equal(find(spike).marks.length, 0);
});

test('no depths and land are skipped, and nothing is marked at their edge', () => {
  const { marks } = find(grid((x, y) => (x < 50 ? NaN : x < 60 ? 2 : -5 - (x - 60) * 0.2 + bump(x, y, 120, 80, 6, 3))));
  assert.equal(marks.length, 1);
  assert.equal(marks[0].kind, Kind.PINNACLE);
  near(col(marks[0]), 120, 1);
  assert.equal(find(grid(() => NaN)).marks.length, 0);
});

test('a big grid is averaged down, and the top still comes from the full grid', () => {
  const { marks, cellMetres } = find(grid((x, y) => -40 + bump(x, y, 450, 300, 8, 12), 900), {}, 900, 2);
  near(cellMetres, 6, 1e-9);
  assert.equal(marks.length, 1);
  near(marks[0].depthM, 32, 0.01);
  near(col(marks[0]), 450, 0.5);
  near(row(marks[0]), 300, 0.5);
});

test('marks are kept only where asked, best first', () => {
  const values = grid((x, y) => -30 + bump(x, y, 40, 40, 3, 3) + bump(x, y, 120, 120, 6, 3));
  const both = find(values).marks;
  assert.equal(both.length, 2);
  near(col(both[0]), 120, 0.5);
  const west = find(values, { within: (_, ln) => ln < 150.008 }).marks;
  assert.equal(west.length, 1);
  near(col(west[0]), 40, 0.5);
});

test('depth bands and wording follow the depth unit', () => {
  const bands = depthBands(DepthUnit.METRES);
  assert.deepEqual(bands.map((b) => b.label), ['All depths', 'Shallower than 10 m', '10 to 20 m', '20 to 40 m', '40 to 80 m', 'Deeper than 80 m']);
  assert.equal(depthBands(DepthUnit.FEET)[1].label, 'Shallower than 30 ft');
  const pinnacle = { kind: Kind.PINNACLE, depthM: 18, otherDepthM: 25, reliefM: 7 };
  assert.deepEqual(bands.map((b) => inBand(b, pinnacle)), [true, false, true, true, false, false]);
  const ledge = { kind: Kind.LEDGE, depthM: 22, reliefM: 6, otherDepthM: 28 };
  assert.equal(describeMark(ledge, DepthUnit.METRES), 'Ledge, drops 6.0 m, 22 to 28 m');
  assert.equal(describeMark(ledge, DepthUnit.FEET), 'Ledge, drops 19.7 ft, 72 to 92 ft');
  assert.equal(markName(ledge, DepthUnit.METRES), 'Ledge 22 m');
});
