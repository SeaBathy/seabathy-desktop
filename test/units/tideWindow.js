// The phone's TideWindowTest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tideWindow, passage } from '../../src/renderer/nav/tideWindow.js';

const HOUR = 3_600_000;
const period = Math.trunc(12.42 * HOUR);
const from = 1_800_000_000_000;
/** A plain tide above the survey's datum: 0.5 m to 2.5 m, high at [from]. */
const tide = (t) => 1.5 + Math.cos((2 * Math.PI * (t - from)) / period);
const near = (a, b, within) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`);

test('clear while the tide is above what the draft needs', () => {
  // Charted 1.0 m, needs 2.0 m: a tide of 1.0 m or more, i.e. cos >= -0.5.
  const r = tideWindow(1, 2, from, from + 48 * HOUR, tide);
  assert.equal(r.neededTideM, 1);
  assert.equal(r.alwaysClear || r.neverClear, false);
  const third = Math.trunc((Math.acos(-0.5) / (2 * Math.PI)) * period);
  assert.equal(r.periods[0].startMillis, from);
  near(r.periods[0].endMillis, from + third, 60_000);
  near(r.periods[1].startMillis, from + period - third, 60_000);
  // Four lows in two days, so four breaks: five clear spells, the last still open.
  assert.equal(r.periods.length, 5);
  assert.equal(r.periods[4].endMillis, from + 48 * HOUR);
  for (const p of r.periods) assert.ok(tide((p.startMillis + p.endMillis) / 2) >= 1);
  near(r.highestTideM, 2.5, 0.01);
  near(r.lowestTideM, 0.5, 0.01);
});

test('deep enough at any tide, and never enough', () => {
  assert.ok(tideWindow(5, 2, from, from + 24 * HOUR, tide).alwaysClear);
  const r = tideWindow(0.2, 3, from, from + 24 * HOUR, tide);
  assert.ok(r.neverClear);
  near(r.highestTideM, 2.5, 0.01);
});

test('a drying bank needs the tide to cover it first', () => {
  const r = tideWindow(-0.5, 1.5, from, from + 24 * HOUR, tide);
  assert.equal(r.neededTideM, 2);
  for (const p of r.periods) assert.ok(p.endMillis - p.startMillis < period / 2);
});

test('stops where the tides do', () => {
  const end = from + 10 * HOUR;
  const r = tideWindow(1, 2, from, from + 48 * HOUR, (t) => (t > end ? null : tide(t)));
  assert.ok(r.knownUntilMillis <= end && r.knownUntilMillis > end - 10 * 60_000);
  assert.ok(r.periods.every((p) => p.endMillis <= r.knownUntilMillis));
  assert.equal(tideWindow(1, 2, from, from + HOUR, () => null), null);
});

test('enough water now with the tides ending straight after is not a warning', () => {
  const r = tideWindow(1, 2, from, from + 48 * HOUR, (t) => (t === from ? tide(t) : null));
  assert.ok(r.alwaysClear && !r.neverClear);
  const low = from + Math.trunc(period / 2);
  assert.ok(tideWindow(1, 2, low, low + 48 * HOUR, (t) => (t === low ? tide(t) : null)).neverClear);
});

test("each leg's shallow point is checked at its own time", () => {
  const points = [
    { leg: 1, chartDepthM: 4, arrivalMillis: from, tideAt: tide },
    { leg: 2, chartDepthM: 1.2, arrivalMillis: from + period / 2, tideAt: tide },
    { leg: 3, chartDepthM: 1, arrivalMillis: from + period, tideAt: tide },
    { leg: 4, chartDepthM: 0.5, arrivalMillis: from + period, tideAt: null }
  ];
  const p = passage(points, 2);
  // Leg 2 at low water: 1.2 + 0.5 = 1.7 m, the least met, and short of 2.0 m.
  assert.equal(p.worst.leg, 2);
  near(p.worst.waterM, 1.7, 1e-6);
  assert.deepEqual(p.short.map((s) => s.leg), [2]);
  assert.deepEqual(p.unknownLegs, [4]);
  const later = passage(points.slice(0, 3).map((q) => ({ ...q, arrivalMillis: q.arrivalMillis + period / 4 })), 2);
  assert.equal(later.short.length, 0);
  assert.equal(later.worst.leg, 3);
  assert.deepEqual(passage([points[3]], 2), { worst: null, short: [], unknownLegs: [4] });
});
