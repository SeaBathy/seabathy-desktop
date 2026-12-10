// A chart drawn as map tiles straight from its depth file, as on the phone (map/ChartTiles.kt): coloured
// water, contour lines, their depths and spot soundings, worked out afresh for each tile at that tile's
// own detail. Zoomed in, a tile is traced from the survey's own cells; zoomed out, from the shallowest
// depth under each pixel. Each tile reads a margin beyond its edges, so lines run on without a seam.
// Where the chosen lines would be packed too tightly to read, a tile leaves out the lines between the
// bold ones, then every other bold one, and so on.

import { SpecError, STYLES, FINE_LINES, SAFETY_LINE, normalised, unitOf, plan, label, soundingLabel, hex } from './levels.js';
import { ringsNear, isLand, worldX, worldY } from './coastline.js';

/** Lines closer together than this (in pixels of a 256-pixel tile) are too tight to read. */
const MIN_SPACING = 6;
const SOUNDINGS_ACROSS = 5;
/** On the sea side of the coastline, ground higher than this (metres) is land the coastline missed, not drying ground. */
const DRY_LAND_METRES = 2;
/** Water shallower than this (metres) gets no sounding: it would only read 0. */
const EDGE_METRES = 0.05;

/** Cells read beyond a tile's edges for a chart with [spec]'s smoothing. */
const PASSES = [0, 1, 3];
export const marginFor = (spec) => PASSES[spec.smoothing] + 2;

// ------------------------------------------------------------------ the look

/** Colour bands for a fast lookup: where each starts (chart unit), and its colour as a canvas stores it (0 for clear). */
function fastBands(bands) {
  const from = Float64Array.from(bands, (b) => b.from);
  const pixel = Uint32Array.from(bands, (b) => canvasPixel(b.colour));
  return (depth) => {
    const k = firstAbove(from, depth) - 1;
    return k < 0 ? 0 : pixel[k];
  };
}

/** 0xRRGGBB as a canvas's pixels hold it (opaque), or 0 for clear. */
export const canvasPixel = (colour) => (colour === null ? 0 : ((0xff000000 | ((colour & 255) << 16) | (colour & 0xff00) | (colour >> 16)) >>> 0));

/** The index of the first of [sorted] above [value] (its length if none). */
export function firstAbove(sorted, value) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * What every tile of one chart draws, worked out once, for a survey from [shallowestMetres] to
 * [deepestMetres] (heights, negative below its zero). Throws SpecError for settings that can't make one.
 */
export function lookFor(saved, shallowestMetres, deepestMetres) {
  const spec = normalised(saved);
  const { perMetre } = unitOf(spec);
  if (!Number.isFinite(shallowestMetres) || !Number.isFinite(deepestMetres)) throw new SpecError('There are no depths in this layer');
  if (deepestMetres >= 0) throw new SpecError('There is no water in this layer');
  const { levels: lines, bands, zoomedOutBands } = plan(spec, -shallowestMetres * perMetre, -deepestMetres * perMetre);
  // Deepest first, so their heights go up.
  const levels = lines.reverse();
  const heights = Float64Array.from(levels, (l) => -l.depth / perMetre);
  const boldGap = spec.boldEvery / perMetre;
  return {
    spec, perMetre, levels, heights, boldGap, style: STYLES[spec.colours], dusk: spec.colours === 'PAPER_DUSK',
    colourAt: fastBands(bands), zoomedOutColourAt: fastBands(zoomedOutBands || bands),
    // How far (metres of height) each line is from the nearest other line.
    gaps: Float64Array.from(heights, (h, k) => {
      const gap = Math.min(k > 0 ? h - heights[k - 1] : Infinity, k < heights.length - 1 ? heights[k + 1] - h : Infinity);
      return Number.isFinite(gap) ? gap : boldGap;
    })
  };
}

// ------------------------------------------------------------------ the sums

