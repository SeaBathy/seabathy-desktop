// Depth contour lines on the chart, for depth surveys: lines of equal depth with the depth
// written along them, as the 3D view has. They are worked out on the device, from the depths
// under the part of the chart on screen, each time the chart comes to rest.

import { loadNavSettings } from '../nav/units.js';

const TILE = 256;
const MAX_LAT = 85.0511287798066;
const tileLng = (x, z) => (x / 2 ** z) * 360 - 180;
const tileLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const lngToTileX = (lng, z) => ((lng + 180) / 360) * 2 ** z;
function latToTileY(lat, z) {
  const s = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
}
/** The tiles covering [bounds] ([west, south, east, north]) at zoom [z], as inclusive ranges. */
function tileRange(bounds, z) {
  const last = 2 ** z - 1;
  const clamp = (v) => Math.max(0, Math.min(last, v));
  return {
    x0: clamp(Math.floor(lngToTileX(bounds[0], z))), x1: clamp(Math.floor(lngToTileX(bounds[2], z) - 1e-9)),
    y0: clamp(Math.floor(latToTileY(bounds[3], z))), y1: clamp(Math.floor(latToTileY(bounds[1], z) - 1e-9))
  };
}
/** The tiles under [part] at zoom [zoom], or at the nearest coarser one that keeps them to MAX_TILES. */
function tilesUnder(part, zoom) {
  let z = Math.max(0, zoom);
  let range = tileRange(part, z);
  while (z > 0 && (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1) > MAX_TILES) {
    z -= 1;
    range = tileRange(part, z);
  }
  return { z, ...range, part };
}
/** Where the cells of the grid over [tiles] lie: lng(column) and lat(row), whole or between cells. */
const placeOf = ({ z, x0, y0 }) => ({
  lng: (x) => tileLng(x0 + (x * STRIDE - 0.5) / TILE, z),
  lat: (y) => tileLat(y0 + (y * STRIDE - 0.5) / TILE, z)
});
/** Cells kept beyond the part asked for, so the seabed round a mark at its edge is known. */
const MARGIN = 40;
const depthUnit = () => loadNavSettings().units.depth;

/** The intervals a person can pick, in metres. Auto picks one to suit the depths on screen. */
export const CHOICES = [1, 2, 5, 10, 20, 50, 100];
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
/** Auto: about this many lines at most across the depths on screen. */
const AUTO_LINES = 16;
/** Never more lines than this, whatever interval is picked: zoomed far out, a wider one is used. */
const MAX_LINES = 60;
/** The most map tiles of depths read for one screen; beyond that a coarser zoom is used. */
const MAX_TILES = 40;
/** Every other cell of a tile's depths: a quarter of the work, and the lines still follow the seabed. */
const STRIDE = 2;
const EMPTY = { type: 'FeatureCollection', features: [] };

/** A layer's contour settings: { on, metres } with metres null for Auto. */
export const settingsOf = (layer) => ({ on: false, metres: null, ...(layer.contours || {}) });

/**
 * The interval to draw for depths from [min] to [max] metres: the one [picked], or one to suit
 * that range; wider when it would make too many lines.
 */
export function stepFor(min, max, picked = null) {
  const range = Math.max(0, max - min);
  let step = picked || STEPS.find((s) => range / s <= AUTO_LINES) || STEPS[STEPS.length - 1];
  while (range / step > MAX_LINES) {
    const next = STEPS.find((s) => s > step);
    if (!next) break;
    step = next;
  }
  return step;
}

/** A contour's depth as it is written on the chart, in the unit chosen in Boat & units. */
export function labelFor(level, unit = depthUnit()) {
  const value = Math.abs(level) * unit.perMetre;
  const text = value >= 10 || Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1);
  return `${level > 0 ? '+' : ''}${text} ${unit.label}`;
}

let scratch = { size: 0, link: null, seen: null };

/**
 * The contour lines of a grid of depths ([cols] to a row, NaN where there are none), one set
 * for each multiple of [step] up to [top]. Answers [{ level, lines }], each line a list of
 * [x, y] in cells; a closed line ends where it began.
 */
