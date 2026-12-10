// What a chart made from a depth layer draws, as on the phone (map/ChartLevels.kt, model/ChartSpec.kt)
// and in AT5 Chart Maker: the depths of its contour lines, which of them are bold, and the colour of
// the water between them. Every colour edge is also a line, so the colours change on the lines.
//
// Depths here are in the chart's own unit, positive down (ground above the depth file's zero is
// negative). Colours are 0xRRGGBB, or null where the chart is left clear.

import { DepthUnit } from '../nav/units.js';

/** A setting that can't make a chart, with what to tell the user. */
export class SpecError extends Error {}

export const AUTO = 'auto';
export const SAFETY_LINE = 0x1e1e1e;
export const SHALLOW = 0xf2a0a0;
export const WHITE = 0xffffff;
/** The most lines one chart takes. */
const MAX_LINES = 2000;
/** The most colour steps of a soft style: past this every other line gets one. */
const MAX_STEPS = 40;
const EPS = 1e-6;

const SOFT_RAMP = [0x20b4fc, 0x4cc2fc, 0x6accfc, 0x8ad2fc, 0xa2dafc, 0xb6e2f8, 0xc8eaf8];
const SOFT_BLUE_RAMP = [0x4084d6, 0xdeeefa];

/** The colours each style draws with, besides the water. */
export const STYLES = {
  SOFT: { label: 'Soft chart style (recommended)', land: 0xffef73, drying: 0x9ccd00, boldLine: 0x404040, fineLine: 0xa8a8a8 },
  PAPER: { label: 'Paper chart', land: 0xc9b97a, drying: 0x83b295, boldLine: 0x7d898c, fineLine: 0x7d898c },
  PAPER_DUSK: { label: 'Paper chart, dusk', land: 0x8f8457, drying: 0x6f977f, boldLine: 0x4a5254, fineLine: 0x5e686b },
  SOFT_BLUE: { label: 'Soft blue', land: 0xc9b97a, drying: 0x96c878, boldLine: 0x7d898c, fineLine: 0x9aa4a6 },
  CUSTOM: { label: 'Your own colours', land: 0xc9b97a, drying: 0x83b295, boldLine: 0x7d898c, fineLine: 0x7d898c }
};

/** When the lines between the bold ones appear: the zoom they show from. */
export const FINE_LINES = { CLOSE: 14, MEDIUM: 12, ALWAYS: 0 };

/** What each depth unit's charts use: round numbers of it, at about the same depths. */
const UNITS = {
  METRES: {
    // At least this spacing past each depth, as on a paper chart: 5 m past 50 m, and so on.
    auto: 1, widening: [[50, 5], [200, 10], [500, 50], [1000, 100]], paper: [0, 2, 5, 10],
    defaults: { boldEvery: 5, whiteFrom: 20, dryingStrip: 1.5, customColours: 'min:83B295, 0:73B6EF, 2:98C5F2, 5:BAD5E1, 10:D4EAEE' }
  },
  FEET: {
    auto: 5, widening: [[150, 20], [600, 50], [1500, 100], [3000, 500]], paper: [0, 6, 18, 30],
    defaults: { boldEvery: 10, whiteFrom: 60, dryingStrip: 5, customColours: 'min:83B295, 0:73B6EF, 6:98C5F2, 18:BAD5E1, 30:D4EAEE' }
  },
  FATHOMS: {
    auto: 1, widening: [[25, 2], [100, 5], [250, 20], [500, 50]], paper: [0, 1, 3, 5],
    defaults: { boldEvery: 5, whiteFrom: 10, dryingStrip: 1, customColours: 'min:83B295, 0:73B6EF, 1:98C5F2, 3:BAD5E1, 5:D4EAEE' }
  }
};

/**
 * How a chart is drawn, with AT5 Chart Maker's soft style to start from. Saved with the chart's layer.
 * [lines] is "auto", a spacing ("5") or a list ("2, 5, 10, 20"); [linesTo], [safetyDepth] and the
 * highlight are 0 for none; [fileShore] takes the shore from the depth file, not the coastline.
 */
