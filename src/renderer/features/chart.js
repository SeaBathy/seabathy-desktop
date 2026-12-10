// "Make a chart", as on the phone (ui/ChartMakerDialog.kt): a chart drawn from a depth layer to the
// user's own settings, with the choices AT5 Chart Maker gives. Its defaults are that program's soft
// chart style, so one press makes a chart. Depths are typed and shown in the chart's own unit.

import { api, toast, logError } from '../core.js';
import { body, caption, sectionHeader, row, switchRow, addRow, setRowText, showPanel, showChoicePanel, input } from '../ui/panels.js';
import { loadNavSettings } from '../nav/units.js';
import { SpecError, STYLES, AUTO, defaultsFor, normalised, unitOf, autoStep, wideningText, readLines, parseCustom, label, soundingLabel } from '../chart/levels.js';
import { lookFor, smoothed, soundings } from '../chart/tiles.js';
import { contourAt } from '../fishing/plotterGpx.js';

const STEPS = { METRES: ['0.5', '1', '2', '5', '10', '20'], FEET: ['1', '2', '5', '10', '20', '50'], FATHOMS: ['0.5', '1', '2', '5', '10'] };
const FINE = [['CLOSE', 'When zoomed in close'], ['MEDIUM', 'From medium zoom'], ['ALWAYS', 'Always']];
const SMOOTHING = ['Off', 'Light (recommended)', 'Strong'];
const HIGHLIGHTS = [[0xffb347, 'Orange'], [0xffe14d, 'Yellow'], [0xc49be8, 'Purple'], [0xf58bc0, 'Pink']];
const NOT_FOR_NAVIGATION = 'Not for navigation: always carry official charts.';
/** About the most soundings a saved copy gets. */
const MAX_SOUNDINGS = 3000;

/** "10-20" or "20" (0 to 20) as two depths, [0, 0] for empty, or null when it can't be read. */
export function readRange(text) {
  const t = text.toLowerCase().replace(/\s|[mft]+$/g, '');
  if (!t || t === 'all') return [0, 0];
  const found = /^(?:(\d*\.?\d+)-)?(\d*\.?\d+)$/.exec(t);
  if (!found) return null;
  const range = [Number(found[1] || 0), Number(found[2])].sort((a, b) => a - b);
  return range[1] - range[0] < 0.01 ? null : range;
}

/** A panel with one box to type in; [onDone] answers whether the text was taken, and the panel then closes. */
function edit(title, note, value, onDone) {
  const content = body();
  if (note) content.append(caption(note, 0));
  const field = addRow(content, input({ value }));
  const submit = () => { if (onDone(field.value.trim())) handle.dismiss(); };
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const handle = showPanel(title, content, { actionLabel: 'Save', onAction: submit });
  setTimeout(() => { field.focus(); field.select(); }, 0);
}

/** What [check] says is wrong, as a message to the user; true when nothing is. */
function accepted(check) {
  try {
    check();
    return true;
  } catch (error) {
    if (!(error instanceof SpecError)) throw error;
    toast(error.message);
    return false;
  }
}

