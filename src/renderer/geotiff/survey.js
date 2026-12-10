// A loaded GeoTIFF survey: an overview grid of the whole file (for low zooms,
// the 3D view and colour fitting) plus full-detail tiles read on demand from
// the file, the way the phone's GDAL tile source works. Depths are metres,
// negative down (a file stored positive-down is flipped on load).

import { fromUrl, Pool } from 'geotiff';
import { loadTif } from '../tif.js';
import { withEmptyBlocks } from './sparse.js';
import { histogramOf } from './depth.js';

let pool = null;
const decodePool = () => (pool ??= new Pool(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))));

const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137;
/** Above this many source pixels across, a tile is left to the overview (reading it would take too long). */
const MAX_WINDOW_PIXELS = 4096;
/** The most source pixels held at once while a window is thinned. */
const MAX_BAND_CELLS = 4_000_000;

/** The depth at fractional cell [col], [row] of a block, between the four cells round it (whose middles are whole numbers). */
function between({ values, w, h }, col, row) {
  const c = Math.max(0, Math.min(w - 1, col));
  const r = Math.max(0, Math.min(h - 1, row));
  const c0 = Math.floor(c);
  const r0 = Math.floor(r);
  const c1 = Math.min(w - 1, c0 + 1);
  const r1 = Math.min(h - 1, r0 + 1);
  const fc = c - c0;
  const fr = r - r0;
  const a = values[r0 * w + c0];
  const b = values[r0 * w + c1];
  const d = values[r1 * w + c0];
  const e = values[r1 * w + c1];
  // At the survey's edge, or beside a gap: the nearest cell, so the edge isn't eaten away.
  if (a !== a || b !== b || d !== d || e !== e) return values[Math.round(r) * w + Math.round(c)];
  return (a * (1 - fc) + b * fc) * (1 - fr) + (d * (1 - fc) + e * fc) * fr;
}

/** The shallowest of the block's cells that an output pixel centred on [bx], [by] (one cell across) touches. */
function shallowestNear({ values, w, h }, bx, by) {
  const here = Math.min(h - 1, Math.floor(by)) * w + Math.min(w - 1, Math.floor(bx));
  // Off the survey, or in a gap: left empty, so its edge doesn't grow.
  if (Number.isNaN(values[here])) return NaN;
  let best = values[here];
  const c1 = Math.min(w - 1, Math.floor(bx + 0.5));
  const r1 = Math.min(h - 1, Math.floor(by + 0.5));
  for (let r = Math.max(0, Math.floor(by - 0.5)); r <= r1; r++) {
    for (let c = Math.max(0, Math.floor(bx - 0.5)); c <= c1; c++) if (values[r * w + c] > best) best = values[r * w + c];
  }
  return best;
}

/** The tile's corners in lon/lat. */
export function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lng = (v) => (v / n) * 360 - 180;
  const lat = (v) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / n))) * 180) / Math.PI;
  return { west: lng(x), east: lng(x + 1), north: lat(y), south: lat(y + 1) };
}

export class Survey {
  /** Opens [info] (a picked file); [maxDim] is the overview size (GeoTIFF quality). */
  static async open(info, { maxDim = 2048, flipped = null, onProgress } = {}) {
    const model = await loadTif(info.url, info.name, { maxDim, flipped, onProgress });
    const survey = new Survey(info, model);
    if (model.kind === 'depth' && model.crs.supported) {
      survey.tiff = await fromUrl(info.url, { allowFullFile: false, cacheSize: 256 });
      survey.image = withEmptyBlocks(await survey.tiff.getImage(0));
      survey.noData = survey.image.getGDALNoData();
      survey.useFileStatistics();
    }
    return survey;
  }

