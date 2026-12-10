// The chart screen, as on the phone (MainActivity.kt): the map, top bar,
// crosshair readout, tools, side panel, waypoints and layers, wired to the
// features in their own modules.

import * as maplibregl from 'maplibre-gl';
import { api, prefs, loadPrefs, toast, log, logError, isOnline } from './core.js';
import { el, dismissAll, showPanel, showChoicePanel, body, caption } from './ui/panels.js';
import { icon, svg } from './ui/icons.js';
import { StyleCoordinator, BasemapType } from './map/style.js';
import { OverlayLayers } from './map/overlays.js';
import { LayerPanel } from './ui/layerPanel.js';
import { WaypointStore, NewWaypointSheet, renderWaypointList, showWaypointEditor, showCoordinateEditor, iconById } from './ui/waypoints.js';
import { showSettings, DepthDisplayMode } from './ui/settingsPanel.js';
import { NavFormat, loadNavSettings, saveNavSettings, setSystemCountry } from './nav/units.js';
import { formatPosition, setPositionMode, getPositionMode } from './util/coords.js';
import { FishingLayers } from './map/fishingLayers.js';
import { showMapInfo } from './ui/mapInfo.js';
import { rasterQuality } from './settings/presets.js';
import { features } from './features.js';
import { Graticule } from './map/graticule.js';
import { NavMarks, confirmNotForNavigation, NAV_MARKS_CREDIT } from './map/navMarks.js';
import * as safetyTerms from './ui/safetyTerms.js';
import { MarineZones, ZoneMode } from './map/marineZones.js';
import { isPicking } from './depths/areaPicker.js';
import { linked } from './ui/creditLine.js';
import { setShallowMark, getShallowMark } from './geotiff/depth.js';
import { CHOICES, settingsOf } from './map/depthContours.js';

const $ = (id) => document.getElementById(id);

export const ToolMode = { NONE: 'none', WAYPOINT: 'waypoint', ROUTE: 'route', MEASURE: 'measure' };
const HINTS = {
  waypoint: 'Click the map to drop a waypoint there',
  route: 'Click the map to add each point of the route',
  measure: 'Click the map to measure — click CLEAR when done'
};
const GO_TO_ZOOM = 15;
const MEASURE_COLOR = '#F59E0B';
const CASING = '#0B1622';
const EMPTY = { type: 'FeatureCollection', features: [] };

// ------------------------------------------------------------------ state

const app = {
  tool: ToolMode.NONE,
  measure: [],
  visual: null,
  showWaypointNames: false,
  waypoints: new WaypointStore(),
  map: null,
  style: null,
  overlays: null,
  layerPanel: null,
  sheet: null,
  markers: new Map()
};
export default app;

function loadVisual() {
  const mode = prefs.getString('depth_display_mode', DepthDisplayMode.BOTH);
  return {
    cursorColor: prefs.getString('cursor_color', '#19C6B3'),
    coordinateColor: prefs.getString('coord_color', '#19C6B3'),
    depthDisplayMode: DepthDisplayMode.VALUES.includes(mode) ? mode : DepthDisplayMode.BOTH,
    depthTextSize: prefs.getNumber('depth_text_size', 12),
    coordinateTextSize: prefs.getNumber('coord_text_size', 13)
  };
}

function saveVisual(v) {
  prefs.put('cursor_color', v.cursorColor);
  prefs.put('coord_color', v.coordinateColor);
  prefs.put('depth_display_mode', v.depthDisplayMode);
  prefs.put('depth_text_size', v.depthTextSize);
  prefs.put('coord_text_size', v.coordinateTextSize);
}

function applyVisual() {
  const v = app.visual;
  $('crosshair').style.color = v.cursorColor;
  $('coords').style.color = v.coordinateColor;
  $('coords').style.fontSize = `${v.coordinateTextSize}px`;
  $('crosshair-depth').style.fontSize = `${v.depthTextSize + 1}px`;
}

// ------------------------------------------------------------------ loading overlay