/** The settings of a chart of [layerName]; [onMake] gets them, and answers whether the chart was made. */
function showSettings(layerName, initial, editing, onMake) {
  const spec = normalised(initial);
  const unit = unitOf(spec);
  const depth = (v) => `${label(v)} ${unit.label}`;
  const range = (from, to) => (to > 0 ? `${label(from)} to ${depth(to)}` : 'Every depth');
  const typedRange = (from, to) => (to > from ? `${label(from)}-${label(to)}` : '');
  const everyLines = () => Boolean(readLines(spec).every);
  const content = body();
  const refreshers = [];
  const set = (changes) => {
    Object.assign(spec, changes);
    refreshers.forEach((refresh) => refresh());
  };

  const add = (title, value, onClick, shown = () => true) => {
    const node = addRow(content, row(title, '', onClick));
    refreshers.push(() => {
      setRowText(node, title, value());
      node.hidden = !shown();
    });
  };
  const addSwitch = (key, title, detail, shown = () => true) => {
    const node = addRow(content, switchRow(title, detail, spec[key], true, (on) => set({ [key]: on })));
    refreshers.push(() => { node.hidden = !shown(); });
  };
  const choose = (title, choices, current, onChosen) => showChoicePanel(title, choices.map(([, text]) => text), choices.findIndex(([value]) => value === current), (i) => onChosen(choices[i][0]));
  const number = (key, title, note = '', allowZero = true) => edit(title, note, label(spec[key]), (text) => {
    const value = text ? Number(text.replace(',', '.')) : NaN;
    if (!(value >= 0) || !Number.isFinite(value)) toast(`Type a depth in ${unit.label}`);
    else if (!value && !allowZero) toast('Type a depth more than 0');
    else {
      set({ [key]: value });
      return true;
    }
    return false;
  });
  const depths = (title, note, from, to, example) => edit(title, note, typedRange(spec[from], spec[to]), (text) => {
    const typed = readRange(text);
    if (!typed) toast(`Type two depths such as ${example}, or leave it empty`);
    else set({ [from]: typed[0], [to]: typed[1] });
    return Boolean(typed);
  });

  content.append(sectionHeader('FROM'), caption(layerName, 0), caption(`A chart drawn on this PC from your own depth file, to your settings. ${NOT_FOR_NAVIGATION}`));

  content.append(sectionHeader('LOOK'));
  const styles = Object.entries(STYLES).map(([id, style]) => [id, style.label]);
  add('Colours', () => STYLES[spec.colours].label, () => choose('Colours', styles, spec.colours, (colours) => set({ colours })));
  add('White from', () => `Water deeper than ${depth(spec.whiteFrom)} is white; shallower gets a blue step at each line`, () => number('whiteFrom', 'White from', '', false),
    () => spec.areas && spec.colours.startsWith('SOFT'));
  add('Your colours', () => spec.customColours, () => edit('Your colours',
    'Start depth : colour, for example min:83B295, 0:73B6EF, 2:98C5F2, 5:BAD5E1. Min is the drying strip. Each colour runs to the next depth.', spec.customColours,
    (customColours) => accepted(() => {
      if (!parseCustom(customColours).water.length) throw new SpecError('Custom colours: add at least one depth and colour, such as 0:73B6EF');
      set({ customColours });
    })), () => spec.areas && spec.colours === 'CUSTOM');
  addSwitch('areas', 'Colour the water', 'Off draws the lines only');
  addSwitch('land', 'Land', 'Off leaves the map below to show the land', () => spec.areas);
  addSwitch('fileShore', 'Shore from the depth file', "Off: land and shore from Geoscience Australia's coastline in Australian waters. On: from the depth file, for a lake or dam (found by itself) or outside Australia");
  add('Drying strip', () => (spec.dryingStrip ? `Green where shallower than ${depth(spec.dryingStrip)}, as it dries at low tide` : 'Off'), () => number('dryingStrip', 'Drying strip',
    'Water shallower than this is green, as it dries at low tide. Most surveys are from mean sea level: use about half the spring tide range. 0 for none.'), () => spec.areas);

  content.append(sectionHeader('LINES'));
  const autoText = `Auto: ${depth(autoStep(spec))} in the shallows, wider deeper`;
  add('Lines every', () => {
    const { every, depths: list } = readLines(spec);
    if (list) return `At ${list.map(label).join(', ')} ${unit.label}`;
    return spec.lines.toLowerCase() === AUTO ? autoText : depth(every);
  }, () => {
    const own = 'own';
    const choices = [[AUTO, autoText], ...STEPS[spec.unit].map((s) => [s, `${s} ${unit.label}`]), [own, 'Your own depths…']];
    const current = choices.some(([value]) => value === spec.lines) ? spec.lines : own;
    choose('Lines every', choices, current, (lines) => {
      if (lines !== own) set({ lines });
      else {
        edit('Your own depths', `Depths in ${unit.label}, for example 2, 5, 10, 20, 50 for exactly those lines, or one number for a line every that many.`, current === own ? spec.lines : '',
          (text) => accepted(() => {
            readLines({ ...spec, lines: text });
            set({ lines: text || AUTO });
          }));
      }
    });
  });
  addSwitch('widerInDeep', 'Wider in deep water', `Like a paper chart: wider spacing past ${wideningText(spec)}`, everyLines);
  add('Bold lines every', () => depth(spec.boldEvery), () => number('boldEvery', 'Bold lines every', '', false), everyLines);
  add('Lines between the bold ones', () => `Show ${FINE.find(([id]) => id === spec.fineLines)[1].toLowerCase()}; the colours step with them`,
    () => choose('Lines between the bold ones', FINE, spec.fineLines, (fineLines) => set({ fineLines })), everyLines);
  add('Line depths', () => range(spec.linesFrom, spec.linesTo), () => depths('Line depths',
    'Lines only between two depths, for example 0-50 for the reef and shallows or 20-200 offshore. Empty for every depth.', 'linesFrom', 'linesTo', '0-50'));
  addSwitch('onlyWithinLines', 'Leave out water outside these depths', 'It is left clear, so the map below shows; the drying strip and land still show', () => spec.areas && spec.linesTo > 0);
  addSwitch('labels', 'Depths on the lines', "Each line's depth written along it");
  addSwitch('soundings', 'Soundings', 'The shallowest depth in each patch of seabed, as a number');

  content.append(sectionHeader('SAFETY AND HIGHLIGHT'));
  add('Safety depth', () => (spec.safetyDepth ? `Shallower than ${depth(spec.safetyDepth)} is red, with a bold line` : 'Off'), () => number('safetyDepth', 'Safety depth',
    "Water shallower than this is red, with a bold line, like a plotter's safety contour. It only colours the depths in your file: it is not a safety feature. 0 for none."));
  add('Highlight', () => (spec.highlightTo > spec.highlightFrom ? `${range(spec.highlightFrom, spec.highlightTo)} in its own colour` : 'Off'), () => depths('Highlight',
    'A depth range in a stand-out colour, for example 10-20 for a favourite fishing depth. Empty for none.', 'highlightFrom', 'highlightTo', '10-20'));
  add('Highlight colour', () => HIGHLIGHTS.find(([c]) => c === spec.highlightColour)?.[1] || 'Orange',
    () => choose('Highlight colour', HIGHLIGHTS, spec.highlightColour, (highlightColour) => set({ highlightColour })), () => spec.areas && spec.highlightTo > spec.highlightFrom);

  content.append(sectionHeader('DETAIL'), caption('Drawn from every depth in the file: zoom in for the full detail. Zoomed out, lines too close together to read are thinned out (the bold ones stay).', 0));
  add('Smoothing', () => `${SMOOTHING[spec.smoothing]}. Never makes water deeper than the file says`,
    () => showChoicePanel('Smoothing', SMOOTHING, spec.smoothing, (smoothing) => set({ smoothing })));
  content.append(caption("Shallow patches are always kept. Depths are from your file's own zero, often mean sea level rather than the lowest tide, so there can be less water than the chart shows."));

  set({});
  const handle = showPanel(editing ? 'Chart settings' : 'Make a chart', content, {
    actionLabel: editing ? 'Make again' : 'Make chart',
    onAction: () => { if (accepted(() => onMake(spec))) handle.dismiss(); }
  });
}

