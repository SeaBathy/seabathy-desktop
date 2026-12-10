// The drift planner, as on the phone (fishing/DriftFeature.kt): pick a mark (a waypoint or the
// crosshair), and a saved sea conditions forecast gives a rough drift over it: where to start, the
// drift line, and how long it spends over the mark. The phone measures the real drift on the water
// with its GPS; this is for planning before the trip.

import { toast } from '../core.js';
import { el, body, sectionHeader, caption, row, addRow, button, showPanel, showChoicePanel } from '../ui/panels.js';
import { linked } from '../ui/creditLine.js';
import { NavFormat, loadNavSettings } from '../nav/units.js';
import { formatPosition } from '../util/coords.js';
import { distanceM } from '../tides/store.js';
import { estimateDrift, planDrift, compass, LEAD_CHOICES_S, DEFAULT_LEAD_S, MARK_RADIUS_M, MIN_SPEED_MS } from '../fishing/driftPlan.js';
import { features } from '../features.js';
import { refreshWaypoints } from '../app.js';

const SOURCE = 'drift-plan';
const EMPTY = { type: 'FeatureCollection', features: [] };
const CROSSHAIR = 'The crosshair';
const KNOTS_PER_MS = 1.943844;
const HOUR_MS = 3_600_000;
const MAX_HOURS_AHEAD = 168;
const MAX_WAYPOINT_CHOICES = 30;

const minutes = (seconds) => (seconds < 60 ? `${Math.round(seconds)} s` : `${Number((seconds / 60).toFixed(seconds < 600 ? 1 : 0))} min`);