/** [fraction] (0..1) fills the bar; without one it only moves. [onCancel] shows a Cancel button. */
export function setLoading(title, text = '', { fraction = null, onCancel = null } = {}) {
  $('loading').hidden = !title;
  if (!title) return;
  $('loading-title').textContent = title;
  $('loading-text').textContent = text;
  const bar = document.querySelector('.loading-bar div');
  bar.classList.toggle('known', fraction !== null);
  bar.style.width = fraction === null ? '' : `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  $('loading-cancel').hidden = !onCancel;
  $('loading-cancel').onclick = onCancel;
}

export function showAlert(message, title = 'SeaBathy') {
  const content = body();
  content.append(caption(message, 0));
  showPanel(title, content);
}

// ------------------------------------------------------------------ map

function cameraFromPrefs() {
  return {
    // A first start shows the world: nobody's home water is special.
    center: [prefs.getNumber('camera_lng', 0), prefs.getNumber('camera_lat', 15)],
    zoom: prefs.getNumber('camera_zoom', 1.5),
    bearing: prefs.getNumber('camera_bearing', 0),
    pitch: prefs.getNumber('camera_tilt', 0)
  };
}

function saveCamera() {
  const c = app.map.getCenter();
  prefs.put('camera_lat', c.lat);
  prefs.put('camera_lng', c.lng);
  prefs.put('camera_zoom', app.map.getZoom());
  prefs.put('camera_bearing', app.map.getBearing());
  prefs.put('camera_tilt', app.map.getPitch());
}

export function mapCentre() {
  const c = app.map.getCenter().wrap();
  return [c.lat, c.lng];
}

export function flyTo(lat, lng, zoom = GO_TO_ZOOM) {
  app.map.flyTo({ center: [lng, lat], zoom, duration: 1200 });
}

/** Fits [bounds] on screen, e.g. a survey that was just loaded. */
export function showArea(bounds) {
  app.map.fitBounds([[bounds.west, bounds.south], [bounds.east, bounds.north]], { padding: 48, duration: 900 });
}

function showLayer(layer) {
  const bounds = app.overlays.boundsOf(layer.id);
  if (!bounds) {
    toast(`${layer.name} has no known area to show`);
    return;
  }
  closeSidePanel();
  const minZoom = app.overlays.minZoomOf(layer.id);
  const camera = app.map.cameraForBounds([[bounds.west, bounds.south], [bounds.east, bounds.north]], { padding: 48 });
  // A map pack drawn only from zoom 10 in shows nothing when its whole area fits on screen.
  if (camera && minZoom !== null && camera.zoom < minZoom) {
    app.map.flyTo({ center: camera.center, zoom: minZoom, duration: 900 });
  } else {
    showArea(bounds);
  }
}

function installAppLayers() {
  const map = app.map;
  app.fishing.installAreas();
  app.zones.installAreas();
  app.navMarks.install();
  app.zones.installPoints();
  app.fishing.installPoints();
  app.graticule.install();
  map.addSource('measure', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'measure-casing', type: 'line', source: 'measure', filter: ['==', '$type', 'LineString'], paint: { 'line-color': CASING, 'line-width': 6 } });
  map.addLayer({ id: 'measure-line', type: 'line', source: 'measure', filter: ['==', '$type', 'LineString'], paint: { 'line-color': MEASURE_COLOR, 'line-width': 2 } });
  map.addLayer({ id: 'measure-points', type: 'circle', source: 'measure', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 5, 'circle-color': MEASURE_COLOR, 'circle-stroke-width': 1.5, 'circle-stroke-color': CASING } });
  refreshMeasure();
}

function onStyleInstalled() {
  installAppLayers();
  app.overlays.reattachAll();
  for (const feature of features.all()) feature.onStyleInstalled?.();
}

// ------------------------------------------------------------------ crosshair readout

let depthTimer = null;
let depthGeneration = 0;

function depthEnabledForCurrentTool() {
  switch (app.visual.depthDisplayMode) {
    case DepthDisplayMode.OFF: return false;
    case DepthDisplayMode.NORMAL: return app.tool === ToolMode.NONE;
    case DepthDisplayMode.WAYPOINT: return app.tool === ToolMode.WAYPOINT;
    default: return app.tool === ToolMode.NONE || app.tool === ToolMode.WAYPOINT;
  }
}

export function navFormat() {
  return new NavFormat(loadNavSettings().units);
}

/** A survey depth (negative down) as the chart shows it: "12.4 m", or "+0.6 m dries". */
export function formatSurveyDepth(metres) {
  const format = navFormat();
  return metres > 0 ? `+${format.depth(metres)} dries` : format.depth(-metres);
}

function showDepth(text) {
  $('crosshair-depth').textContent = text;
  $('crosshair-depth').hidden = !text;
}

export function scheduleDepthQuery() {
  clearTimeout(depthTimer);
  const generation = ++depthGeneration;
  if (!depthEnabledForCurrentTool()) {
    showDepth('');
    return;
  }
  depthTimer = setTimeout(async () => {
    const [lat, lng] = mapCentre();
    const metres = await app.overlays.depthMetres(lat, lng);
    if (generation !== depthGeneration) return;
    showDepth(metres === null ? '' : formatSurveyDepth(metres));
  }, 180);
}

function showCoordinates() {
  const [lat, lng] = mapCentre();
  $('coords').textContent = formatPosition(lat, lng);
}

// ------------------------------------------------------------------ tools

function highlightTools() {
  for (const [mode, id] of [[ToolMode.WAYPOINT, 'btn-wpt'], [ToolMode.ROUTE, 'btn-route'], [ToolMode.MEASURE, 'btn-measure']]) {
    $(id).classList.toggle('active', app.tool === mode);
  }
}

export function showHint(text) {
  $('hint').textContent = text || '';
  $('hint').hidden = !text;
}

export function toggleTool(mode) {
  const next = app.tool === mode ? ToolMode.NONE : mode;
  if (app.tool === ToolMode.MEASURE && next !== ToolMode.MEASURE) clearMeasurement();
  app.tool = next;
  showHint(next === ToolMode.NONE ? null : HINTS[next]);
  $('crosshair').hidden = next === ToolMode.MEASURE;
  app.map.getCanvas().style.cursor = next === ToolMode.NONE ? '' : 'crosshair';
  features.route?.onToolChanged(next);
  showDepth('');
  highlightTools();
  scheduleDepthQuery();
}

function handleMapClick(lat, lng) {
  if (isPicking()) return;
  switch (app.tool) {
    case ToolMode.WAYPOINT:
      if (!app.sheet.isVisible) app.sheet.show(lat, lng);
      break;
    case ToolMode.ROUTE:
      features.route?.addPoint(lat, lng);
      break;
    case ToolMode.MEASURE:
      app.measure.push({ lat, lng });
      refreshMeasure();
      break;
    default: {
      const at = app.map.project([lng, lat]);
      const mark = features.structure.describe(at);
      if (!mark && app.navMarks?.click(lat, lng)) break;
      const info = mark || app.fishing.describePoint(at) || app.fishing.withClosure(at, app.zones.describe(at)) || app.fishing.describeArea(at) || app.zones.describeName(at);
      if (info) showMapInfo(app.map, [lng, lat], info);
      else features.onMapClick?.(lat, lng);
    }
  }
}

// ------------------------------------------------------------------ measure

const EARTH_RADIUS_NM = 3440.065;

function distanceNm(a, b) {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.sqrt(h));
}

export function bearingDegrees(a, b) {
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos((b.lat * Math.PI) / 180);
  const x = Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** "84 m", or "1.25 nm (2.3 km)". */
export function formatDistance(nm) {
  return nm < 0.1 ? `${Math.round(nm * 1852)} m` : `${nm.toFixed(2)} nm (${(nm * 1.852).toFixed(1)} km)`;
}

function measureSummary() {
  const p = app.measure;
  if (!p.length) return null;
  if (p.length < 2) return 'Click another point…';
  let total = 0;
  for (let i = 1; i < p.length; i++) total += distanceNm(p[i - 1], p[i]);
  return `${formatDistance(total)}  —  ${String(Math.round(bearingDegrees(p[p.length - 2], p[p.length - 1])) % 360).padStart(3, '0')}°T`;
}

function refreshMeasure() {
  const p = app.measure;
  const source = app.map.getSource('measure');
  if (source) {
    const features = p.map((q) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [q.lng, q.lat] } }));
    if (p.length >= 2) features.unshift({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.map((q) => [q.lng, q.lat]) } });
    source.setData({ type: 'FeatureCollection', features });
  }
  const summary = measureSummary();
  $('measure-text').textContent = summary || '';
  $('measure-card').hidden = !summary;
}

function clearMeasurement() {
  app.measure = [];
  refreshMeasure();
}

// ------------------------------------------------------------------ waypoints

function markerFor(w) {
  const node = el('div', 'wpt-marker');
  const pin = el('div', 'pin');
  const label = el('div', 'lbl');
  node.append(pin, label);
  node.addEventListener('click', (event) => {
    event.stopPropagation();
    const waypoint = app.waypoints.byId(node.dataset.id);
    if (!waypoint) return;
    // Route and measure snap to a clicked waypoint instead of opening its editor.
    if (app.tool === ToolMode.ROUTE) features.route?.addPoint(waypoint.lat, waypoint.lng, waypoint.name);
    else if (app.tool === ToolMode.MEASURE) {
      app.measure.push({ lat: waypoint.lat, lng: waypoint.lng });
      refreshMeasure();
    } else editWaypoint(waypoint);
  });
  return new maplibregl.Marker({ element: node, anchor: 'top', offset: [0, -11] });
}

function renderMarkers() {
  const seen = new Set();
  const zoom = app.map.getZoom();
  // As on the phone: names hidden below zoom 11, growing from 10 to 16 px by zoom 18.
  const showNames = app.showWaypointNames && zoom > 11;
  const size = Math.min(16, 10 + ((zoom - 11) / 7) * 6);
  for (const w of app.waypoints.all) {
    seen.add(w.id);
    let marker = app.markers.get(w.id);
    if (!marker) {
      marker = markerFor(w).setLngLat([w.lng, w.lat]).addTo(app.map);
      app.markers.set(w.id, marker);
    }
    const node = marker.getElement();
    node.dataset.id = w.id;
    marker.setLngLat([w.lng, w.lat]);
    const pin = node.querySelector('.pin');
    pin.style.background = w.color;
    pin.innerHTML = svg(iconById(w.icon).drawable, false);
    const label = node.querySelector('.lbl');
    label.textContent = showNames ? w.name : '';
    label.style.fontSize = `${size}px`;
    label.style.opacity = showNames ? String(Math.min(1, zoom - 11)) : '0';
    node.title = w.desc ? `${w.name}\n${w.desc}` : w.name;
  }
  for (const [id, marker] of app.markers) {
    if (!seen.has(id)) {
      marker.remove();
      app.markers.delete(id);
    }
  }
}

function refreshWaypointPanel() {
  renderWaypointList($('waypoints-list'), $('wpt-search'), app.waypoints.all, {
    onGoTo: (w) => {
      flyTo(w.lat, w.lng);
      closeSidePanel();
    },
    onEdit: (w) => editWaypoint(w)
  });
}

export function refreshWaypoints() {
  renderMarkers();
  refreshWaypointPanel();
  app.waypoints.save();
  features.terrain?.updateWaypoints(app.waypoints.all);
}

function editWaypoint(w) {
  showWaypointEditor(w, {
    isNameTaken: (name) => app.waypoints.isNameTaken(name, w),
    onChanged: refreshWaypoints,
    onJumpTo: (target) => {
      flyTo(target.lat, target.lng);
      closeSidePanel();
    },
    onDelete: (target) => {
      app.waypoints.remove(target);
      refreshWaypoints();
    }
  });
}

/** Returns an error for the name field, or null once saved. */
function saveNewWaypoint(request) {
  const name = request.name || app.waypoints.nextDefaultName();
  if (app.waypoints.isNameTaken(name)) return `A waypoint called "${name}" already exists`;
  app.waypoints.add({ name, lat: request.lat, lng: request.lng, color: request.color, description: request.description, icon: request.icon });
  refreshWaypoints();
  if (app.tool === ToolMode.WAYPOINT) toggleTool(ToolMode.WAYPOINT);
  return null;
}

/** Opens the new-waypoint sheet at a position (the 3D view's Shift+click). */
export function newWaypointAt(lat, lng) {
  app.sheet.show(lat, lng);
}

// ------------------------------------------------------------------ side panel

export function openSidePanel() {
  $('side-panel').classList.add('open');
  $('scrim').hidden = false;
}

export function closeSidePanel() {
  $('side-panel').classList.remove('open');
  $('scrim').hidden = true;
}

function bindSidePanel() {
  $('btn-menu').append(icon('ic_menu'));
  $('btn-panel-close').append(icon('ic_close'));
  $('btn-settings').append(icon('ic_chevron_right'));
  $('btn-menu').addEventListener('click', openSidePanel);
  $('btn-panel-close').addEventListener('click', closeSidePanel);
  $('scrim').addEventListener('click', closeSidePanel);
  $('btn-settings').addEventListener('click', openSettings);
  $('wpt-search').addEventListener('input', refreshWaypointPanel);
  $('basemap').value = app.style.currentType;
  $('basemap').addEventListener('change', () => {
    const selected = $('basemap').value;
    // Custom always opens its picker, to switch presets or edit the saved link.
    if (selected === BasemapType.CUSTOM) {
      features.onlineMaps?.showCustomBasemap(() => syncBasemap());
      return;
    }
    if (selected !== app.style.currentType) app.style.rebuild(selected);
  });
}

export function syncBasemap() {
  $('basemap').value = app.style.currentType;
}

// ------------------------------------------------------------------ files

/** Opens a GeoTIFF as a layer and shows it; answers the layer, or null when it couldn't be opened. */
export async function loadGeoTiff(info, { attribution = '', heights = false, partial = false } = {}) {
  if (!info) return null;
  dismissAll();
  closeSidePanel();
  setLoading('Loading GeoTIFF', info.name);
  try {
    const layer = await app.overlays.addGeoTiff(info, {
      attribution, heights, partial,
      onProgress: (f) => setLoading('Loading GeoTIFF', `${info.name} — ${Math.round(f * 100)}%`)
    });
    const bounds = app.overlays.boundsOf(layer.id);
    if (bounds) showArea(bounds);
    toast(`Loaded ${layer.name}`);
    return layer;
  } catch (error) {
    logError('Import', `GeoTIFF ${info.name} FAILED`, error);
    showAlert(error.message || `Couldn't load ${info.name}`);
    return null;
  } finally {
    setLoading(null);
  }
}