export const defaultsFor = (unitName) => ({
  unit: unitName, lines: AUTO, widerInDeep: true, fineLines: 'ALWAYS', linesFrom: 0, linesTo: 0, onlyWithinLines: false,
  areas: true, colours: 'SOFT', land: true, fileShore: false, safetyDepth: 0, highlightFrom: 0, highlightTo: 0, highlightColour: 0xffb347,
  labels: true, soundings: false, smoothing: 1, ...UNITS[unitName].defaults
});

/** [spec] with anything missing or damaged in what was saved put right. */
export function normalised(spec) {
  const defaults = defaultsFor(UNITS[spec?.unit] ? spec.unit : 'METRES');
  const out = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = spec?.[key];
    out[key] = typeof value === typeof fallback && (typeof value !== 'number' || (Number.isFinite(value) && value >= 0)) ? value : fallback;
  }
  if (!STYLES[out.colours]) out.colours = 'SOFT';
  if (!(out.fineLines in FINE_LINES)) out.fineLines = 'ALWAYS';
  if (!out.boldEvery) out.boldEvery = defaults.boldEvery;
  if (!out.whiteFrom) out.whiteFrom = defaults.whiteFrom;
  out.lines = out.lines.trim() || AUTO;
  out.smoothing = Math.min(2, Math.round(out.smoothing));
  return out;
}

export const unitOf = (spec) => DepthUnit[spec.unit];
export const autoStep = (spec) => UNITS[spec.unit].auto;
/** "50, 200, 500 and 1000 m": the depths past which a spacing widens. */
export const wideningText = (spec) => `${UNITS[spec.unit].widening.map(([past]) => past).join(', ').replace(/, (\d+)$/, ' and $1')} ${unitOf(spec).label}`;

// ---------------------------------------------------------------- the lines