/** Where between values [p] and [q] (0 to 1) the height [t] falls. */
const cross = (p, q, t) => (q === p ? 0.5 : Math.max(0, Math.min(1, (t - p) / (q - p))));

/**
 * Contour segments of [grid] ([w] by [h], NaN for no depth) at each of [heights] (ascending):
 * emit(level, x1, y1, x2, y2) in grid units. A cell with a missing corner draws nothing.
 */
export function segments(grid, w, h, heights, emit) {
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      const a = grid[i]; // top left, then clockwise
      const b = grid[i + 1];
      const c = grid[i + w + 1];
      const d = grid[i + w];
      if (a !== a || b !== b || c !== c || d !== d) continue;
      const hi = Math.max(a, b, c, d);
      for (let k = firstAbove(heights, Math.min(a, b, c, d)); k < heights.length && heights[k] <= hi; k++) {
        const t = heights[k];
        const kind = (a >= t ? 8 : 0) | (b >= t ? 4 : 0) | (c >= t ? 2 : 0) | (d >= t ? 1 : 0);
        const top = () => [x + cross(a, b, t), y];
        const right = () => [x + 1, y + cross(b, c, t)];
        const bottom = () => [x + cross(d, c, t), y + 1];
        const left = () => [x, y + cross(a, d, t)];
        const join = (p, q) => emit(k, p[0], p[1], q[0], q[1]);
        switch (kind) {
          case 1: case 14: join(left(), bottom()); break;
          case 2: case 13: join(bottom(), right()); break;
          case 3: case 12: join(left(), right()); break;
          case 4: case 11: join(top(), right()); break;
          case 6: case 9: join(top(), bottom()); break;
          case 7: case 8: join(left(), top()); break;
          case 5: case 10:
            // A saddle: the cell's middle says which corners are joined.
            if ((kind === 5) === (a + b + c + d) / 4 >= t) {
              join(left(), top());
              join(bottom(), right());
            } else {
              join(left(), bottom());
              join(top(), right());
            }
            break;
          default:
        }
      }
    }
  }
}

/**
 * [values] smoothed [passes] times with a light 3 x 3 average, never deeper than they were: a shoal
 * keeps its height, so smoothing can only make water look shallower. Cells with no depth stay so.
 */
export function smoothed(values, cols, rows, passes) {
  let current = values;
  for (let pass = 0; pass < passes; pass++) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (current[i] !== current[i]) {
          next[i] = NaN;
          continue;
        }
        let sum = 0;
        let weights = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(rows - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(cols - 1, x + 1); xx++) {
            const v = current[yy * cols + xx];
            if (v !== v) continue;
            const weight = (xx === x ? 2 : 1) * (yy === y ? 2 : 1);
            sum += v * weight;
            weights += weight;
          }
        }
        next[i] = Math.max(sum / weights, values[i]);
      }
    }
    current = next;
  }
  return current;
}

/**
 * The shallowest water in each [patch]-cell square of the part of [grid] ([w] to a row) [cols] by [rows]
 * from [margin] in: [{ x, y, height }]. A square with dry ground in it gets none, as its shallowest is
 * just the water's edge.
 */
export function soundings(grid, w, margin, cols, rows, patch) {
  const out = [];
  for (let py = 0; py < rows; py += patch) {
    for (let px = 0; px < cols; px += patch) {
      let best = null;
      let dry = false;
      for (let y = py; y < Math.min(rows, py + patch) && !dry; y++) {
        for (let x = px; x < Math.min(cols, px + patch); x++) {
          const height = grid[(y + margin) * w + x + margin];
          if (height >= 0) {
            dry = true;
            break;
          }
          if (height > (best?.height ?? -Infinity)) best = { x, y, height };
        }
      }
      if (!dry && best && best.height < -EDGE_METRES) out.push(best);
    }
  }
  return out;
}

