// Finds likely fishing structure in a grid of chart depths, as on the phone
// (fishing/StructureFinder.kt): pinnacles and bommies (highs standing clear of the seabed round
// them), ledges and drop-offs (steep runs between two levels) and holes (lows). The sums follow
// NOAA's Benthic Terrain Modeler: the bathymetric position index (how far a cell sits above or
// below the mean of a ring round it) at a fine and a broad scale, and the slope.
//
// An automatic guess from the depths, nothing more. It leaves out what the data can't really
// show: bumps within the roughness of the seabed round them or within a step of the depths' own
// rounding, single-cell spikes, a high that is only the top of a slope, and anything at the edge
// of the depths or beside land (land and drying cells count as no depth).

import { slopeDegrees } from '../geotiff/depth.js';

export const Kind = { PINNACLE: 'PINNACLE', LEDGE: 'LEDGE', HOLE: 'HOLE' };

/** The most cells along a side of the grid worked on: bigger grids are averaged down to it. */
export const MAX_SIDE = 320;
export const MAX_MARKS = 40;
/** A ledge dropping this far or more is called a drop-off. */
const DROP_OFF_M = 10;
/** The fine scale, in cells: a high must be the highest within this many cells. */
const R_FINE = 3;
/** The broad ring the seabed round a mark is measured on, in cells. */
const R_RING_IN = 4;
const R_RING_OUT = 12;
/** The least relief that counts: this many metres, this share of the depth, this many times the
 * seabed's ordinary roughness and this many steps of the depths' rounding, whichever is most. */
const MIN_RELIEF_M = 1;
const DEPTH_SHARE = 0.03;
const ROUGHNESS_TIMES = 4;
const ROUNDING_STEPS = 2;
/** A high's neighbours must stand at least this share of its relief clear too: not a lone spike. */
const SUPPORT_SHARE = 0.3;
/** And it must stand this share of its relief above each side of the ring: not just the top of a slope. */
const SIDE_SHARE = 0.25;
/** A ledge must drop at least this many times the least relief that counts there. */
const LEDGE_TIMES = 2;
const MIN_LEDGE_DEG = 1.5;
const MIN_LEDGE_CELLS = 3;
/** A ledge mostly within the broad ring of a high or low is only that high's or low's side. */
const CLAIM_SHARE = 0.6;
/** At least this share of a ring has to have depths for its mean to count. */
const MIN_COVER = 0.6;
const METRES_PER_DEGREE = 111195;

/** Box sums of the depths and of how many cells have one, for ring means in a few steps. */
class Table {
  constructor(z, w, h) {
    this.w = w;
    this.h = h;
    this.sums = new Float64Array((w + 1) * (h + 1));
    this.counts = new Int32Array((w + 1) * (h + 1));
    for (let j = 0; j < h; j++) {
      let sum = 0;
      let count = 0;
      for (let i = 0; i < w; i++) {
        const v = z[j * w + i];
        if (v === v) {
          sum += v;
          count++;
        }
        const k = (j + 1) * (w + 1) + i + 1;
        this.sums[k] = this.sums[k - (w + 1)] + sum;
        this.counts[k] = this.counts[k - (w + 1)] + count;
      }
    }
  }

  /** [sum, count] over columns i0..i1 and rows j0..j1, clipped to the grid. */
  box(i0, j0, i1, j1) {
    const { w, h, sums, counts } = this;
    const a = Math.max(0, i0);
    const b = Math.max(0, j0);
    const c = Math.min(w - 1, i1) + 1;
    const d = Math.min(h - 1, j1) + 1;
    if (c <= a || d <= b) return [0, 0];
    const of = (t) => t[d * (w + 1) + c] - t[b * (w + 1) + c] - t[d * (w + 1) + a] + t[b * (w + 1) + a];
    return [of(sums), of(counts)];
  }