  constructor(info, model) {
    this.info = info;
    this.model = model;
    this.isDepth = model.kind === 'depth';
    const lngs = (model.corners || []).map((c) => c[0]);
    const lats = (model.corners || []).map((c) => c[1]);
    this.bounds = model.corners
      ? { west: Math.min(...lngs), east: Math.max(...lngs), south: Math.min(...lats), north: Math.max(...lats) }
      : null;
    if (this.isDepth) {
      this.shallowestMetres = model.max;
      this.deepestMetres = model.min;
      this.histogram = histogramOf(model.values);
    }
    // Ground size of one source pixel, for the most detailed zoom worth drawing.
    const sourceMetres = Math.min(model.cellX * (model.cols / model.width), model.cellY * (model.rows / model.height));
    const midLat = this.bounds ? (this.bounds.north + this.bounds.south) / 2 : 0;
    const perPixelZ0 = (EARTH_CIRCUMFERENCE * Math.cos((midLat * Math.PI) / 180)) / 256;
    this.nativeMaxZoom = Math.min(22, Math.max(1, Math.ceil(Math.log2(perPixelZ0 / Math.max(0.01, sourceMetres)) - 1e-9)));
  }

  /** The file's own depth range when GDAL saved one in it (the overview's is slightly narrower). */
  useFileStatistics() {
    try {
      const meta = this.image.getGDALMetadata(0) || {};
      let lo = Number.parseFloat(meta.STATISTICS_MINIMUM);
      let hi = Number.parseFloat(meta.STATISTICS_MAXIMUM);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return;
      if (this.model.flipped) [lo, hi] = [-hi, -lo];
      this.shallowestMetres = hi;
      this.deepestMetres = lo;
    } catch {
      // No statistics: the overview's range stands.
    }
  }

  /** Full-resolution source pixel (fractional x, y) for a lon/lat. */
  pixelAt(lng, lat) {
    const { crs, bbox, width, height } = this.model;
    const [x, y] = crs.fromLonLat(lng, lat);
    return [((x - bbox[0]) / (bbox[2] - bbox[0])) * width, ((bbox[3] - y) / (bbox[3] - bbox[1])) * height];
  }

  /** The stored depth at the nearest source pixel, or null outside the survey or on no data. */
  async sampleExact(lng, lat) {
    if (!this.image) return null;
    const [px, py] = this.pixelAt(lng, lat);
    const x = Math.floor(px);
    const y = Math.floor(py);
    if (x < 0 || y < 0 || x >= this.model.width || y >= this.model.height) return null;
    const data = await this.image.readRasters({ window: [x, y, x + 1, y + 1], samples: [0], interleave: false });
    return this.clean(data[0][0]);
  }

  clean(v) {
    if (!Number.isFinite(v) || Math.abs(v) >= 1e30) return null;
    if (this.noData !== null && Math.abs(v - this.noData) <= Math.abs(this.noData) * 1e-6 + 1e-6) return null;
    return this.model.flipped ? -v : v;
  }