/**
 * A chart's lines and soundings as GeoJSON, from its survey's overview ([model], each cell the shallowest
 * depth under it), so a big survey's copy is less detailed than the chart on the map.
 */
export function chartGeoJson(look, model, credit) {
  const { spec, levels, perMetre } = look;
  const { cols, rows, bbox, crs } = model;
  const round = (v) => Math.round(v * 1e6) / 1e6;
  const place = (c, r) => crs.toLonLat(bbox[0] + ((c + 0.5) / cols) * (bbox[2] - bbox[0]), bbox[3] - ((r + 0.5) / rows) * (bbox[3] - bbox[1])).map(round);
  const values = smoothed(model.values, cols, rows, [0, 1, 3][spec.smoothing]);
  const features = [];
  for (const level of levels) {
    // Grid positions for now: the rows and columns of a projected survey don't run along lat and lng.
    for (const line of contourAt({ values, cols, rows, lng: (x) => x, lat: (y) => y }, level.depth / perMetre)) {
      features.push({
        type: 'Feature', properties: { depth: level.depth, unit: unitOf(spec).label, bold: level.bold, safety: level.safety },
        geometry: { type: 'LineString', coordinates: line.map(([x, y]) => place(x, y)) }
      });
    }
  }
  if (spec.soundings) {
    const patch = Math.max(4, Math.ceil(Math.sqrt((cols * rows) / MAX_SOUNDINGS)));
    // The depths as they are in the file, not smoothed.
    for (const s of soundings(model.values, cols, 0, cols, rows, patch)) {
      features.push({
        type: 'Feature', properties: { sounding: Number(soundingLabel(-s.height * perMetre)), unit: unitOf(spec).label },
        geometry: { type: 'Point', coordinates: place(s.x, s.y) }
      });
    }
  }
  return { type: 'FeatureCollection', description: `Made with SeaBathy. ${NOT_FOR_NAVIGATION}`, credit, features };
}

export function create(app) {
  const closeSidePanel = () => {
    document.getElementById('side-panel').classList.remove('open');
    document.getElementById('scrim').hidden = true;
  };

  /** A new chart of depth layer [layer]. */
  function make(layer) {
    showSettings(layer.name, defaultsFor(loadNavSettings().units.depth.name), false, (spec) => {
      app.overlays.addChart(layer, spec);
      closeSidePanel();
      toast('Chart made. It draws in full detail as you zoom in. Not for navigation.');
    });
  }

  /** Chart [layer] drawn again with changed settings. */
  function change(layer) {
    showSettings(layer.fromName, layer.chart, true, (spec) => {
      app.overlays.setChart(layer.id, spec);
      closeSidePanel();
    });
  }

  async function save(layer) {
    try {
      const survey = app.overlays.depthSourceFor(layer.id);
      const copy = chartGeoJson(lookFor(layer.chart, survey.shallowestMetres, survey.deepestMetres), survey.model, app.overlays.creditsOf(layer).join(' • '));
      const path = await api.saveText(`${layer.name.replace(/[^\w .-]/g, '').trim() || 'chart'}.geojson`, JSON.stringify(copy), ['geojson']);
      if (path) toast(`Saved the chart's ${copy.features.some((f) => f.geometry.type === 'Point') ? 'lines and soundings' : 'lines'} to ${path}`);
    } catch (error) {
      logError('Chart', 'save FAILED', error);
      toast(`Couldn't save ${layer.name}`);
    }
  }

  return { name: 'chart', make, edit: change, save };
}
