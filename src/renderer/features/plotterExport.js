// "Export for a chartplotter", as on the phone (fishing/PlotterExport.kt): what is on the chart as a
// GPX file to copy to a plotter's SD card. Waypoints and the structure finder's marks go in as
// waypoints; depth contours at depths of the user's choosing (from the depth layer on top), the sea
// conditions' lines and temperature breaks when they're shown, and no-take zone edges when the zones
// are on, go in as named tracks. Only what is on screen, simplified and capped to suit a plotter.

import { api, toast, log, logError } from '../core.js';
import { body, caption, sectionHeader, row, switchRow, addRow, setRowText, showPanel, prompt } from '../ui/panels.js';
import { loadNavSettings } from '../nav/units.js';
import { buildPlotterGpx, clip, contourAt, contourName, depthsText, parseDepths, suggestDepths, seaLines, MAX_DEPTHS } from '../fishing/plotterGpx.js';
import * as Contours from '../conditions/contours.js';
import { noTakeZones, ZoneMode, ZONES_CREDIT } from '../map/marineZones.js';
import { features } from '../features.js';

const TAG = 'PlotterExport';
/** Temperature breaks gentler than this are never drawn, °C a km. */
const MIN_BREAK_PER_KM = 0.05;
/** Lines may stray by the chart's width over this: about a pixel or two. */
const TOLERANCE_PER_WIDTH = 3000;
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function create(app) {
  const map = app.map;
  const want = { waypoints: true, marks: true, contours: true, sea: true, breaks: true, zones: true };
  let depthsM = [];
  let typed = false;

  /** The part of the chart on screen, or null across the date line, which this leaves alone. */
  function screenBox() {
    const b = map.getBounds();
    const turn = Math.round(map.getCenter().lng / 360) * 360;
    const box = { west: b.getWest() - turn, south: b.getSouth(), east: b.getEast() - turn, north: b.getNorth() };
    return box.west < -180 || box.east > 180 ? null : box;
  }

  /** The topmost depth layer shown with depths on screen. */
  const depthLayer = (box) => app.overlays.stackTopFirst.find((l) => {
    const s = l.visible && app.overlays.depthSourceFor(l.id)?.bounds;
    return s && s.west < box.east && s.east > box.west && s.south < box.north && s.north > box.south;
  });

  function show() {
    const box = screenBox();
    if (!box) {
      toast('Move the chart off the date line to export it');
      return;
    }
    const inside = (p) => p.lat >= box.south && p.lat <= box.north && p.lng >= box.west && p.lng <= box.east;
    const unit = loadNavSettings().units.depth;
    const content = body();
    content.append(caption("Saves what's on the chart as a GPX file for a chartplotter: copy it to the plotter's SD card and import it there. Points become waypoints, lines become tracks. Not for navigation.", 0));
    content.append(sectionHeader('ON SCREEN'));
    const add = (key, title, detail, enabled = true, after = null) => addRow(content, switchRow(title, detail, want[key], enabled, (on) => {
      want[key] = on;
      after?.(on);
    }));

    const waypoints = app.waypoints.all.filter(inside);
    add('waypoints', 'Waypoints', `${count(waypoints.length, 'waypoint')} on screen`, waypoints.length > 0);
    const marks = features.structure.shownMarks().filter(inside);
    if (marks.length) add('marks', 'Structure marks', `${count(marks.length, 'mark')} from Find structure`);

    const layer = depthLayer(box);
    // Read once, for the suggested depths and the export.
    const grid = layer ? app.overlays.contours.grid(layer.id, app.overlays.depthSourceFor(layer.id)).catch((error) => {
      logError(TAG, 'depths FAILED', error);
      return null;
    }) : Promise.resolve(null);
    if (layer) {
      if (!depthsM.length) depthsM = parseDepths('10, 20, 30', unit);
      const value = () => `${depthsText(depthsM, unit)} ${unit.label}`;
      let depths = null;
      add('contours', 'Depth contours', `From ${layer.name}`, true, (on) => { depths.hidden = !on; });
      depths = addRow(content, row('Contour depths', value(), () => {
        prompt('Contour depths', { label: `Depths in ${unit.label}, separated by commas. Up to ${MAX_DEPTHS}.`, value: depthsText(depthsM, unit), placeholder: '10, 20, 30' }, (text) => {
          const parsed = parseDepths(text, unit);
          if (!parsed.length) {
            toast('Type at least one depth, like 20');
            return;
          }
          depthsM = parsed;
          typed = true;
          setRowText(depths, 'Contour depths', value());
        });
      }));
      depths.hidden = !want.contours;
      if (!typed) {
        grid.then((g) => {
          const suggested = g ? suggestDepths(-g.range[1], -g.range[0], unit) : [];
          if (!suggested.length || typed) return;
          depthsM = suggested;
          setRowText(depths, 'Contour depths', value());
        });
      }
    }
    const sea = features.conditions.shownForExport();
    if (sea?.lines?.features.length) add('sea', 'Sea conditions lines', 'Temperature lines, band edges and eddies as shown');
    if (sea?.breaks) add('breaks', 'Temperature breaks', 'Where the sea temperature changes fastest');
    const zones = app.zones.mode !== ZoneMode.OFF;
    if (zones) add('zones', 'No-take zone edges', 'Marine park no-take zones on screen');
    content.append(caption('Lines are simplified and the number of points kept to what plotters take. Check the official zoning map and charts: this file is a guide only.', 8));

    const handle = showPanel('Export for a chartplotter', content, {
      actionLabel: 'Export',
      onAction: () => {
        handle.dismiss();
        save({ box, inside, unit, waypoints, marks, layer, grid, sea, zones }).catch((error) => {
          logError(TAG, 'export FAILED', error);
          toast("Couldn't make the GPX file");
        });
      }
    });
  }

  async function save({ box, inside, unit, waypoints, marks, layer, grid, sea, zones }) {
    const temperature = loadNavSettings().units.temperature;
    const points = [];
    const lines = [];
    const credits = [];
    const add = (group, name, line, desc) => clip(line, box).forEach((part) => lines.push({ name, points: part, desc, group }));
    if (want.waypoints) points.push(...waypoints.map((w) => ({ name: w.name, lat: w.lat, lng: w.lng, desc: w.desc })));
    if (want.marks) points.push(...marks);
    let contoursMissing = false;
    if (layer && want.contours) {
      const g = await grid;
      contoursMissing = !g;
      if (g) for (const d of depthsM) for (const line of contourAt(g, d)) add('contours', contourName(d, unit), line, `From ${layer.name}`);
    }
    if (layer?.attribution && (lines.length || (want.marks && marks.length))) credits.push(`Depths: ${layer.attribution}`);
    const beforeSea = lines.length;
    if (want.sea && sea?.lines) {
      const named = seaLines(sea.lines, temperature.label);
      for (const l of named.lines) add('sea', l.name, l.points);
      points.push(...named.points.filter(inside));
    }
    if (want.breaks && sea?.breaks) {
      const { grid: g } = sea.breaks;
      const values = Contours.smooth(g, sea.breaks.values, 1);
      const inView = Array.from(values).filter((v, i) => Number.isFinite(v) && inside({ lat: g.lats[Math.floor(i / g.cols)], lng: g.lngs[i % g.cols] })).sort((a, b) => a - b);
      if (inView.length) {
        // The sharpest sixth of the water on screen.
        const threshold = Math.max(MIN_BREAK_PER_KM, inView[Math.min(inView.length - 1, Math.floor(inView.length * 0.85))]);
        const name = `Temperature break (over ${temperature.ofDifference(threshold).toFixed(2)} ${temperature.label}/km)`;
        for (const line of Contours.lines(g, values, [threshold], 6, 1)) add('breaks', name, line.points);
      }
    }
    if (lines.length > beforeSea) credits.push(...features.conditions.credits());
    const beforeZones = lines.length;
    if (zones && want.zones) for (const zone of noTakeZones(box)) for (const ring of zone.rings) add('zones', `No-take: ${zone.name}`, ring);
    if (lines.length > beforeZones) credits.push(ZONES_CREDIT);

    const widthM = 111195 * (box.east - box.west) * Math.cos((((box.south + box.north) / 2) * Math.PI) / 180);
    const built = buildPlotterGpx(points, lines, {
      toleranceM: Math.max(1, widthM / TOLERANCE_PER_WIDTH),
      description: ['From SeaBathy. Not for navigation: structure marks are an automatic guess from chart depths; zones are a guide only.', ...credits].join(' ')
    });
    if (!built.waypoints && !built.tracks) {
      toast(contoursMissing ? "The depth layer couldn't be read just now: try again" : 'Nothing to export on screen');
      return;
    }
    log(TAG, `${built.waypoints} waypoints, ${built.tracks} tracks, ${built.trackPoints} points, ${built.leftOut} left out`);
    const path = await api.saveText('seabathy-plotter.gpx', built.gpx, ['gpx']);
    if (!path) return;
    toast(`Saved ${count(built.waypoints, 'waypoint')} and ${count(built.tracks, 'track')} to ${path}`
      + (built.leftOut ? `. ${built.leftOut} left out: more than a plotter takes.` : '')
      + (contoursMissing ? ". No contours: the depth layer couldn't be read just now." : ''));
  }

  return { name: 'plotter', show, save };
}