export async function loadMbtilesPath(path, options = {}) {
  dismissAll();
  closeSidePanel();
  setLoading('Loading MBTiles', path.split(/[\\/]/).pop());
  try {
    const layer = await app.overlays.addMbtiles(path, options);
    const bounds = app.overlays.boundsOf(layer.id);
    if (bounds) showLayer(layer);
    toast(`Loaded ${layer.name}`);
  } catch (error) {
    logError('Import', `MBTiles ${path} FAILED`, error);
    showAlert(error.message || "Couldn't load the MBTiles file");
  } finally {
    setLoading(null);
  }
}

function bindDragAndDrop() {
  let depth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    depth++;
    $('drop-hint').hidden = false;
  });
  window.addEventListener('dragleave', () => {
    if (--depth <= 0) $('drop-hint').hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    $('drop-hint').hidden = true;
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const path = api.pathForFile(file);
    if (/\.tiff?$/i.test(path)) loadGeoTiff(await api.tifFromPath(path));
    else if (/\.mbtiles$/i.test(path)) loadMbtilesPath(path);
    else if (/\.(gpx|kml)$/i.test(path)) features.gpx?.importText(file.name, await file.text());
    else if (/\.kmz$/i.test(path)) {
      try {
        features.gpx?.importText(file.name, await api.kmlFromKmz(new Uint8Array(await file.arrayBuffer())));
      } catch (error) {
        toast(`Couldn't read ${file.name}: ${error.message}`);
      }
    } else toast('Drop a GeoTIFF (.tif), MBTiles, GPX, KML or KMZ file');
  });
}