/** Reads "auto", "5" or "2, 5, 10, 20" (spaces or semicolons work too; "m" and "ft" are ignored): { every } or { depths }. */
export function readLines(spec) {
  const text = spec.lines.trim().toLowerCase();
  if (!text || text === AUTO) return { every: autoStep(spec) };
  const numbers = text.split(/[,;\s]+/).map((part) => part.replace(/[mft]+$/, '')).filter(Boolean).map(Number);
  if (!numbers.length || numbers.some(Number.isNaN)) throw new SpecError('Lines every: type a number, a list such as 2, 5, 10, or auto');
  if (numbers.some((v) => !Number.isFinite(v) || v < 0)) throw new SpecError('Lines every: depths must be 0 or more');
  if (numbers.length > 1) return { depths: [...new Set(numbers.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b) };
  if (!numbers[0]) throw new SpecError('Lines every: the spacing must be more than 0');
  return { every: numbers[0] };
}

/** Every multiple of [step] down to [deepest], at least [widening]'s spacing past each of its depths. */
function spaced(step, deepest, widening) {
  const out = [];
  let from = 0;
  let spacing = step;
  for (const [to, next] of [...widening, [Infinity, 0]]) {
    if (from >= deepest) break;
    const end = Math.min(to, deepest) + EPS;
    for (let k = Math.ceil((from + EPS) / spacing); ; k++) {
      const v = Math.round(k * spacing * 1e6) / 1e6;
      if (v > end) break;
      if (!out.length || v > out[out.length - 1] + EPS) out.push(v);
      if (out.length > MAX_LINES * 4) throw new SpecError(`That makes too many lines. Pick a wider spacing or fewer line depths (at most ${MAX_LINES})`);
    }
    from = to;
    spacing = Math.max(step, next);
  }
  return out;
}

/** The depths of the contour lines [spec] asks for over water down to [deepest], shallowest first. */
export function lineDepths(spec, deepest) {
  if (!(deepest > 0)) return [];
  const { every, depths } = readLines(spec);
  const wanted = depths ? depths.filter((d) => d > 0 && d <= deepest) : spaced(every, deepest, spec.widerInDeep ? UNITS[spec.unit].widening : []);
  const lines = wanted.filter((d) => d >= spec.linesFrom - EPS && d <= (spec.linesTo || Infinity) + EPS);
  if (lines.length > MAX_LINES) throw new SpecError(`That makes ${lines.length} lines. Pick a wider spacing or fewer line depths (at most ${MAX_LINES})`);
  return lines;
}

const isMultiple = (value, of) => Math.abs(value / of - Math.round(value / of)) < 1e-6;

// ---------------------------------------------------------------- the whole chart

/**
 * The chart [spec] makes of water from [shallowest] (negative where the file has ground above zero) to
 * [deepest]: { levels, bands, zoomedOutBands }. Levels are { depth, bold, safety, fine }, shallowest
 * first; bands are { from, colour }; zoomedOutBands is null unless the fine lines wait for a zoom.
 */
export function plan(spec, shallowest, deepest) {
  const hasLand = shallowest < 0;
  const lines = lineDepths(spec, deepest);
  const { every, depths: list } = readLines(spec);
  const spacingAt = (depth) => (spec.widerInDeep ? UNITS[spec.unit].widening.reduce((s, [past, least]) => (depth > past + EPS ? Math.max(every, least) : s), every) : every);
  // A list is the depths the user wants: all of them bold.
  const isBold = (d) => Boolean(list) || d <= EPS || isMultiple(d, spec.boldEvery) || spacingAt(d) >= spec.boldEvery - EPS;
  const bands = spec.areas ? colourBands(spec, lines, hasLand) : [];
  const fineWait = spec.fineLines !== 'ALWAYS' && lines.some((d) => !isBold(d));
  const zoomedOutBands = fineWait && spec.areas ? colourBands(spec, lines.filter(isBold), hasLand) : null;

  const key = (d) => Math.round(d * 1e4);
  const edges = (list2) => (list2 || []).map((b) => b.from).filter(Number.isFinite);
  const depths = new Map();
  for (const d of [...lines, ...(hasLand ? [0] : []), ...(spec.safetyDepth ? [spec.safetyDepth] : []), ...edges(bands), ...edges(zoomedOutBands)]) {
    if (d >= -EPS && d <= deepest + EPS) depths.set(key(d), d);
  }
  const lineKeys = new Set(lines.map(key));
  // Colour edges zoomed out (the drying line, the ends of a highlight, the bold lines) show at every zoom.
  const alwaysKeys = new Set(edges(zoomedOutBands).map(key));
  const levels = [...depths.values()].sort((a, b) => a - b).map((depth) => {
    const safety = spec.safetyDepth > 0 && Math.abs(depth - spec.safetyDepth) < EPS;
    const bold = isBold(depth);
    return { depth, bold, safety, fine: fineWait && lineKeys.has(key(depth)) && !bold && !safety && !alwaysKeys.has(key(depth)) };
  });
  return { levels, bands, zoomedOutBands };
}

// ---------------------------------------------------------------- the colours

/** The colour of water at [depth] (minus for ground above zero), or null where it is left clear. */
export function colourAt(bands, depth) {
  let colour = null;
  for (const band of bands) {
    if (band.from > depth) break;
    colour = band.colour;
  }
  return colour;
}

/**
 * The colour bands for [spec] with contour lines at [lines]: ground, the drying strip, the style's
 * water, then the safety depth and the highlight on top, and water outside the line depths left clear
 * when asked. Neighbouring bands of one colour are joined.
 */
export function colourBands(spec, lines, hasLand) {
  const style = STYLES[spec.colours];
  const custom = spec.colours === 'CUSTOM' ? parseCustom(spec.customColours) : null;
  const water = spec.dryingStrip;
  const bands = [{ from: -Infinity, colour: spec.land && hasLand ? style.land : null }];
  if (water > EPS) bands.push({ from: 0, colour: custom?.drying ?? style.drying });

  if (spec.colours === 'SOFT' || spec.colours === 'SOFT_BLUE') {
    const white = lines.find((d) => d >= spec.whiteFrom - EPS && d > water + EPS);
    let steps = [water, ...lines.filter((d) => d > water + EPS && (white === undefined || d < white - EPS))];
    while (steps.length > MAX_STEPS) steps = steps.filter((_, i) => i % 2 === 0);
    const soft = spec.colours === 'SOFT';
    const last = Math.max(EPS, steps[steps.length - 1]);
    steps.forEach((from, i) => {
      const t = steps.length <= 1 ? 0 : soft ? i / (steps.length - 1) : Math.sqrt(Math.max(0, from) / last);
      bands.push({ from, colour: rampColour(soft ? SOFT_RAMP : SOFT_BLUE_RAMP, t) });
    });
    if (white !== undefined) bands.push({ from: white, colour: WHITE });
  } else {
    const paper = spec.colours === 'PAPER_DUSK' ? [0x629acb, 0x81a8ce, 0x9eb5c0, 0xb4c7ca] : [0x73b6ef, 0x98c5f2, 0xbad5e1, 0xd4eaee];
    const own = custom ? custom.water : UNITS[spec.unit].paper.map((from, i) => ({ from, colour: paper[i] }));
    if (!own.length) throw new SpecError('Custom colours: add at least one depth and colour, such as 0:73B6EF');
    // Bands starting in the drying strip start where it ends instead; of those only the deepest is kept.
    const first = own.filter((b) => b.from <= water + EPS).pop() || own[0];
    bands.push({ from: water, colour: first.colour }, ...own.filter((b) => b.from > water + EPS));
  }

  const recolour = (from, to, colour) => {
    for (const at of [from, to]) {
      const k = bands.findLastIndex((b) => b.from <= at + EPS);
      if (Number.isFinite(at) && k >= 0 && Math.abs(bands[k].from - at) > EPS) bands.splice(k + 1, 0, { from: at, colour: bands[k].colour });
    }
    bands.forEach((b, i) => { if (b.from >= from - EPS && b.from < to - EPS) bands[i] = { from: b.from, colour }; });
  };
  if (spec.safetyDepth > water + EPS) recolour(water, spec.safetyDepth, SHALLOW);
  const from = Math.max(spec.highlightFrom, water);
  if (spec.highlightTo > from + EPS) recolour(from, spec.highlightTo, spec.highlightColour);
  if (spec.onlyWithinLines && lines.length) {
    // Each end only when the line depths stop short of it; the drying strip still shows.
    if (spec.linesFrom > 0) recolour(water, Math.max(lines[0], water), null);
    if (spec.linesTo > 0) recolour(lines[lines.length - 1], Infinity, null);
  }
  return bands.filter((b, i) => i === 0 || b.colour !== bands[i - 1].colour);
}

/** "min:83B295, 0:73B6EF, 2:98C5F2" (start depth : RRGGBB; min is the drying strip) as { drying, water }. */
export function parseCustom(text) {
  let drying = null;
  const water = new Map();
  for (const item of text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const colon = item.indexOf(':');
    if (colon < 0) throw new SpecError('Custom colours: write each as depth:colour, such as 2:98C5F2');
    const at = item.slice(0, colon).trim().toLowerCase();
    const hex = item.slice(colon + 1).trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(hex)) throw new SpecError(`Custom colours: '${hex}' should be 6 letters and digits, such as 98C5F2`);
    const colour = Number.parseInt(hex, 16);
    if (at === 'min') {
      drying = colour;
      continue;
    }
    if (!/^\d*\.?\d+$/.test(at)) throw new SpecError(`Custom colours: '${at}' is not a depth`);
    const depth = Math.round(Number(at) * 1000) / 1000;
    if (!water.has(depth)) water.set(depth, colour);
  }
  if (water.size > 30) throw new SpecError('Custom colours: at most 30 depths');
  return { drying, water: [...water].map(([from, colour]) => ({ from, colour })).sort((a, b) => a.from - b.from) };
}

function rampColour(ramp, t) {
  const f = Math.max(0, Math.min(1, t)) * (ramp.length - 1);
  const a = Math.min(ramp.length - 2, Math.floor(f));
  return [16, 8, 0].reduce((colour, shift) => {
    const x = (ramp[a] >> shift) & 255;
    const y = (ramp[a + 1] >> shift) & 255;
    return colour | (Math.round(x + (y - x) * (f - a)) << shift);
  }, 0);
}

// ---------------------------------------------------------------- labels

/** A depth as it is written on the chart: "5", "1.5", "0.25". */
export const label = (depth) => String(Math.round(depth * 100) / 100);

/** A spot sounding: to a tenth under 31, as on paper charts, whole above, always to the shallower side. */
export const soundingLabel = (depth) => String(depth < 31 ? Math.floor(depth * 10 + 1e-6) / 10 : Math.floor(depth + 1e-6));

/** A colour as CSS writes it: "#RRGGBB". */
export const hex = (colour) => `#${colour.toString(16).padStart(6, '0').toUpperCase()}`;
