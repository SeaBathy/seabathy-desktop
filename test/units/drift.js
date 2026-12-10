// The phone's DriftPlanTest, for the parts Desktop has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateDrift, planDrift, destination, compass } from '../../src/renderer/fishing/driftPlan.js';
import { distanceM } from '../../src/renderer/tides/store.js';

const [lat, lng] = [-27.25, 153.4];
const near = (a, b, within) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`);

test('the destination goes as far as asked', () => {
  near(distanceM(lat, lng, ...destination(lat, lng, 135, 500)), 500, 0.01);
  assert.ok(destination(0, 179.999, 90, 1000)[1] < -179.9);
});

test('the start is up-drift, and the drift line passes over the mark', () => {
  const plan = planDrift(lat, lng, { speedMs: 0.5, towardsDegrees: 60 }, 180);
  assert.equal(plan.upDriftDegrees, 240);
  assert.equal(plan.leadMetres, 90);
  near(distanceM(lat, lng, ...plan.start), 90, 0.01);
  near((plan.start[0] + plan.end[0]) / 2, lat, 1e-7);
  near((plan.start[1] + plan.end[1]) / 2, lng, 1e-7);
  assert.ok(plan.start[0] < lat && plan.start[1] < lng);
  // 40 m across the mark at half a metre a second.
  assert.equal(plan.overMarkSeconds, 80);
});

test('no drift, no plan', () => {
  for (const [speedMs, towardsDegrees] of [[0, 0], [0.01, 90], [0.5, NaN]]) assert.equal(planDrift(lat, lng, { speedMs, towardsDegrees }), null);
});

test('the forecast estimate is the current plus a share of the wind', () => {
  // Current 0.3 m/s to the north, wind 10 m/s blowing to the east (a westerly).
  const d = estimateDrift([0, 0.3], [10, 0], 0.04);
  near(d.speedMs, 0.5, 1e-9);
  near(d.towardsDegrees, 53.13, 0.01);
  near(estimateDrift([-0.2, 0], [0, 0]).towardsDegrees, 270, 1e-9);
  assert.deepEqual([359, 20, 135, -90].map(compass), ['N', 'NNE', 'SE', 'W']);
});