/**
 * Words that keep a credit written out on the chart, from each provider's terms: OpenStreetMap and
 * the map built from it, EOX, Open-Meteo and Copernicus. The rest are CC BY or public domain, the
 * full list one click away.
 */
const ALWAYS_SHOWN = ['Not for navigation', 'OpenStreetMap', 'OpenMapTiles', 'OpenFreeMap', 'EOX', 'EOx', 'Open-Meteo', 'Copernicus'];
/** With no more credits than this, every one is written out. */
const CREDITS_SHOWN = 4;

// ------------------------------------------------------------------ scale bar

let scaleBar = null;

function showScaleBar(on) {
  if (scaleBar) app.map.removeControl(scaleBar);
  scaleBar = null;
  if (!on) return;
  const unit = { nm: 'nautical', km: 'metric', mi: 'imperial' }[loadNavSettings().units.distance.label] || 'nautical';
  scaleBar = new maplibregl.ScaleControl({ maxWidth: 110, unit });
  app.map.addControl(scaleBar, 'top-left');
}

// ------------------------------------------------------------------ contour lines

/** Off, Auto or a spacing for a survey's contour lines. */
function pickContours(layer) {
  const now = settingsOf(layer);
  const labels = ['Off', 'Auto: to suit the depths on screen', ...CHOICES.map((m) => `Every ${m} m`)];
  const selected = !now.on ? 0 : now.metres === null ? 1 : CHOICES.indexOf(now.metres) + 2;
  showChoicePanel('Contour lines', labels, selected, (i) => {
    app.overlays.setContours(layer.id, { on: i > 0, metres: i > 1 ? CHOICES[i - 2] : null });
    app.layerPanel.rebuild();
  });
}

