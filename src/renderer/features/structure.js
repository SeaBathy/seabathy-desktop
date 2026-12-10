// "Find structure" on a depth layer, as on the phone (fishing/StructureFeature.kt): looks through the
// depths on screen, or the whole layer when it is small, for pinnacles, ledges and holes, marks them
// on the chart and lists them best first, cut to a range of depths. A row goes to its mark; SAVE keeps
// it as a waypoint. A click on a mark on the chart says what it is, with the same Save.

import { toast, log, logError } from '../core.js';
import { el, body, caption, row, addRow, button, setRowText, showPanel, showChoicePanel } from '../ui/panels.js';
import { loadNavSettings } from '../nav/units.js';
import { formatPosition } from '../util/coords.js';
import { findStructure, describeMark, markName, depthBands, inBand, Kind } from '../fishing/structureFinder.js';
import { showMapInfo, closeMapInfo } from '../ui/mapInfo.js';
import { closeSidePanel, refreshWaypoints } from '../app.js';

const TAG = 'StructureFinder';
const SOURCE = 'structure';
const COLOURS = { [Kind.PINNACLE]: '#FBBF24', [Kind.LEDGE]: '#F472B6', [Kind.HOLE]: '#60A5FA' };
const EMPTY = { type: 'FeatureCollection', features: [] };
/** A survey with no more cells a side than this is looked at whole. */
const SMALL_SIDE = 700;
const CLICK_PX = 12;
const GUESS = 'An automatic guess from the chart depths, not a survey: check it on your sounder.';