/** Whether a survey's water ([model], its overview) lies mostly inside the coastline's land: a lake or dam. */
export function looksInland(model, bounds, coast) {
  const rings = ringsNear(coast, bounds.west, bounds.south, bounds.east, bounds.north);
  if (!rings.length) return false;
  const water = [];
  for (let i = 0; i < model.values.length; i++) if (model.values[i] < 0) water.push(i);
  if (water.length < 20) return false;
  const step = Math.max(1, Math.floor(water.length / 300));
  let tried = 0;
  let inland = 0;
  for (let k = 0; k < water.length; k += step) {
    const x = model.bbox[0] + (((water[k] % model.cols) + 0.5) / model.cols) * (model.bbox[2] - model.bbox[0]);
    const y = model.bbox[3] - ((Math.floor(water[k] / model.cols) + 0.5) / model.rows) * (model.bbox[3] - model.bbox[1]);
    const [lng, lat] = model.crs.toLonLat(x, y);
    tried++;
    if (isLand(rings, worldX(lng), worldY(lat))) inland++;
  }
  return inland >= tried * 0.8;
}

/**
 * A ring's points on a tile, [scale] pixels to the world and [ox], [oy] the tile's corner, leaving out
 * points that can't matter: a run of them all off one side of the tile. What is inside stays exact.
 */
export function ringOnTile({ x, y }, scale, ox, oy, size) {
  const off = (px, py) => (px < -4 ? 1 : px > size + 4 ? 2 : 0) | (py < -4 ? 4 : py > size + 4 ? 8 : 0);
  const out = [];
  const n = x.length;
  let kept = 0;
  let px = x[0] * scale - ox;
  let py = y[0] * scale - oy;
  let here = off(px, py);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const nx = x[j] * scale - ox;
    const ny = y[j] * scale - oy;
    const next = off(nx, ny);
    if (i === 0 || !(kept & here & next)) {
      out.push(px, py);
      kept = here;
    }
    px = nx;
    py = ny;
    here = next;
  }
  return out;
}

// ------------------------------------------------------------------ drawing

const canvasOf = (size) => new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });

/**
 * The coastline's land on tile z/x/y: { mask, path, area }, or null when it has none near (open
 * sea, or outside Australia: the depth file's own shore is used there). Only within the depth layer's
 * own area, [bounds].
 */
function landOn(coast, bounds, z, x, y, size) {
  const tiles = 2 ** z;
  const lat = (row) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / tiles))) * 180) / Math.PI;
  const rings = ringsNear(coast, (x / tiles) * 360 - 180, lat(y + 1), ((x + 1) / tiles) * 360 - 180, lat(y));
  if (!rings.length) return null;
  const scale = tiles * size;
  const left = worldX(bounds.west) * scale - x * size;
  const top = worldY(bounds.north) * scale - y * size;
  const area = new Path2D();
  area.rect(left, top, worldX(bounds.east) * scale - x * size - left, worldY(bounds.south) * scale - y * size - top);
  const path = new Path2D();
  for (const ring of rings) {
    const p = ringOnTile(ring, scale, x * size, y * size, size);
    if (p.length < 6) continue;
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
    path.closePath();
  }
  const ctx = canvasOf(size);
  ctx.clip(area);
  ctx.fill(path, 'evenodd');
  const { data } = ctx.getImageData(0, 0, size, size);
  const mask = new Uint8Array(size * size);
  let any = false;
  for (let i = 0; i < mask.length; i++) {
    if (data[i * 4 + 3] < 128) continue;
    mask[i] = 1;
    any = true;
  }
  return any ? { mask, path, area } : null;
}

/** The way the line runs near [cx], [cy], in radians, kept upright; null where it is too short to tell. */
function directionNear(line, cx, cy, reach) {
  let along = 0;
  let across = 0;
  let n = 0;
  for (let i = 0; i < line.length; i += 4) {
    if (Math.hypot((line[i] + line[i + 2]) / 2 - cx, (line[i + 1] + line[i + 3]) / 2 - cy) > reach) continue;
    const dx = line[i + 2] - line[i];
    const dy = line[i + 3] - line[i + 1];
    // Doubled angles, so pieces drawn opposite ways agree.
    along += dx * dx - dy * dy;
    across += 2 * dx * dy;
    n++;
  }
  return n < 3 ? null : 0.5 * Math.atan2(across, along);
}