/** Draft, units or the shallow-water mark were changed in Boat & units. */
document.addEventListener('nav-units-changed', () => {
  if (!app.overlays) return;
  const before = getShallowMark();
  setShallowMark(loadNavSettings().shallowMarkM);
  if (getShallowMark() !== before) app.overlays.redrawDepths();
  app.overlays.contours.unitsChanged();
  showScaleBar(prefs.getBoolean('show_scale_bar', true));
});

// ------------------------------------------------------------------ settings

function openSettings() {
  showSettings({
    currentVisual: () => app.visual,
    onVisualChanged: (v) => {
      app.visual = v;
      saveVisual(v);
      applyVisual();
      scheduleDepthQuery();
    },
    customBasemapConfigured: () => app.style.hasCustom,
    onOnlineLayers: () => features.onlineMaps?.showOnlineLayers(),
    onLoadMbtiles: async () => {
      const path = await api.openMbtilesFile();
      if (path) loadMbtilesPath(path);
    },
    onLoadGeoTiff: async () => loadGeoTiff(await api.openTif()),
    rasterQuality,
    onRasterQualityChanged: (q) => {
      prefs.put('raster_quality', q.id);
      app.overlays.setQuality();
      toast('Detail tiles redraw now; the overview of each survey changes the next time SeaBathy starts.');
    },
    onEditDepthColours: () => features.depthColours?.pickLayer(),
    showWaypointNames: () => app.showWaypointNames,
    onShowWaypointNamesChanged: (on) => {
      app.showWaypointNames = on;
      prefs.put('show_waypoint_names', on);
      renderMarkers();
    },
    onOfflineMaps: () => features.offlineMaps?.show(),
    onNavigationSettings: () => features.route?.showBoatSettings(),
    onRoutes: () => features.route?.showLibrary(),
    onTides: () => features.tides?.showMain(),
    onConditions: () => features.conditions?.showDialog(),
    onImportGpx: () => features.gpx?.importFile(),
    showGrid: () => app.graticule.visible,
    onShowGridChanged: (on) => {
      prefs.put('show_grid', on);
      app.graticule.setVisible(on);
    },
    showScaleBar: () => prefs.getBoolean('show_scale_bar', true),
    onShowScaleBarChanged: (on) => {
      prefs.put('show_scale_bar', on);
      showScaleBar(on);
    },
    positionFormat: getPositionMode,
    onPositionFormatChanged: (mode) => {
      prefs.put('position_format', mode);
      setPositionMode(mode);
      showCoordinates();
    },
    fishing: () => app.fishing,
    onFishingChanged: refreshCredits,
    zones: () => app.zones,
    onZonesChanged: () => { refreshCredits(); refreshQuickZones(); },
    confirmZones,
    showNavMarks: () => app.navMarks.visible,
    onShowNavMarksChanged: (on, done) => {
      const apply = (value) => {
        app.navMarks.setVisible(value);
        app.style.refreshAttribution();
        done(value);
      };
      // The warning is shown, and must be ticked, every time the layer is turned on.
      if (!on) apply(false);
      else confirmNotForNavigation(apply);
    },
    onGetSeabed: () => features.seabed?.show(),
    onExportGpx: () => features.gpx?.exportAll(),
    onExportPlotter: () => features.plotter.show(),
    onDrift: () => features.drift.show(),
    onExportLog: async () => {
      const path = await api.exportLog();
      if (path) toast(`Saved the debug log to ${path}`);
    }
  });
}