export function create(app) {
  const map = app.map;
  let marks = [];
  let band = 0;
  let about = null; // { name, whole, cellMetres }
  let saved = new Set();
  let panel = null;
  let search = 0;

  const unit = () => loadNavSettings().units.depth;
  const shownMarks = () => {
    const range = depthBands(unit())[band];
    return marks.map((mark, index) => ({ mark, index })).filter(({ mark }) => inBand(range, mark));
  };

  const clearChip = el('button', 'map-chip', '✕ Clear structure');
  clearChip.hidden = true;
  clearChip.addEventListener('click', clear);
  document.getElementById('tool-chips').append(clearChip);

  function draw() {
    map.getSource(SOURCE)?.setData(marks.length ? {
      type: 'FeatureCollection',
      features: shownMarks().map(({ mark, index }) => ({
        type: 'Feature', properties: { colour: COLOURS[mark.kind], label: String(index + 1), i: index }, geometry: { type: 'Point', coordinates: [mark.lng, mark.lat] }
      }))
    } : EMPTY);
    clearChip.hidden = !marks.length || Boolean(panel);
  }

  function clear() {
    search++;
    marks = [];
    saved = new Set();
    closeMapInfo();
    draw();
  }

  /** Looks for structure in [layer]'s depths. */
  async function find(layer) {
    const survey = app.overlays.depthSourceFor(layer.id);
    if (!survey) return;
    if (!layer.visible) {
      toast(`Turn ${layer.name} on to look for structure in it`);
      return;
    }
    const whole = Math.max(survey.model.width, survey.model.height) <= SMALL_SIDE;
    const mine = ++search;
    closeSidePanel();
    toast(`Looking for structure in ${layer.name}…`);
    try {
      const grid = await app.overlays.contours.grid(layer.id, survey, { whole });
      if (mine !== search) return;
      if (!grid) {
        toast(`${layer.name} isn't on screen: go to it first`);
        return;
      }
      const [west, south, east, north] = grid.part;
      const result = findStructure(grid, { within: (lat, lng) => lat >= south && lat <= north && lng >= west && lng <= east });
      log(TAG, `${result.marks.length} marks on a ${Math.round(result.cellMetres)} m grid of ${grid.cols}x${grid.rows}`);
      marks = result.marks;
      about = { name: layer.name, whole, cellMetres: result.cellMetres };
      band = 0;
      saved = new Set();
      showList();
    } catch (error) {
      logError(TAG, `search FAILED: ${layer.name}`, error);
      toast(`Couldn't read the depths of ${layer.name} just now: try again`);
    }
  }

  /** Keeps a mark as a waypoint (a fish icon, under a free name); remembered so it isn't saved twice. */
  function save(index) {
    const mark = marks[index];
    const base = markName(mark, unit());
    let name = base;
    for (let n = 2; app.waypoints.isNameTaken(name); n++) name = `${base} ${n}`;
    app.waypoints.add({
      name, lat: mark.lat, lng: mark.lng, icon: 'fish',
      description: `${describeMark(mark, unit())}. An automatic guess from the chart depths (SeaBathy structure finder): check it on the sounder.`
    });
    refreshWaypoints();
    saved.add(index);
    toast(`Saved ${name}`);
  }

  const lengthText = (mark) => `${Math.round(mark.lengthM * unit().perMetre)} ${unit().label}`;

  function markRow({ mark, index }) {
    const line = el('div', 'mark-row');
    const go = el('button', 'mark-go');
    const dot = el('span', 'wl-dot');
    dot.style.background = COLOURS[mark.kind];
    const words = el('span', 'wl-text');
    words.append(el('div', 'wl-name', `${index + 1}. ${describeMark(mark, unit())}`),
      el('div', 'wl-desc', formatPosition(mark.lat, mark.lng) + (mark.kind === Kind.LEDGE ? ` · ${lengthText(mark)} long` : '')));
    go.append(dot, words);
    go.title = 'Go to this mark';
    // Into the part of the chart the list leaves clear.
    go.addEventListener('click', () => map.easeTo({ center: [mark.lng, mark.lat], offset: [0, -map.getContainer().clientHeight * 0.22], duration: 600 }));
    const keep = el('button', 'chip', saved.has(index) ? 'SAVED' : 'SAVE');
    keep.disabled = saved.has(index);
    keep.title = 'Save as a waypoint';
    keep.addEventListener('click', () => {
      save(index);
      keep.textContent = 'SAVED';
      keep.disabled = true;
    });
    line.append(go, keep);
    return line;
  }

  function showList() {
    panel?.dismiss();
    closeMapInfo();
    const content = body();
    const cell = about.cellMetres >= 1000 ? `${(about.cellMetres / 1000).toFixed(1)} km` : `${Math.round(about.cellMetres)} m`;
    content.append(caption(`An automatic guess from the chart depths, not a survey: check each mark on your sounder. Looked through ${about.whole ? `all of ${about.name}` : `the depths of ${about.name} on screen`} on a ${cell} grid${about.whole ? '' : ': zoom in to find smaller structure'}.`, 0));
    const list = el('div');
    const bands = depthBands(unit());
    const fill = () => {
      const shown = shownMarks();
      list.replaceChildren(...shown.map(markRow));
      if (!marks.length) list.append(caption(`No clear structure in these depths. ${about.whole ? '' : 'Zoom in for smaller features, or look over rougher ground.'}`));
      else if (!shown.length) list.append(caption('None in this depth range.'));
    };
    const range = addRow(content, row('Depths', bands[band].label, () => showChoicePanel('Depths', bands.map((b) => b.label), band, (i) => {
      band = i;
      setRowText(range, 'Depths', bands[i].label);
      fill();
      draw();
    })));
    content.append(list);
    fill();
    if (marks.length) content.append(button('Clear marks', () => { clear(); panel?.dismiss(); }));
    const shown = showPanel('Structure', content, {
      overMap: true,
      onDismiss: () => {
        if (panel === shown) panel = null;
        draw();
      }
    });
    panel = shown;
    draw();
  }

  /** What a click at screen point [p] shows when it lands on a mark, or null. */
  function describe(p) {
    if (!marks.length || !map.getLayer('structure-dot')) return null;
    const near = map.queryRenderedFeatures([[p.x - CLICK_PX, p.y - CLICK_PX], [p.x + CLICK_PX, p.y + CLICK_PX]], { layers: ['structure-dot'] })
      .map((f) => f.properties.i).filter((i) => marks[i])
      .map((i) => [map.project([marks[i].lng, marks[i].lat]).dist(p), i]).sort((a, b) => a[0] - b[0])[0];
    if (!near) return null;
    const index = near[1];
    const mark = marks[index];
    return {
      badge: 'Structure', colour: COLOURS[mark.kind], title: `${index + 1}. ${markName(mark, unit())}`, subtitle: formatPosition(mark.lat, mark.lng),
      lines: [describeMark(mark, unit()), mark.kind === Kind.LEDGE && `Length: ${lengthText(mark)}`, saved.has(index) && 'Saved as a waypoint.'],
      actions: [
        ...(saved.has(index) ? [] : [{ label: 'Save waypoint', onClick: () => { save(index); closeMapInfo(); } }]),
        { label: 'All marks', onClick: showList }
      ],
      fine: GUESS
    };
  }

  document.addEventListener('nav-units-changed', draw);

  return {
    name: 'structure',
    find,
    describe,
    /** The marks on the chart now, for the plotter export. */
    shownMarks: () => shownMarks().map(({ mark }) => ({ name: markName(mark, unit()), lat: mark.lat, lng: mark.lng, desc: `${describeMark(mark, unit())}. Automatic guess from chart depths.` })),
    onLayersChanged() {
      // The survey they were found in was removed: the marks go too.
      if (marks.length && !app.overlays.stackTopFirst.some((l) => l.name === about.name)) clear();
    },
    onStyleInstalled() {
      if (map.getSource(SOURCE)) return;
      map.addSource(SOURCE, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'structure-dot', type: 'circle', source: SOURCE, paint: { 'circle-radius': 6, 'circle-color': ['get', 'colour'], 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
      map.addLayer({ id: 'structure-label', type: 'symbol', source: SOURCE, layout: { 'icon-image': ['concat', 'txt:#ffffff~', ['get', 'label']], 'icon-anchor': 'left', 'icon-offset': [9, 0] } });
      draw();
    }
  };
}