  /**
   * Depths for tile z/x/y (north-up), NaN where there's no data: [size]
   * cells each way and [margin] beyond the tile on every side, so shading,
   * slopes and contour lines meet their neighbours'. Where the file is finer than the
   * tile, each cell holds the shallowest depth under it, so a small shoal is
   * never thinned away; where it's coarser, depths run smoothly between its
   * cells. Null when the tile misses the survey, or covers too much of the
   * file to read quickly: then [orOverview] reads it from the overview.
   */
  async tileValues(z, x, y, size, { orOverview = false, margin = 1 } = {}) {
    if (!this.image || !this.bounds) return null;
    const t = tileBounds(z, x, y);
    if (t.east <= this.bounds.west || t.west >= this.bounds.east || t.north <= this.bounds.south || t.south >= this.bounds.north) return null;

    // Source pixel for each output pixel (a grid of projected points, as
    // a UTM survey is turned slightly against the web map).
    const side = size + 2 * margin;
    const NODES = 33;
    const per = (side - 1) / (NODES - 1);
    const gx = new Float64Array(NODES * NODES);
    const gy = new Float64Array(NODES * NODES);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const n = 2 ** z;
    for (let j = 0; j < NODES; j++) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (j * per + 0.5 - margin) / size)) / n))) * 180) / Math.PI;
      for (let i = 0; i < NODES; i++) {
        const [px, py] = this.pixelAt(((x + (i * per + 0.5 - margin) / size) / n) * 360 - 180, lat);
        gx[j * NODES + i] = px;
        gy[j * NODES + i] = py;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    const { width, height } = this.model;
    const x0 = Math.max(0, Math.floor(minX) - 1);
    const y0 = Math.max(0, Math.floor(minY) - 1);
    const x1 = Math.min(width, Math.ceil(maxX) + 2);
    const y1 = Math.min(height, Math.ceil(maxY) + 2);
    if (x1 <= x0 || y1 <= y0) return null;

    // The block the tile is drawn from: [w] x [h] cells, [kx] and [ky] source pixels to each.
    let block;
    if (x1 - x0 > MAX_WINDOW_PIXELS || y1 - y0 > MAX_WINDOW_PIXELS) {
      if (!orOverview) return null;
      const { values, cols, rows } = this.model;
      block = { values, w: cols, h: rows, x0: 0, y0: 0, kx: width / cols, ky: height / rows };
    } else {
      const k = Math.max((maxX - minX) / side, (maxY - minY) / side);
      block = k > 1.05 ? await this.shallowest(x0, y0, x1, y1, k) : { values: await this.read(x0, y0, x1, y1), w: x1 - x0, h: y1 - y0, x0, y0, kx: 1, ky: 1 };
    }
    const out = new Float32Array(side * side).fill(NaN);
    const thinned = block.kx > 1;
    for (let r = 0; r < side; r++) {
      const fj = r / per;
      const j = Math.min(NODES - 2, Math.floor(fj));
      const tj = fj - j;
      for (let c = 0; c < side; c++) {
        const fi = c / per;
        const i = Math.min(NODES - 2, Math.floor(fi));
        const ti = fi - i;
        const k = j * NODES + i;
        const px = (gx[k] * (1 - ti) + gx[k + 1] * ti) * (1 - tj) + (gx[k + NODES] * (1 - ti) + gx[k + NODES + 1] * ti) * tj;
        const py = (gy[k] * (1 - ti) + gy[k + 1] * ti) * (1 - tj) + (gy[k + NODES] * (1 - ti) + gy[k + NODES + 1] * ti) * tj;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const bx = (px - block.x0) / block.kx;
        const by = (py - block.y0) / block.ky;
        out[r * side + c] = thinned ? shallowestNear(block, bx, by) : between(block, bx - 0.5, by - 0.5);
      }
    }
    return out;
  }

  /** Full-detail depths in a window of the file, NaN where there are none. */
  async read(x0, y0, x1, y1) {
    const [raw] = await this.image.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: false, pool: decodePool() });
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = this.clean(raw[i]) ?? NaN;
    return out;
  }

  /** A window of the file with every [k] x [k] or so source pixels as one cell: the shallowest of them. */
  async shallowest(x0, y0, x1, y1, k) {
    const sw = x1 - x0;
    const sh = y1 - y0;
    const w = Math.max(1, Math.ceil(sw / k));
    const h = Math.max(1, Math.ceil(sh / k));
    const values = new Float32Array(w * h).fill(NaN);
    const columnOf = Int32Array.from({ length: sw }, (_, c) => Math.min(w - 1, Math.floor((c * w) / sw)));
    const band = Math.max(1, Math.floor(MAX_BAND_CELLS / sw));
    for (let s0 = 0; s0 < sh; s0 += band) {
      const s1 = Math.min(sh, s0 + band);
      const data = await this.read(x0, y0 + s0, x1, y0 + s1);
      for (let s = s0; s < s1; s++) {
        const row = Math.min(h - 1, Math.floor((s * h) / sh)) * w;
        const from = (s - s0) * sw;
        for (let c = 0; c < sw; c++) {
          const v = data[from + c];
          if (v === v && !(values[row + columnOf[c]] >= v)) values[row + columnOf[c]] = v;
        }
      }
    }
    return { values, w, h, x0, y0, kx: sw / w, ky: sh / h };
  }

  /** Metres per tile pixel at zoom z, at the survey's latitude (for relief shading). */
  pixelMetres(z, size) {
    const midLat = (this.bounds.north + this.bounds.south) / 2;
    return (EARTH_CIRCUMFERENCE * Math.cos((midLat * Math.PI) / 180)) / (2 ** z * size);
  }

  close() {
    this.tiff?.close?.();
    this.tiff = null;
    this.image = null;
  }
}