// ------------------------------------------------------------------ start

async function init() {
  await loadPrefs();
  safetyTerms.showIfNeeded();
  setSystemCountry(await api.countryCode());
  log('App', 'renderer start');
  app.visual = loadVisual();
  app.showWaypointNames = prefs.getBoolean('show_waypoint_names', false);
  await app.waypoints.load();

  // The map's worker is bundled next to the page (see build.mjs).
  maplibregl.setWorkerUrl(new URL('../dist/maplibre-gl-worker.cjs', location.href).href);
  const map = new maplibregl.Map({
    container: 'map',
    style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#111418' } }] },
    ...cameraFromPrefs(),
    maxPitch: 60,
    attributionControl: false,
    fadeDuration: 0
  });
  app.map = map;
  map.addControl(new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }), 'top-right');
  setShallowMark(loadNavSettings().shallowMarkM);
  app.graticule = new Graticule(map);
  app.graticule.visible = prefs.getBoolean('show_grid', false);
  app.navMarks = new NavMarks(map);
  app.zones = new MarineZones(map);
  app.fishing = new FishingLayers(map);
  setPositionMode(prefs.getString('position_format', ''));
  showScaleBar(prefs.getBoolean('show_scale_bar', true));
  // Always starts off: turning it on asks for the not-for-navigation tick again.

  app.overlays = new OverlayLayers(map, {
    onStackChanged: () => {
      app.layerPanel.rebuild();
      app.style.refreshAttribution();
      scheduleDepthQuery();
      features.onLayersChanged?.();
    },
    onVisibilityChanged: () => {
      app.style.refreshAttribution();
      scheduleDepthQuery();
      features.onLayersChanged?.();
    },
    onMessage: toast,
    showArea
  });
  app.style = new StyleCoordinator(map, {
    onInstalled: onStyleInstalled,
    onMessage: toast,
    onAttribution: (credits) => {
      const base = app.style?.baseAttribution();
      const shown = credits.length > CREDITS_SHOWN ? credits.filter((c) => c === base || ALWAYS_SHOWN.some((w) => c.includes(w))) : credits;
      const line = $('credits');
      line.replaceChildren(linked(shown.join(' • ')));
      line.title = credits.join('\n');
      line.hidden = !credits.length;
      if (shown.length < credits.length) {
        const more = el('button', 'credit-more', `+${credits.length - shown.length} more`);
        more.addEventListener('click', () => {
          const content = body();
          for (const credit of credits) {
            const item = caption('', 6);
            item.append(linked(credit));
            content.append(item);
          }
          showPanel('Map and data credits', content);
        });
        line.append(' ', more);
      }
    },
    overlayCredits: () => app.overlays.visibleAttributions(),
    extraCredits: () => [...features.credits(), ...(app.navMarks?.visible ? [NAV_MARKS_CREDIT] : []), ...(app.zones?.credits() || []), ...(app.fishing?.credits() || [])]
  });
  addQuickZones();
  app.layerPanel = new LayerPanel($('layers-list'), app.overlays, {
    onEditDepthColours: (layer) => features.depthColours?.show(layer),
    onOpen3d: (layer) => features.terrain?.open(layer),
    onContours: pickContours,
    onStructure: (layer) => features.structure.find(layer),
    onMakeChart: (layer) => features.chart.make(layer),
    onEditChart: (layer) => features.chart.edit(layer),
    onSaveChart: (layer) => features.chart.save(layer),
    onShowLayer: showLayer
  });
  app.sheet = new NewWaypointSheet(saveNewWaypoint);

  $('btn-wpt').append(icon('ic_waypoint_x'));
  $('btn-route').append(icon('ic_route'));
  $('btn-measure').append(icon('ic_measure_ruler'));
  $('btn-wpt').addEventListener('click', () => toggleTool(ToolMode.WAYPOINT));
  $('btn-route').addEventListener('click', () => toggleTool(ToolMode.ROUTE));
  $('btn-measure').addEventListener('click', () => toggleTool(ToolMode.MEASURE));
  $('btn-measure-clear').addEventListener('click', () => {
    clearMeasurement();
    if (app.tool === ToolMode.MEASURE) toggleTool(ToolMode.MEASURE);
  });
  $('coords').addEventListener('click', () => {
    const [lat, lng] = mapCentre();
    showCoordinateEditor({
      title: 'Go to coordinates', lat, lng, positiveLabel: 'Create waypoint',
      onMoveMap: (la, ln) => flyTo(la, ln),
      onPositive: (la, ln) => app.sheet.show(la, ln)
    });
  });

  bindSidePanel();
  bindDragAndDrop();
  applyVisual();
  highlightTools();

  map.on('move', showCoordinates);
  map.on('moveend', () => {
    saveCamera();
    showCoordinates();
    if (app.tool !== ToolMode.MEASURE) scheduleDepthQuery();
  });
  map.on('zoomend', renderMarkers);
  map.on('click', (e) => handleMapClick(e.lngLat.lat, e.lngLat.lng));

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || document.querySelector('.pd-scrim')) return;
    if (e.key === 'Escape') {
      if ($('side-panel').classList.contains('open')) closeSidePanel();
      else if (app.sheet.isVisible) app.sheet.hide();
      else if (app.tool !== ToolMode.NONE) toggleTool(app.tool);
    } else if (e.key === 'Backspace' && app.tool === ToolMode.MEASURE && app.measure.length) {
      app.measure.pop();
      refreshMeasure();
    } else if (e.key === 'Backspace' && app.tool === ToolMode.ROUTE) {
      features.route?.undo();
    }
  });

  // Back online: the basemap and the sea conditions catch up.
  window.addEventListener('online', () => {
    app.style.onConnectivityRestored();
    app.fishing.onConnectivityRestored();
    for (const feature of features.all()) feature.onConnectivityRestored?.();
  });

  // For the test scripts (driven through the DevTools protocol).
  const setShallowWater = (metres) => {
    saveNavSettings({ ...loadNavSettings(), shallowMarkM: metres });
    document.dispatchEvent(new CustomEvent('nav-units-changed'));
  };
  window.seabathyTest = { app, features, loadGeoTiff, loadMbtilesPath, toggleTool, flyTo, setShallowWater };
  await features.init(app);
  showCoordinates();
  await app.style.rebuild();
  refreshWaypoints();
  app.layerPanel.rebuild();
  app.overlays.restore(() => scheduleDepthQuery());
  log('App', `ready: online=${await isOnline()}`);
}