export function create(app) {
  const map = app.map;
  let mark = null; // { lat, lng, name }
  let hoursAhead = 0;
  let leadSeconds = DEFAULT_LEAD_S;
  let plan = null;
  let panel = null;
  let drawn = 0;

  const format = () => new NavFormat(loadNavSettings().units);
  const centre = () => ({ lat: map.getCenter().lat, lng: map.getCenter().lng, name: CROSSHAIR });

  const clearChip = el('button', 'map-chip', '✕ Clear drift');
  clearChip.hidden = true;
  clearChip.addEventListener('click', clear);
  document.getElementById('tool-chips').append(clearChip);

  function draw() {
    const point = (lat, lng, colour, label) => ({ type: 'Feature', properties: { colour, label }, geometry: { type: 'Point', coordinates: [lng, lat] } });
    const shapes = [];
    if (mark && plan) {
      const [sLat, sLng] = plan.start;
      const [eLat, eLng] = plan.end;
      shapes.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[sLng, sLat], [mark.lng, mark.lat], [eLng, eLat]] } }, point(sLat, sLng, '#22C55E', 'Start'));
    }
    if (mark && (plan || panel)) shapes.push(point(mark.lat, mark.lng, '#FBBF24', 'Mark'));
    map.getSource(SOURCE)?.setData({ type: 'FeatureCollection', features: shapes });
    clearChip.hidden = !plan || Boolean(panel);
  }

  function clear() {
    plan = null;
    mark = null;
    draw();
  }

  function pickMark(done) {
    const c = centre();
    const f = format();
    const near = app.waypoints.all.map((w) => ({ w, metres: distanceM(c.lat, c.lng, w.lat, w.lng) })).sort((a, b) => a.metres - b.metres).slice(0, MAX_WAYPOINT_CHOICES);
    showChoicePanel('Drift over', ['The crosshair, in the middle of the chart', ...near.map(({ w, metres }) => `${w.name} · ${f.offset(metres)} away`)], -1, (i) => {
      mark = i === 0 ? centre() : { lat: near[i - 1].w.lat, lng: near[i - 1].w.lng, name: near[i - 1].w.name };
      done();
    });
  }

  function saveStart(drift) {
    let name = 'Drift start';
    for (let n = 2; app.waypoints.isNameTaken(name); n++) name = `Drift start ${n}`;
    app.waypoints.add({
      name, lat: plan.start[0], lng: plan.start[1],
      description: `Start of a drift over ${mark.name === CROSSHAIR ? 'the mark' : mark.name}: ${format().current(drift.speedMs * KNOTS_PER_MS)} towards ${compass(drift.towardsDegrees)} (forecast estimate).`
    });
    refreshWaypoints();
    toast(`Saved ${name}`);
  }

  /** The forecast's drift at the mark, with what it is made of; or { why } there is none. */
  function driftAt(forecast, time, f) {
    const at = (u, v) => [forecast.sample(u, mark.lat, mark.lng, time, true), forecast.sample(v, mark.lat, mark.lng, time, true)];
    const current = at('CURRENT_U', 'CURRENT_V');
    const wind = at('WIND_U', 'WIND_V');
    const hasCurrent = current.every(Number.isFinite);
    const hasWind = wind.every(Number.isFinite);
    if (!hasCurrent && !hasWind) return { why: 'The saved forecast has no current or wind at the mark for then.' };
    const flow = estimateDrift(hasCurrent ? current : [0, 0], [0, 0]);
    const blow = estimateDrift([0, 0], hasWind ? wind : [0, 0], 1);
    return {
      drift: estimateDrift(hasCurrent ? current : [0, 0], hasWind ? wind : [0, 0]),
      parts: [
        hasCurrent ? `current ${f.current(flow.speedMs * KNOTS_PER_MS)} to ${compass(flow.towardsDegrees)}` : 'no current in this forecast',
        hasWind ? `wind ${f.wind(blow.speedMs * KNOTS_PER_MS)} from ${compass(blow.towardsDegrees + 180)}` : 'no wind in this forecast'
      ].join(', ')
    };
  }

  async function fill(content) {
    const mine = ++drawn;
    const f = format();
    const now = Date.now();
    const forecast = await features.conditions.forecastAt(mark.lat, mark.lng);
    if (mine !== drawn) return;
    const again = () => fill(content);
    content.replaceChildren(caption('Where to start so that the wind and current carry you over a mark with the engine off. A guide only: watch the sounder and the water around you.', 0), sectionHeader('MARK'));
    addRow(content, row('Drift over', `${mark.name} · ${formatPosition(mark.lat, mark.lng)}`, () => pickMark(again)));
    content.append(sectionHeader('FORECAST'));
    plan = null;
    const hours = [];
    for (let h = 0; h <= MAX_HOURS_AHEAD && forecast && now + h * HOUR_MS <= forecast.endMillis; h += 3) hours.push(h);
    if (!hours.length) {
      content.append(caption(forecast
        ? 'The saved forecast for the mark has run out: update it in Sea conditions.'
        : 'No sea conditions forecast is saved for the mark. Download the area in Sea conditions, then come back.', 0));
      addRow(content, button('Sea conditions', () => { panel?.dismiss(); features.conditions.showDialog(); }));
      draw();
      return;
    }
    if (!hours.includes(hoursAhead)) hoursAhead = 0;
    const label = (h) => (h === 0 ? 'Now' : f.clock(now + h * HOUR_MS, now));
    addRow(content, row('For', label(hoursAhead), () => showChoicePanel('For', hours.map(label), hours.indexOf(hoursAhead), (i) => {
      hoursAhead = hours[i];
      again();
    })));
    const { drift, parts, why } = driftAt(forecast, now + hoursAhead * HOUR_MS, f);
    if (why) {
      content.append(caption(why, 0));
      draw();
      return;
    }
    content.append(caption(`Forecast at the mark: ${parts}. A small boat would drift about ${f.current(drift.speedMs * KNOTS_PER_MS)} towards ${compass(drift.towardsDegrees)}: a rough estimate, as every boat drifts differently in the wind.`, 0));
    const credit = caption('', 0);
    credit.append(linked('Weather data by Open-Meteo.com (CC BY 4.0)'));
    content.append(credit);
    plan = planDrift(mark.lat, mark.lng, drift, leadSeconds);
    draw();
    if (!plan) {
      content.append(caption(`Too slow to plan with (under ${(MIN_SPEED_MS * KNOTS_PER_MS).toFixed(2)} kn): pick another time.`, 2));
      return;
    }
    content.append(sectionHeader('WHERE TO START'));
    const lead = (s) => `${minutes(s)} of drift (${f.offset(s * drift.speedMs)})`;
    addRow(content, row('Start up-drift by', lead(leadSeconds), () => showChoicePanel('Start up-drift by', LEAD_CHOICES_S.map(lead), LEAD_CHOICES_S.indexOf(leadSeconds), (i) => {
      leadSeconds = LEAD_CHOICES_S[i];
      again();
    })));
    content.append(el('div', 'leg-total', `Start ${f.offset(plan.leadMetres)} from the mark, ${f.bearing(plan.upDriftDegrees, 0)} (${compass(plan.upDriftDegrees)} of it), at ${formatPosition(...plan.start)}. ` +
      `The drift reaches the mark after about ${minutes(plan.leadSeconds)} and stays within ${f.offset(MARK_RADIUS_M)} of it for about ${minutes(plan.overMarkSeconds)}. From a forecast: check it with a test drift on the spot.`));
    addRow(content, button('Save the start as a waypoint', () => saveStart(drift), { primary: true }));
  }

  async function show() {
    panel?.dismiss();
    mark ??= centre();
    const content = body();
    const shown = showPanel('Drift planner', content, {
      overMap: true,
      onDismiss: () => {
        if (panel === shown) panel = null;
        // Nothing planned: the mark isn't left on the chart, and the next one starts from the crosshair.
        if (!plan) mark = null;
        draw();
      }
    });
    panel = shown;
    // Into the part of the chart the panel leaves clear.
    map.easeTo({ center: [mark.lng, mark.lat], offset: [0, -map.getContainer().clientHeight * 0.25], duration: 600 });
    await fill(content);
  }

  return {
    name: 'drift',
    show,
    onStyleInstalled() {
      if (map.getSource(SOURCE)) return;
      map.addSource(SOURCE, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'drift-casing', type: 'line', source: SOURCE, filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#0B1622', 'line-width': 5, 'line-opacity': 0.7 } });
      map.addLayer({ id: 'drift-line', type: 'line', source: SOURCE, filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#38BDF8', 'line-width': 3, 'line-dasharray': [2, 1] } });
      map.addLayer({ id: 'drift-dot', type: 'circle', source: SOURCE, filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 6, 'circle-color': ['get', 'colour'], 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
      map.addLayer({ id: 'drift-label', type: 'symbol', source: SOURCE, filter: ['==', '$type', 'Point'], layout: { 'icon-image': ['concat', 'txt:#ffffff~', ['get', 'label']], 'icon-anchor': 'left', 'icon-offset': [9, 0], 'icon-allow-overlap': true } });
      draw();
    }
  };
}