  /**
   * The mean depth of the square ring from [inner] to [outer] cells round (i, j), or null when too
   * few of its cells (counting those off the grid) have a depth: at the edge of the depths the ring
   * is mostly unknown, and a mean of what's left would mislead.
   */
  ringMean(i, j, inner, outer) {
    const [so, no] = this.box(i - outer, j - outer, i + outer, j + outer);
    const [si, ni] = this.box(i - inner + 1, j - inner + 1, i + inner - 1, j + inner - 1);
    const n = no - ni;
    const full = (2 * outer + 1) ** 2 - (2 * inner - 1) ** 2;
    return n <= 0 || n < MIN_COVER * full ? null : (so - si) / n;
  }

  mean(i0, j0, i1, j1) {
    const [s, n] = this.box(i0, j0, i1, j1);
    return n <= 0 || n < MIN_COVER * (i1 - i0 + 1) * (j1 - j0 + 1) ? null : s / n;
  }
}

function median(values, count) {
  const copy = values.slice(0, count).sort();
  return copy[count >> 1];
}

/**
 * The step the depths are rounded to (1 for whole metres), or 0 when they aren't: the smallest
 * difference between neighbours, over a sample.
 */
export function roundingStep(values, cols, rows) {
  let smallest = Infinity;
  const step = Math.max(1, Math.floor((cols * rows) / 50000));
  for (let at = 0; at < values.length - 1; at += step) {
    if ((at + 1) % cols === 0) continue;
    const d = Math.abs(values[at] - values[at + 1]);
    if (d > 1e-3 && d < smallest) smallest = d;
  }
  // Finer than 5 cm is no rounding worth allowing for.
  return Number.isFinite(smallest) && smallest >= 0.05 ? smallest : 0;
}

/**
 * The highest ([sign] 1) or lowest (-1) cell within R_FINE cells, with its eight neighbours and
 * most of that window having depths. On a flat top the first such cell in reading order is the one.
 */
function isExtreme(z, w, h, i, j, sign) {
  const here = z[j * w + i] * sign;
  let known = 0;
  for (let dj = -R_FINE; dj <= R_FINE; dj++) {
    for (let di = -R_FINE; di <= R_FINE; di++) {
      if (di === 0 && dj === 0) continue;
      const ii = i + di;
      const jj = j + dj;
      const v = ii < 0 || jj < 0 || ii >= w || jj >= h ? NaN : z[jj * w + ii];
      if (v !== v) {
        if (Math.abs(di) <= 1 && Math.abs(dj) <= 1) return false;
        continue;
      }
      known++;
      const s = v * sign;
      if (s > here) return false;
      if (s === here && (dj < 0 || (dj === 0 && di < 0))) return false;
    }
  }
  return known >= 0.8 * ((2 * R_FINE + 1) ** 2 - 1);
}

/** Its neighbours stand clear of the ring as well: a shape, not one cell of noise. */
function supported(z, w, i, j, around, sign, relief) {
  let sum = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) sum += z[(j + dj) * w + i + di];
  return sign * (sum / 8 - around) >= SUPPORT_SHARE * relief;
}

/**
 * It stands clear of the ring on all four sides, not only on average: the top edge of a ledge or of
 * a slope is higher than the ring's mean, but no higher than the seabed on its own side. At most one
 * side may be unknown (beside the edge of the depths).
 */
function clearOnEverySide(table, i, j, here, sign, relief) {
  const sides = [
    table.mean(i - R_RING_OUT, j - R_RING_OUT, i + R_RING_OUT, j - R_RING_IN),
    table.mean(i - R_RING_OUT, j + R_RING_IN, i + R_RING_OUT, j + R_RING_OUT),
    table.mean(i - R_RING_OUT, j - R_RING_OUT, i - R_RING_IN, j + R_RING_OUT),
    table.mean(i + R_RING_IN, j - R_RING_OUT, i + R_RING_OUT, j + R_RING_OUT)
  ];
  if (sides.filter((m) => m === null).length > 1) return false;
  return sides.every((m) => m === null || sign * (here - m) >= SIDE_SHARE * relief);
}