init().catch((error) => {
  logError('App', 'start FAILED', error);
  showAlert(`SeaBathy couldn't start: ${error.message}`);
});

// ------------------------------------------------------------------ marine park zones

const refreshCredits = () => app.style?.refreshAttribution();

/** Turning zones on: no separate notice, the first-launch agreement covers it. */
function confirmZones(done) {
  // The first-launch agreement (ui/safetyTerms.js) already covers zones.
  app.zones.acknowledge();
  done();
}

/** One click to switch the zones, names and ramps, above the basemap choice in the side panel. */
function addQuickZones() {
  const select = $('basemap');
  if (!select || $('quick-zones')) return;
  const header = document.createElement('div');
  header.className = 'side-section';
  header.textContent = 'On the chart';
  const row = document.createElement('div');
  row.id = 'quick-zones';
  row.style.cssText = 'display:flex;gap:6px;margin:0 0 12px 0;';
  const section = select.previousElementSibling;
  select.parentElement.insertBefore(header, section);
  select.parentElement.insertBefore(row, section);
  refreshQuickZones();
}

function refreshQuickZones() {
  const row = $('quick-zones');
  if (!row || !app.zones) return;
  row.replaceChildren();
  const chip = (label, on, title, click) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    b.style.cssText = `flex:1;padding:7px 4px;border-radius:14px;border:0;cursor:pointer;font:inherit;font-size:12px;`
      + (on ? 'background:#2DD4BF;color:#0B1622;' : 'background:#29313A;color:#E2E8F0;');
    b.addEventListener('click', click);
    row.append(b);
  };
  const z = app.zones;
  const label = { OFF: 'Zones off', NO_TAKE: 'No-take', ALL: 'All zones' }[z.mode];
  chip(label, z.mode !== ZoneMode.OFF, 'Marine park zones: click to change', () => {
    const order = [ZoneMode.OFF, ZoneMode.NO_TAKE, ZoneMode.ALL];
    const next = order[(order.indexOf(z.mode) + 1) % order.length];
    const set = () => { z.setMode(next); refreshCredits(); refreshQuickZones(); };
    if (next !== ZoneMode.OFF && !z.acknowledged) confirmZones(set); else set();
  });
  chip('Names', z.names, 'Reef and island names', () => { z.setNames(!z.names); refreshCredits(); refreshQuickZones(); });
  chip('Ramps', z.ramps, 'Boat ramps', () => { z.setRamps(!z.ramps); refreshCredits(); refreshQuickZones(); });
}