export function trace(values, cols, rows, step, top = Infinity) {
  const cells = cols * rows;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < cells; i++) {
    const v = values[i];
    if (v !== v) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!(max > min) || !(step > 0)) return [];
  // A level L is crossed where some depths are below it and some at or above: min < L <= max.
  const first = Math.floor(min / step) + 1;
  const last = Math.min(Math.floor(max / step), Math.floor(top / step));
  if (last < first) return [];
  const segments = Array.from({ length: last - first + 1 }, () => []);

  // An edge between two cells of a row is numbered by its left cell; one between two rows, by
  // its upper cell, after all of those.
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      const tl = values[i];
      const tr = values[i + 1];
      const bl = values[i + cols];
      const br = values[i + cols + 1];
      if (tl !== tl || tr !== tr || bl !== bl || br !== br) continue;
      const lo = Math.min(tl, tr, bl, br);
      const hi = Math.max(tl, tr, bl, br);
      const k0 = Math.max(first, Math.floor(lo / step) + 1);
      const k1 = Math.min(last, Math.floor(hi / step));
      if (k1 < k0) continue;
      const T = i;
      const B = i + cols;
      const L = cells + i;
      const R = cells + i + 1;
      for (let k = k0; k <= k1; k++) {
        const level = k * step;
        const into = segments[k - first];
        const kind = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
        switch (kind) {
          case 1: case 14: into.push(L, B); break;
          case 2: case 13: into.push(B, R); break;
          case 3: case 12: into.push(L, R); break;
          case 4: case 11: into.push(T, R); break;
          case 6: case 9: into.push(T, B); break;
          case 7: case 8: into.push(T, L); break;
          // Two corners across from each other: the middle of the cell says which pair is joined.
          case 5:
            if ((tl + tr + bl + br) / 4 >= level) into.push(T, L, B, R);
            else into.push(T, R, L, B);
            break;
          case 10:
            if ((tl + tr + bl + br) / 4 >= level) into.push(T, R, L, B);
            else into.push(T, L, B, R);
            break;
          default: break;
        }
      }
    }
  }

  if (scratch.size !== cells) {
    scratch = { size: cells, link: new Int32Array(cells * 4).fill(-1), seen: new Uint8Array(cells * 2) };
  }
  const { link, seen } = scratch;
  const out = [];
  for (let n = 0; n < segments.length; n++) {
    const pairs = segments[n];
    if (!pairs.length) continue;
    const level = (first + n) * step;
    // Where the level crosses an edge, between the depths at its two ends.
    const point = (edge) => {
      if (edge < cells) {
        const r = Math.floor(edge / cols);
        const a = values[edge];
        return [edge - r * cols + (level - a) / (values[edge + 1] - a), r];
      }
      const i = edge - cells;
      const r = Math.floor(i / cols);
      const a = values[i];
      return [i - r * cols, r + (level - a) / (values[i + cols] - a)];
    };
    for (let s = 0; s < pairs.length; s += 2) {
      const a = pairs[s];
      const b = pairs[s + 1];
      if (link[a * 2] === -1) link[a * 2] = b; else link[a * 2 + 1] = b;
      if (link[b * 2] === -1) link[b * 2] = a; else link[b * 2 + 1] = a;
    }
    const lines = [];
    const walk = (start) => {
      const line = [];
      let before = -1;
      let at = start;
      while (at !== -1 && !seen[at]) {
        seen[at] = 1;
        line.push(point(at));
        const next = link[at * 2] !== before ? link[at * 2] : link[at * 2 + 1];
        before = at;
        at = next;
      }
      // Back at the start: a closed line.
      if (at === start && line.length > 2) line.push(line[0]);
      if (line.length > 1) lines.push(line);
    };
    // Lines with ends first (they stop at the edge of the depths), then the closed ones.
    for (let s = 0; s < pairs.length; s++) if (!seen[pairs[s]] && link[pairs[s] * 2 + 1] === -1) walk(pairs[s]);
    for (let s = 0; s < pairs.length; s++) if (!seen[pairs[s]]) walk(pairs[s]);
    for (let s = 0; s < pairs.length; s++) {
      const edge = pairs[s];
      link[edge * 2] = -1;
      link[edge * 2 + 1] = -1;
      seen[edge] = 0;
    }
    out.push({ level, lines });
  }
  return out;
}

/** True for a line that stays within a cell and a half each way: a speck, not a shape of the seabed. */
export function isSpeck(line) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of line) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x1 - x0 < 1.5 && y1 - y0 < 1.5;
}

// ---------------------------------------------------------------- on the chart

const sourceOf = (id) => `contours-${id}`;

/** The depths under [tiles] as one grid: every other cell of each tile (or every [stride]th), the tiles side by side. */
async function gridOf(depthsOf, id, tiles, stride = STRIDE) {
  const { z, x0, x1, y0, y1 } = tiles;
  const side = TILE + 2;
  const per = TILE / stride;
  const cols = (x1 - x0 + 1) * per + 1;
  const rows = (y1 - y0 + 1) * per + 1;
  const values = new Float32Array(cols * rows).fill(NaN);
  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      jobs.push(depthsOf(id, z, tx, ty, TILE).then((block) => {
        if (!block) return;
        // A tile's depths come with one cell beyond each side, so its first and last samples
        // here are its neighbours' too and the lines meet where the tiles do.
        for (let j = 0; j <= per; j++) {
          const from = j * stride * side;
          const to = ((ty - y0) * per + j) * cols + (tx - x0) * per;
          for (let i = 0; i <= per; i++) {
            const v = block[from + i * stride];
            if (v === v) values[to + i] = v;
          }
        }
      }));
    }
  }
  await Promise.all(jobs);
  return { values, cols, rows };
}

