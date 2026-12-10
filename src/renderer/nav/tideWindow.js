// A route's tide window, as on the phone (nav/TideWindow.kt): when the tide gives enough water over
// its shallowest charted point. The charted depth there plus the tide, both from the survey's datum,
// against the boat's draft + safety margin.

const STEP_MS = 5 * 60_000;

/**
 * When [chartDepthM] (metres below the survey's datum; negative where it dries) plus the tide is at
 * least [neededDepthM], between two times. tideAt(t) is the tide above the same datum, or null where
 * it isn't known: the window stops there. Null when the tide isn't known at the start. Answers
 * { fromMillis, knownUntilMillis, neededTideM, periods, highestTideM, highestAtMillis, lowestTideM,
 * alwaysClear, neverClear }, the periods being the times with enough water.
 */
export function tideWindow(chartDepthM, neededDepthM, fromMillis, toMillis, tideAt) {
  const needed = neededDepthM - chartDepthM;
  let hPrev = tideAt(fromMillis);
  if (hPrev === null) return null;
  let tPrev = fromMillis;
  let highest = hPrev;
  let highestAt = fromMillis;
  let lowest = hPrev;
  const periods = [];
  let openSince = hPrev >= needed ? fromMillis : null;
  let known = fromMillis;
  for (let t = fromMillis; t < toMillis;) {
    t = Math.min(t + STEP_MS, toMillis);
    const h = tideAt(t);
    if (h === null) break;
    known = t;
    if (h > highest) {
      highest = h;
      highestAt = t;
    }
    if (h < lowest) lowest = h;
    if ((hPrev >= needed) !== (h >= needed)) {
      // Where the tide crosses the needed height, between the two samples.
      const cross = tPrev + Math.trunc(((needed - hPrev) / (h - hPrev)) * (t - tPrev));
      if (h >= needed) openSince = cross;
      else {
        if (cross > openSince) periods.push({ startMillis: openSince, endMillis: cross });
        openSince = null;
      }
    }
    tPrev = t;
    hPrev = h;
  }
  // Clear at the start counts even when the tides stop straight after (the end of the saved
  // predictions): else that would read as never enough water.
  if (openSince !== null && (known > openSince || openSince === fromMillis)) periods.push({ startMillis: openSince, endMillis: known });
  return {
    fromMillis, knownUntilMillis: known, neededTideM: needed, periods, highestTideM: highest, highestAtMillis: highestAt, lowestTideM: lowest,
    alwaysClear: periods.length === 1 && periods[0].startMillis === fromMillis && periods[0].endMillis === known,
    neverClear: periods.length === 0
  };
}

/**
 * The water at each leg's shallowest charted point as the boat passes it. [points] are { leg,
 * chartDepthM, arrivalMillis, tideAt } (tideAt null without tides there). Answers the least water met
 * (worst), every pass with less than needed (short, worst first), and the legs with no tide known.
 */
export function passage(points, neededDepthM) {
  const known = [];
  const unknownLegs = [];
  for (const p of points) {
    const tide = p.tideAt ? p.tideAt(p.arrivalMillis) : null;
    if (tide === null) unknownLegs.push(p.leg);
    else known.push({ leg: p.leg, arrivalMillis: p.arrivalMillis, waterM: p.chartDepthM + tide });
  }
  known.sort((a, b) => a.waterM - b.waterM);
  return { worst: known[0] || null, short: known.filter((p) => p.waterM < neededDepthM), unknownLegs };
}