function metresApart(a, b) {
  const dLat = (a.lat - b.lat) * METRES_PER_DEGREE;
  const dLng = (a.lng - b.lng) * METRES_PER_DEGREE * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

/**
 * Looks for structure in a grid { values, cols, rows, cellX, cellY, lat(row), lng(col) }: values are
 * metres, negative down, north row first, NaN for none; cells are cellX by cellY metres. Only marks
 * [within](lat, lng) says yes to are kept. Answers { marks, cellMetres }, best first, each mark
 * { kind, lat, lng, depthM, reliefM, otherDepthM, lengthM, score }: depthM is where it is fished (a
 * pinnacle's top, a hole's bottom, a ledge's top edge), otherDepthM the seabed round it or a ledge's foot.
 */
export function findStructure({ values, cols, rows, cellX, cellY, lat, lng }, { maxMarks = MAX_MARKS, within = () => true } = {}) {
  if (cols < 2 || rows < 2 || !(cellX > 0) || !(cellY > 0)) return { marks: [], cellMetres: 0 };

  // Averaged down to at most MAX_SIDE a side, keeping where each block's shallowest and deepest cell is.
  const f = Math.max(1, Math.ceil(Math.max(cols, rows) / MAX_SIDE));
  const w = Math.ceil(cols / f);
  const h = Math.ceil(rows / f);
  const z = new Float32Array(w * h).fill(NaN);
  const topAt = new Int32Array(w * h).fill(-1);
  const bottomAt = new Int32Array(w * h).fill(-1);
  for (let bj = 0; bj < h; bj++) {
    for (let bi = 0; bi < w; bi++) {
      let sum = 0;
      let n = 0;
      let total = 0;
      let hi = -Infinity;
      let lo = Infinity;
      const b = bj * w + bi;
      for (let y = bj * f; y < Math.min(rows, (bj + 1) * f); y++) {
        for (let x = bi * f; x < Math.min(cols, (bi + 1) * f); x++) {
          total++;
          const at = y * cols + x;
          const v = values[at];
          // No depth, or land and drying banks: not seabed to fish.
          if (!(v < 0)) continue;
          sum += v;
          n++;
          if (v > hi) {
            hi = v;
            topAt[b] = at;
          }
          if (v < lo) {
            lo = v;
            bottomAt[b] = at;
          }
        }
      }
      // A block mostly without depths is left out, so the edge of the depths stays where it is.
      if (n > 0 && n * 2 >= total) z[b] = sum / n;
    }
  }
  const cx = cellX * f;
  const cy = cellY * f;
  const cell = Math.sqrt(cx * cy);
  const table = new Table(z, w, h);
  const rounding = roundingStep(values, cols, rows);

  // The seabed's ordinary roughness: the robust spread of the fine-scale index.
  const ring = new Float32Array(w * h).fill(NaN);
  const spread = new Float32Array(w * h);
  let spreadCount = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      if (z[at] !== z[at]) continue;
      const fine = table.ringMean(i, j, 1, R_FINE);
      if (fine !== null) spread[spreadCount++] = Math.abs(z[at] - fine);
      const broad = table.ringMean(i, j, R_RING_IN, R_RING_OUT);
      if (broad !== null) ring[at] = broad;
    }
  }
  const roughness = spreadCount ? 1.4826 * median(spread, spreadCount) : 0;
  const leastRelief = (depth) => Math.max(MIN_RELIEF_M, DEPTH_SHARE * depth, ROUGHNESS_TIMES * roughness, ROUNDING_STEPS * rounding);

  const found = [];
  const claimed = new Uint8Array(w * h);

  // Highs and lows
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      const here = z[at];
      const around = ring[at];
      if (here !== here || around !== around) continue;
      const sign = here > around ? 1 : -1;
      const relief = Math.abs(here - around);
      if (relief < MIN_RELIEF_M) continue;
      const least = leastRelief(-here);
      if (relief < least || !isExtreme(z, w, h, i, j, sign) || !supported(z, w, i, j, around, sign, relief) || !clearOnEverySide(table, i, j, here, sign, relief)) continue;
      const source = sign > 0 ? topAt[at] : bottomAt[at];
      if (source < 0) continue;
      const extreme = -values[source];
      found.push({
        kind: sign > 0 ? Kind.PINNACLE : Kind.HOLE, lat: lat(Math.floor(source / cols)), lng: lng(source % cols),
        depthM: extreme, reliefM: Math.abs(-around - extreme), otherDepthM: -around, lengthM: 0, score: relief / least
      });
      for (let jj = Math.max(0, j - R_RING_OUT); jj <= Math.min(h - 1, j + R_RING_OUT); jj++) {
        claimed.fill(1, jj * w + Math.max(0, i - R_RING_OUT), jj * w + Math.min(w - 1, i + R_RING_OUT) + 1);
      }
    }
  }

  // Ledges and drop-offs
  const slope = slopeDegrees(z, w, h, cx, cy);
  const slopes = slope.filter((s) => s === s);
  if (slopes.length) {
    // Steeper than most of the seabed here by a step this grid can show: a metre over two cells.
    const steep = Math.max(MIN_LEDGE_DEG, median(slopes, slopes.length) + (Math.atan(1 / (2 * cell)) * 180) / Math.PI);
    const seen = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    for (let start = 0; start < w * h; start++) {
      if (seen[start] || !(slope[start] >= steep)) continue;
      // One run of steep cells, joined at sides and corners.
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      seen[start] = 1;
      let minI = w;
      let maxI = -1;
      let minJ = h;
      let maxJ = -1;
      let claimedCells = 0;
      let bestDrop = 0;
      let best = -1;
      let bestTop = 0;
      let bestBottom = 0;
      while (head < tail) {
        const at = queue[head++];
        const i = at % w;
        const j = Math.floor(at / w);
        minI = Math.min(minI, i);
        maxI = Math.max(maxI, i);
        minJ = Math.min(minJ, j);
        maxJ = Math.max(maxJ, j);
        claimedCells += claimed[at];
        // The step across it: the change in the broad index over the cells round it, which a plain
        // even slope doesn't have, and the depths at its top and foot.
        let hiIndex = -Infinity;
        let loIndex = Infinity;
        let top = -Infinity;
        let bottom = Infinity;
        for (let jj = Math.max(0, j - 2); jj <= Math.min(h - 1, j + 2); jj++) {
          for (let ii = Math.max(0, i - 2); ii <= Math.min(w - 1, i + 2); ii++) {
            const k = jj * w + ii;
            const v = z[k];
            if (v !== v) continue;
            if (v > top) top = v;
            if (v < bottom) bottom = v;
            const index = v - ring[k];
            if (index > hiIndex) hiIndex = index;
            if (index < loIndex) loIndex = index;
            if (Math.abs(ii - i) <= 1 && Math.abs(jj - j) <= 1 && !seen[k] && slope[k] >= steep) {
              seen[k] = 1;
              queue[tail++] = k;
            }
          }
        }
        const drop = hiIndex - loIndex;
        if (Number.isFinite(drop) && drop > bestDrop) {
          bestDrop = drop;
          best = at;
          bestTop = -top;
          bestBottom = -bottom;
        }
      }
      const cells = tail;
      if (cells < MIN_LEDGE_CELLS || best < 0 || claimedCells >= CLAIM_SHARE * cells) continue;
      const lengthCells = Math.hypot(maxI - minI + 1, maxJ - minJ + 1);
      if (lengthCells < MIN_LEDGE_CELLS) continue;
      const least = LEDGE_TIMES * leastRelief(bestTop);
      if (bestDrop < least) continue;
      found.push({
        kind: Kind.LEDGE,
        lat: lat(Math.min(rows - 1, Math.floor(best / w) * f + (f - 1) / 2)), lng: lng(Math.min(cols - 1, (best % w) * f + (f - 1) / 2)),
        // As worded, top to foot; the index's step (which an even slope doesn't have) only decided it counts.
        depthM: bestTop, reliefM: bestBottom - bestTop, otherDepthM: bestBottom,
        lengthM: Math.hypot((maxI - minI + 1) * cx, (maxJ - minJ + 1) * cy),
        // A long ledge counts for more than a short one, up to a point.
        score: (bestDrop / least) * Math.sqrt(Math.min(30, Math.max(MIN_LEDGE_CELLS, lengthCells)) / MIN_LEDGE_CELLS)
      });
    }
  }

  // Best first; one mark for each feature; only the part asked for.
  const marks = [];
  const apart = R_FINE * 1.5 * cell;
  for (const mark of found.filter((m) => within(m.lat, m.lng)).sort((a, b) => b.score - a.score)) {
    if (marks.length >= maxMarks) break;
    if (!marks.some((m) => m.kind === mark.kind && metresApart(m, mark) < apart)) marks.push(mark);
  }
  return { marks, cellMetres: cell };
}