/** The shallowest and deepest water in the part of the grid that is on screen: [min, max] metres. */
function depthsOnScreen({ values, cols, rows }, { z, x0, y0, part }) {
  const column = (lng) => Math.max(0, Math.min(cols - 1, ((lngToTileX(lng, z) - x0) * TILE + 0.5) / STRIDE));
  const line = (lat) => Math.max(0, Math.min(rows - 1, ((latToTileY(lat, z) - y0) * TILE + 0.5) / STRIDE));
  let min = Infinity;
  let max = -Infinity;
  for (let r = Math.floor(line(part[3])); r <= Math.ceil(line(part[1])); r++) {
    for (let c = Math.floor(column(part[0])); c <= Math.ceil(column(part[2])); c++) {
      const v = values[r * cols + c];
      if (v !== v) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  // Depths only: land in a survey gets no lines, and doesn't widen the interval.
  return [min, Math.min(max, 0)];
}

/** The contour lines of a grid of depths, every [step] metres, as map data. */
function linesOf({ values, cols, rows }, tiles, step) {
  const { lat, lng } = placeOf(tiles);
  const unit = depthUnit();
  const features = [];
  for (const { level, lines } of trace(values, cols, rows, step, 0)) {
    const properties = { label: labelFor(level, unit), major: Math.round(level / step) % 5 === 0, depth: -level };
    for (const line of lines) {
      if (line.length < 3 || isSpeck(line)) continue;
      features.push({
        type: 'Feature', properties,
        geometry: { type: 'LineString', coordinates: line.map(([x, y]) => [lng(x), lat(y)]) }
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** The contour lines of every depth layer that has them on. [depthsOf](id, z, x, y, size) reads a tile's depths. */
export class DepthContours {
  constructor(map, depthsOf) {
    this.map = map;
    this.depthsOf = depthsOf;
    this.attached = new Map(); // layer id -> { layer, survey }
    this.last = new Map(); // layer id -> the lines last drawn
    this.built = new Map(); // layer id -> what they were drawn for
    this.timer = 0;
    this.moveTimer = 0;
    this.running = false;
    this.again = false;
    map.on('moveend', () => this.refresh());
    // While the chart is being dragged, the lines follow a couple of times a second.
    map.on('move', () => {
      if (!this.attached.size || this.moveTimer) return;
      this.moveTimer = setTimeout(() => {
        this.moveTimer = 0;
        this.run();
      }, 450);
    });
  }

  /** The tiles of depths under the part of the survey on screen, { z, x0, x1, y0, y1, part }, or null. */
  tilesOnScreen(survey) {
    const view = this.map.getBounds();
    const { west, south, east, north } = survey.bounds;
    // The chart may be a whole turn of the world away from the survey's own longitudes.
    const turn = Math.round((this.map.getCenter().lng - (west + east) / 2) / 360) * 360;
    const part = [Math.max(west, view.getWest() - turn), Math.max(south, view.getSouth()), Math.min(east, view.getEast() - turn), Math.min(north, view.getNorth())];
    if (!(part[2] > part[0]) || !(part[3] > part[1])) return null;
    // One finer than the map's zoom, as its tiles are 256 across.
    return tilesUnder(part, Math.min(survey.nativeMaxZoom, Math.floor(this.map.getZoom()) + 1));
  }

  /**
   * The depths of a survey on screen (or all of it) as one grid, for the fishing tools:
   * { values, cols, rows, lat(row), lng(col), cellX, cellY, part, range }; null when it isn't on screen.
   */
  async grid(id, survey, { whole = false } = {}) {
    const { west, south, east, north } = survey.bounds;
    const tiles = whole ? tilesUnder([west, south, east, north], survey.nativeMaxZoom) : this.tilesOnScreen(survey);
    if (!tiles) return null;
    // Every cell, as these tools give the depth of a mark's very top.
    const all = await gridOf(this.depthsOf, id, tiles, 1);
    const { z, x0, y0, part } = tiles;
    const column = (lng) => (lngToTileX(lng, z) - x0) * TILE + 0.5;
    const line = (lat) => (latToTileY(lat, z) - y0) * TILE + 0.5;
    const c0 = Math.max(0, Math.floor(column(part[0])) - MARGIN);
    const c1 = Math.min(all.cols, Math.ceil(column(part[2])) + MARGIN + 1);
    const r0 = Math.max(0, Math.floor(line(part[3])) - MARGIN);
    const r1 = Math.min(all.rows, Math.ceil(line(part[1])) + MARGIN + 1);
    const cols = c1 - c0;
    const rows = r1 - r0;
    const values = new Float32Array(cols * rows);
    let min = Infinity;
    let max = -Infinity;
    for (let r = 0; r < rows; r++) {
      values.set(all.values.subarray((r0 + r) * all.cols + c0, (r0 + r) * all.cols + c1), r * cols);
    }
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const metres = survey.pixelMetres(z, TILE);
    return {
      values, cols, rows, cellX: metres, cellY: metres, part, range: [min, Math.min(0, max)],
      lng: (x) => tileLng(x0 + (c0 + x - 0.5) / TILE, z), lat: (y) => tileLat(y0 + (r0 + y - 0.5) / TILE, z)
    };
  }

  async update() {
    for (const [id, entry] of [...this.attached]) {
      const tiles = this.tilesOnScreen(entry.survey);
      const grid = tiles ? await gridOf(this.depthsOf, id, tiles) : null;
      if (this.attached.get(id) !== entry) continue;
      // Auto goes by the depths on screen, so close in on a flat seabed the lines come closer.
      const [min, max] = grid ? depthsOnScreen(grid, tiles) : [0, 0];
      const step = max > min ? stepFor(min, max, settingsOf(entry.layer).metres) : 0;
      const key = step ? `${tiles.z}/${tiles.x0}-${tiles.x1}/${tiles.y0}-${tiles.y1}/${step}/${depthUnit().name}` : 'none';
      if (this.built.get(id) === key) continue;
      const data = step ? linesOf(grid, tiles, step) : EMPTY;
      const source = this.map.getSource(sourceOf(id));
      if (!source) continue;
      this.last.set(id, data);
      this.built.set(id, key);
      source.setData(data);
    }
  }

  async run() {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      await this.update();
    } catch {
      // The chart moved on or a file could not be read: the next move tries again.
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.refresh(60);
      }
    }
  }

  /** Works the lines out again shortly: the chart moved, or a setting changed. */
  refresh(delay = 120) {
    if (!this.attached.size) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), delay);
  }

  unitsChanged() {
    this.built.clear();
    this.refresh(0);
  }

  /** Puts a layer's contour lines on the map under [above], or takes them off when they are turned off or it is hidden. */
  attach(layer, survey, above) {
    this.detach(layer.id);
    if (!settingsOf(layer).on || !layer.visible || !this.map.getLayer(above)) return;
    const source = sourceOf(layer.id);
    this.map.addSource(source, { type: 'geojson', data: this.last.get(layer.id) || EMPTY });
    this.map.addLayer({
      id: `${source}-line`, type: 'line', source, layout: { 'line-join': 'round', 'line-cap': 'round' },
      // Every fifth line is heavier, as in the 3D view.
      paint: { 'line-color': '#05121f', 'line-width': ['case', ['==', ['get', 'major'], true], 1.6, 0.9] }
    }, above);
    // This map has no fonts: the depths are small images, drawn when first needed (map/marineZones.js).
    this.map.addLayer({
      id: `${source}-label`, type: 'symbol', source,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 260, 'icon-image': ['concat', 'txt:#ffffff~', ['get', 'label']], 'icon-padding': 4, 'icon-keep-upright': true }
    }, above);
    this.attached.set(layer.id, { layer, survey });
    this.setOpacity(layer.id, layer.opacity ?? 1);
    if (!this.last.has(layer.id)) this.built.delete(layer.id);
    this.refresh(0);
  }

  setOpacity(id, opacity) {
    const source = sourceOf(id);
    if (this.map.getLayer(`${source}-line`)) this.map.setPaintProperty(`${source}-line`, 'line-opacity', ['case', ['==', ['get', 'major'], true], 0.8 * opacity, 0.5 * opacity]);
    if (this.map.getLayer(`${source}-label`)) this.map.setPaintProperty(`${source}-label`, 'icon-opacity', opacity);
  }

  detach(id) {
    this.attached.delete(id);
    // No lines on the chart: the working memory for tracing them is let go.
    if (!this.attached.size) scratch = { size: 0, link: null, seen: null };
    const source = sourceOf(id);
    for (const lid of [`${source}-label`, `${source}-line`]) if (this.map.getLayer(lid)) this.map.removeLayer(lid);
    if (this.map.getSource(source)) this.map.removeSource(source);
  }

  /** Forgets a layer's lines: it was removed, or their spacing changed. */
  forget(id) {
    this.detach(id);
    this.last.delete(id);
    this.built.delete(id);
  }
}