function textStyle(ctx, look, u, px) {
  ctx.font = `${px * u}px Roboto, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 2.6 * u;
  ctx.strokeStyle = look.dusk ? '#202020' : '#ffffff';
  ctx.fillStyle = look.dusk ? '#e6e6e6' : '#333333';
  return (text, x, y) => {
    ctx.strokeText(text, x, y + px * u * 0.35);
    ctx.fillText(text, x, y + px * u * 0.35);
  };
}

/** Depths along the lines drawn, spaced out and kept clear of those [placed] already, the land and the tile's edges. */
function drawLabels(ctx, look, lines, size, u, onLand, placed) {
  const write = textStyle(ctx, look, u, 13);
  const gap = 230 * u;
  const edge = 26 * u;
  look.levels.forEach((level, k) => {
    if (level.depth <= 1e-9) return; // the water's edge: a "0" says nothing
    const line = lines[k];
    const text = label(level.depth);
    const half = ctx.measureText(text).width / 2 + 2 * u;
    let since = gap / 2;
    for (let i = 0; i < line.length; i += 4) {
      since += Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
      if (since < gap) continue;
      const cx = (line[i] + line[i + 2]) / 2;
      const cy = (line[i + 1] + line[i + 3]) / 2;
      if (cx < edge || cy < edge || cx > size - edge || cy > size - edge || onLand(cx, cy)) continue;
      if (placed.some((p) => Math.abs(p.x - cx) < p.half + half && Math.abs(p.y - cy) < p.half + half)) continue;
      const angle = directionNear(line, cx, cy, 10 * u);
      if (angle === null) continue;
      placed.push({ x: cx, y: cy, half });
      since = 0;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      write(text, 0, 0);
      ctx.restore();
    }
  });
}

/**
 * Draws tile z/x/y of a chart on a new canvas, [size] pixels across: [read] is its depths with
 * marginFor(spec) cells beyond every side, [bounds] the survey's area and [coast] the coastline's
 * rings (none to take the shore from the depth file).
 */
export function drawTile(look, read, { z, x, y, size, bounds, coast }) {
  const { spec, levels, heights, style, perMetre } = look;
  const u = size / 256;
  const margin = marginFor(spec);
  const w = size + 2 * margin;
  const grid = smoothed(read, w, w, PASSES[spec.smoothing]);
  const land = coast.length ? landOn(coast, bounds, z, x, y, size) : null;
  const onLand = (px, py) => Boolean(land && px >= 0 && py >= 0 && px < size && py < size && land.mask[Math.floor(py) * size + Math.floor(px)]);
  const fine = z >= FINE_LINES[spec.fineLines];
  const minGap = MIN_SPACING * u;

  // Each piece of line is kept only where it can be read: from the seabed's slope in its cell, how far
  // apart the lines lie there. Decided from the depths alone, so neighbouring tiles agree at their edges.
  const lines = levels.map(() => []);
  const shift = 0.5 - margin;
  segments(grid, w, w, heights, (k, x1, y1, x2, y2) => {
    const level = levels[k];
    if (level.fine && !fine) return;
    // The coastline draws the shore: the depth file's own 0 line, and lines on land, are left out.
    if (land && (level.depth <= 1e-9 || onLand((x1 + x2) / 2 + shift, (y1 + y2) / 2 + shift))) return;
    if (!level.safety && level.depth > 1e-9) {
      const i = Math.min(w - 2, Math.floor((y1 + y2) / 2)) * w + Math.min(w - 2, Math.floor((x1 + x2) / 2));
      const [a, b, c, d] = [grid[i], grid[i + 1], grid[i + w + 1], grid[i + w]];
      // Metres of height to a pixel across the cell.
      const slope = Math.hypot((b - a + c - d) / 2, (d - a + c - b) / 2);
      if (!level.bold) {
        if (look.gaps[k] < minGap * slope) return;
      } else {
        let stride = 1;
        while (stride < 64 && look.boldGap * stride < minGap * slope) stride *= 2;
        const steps = level.depth / (spec.boldEvery * stride);
        if (stride > 1 && Math.abs(steps - Math.round(steps)) > 1e-6) return;
      }
    }
    lines[k].push(x1 + shift, y1 + shift, x2 + shift, y2 + shift);
  });

  const ctx = canvasOf(size);
  if (spec.areas || spec.land) {
    const image = ctx.createImageData(size, size);
    const pixels = new Uint32Array(image.data.buffer);
    const colourAt = fine ? look.colourAt : look.zoomedOutColourAt;
    const landPixel = spec.land ? canvasPixel(style.land) : 0;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const v = grid[(j + margin) * w + margin + i];
        const k = j * size + i;
        if (land?.mask[k]) pixels[k] = landPixel;
        else if (v !== v) pixels[k] = 0;
        // On the sea side of the coastline, ground the depth file calls dry is drying ground (wharves
        // and banks), unless it's well above the tides.
        else if (land && v >= 0) pixels[k] = v > DRY_LAND_METRES ? landPixel : colourAt(0);
        else pixels[k] = colourAt(-v * perMetre);
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  // Fine first, then bold, then the safety contour on top.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const passes = [
    { of: (l) => !l.bold && !l.safety, colour: style.fineLine, width: 0.8 },
    { of: (l) => l.bold && !l.safety, colour: style.boldLine, width: 1.3 },
    { of: (l) => l.safety, colour: look.dusk ? 0xd8d8d8 : SAFETY_LINE, width: 2.4 }
  ];
  for (const pass of passes) {
    ctx.strokeStyle = hex(pass.colour);
    ctx.lineWidth = pass.width * u;
    ctx.beginPath();
    levels.forEach((level, k) => {
      if (!pass.of(level)) return;
      const line = lines[k];
      for (let i = 0; i < line.length; i += 4) {
        ctx.moveTo(line[i], line[i + 1]);
        ctx.lineTo(line[i + 2], line[i + 3]);
      }
    });
    ctx.stroke();
  }
  if (land) {
    // Crisp land over everything, or a clean cut to the map below; then the shoreline.
    ctx.save();
    ctx.clip(land.area);
    if (spec.land) ctx.fillStyle = hex(style.land);
    else ctx.globalCompositeOperation = 'destination-out';
    ctx.fill(land.path, 'evenodd');
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = hex(style.boldLine);
    ctx.lineWidth = 1.1 * u;
    ctx.stroke(land.path);
    ctx.restore();
  }
  const placed = [];
  if (spec.soundings) {
    // The coastline's land counts as dry ground.
    const ground = land ? grid.slice() : grid;
    if (land) for (let i = 0; i < land.mask.length; i++) if (land.mask[i]) ground[(Math.floor(i / size) + margin) * w + margin + (i % size)] = 1;
    const write = textStyle(ctx, look, u, 12);
    const patch = Math.ceil(size / SOUNDINGS_ACROSS);
    for (const s of soundings(ground, w, margin, size, size, patch)) {
      const text = soundingLabel(-s.height * perMetre);
      const half = ctx.measureText(text).width / 2 + 2 * u;
      // Kept inside its own square, so it never runs into the next tile.
      const inSquare = (v, room) => {
        const from = Math.floor(v / patch) * patch;
        return Math.max(from + room, Math.min(Math.min(size, from + patch) - room, v));
      };
      const at = { x: inSquare(s.x, half), y: inSquare(s.y, 8 * u), half };
      write(text, at.x, at.y);
      placed.push(at);
    }
  }
  if (spec.labels) drawLabels(ctx, look, lines, size, u, onLand, placed);
  return ctx.canvas;
}