// ---------------------------------------------------------------- words

const ledgeName = (mark) => (mark.reliefM >= DROP_OFF_M ? 'Drop-off' : 'Ledge');
const amount = (metres, unit) => `${(metres * unit.perMetre).toFixed(1)} ${unit.label}`;
/** Whole from 10 up, else to a tenth. */
const number = (metres, unit) => {
  const v = metres * unit.perMetre;
  return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
};
const depth = (metres, unit) => `${number(metres, unit)} ${unit.label}`;

/** "Pinnacle, rises 4.2 m, top 18 m". */
export function describeMark(mark, unit) {
  if (mark.kind === Kind.PINNACLE) return `Pinnacle, rises ${amount(mark.reliefM, unit)}, top ${depth(mark.depthM, unit)}`;
  if (mark.kind === Kind.HOLE) return `Hole, ${amount(mark.reliefM, unit)} deep, bottom ${depth(mark.depthM, unit)}`;
  return `${ledgeName(mark)}, drops ${amount(mark.reliefM, unit)}, ${number(mark.depthM, unit)} to ${depth(mark.otherDepthM, unit)}`;
}

/** A short name for a waypoint saved at [mark]: "Pinnacle 18 m". */
export const markName = (mark, unit) => `${{ PINNACLE: 'Pinnacle', HOLE: 'Hole' }[mark.kind] || ledgeName(mark)} ${depth(mark.depthM, unit)}`;

const BAND_EDGES = { m: [10, 20, 40, 80], ft: [30, 60, 120, 250], fm: [5, 10, 20, 40] };

/** The depth ranges the list can be cut to, in round numbers of [unit]: { label, from, to } in metres. */
export function depthBands(unit) {
  const edges = BAND_EDGES[unit.label] || BAND_EDGES.m;
  const m = (v) => v / unit.perMetre;
  const last = edges[edges.length - 1];
  return [
    { label: 'All depths', from: 0, to: Infinity },
    { label: `Shallower than ${edges[0]} ${unit.label}`, from: 0, to: m(edges[0]) },
    ...edges.slice(1).map((e, k) => ({ label: `${edges[k]} to ${e} ${unit.label}`, from: m(edges[k]), to: m(e) })),
    { label: `Deeper than ${last} ${unit.label}`, from: m(last), to: Infinity }
  ];
}

/** True for a mark with any of its depths in [band]. */
export const inBand = (band, mark) => Math.max(mark.depthM, mark.otherDepthM) >= band.from && Math.min(mark.depthM, mark.otherDepthM) < band.to;
