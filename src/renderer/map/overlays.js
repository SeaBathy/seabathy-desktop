// The layer stack, as on the phone (map/OverlayLayerController.kt): GeoTIFF
// surveys, MBTiles files and online tile layers, bottom to top, all drawn
// below the anchor so waypoints and routes stay on top.

import * as maplibregl from 'maplibre-gl';
import { api, log, logError, saveList, loadList, uuid } from '../core.js';
import { OVERLAY_ANCHOR } from './style.js';
import { Survey } from '../geotiff/survey.js';
import { autoFitRamp, normalised, renderDepth, getShallowMark } from '../geotiff/depth.js';
import { DepthContours } from './depthContours.js';
import { currentCredit } from '../ui/creditLine.js';
import { rasterQuality } from '../settings/presets.js';
import { lookFor, looksInland, marginFor, drawTile } from '../chart/tiles.js';
import { loadCoast, COAST_CREDIT } from '../chart/coastline.js';

export const LayerKind = { GEOTIFF: 'GEOTIFF', MBTILES: 'MBTILES', XYZ: 'XYZ', CHART: 'CHART' };
const CONTOUR_COLOR = '#00C8B4';
const TILE_PROTOCOL = 'sbsurvey';
const CHART_PROTOCOL = 'sbchart';

const sourceId = (id) => `layer-src-${id}`;
const layerId = (id) => `layer-${id}`;
const detailSourceId = (id) => `layer-detail-src-${id}`;
const detailLayerId = (id) => `layer-detail-${id}`;

const rampKey = (ramp) => JSON.stringify(normalised(ramp));

// ------------------------------------------------------------------ survey detail tiles

const surveys = new Map(); // layer id -> { survey, ramp, size }; a chart's has its look and coast in place of the ramp
const tileCache = new Map(); // "id/z/x/y" -> Float32Array | null (LRU by insertion order)
const TILE_CACHE_LIMIT = 96;
let emptyPng = null;

async function transparentPng() {
  if (!emptyPng) {
    const canvas = new OffscreenCanvas(1, 1);
    emptyPng = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  }
  return emptyPng.slice(0);
}

/** The depths under tile z/x/y of a layer's survey, with cells beyond its sides (see Survey.tileValues), kept for next time. */
async function tileDepths(id, z, x, y, size, options) {
  const entry = surveys.get(id);
  if (!entry) return null;
  const key = `${id}/${z}/${x}/${y}/${size}/${options?.margin ?? 1}${options?.orOverview ? '/o' : ''}`;
  if (tileCache.has(key)) {
    const values = tileCache.get(key);
    tileCache.delete(key);
    tileCache.set(key, values);
    return values;
  }
  // A failed read is tried once more and never cached, so the tile is
  // asked for again next time instead of showing the overview for good.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const values = await entry.survey.tileValues(z, x, y, size, options);
      tileCache.set(key, values);
      while (tileCache.size > TILE_CACHE_LIMIT) tileCache.delete(tileCache.keys().next().value);
      return values;
    } catch (error) {
      if (attempt === 2) logError('SeaBathyLayers', `tile ${z}/${x}/${y} FAILED`, error.errors?.[0] || error);
    }
  }
  return null;
}

maplibregl.addProtocol(TILE_PROTOCOL, async (params) => {
  const url = new URL(params.url);
  const id = url.hostname;
  const [z, x, y] = url.pathname.split('/').filter(Boolean).map(Number);
  const entry = surveys.get(id);
  const size = entry?.size;
  const values = entry ? await tileDepths(id, z, x, y, size) : null;
  if (!values) return { data: await transparentPng() };
  const metres = entry.survey.pixelMetres(z, size);
  const side = size + 2;
  // The stripes keep one size on screen: eight pixels of a 256-pixel tile.
  const rgba = renderDepth(values, side, side, entry.ramp, { cellX: metres, cellY: metres, stripe: size / 32, offset: 1 });
  const canvas = new OffscreenCanvas(size, size);
  // Without the one-pixel margin.
  canvas.getContext('2d').putImageData(new ImageData(rgba, side, side), -1, -1);
  return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() };
});

/** A chart's tiles, drawn from its depth file to its settings (chart/tiles.js). */
maplibregl.addProtocol(CHART_PROTOCOL, async (params) => {
  const url = new URL(params.url);
  const id = url.hostname;
  const [z, x, y] = url.pathname.split('/').filter(Boolean).map(Number);
  const entry = surveys.get(id);
  if (!entry) return { data: await transparentPng() };
  const { survey, look, size } = entry;
  const [values, coast] = await Promise.all([tileDepths(id, z, x, y, size, { orOverview: true, margin: marginFor(look.spec) }), entry.coast]);
  if (!values) return { data: await transparentPng() };
  const canvas = drawTile(look, values, { z, x, y, size, bounds: survey.bounds, coast });
  return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() };
});

// ------------------------------------------------------------------ the stack

export class OverlayLayers {
  /** callbacks: onStackChanged(), onVisibilityChanged(), onMessage(text), showArea(bounds) */
  constructor(map, callbacks) {
    this.map = map;
    this.callbacks = callbacks;
    this.layers = []; // bottom to top
    this.unavailable = []; // saved but couldn't load this session
    this.mbtiles = new Map(); // layer id -> { id, url, isVector, bounds, minZoom, maxZoom }
    this.overviews = new Map(); // layer id -> { url, corners }
    this.restored = false;
    this.contours = new DepthContours(map, (id, z, x, y, size) => tileDepths(id, z, x, y, size, { orOverview: true }));
  }

  get stackTopFirst() {
    return [...this.layers].reverse();
  }

  surveyFor(id) {
    return surveys.get(id)?.survey || null;
  }

  depthSourceFor(id) {
    const survey = this.surveyFor(id);
    return survey?.isDepth ? survey : null;
  }

  // ---------------------------------------------------------------- restore

  async restore(onLayer) {
    const saved = await loadList('layers');
    const unavailable = await loadList('layers-unavailable').catch(() => []);
    for (const record of [...unavailable, ...saved]) {
      if (this.layers.some((l) => l.id === record.id)) continue;
      const ok = await this.prepare(record);
      log('SeaBathyLayers', `restore prepare ${record.kind}:${record.name} -> ${ok ? 'ok' : 'NULL (kept, retried next launch)'}`);
      if (ok) {
        this.layers.push(record);
        this.attach(record);
        this.attachContours(record);
        onLayer?.();
      } else {
        this.unavailable.push(record);
      }
    }
    this.restored = true;
    this.persist();
    this.callbacks.onStackChanged();
  }

  /** Opens what a saved layer needs; false when its file can't be read now. */
  async prepare(layer) {
    try {
      if (layer.kind === LayerKind.XYZ) return true;
      if (layer.kind === LayerKind.MBTILES) {
        const result = await api.openMbtiles(layer.source);
        if (!result.ok) return false;
        this.mbtiles.set(layer.id, result.layer);
        return true;
      }
      const survey = this.openSurveyOf(layer) || await this.openSurvey(layer);
      if (!survey) return false;
      this.registerSurvey(layer, survey);
      return true;
    } catch (error) {
      logError('SeaBathyLayers', `restore ${layer.kind}:${layer.name} FAILED`, error);
      return false;
    }
  }

  /** The depth file [layer] draws from when another layer has it open: a chart shares its depth layer's. */
  openSurveyOf(layer) {
    return [...surveys.values()].find(({ survey }) => survey.isDepth && survey.info.path === layer.source && survey.model.flipped === layer.flipped)?.survey;
  }

  async openSurvey(layer) {
    const info = await api.tifFromPath(layer.source);
    return info && Survey.open(info, { maxDim: rasterQuality().maxDimension, flipped: layer.flipped ?? null });
  }

  registerSurvey(layer, survey) {
    if (layer.kind === LayerKind.CHART) {
      const look = lookFor(layer.chart, survey.shallowestMetres, survey.deepestMetres);
      // A lake or dam lies inside the coastline's land, so its shore comes from the depth file.
      const coast = look.spec.fileShore ? [] : loadCoast().then((rings) => (looksInland(survey.model, survey.bounds, rings) ? [] : rings));
      surveys.set(layer.id, { survey, look, coast, size: rasterQuality().tilePixels });
      return;
    }
    surveys.set(layer.id, { survey, ramp: layer.ramp || autoFitRamp(survey.shallowestMetres ?? 0, survey.deepestMetres ?? -100), size: rasterQuality().tilePixels });
    if (survey.isDepth && !layer.ramp) layer.ramp = surveys.get(layer.id).ramp;
    layer.maxZoom = survey.nativeMaxZoom;
    this.renderOverview(layer);
  }

  // ---------------------------------------------------------------- adding

  /** A GeoTIFF the user picked; resolves to the new layer. */
  /** [heights]: the file's values are known to be heights (negative under water), whatever the area holds. */
  async addGeoTiff(info, { onProgress, attribution = '', heights = false, partial = false } = {}) {
    const survey = await Survey.open(info, { maxDim: rasterQuality().maxDimension, onProgress, flipped: heights ? false : null });
    if (!survey.bounds) {
      survey.close();
      throw new Error("This GeoTIFF's map projection isn't supported, so it can't be placed on the chart.");
    }
    const layer = {
      id: uuid(), kind: LayerKind.GEOTIFF, name: info.name.replace(/\.tiff?$/i, ''), source: info.path,
      visible: true, opacity: 1, ramp: null,
      // A depth file made by SeaBathy or BathyPicker says inside whose data it is.
      attribution: attribution || survey.model.credit || '', flipped: survey.model.flipped, ...(partial ? { partial } : {})
    };
    this.registerSurvey(layer, survey);
    this.append(layer, { belowDepthLayers: !survey.isDepth });
    return layer;
  }

  async addMbtiles(path, { name = null, attribution = '' } = {}) {
    const result = await api.openMbtiles(path);
    if (!result.ok) throw new Error(result.message);
    const info = result.layer;
    const layer = {
      id: uuid(), kind: LayerKind.MBTILES, name: name || info.name || path.split(/[\\/]/).pop().replace(/\.mbtiles$/i, ''),
      source: path, visible: true, opacity: 1, attribution: attribution || info.attribution || ''
    };
    this.mbtiles.set(layer.id, info);
    // Imagery and raster charts go under depth surveys; a vector chart's lines stay on top.
    this.append(layer, { belowDepthLayers: !info.isVector });
    return layer;
  }

  addXyz(name, urlTemplate, attribution, opacity = 1, maxZoom = 22) {
    const layer = { id: uuid(), kind: LayerKind.XYZ, name, source: urlTemplate, visible: true, opacity, attribution, maxZoom };
    this.append(layer, { belowDepthLayers: true });
    return layer;
  }

  /**
   * A chart of depth layer [from] as a layer of its own, on top, drawn to [spec] (chart/levels.js). It
   * reads the same file, so it shows whether [from] does or not. Throws SpecError for settings that
   * can't make one.
   */
  addChart(from, spec) {
    const layer = {
      id: uuid(), kind: LayerKind.CHART, name: `${from.name} chart`, source: from.source, visible: true, opacity: 1,
      attribution: from.attribution, flipped: from.flipped, chart: spec, fromName: from.name
    };
    this.registerSurvey(layer, this.depthSourceFor(from.id));
    this.append(layer);
    return layer;
  }

  /** Chart [id] drawn again to [spec], in its place. */
  setChart(id, spec) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    this.registerSurvey({ ...layer, chart: spec }, surveys.get(id).survey);
    layer.chart = spec;
    this.map.getSource(sourceId(id))?.setTiles([this.chartUrl(layer)]);
    this.persist();
    this.callbacks.onStackChanged();
  }

  append(layer, { belowDepthLayers = false } = {}) {
    if (belowDepthLayers) {
      const firstDepth = this.layers.findIndex((l) => this.depthSourceFor(l.id));
      if (firstDepth >= 0) this.layers.splice(firstDepth, 0, layer);
      else this.layers.push(layer);
    } else {
      this.layers.push(layer);
    }
    this.reattachAll();
    this.persist();
    this.callbacks.onStackChanged();
  }

  // ---------------------------------------------------------------- editing

  remove(id) {
    const unavailableIndex = this.unavailable.findIndex((l) => l.id === id);
    if (unavailableIndex >= 0) {
      this.unavailable.splice(unavailableIndex, 1);
    } else {
      this.detach(id);
      this.layers = this.layers.filter((l) => l.id !== id);
      const survey = surveys.get(id)?.survey;
      surveys.delete(id);
      if (![...surveys.values()].some((entry) => entry.survey === survey)) survey?.close();
      const tiles = this.mbtiles.get(id);
      if (tiles) api.closeMbtiles(tiles.id);
      this.mbtiles.delete(id);
      const overview = this.overviews.get(id);
      if (overview) URL.revokeObjectURL(overview.url);
      this.overviews.delete(id);
      this.contours.forget(id);
    }
    this.persist();
    this.callbacks.onStackChanged();
  }

  /** delta +1 moves up the stack (drawn above), -1 down. */
  move(id, delta) {
    const i = this.layers.findIndex((l) => l.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.layers.length) return;
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this.reattachAll();
    this.persist();
    this.callbacks.onStackChanged();
  }

  sendToBottom(id) {
    const i = this.layers.findIndex((l) => l.id === id);
    if (i <= 0) return;
    this.layers.unshift(...this.layers.splice(i, 1));
    this.reattachAll();
    this.persist();
    this.callbacks.onStackChanged();
  }

  setVisible(id, visible) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.visible = visible;
    for (const lid of [layerId(id), detailLayerId(id)]) {
      if (this.map.getLayer(lid)) this.map.setLayoutProperty(lid, 'visibility', visible ? 'visible' : 'none');
    }
    this.attachContours(layer);
    this.persist();
    this.callbacks.onVisibilityChanged();
  }

  setOpacity(id, opacity, persistNow = true) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.opacity = opacity;
    for (const lid of [layerId(id), detailLayerId(id)]) {
      const style = this.map.getLayer(lid);
      if (!style) continue;
      this.map.setPaintProperty(lid, style.type === 'line' ? 'line-opacity' : 'raster-opacity', opacity);
    }
    this.contours.setOpacity(id, opacity);
    if (persistNow) this.persist();
  }

  /** Contour lines for a survey: { on, metres } with metres null for Auto. */
  setContours(id, contours) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.contours = contours;
    this.contours.forget(id);
    this.attachContours(layer);
    this.persist();
  }

  /** Lines go over every survey, not only their own, so a layer drawn above can't hide them. */
  attachContours(layer) {
    const survey = this.depthSourceFor(layer.id);
    if (survey?.image) this.contours.attach(layer, survey, OVERLAY_ANCHOR);
  }

  /** Every depth layer drawn again: the red shallow-water mark changed. */
  redrawDepths() {
    for (const layer of this.layers) if (layer.kind === LayerKind.GEOTIFF && this.depthSourceFor(layer.id)) this.redraw(layer);
  }

  setRamp(id, ramp) {
    const layer = this.layers.find((l) => l.id === id);
    const entry = surveys.get(id);
    if (!layer || !entry) return;
    layer.ramp = normalised(ramp);
    entry.ramp = layer.ramp;
    this.redraw(layer);
    this.persist();
    this.callbacks.onStackChanged();
  }

  redraw(layer) {
    this.renderOverview(layer);
    const overview = this.overviews.get(layer.id);
    if (!overview) return;
    this.map.getSource(sourceId(layer.id))?.updateImage({ url: overview.url, coordinates: overview.corners });
    // A new tile link so the map fetches freshly coloured tiles.
    this.map.getSource(detailSourceId(layer.id))?.setTiles([this.detailUrl(layer)]);
  }

  /** GeoTIFF quality changed: overviews and tiles redrawn at the new size. */
  async setQuality() {
    for (const layer of this.layers) {
      const entry = surveys.get(layer.id);
      if (!entry) continue;
      entry.size = rasterQuality().tilePixels;
      if (layer.kind === LayerKind.CHART) this.map.getSource(sourceId(layer.id))?.setTiles([this.chartUrl(layer)]);
      this.map.getSource(detailSourceId(layer.id))?.setTiles([this.detailUrl(layer)]);
    }
  }

  // ---------------------------------------------------------------- drawing

  renderOverview(layer) {
    const entry = surveys.get(layer.id);
    if (!entry) return;
    const { model } = entry.survey;
    const rgba = model.kind === 'image'
      ? model.rgba
      : renderDepth(model.values, model.cols, model.rows, entry.ramp, { cellX: model.cellX, cellY: model.cellY });
    const canvas = document.createElement('canvas');
    canvas.width = model.cols;
    canvas.height = model.rows;
    canvas.getContext('2d').putImageData(new ImageData(rgba, model.cols, model.rows), 0, 0);
    const old = this.overviews.get(layer.id);
    if (old) URL.revokeObjectURL(old.url);
    // A data URL is synchronous, so the map gets the new colours at once.
    this.overviews.set(layer.id, { url: canvas.toDataURL('image/png'), corners: model.corners });
  }

  detailUrl(layer) {
    const entry = surveys.get(layer.id);
    return `${TILE_PROTOCOL}://${layer.id}/{z}/{x}/{y}?ramp=${encodeURIComponent(rampKey(entry.ramp))}&px=${entry.size}&red=${getShallowMark()}`;
  }

  chartUrl(layer) {
    return `${CHART_PROTOCOL}://${layer.id}/{z}/{x}/{y}?spec=${encodeURIComponent(JSON.stringify(layer.chart))}&px=${surveys.get(layer.id).size}`;
  }

  /** Re-adds every layer to the current style (after a style change, or a reorder). */
  reattachAll() {
    if (!this.map.getLayer(OVERLAY_ANCHOR)) return;
    for (const layer of this.layers) this.detach(layer.id);
    for (const layer of this.layers) this.attach(layer);
    for (const layer of this.layers) this.attachContours(layer);
  }

  detach(id) {
    this.contours.detach(id);
    for (const lid of [detailLayerId(id), layerId(id)]) if (this.map.getLayer(lid)) this.map.removeLayer(lid);
    for (const sid of [detailSourceId(id), sourceId(id)]) if (this.map.getSource(sid)) this.map.removeSource(sid);
  }

  attach(layer) {
    if (!this.map.getLayer(OVERLAY_ANCHOR)) return;
    const visibility = layer.visible ? 'visible' : 'none';
    const opacity = Math.min(1, Math.max(0, layer.opacity ?? 1));
    try {
      if (layer.kind === LayerKind.XYZ) {
        this.map.addSource(sourceId(layer.id), { type: 'raster', tiles: [layer.source], tileSize: 256, maxzoom: layer.maxZoom || 22 });
        this.map.addLayer({ id: layerId(layer.id), type: 'raster', source: sourceId(layer.id), layout: { visibility }, paint: { 'raster-opacity': opacity } }, OVERLAY_ANCHOR);
      } else if (layer.kind === LayerKind.MBTILES) {
        const info = this.mbtiles.get(layer.id);
        if (!info) return;
        const bounds = info.bounds ? [info.bounds.west, info.bounds.south, info.bounds.east, info.bounds.north] : undefined;
        if (info.isVector) {
          this.map.addSource(sourceId(layer.id), { type: 'vector', tiles: [info.url], minzoom: info.minZoom, maxzoom: info.maxZoom, bounds });
          this.map.addLayer({ id: layerId(layer.id), type: 'line', source: sourceId(layer.id), 'source-layer': 'contours', layout: { visibility }, paint: { 'line-color': CONTOUR_COLOR, 'line-width': 1, 'line-opacity': opacity } }, OVERLAY_ANCHOR);
        } else {
          this.map.addSource(sourceId(layer.id), { type: 'raster', tiles: [info.url], tileSize: 256, minzoom: info.minZoom, maxzoom: info.maxZoom, bounds });
          this.map.addLayer({ id: layerId(layer.id), type: 'raster', source: sourceId(layer.id), layout: { visibility }, paint: { 'raster-opacity': opacity } }, OVERLAY_ANCHOR);
        }
      } else if (layer.kind === LayerKind.CHART) {
        const b = this.boundsOf(layer.id);
        this.map.addSource(sourceId(layer.id), {
          // Drawn at every zoom, past the survey's own detail too, so its lines and numbers stay sharp.
          type: 'raster', tiles: [this.chartUrl(layer)], tileSize: 256, bounds: [b.west, b.south, b.east, b.north], maxzoom: 22
        });
        this.map.addLayer({
          id: layerId(layer.id), type: 'raster', source: sourceId(layer.id), layout: { visibility },
          paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
        }, OVERLAY_ANCHOR);
      } else {
        const overview = this.overviews.get(layer.id);
        const entry = surveys.get(layer.id);
        if (!overview || !entry) return;
        this.map.addSource(sourceId(layer.id), { type: 'image', url: overview.url, coordinates: overview.corners });
        this.map.addLayer({
          id: layerId(layer.id), type: 'raster', source: sourceId(layer.id), layout: { visibility },
          paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
        }, OVERLAY_ANCHOR);
        if (entry.survey.isDepth && entry.survey.image) {
          const b = entry.survey.bounds;
          // A tile of N × 256 pixels holds the full detail one zoom early.
          const extraZoom = Math.max(0, Math.floor(Math.log2(entry.size / 256)));
          this.map.addSource(detailSourceId(layer.id), {
            type: 'raster', tiles: [this.detailUrl(layer)], tileSize: 256,
            maxzoom: Math.max(1, (layer.maxZoom || 14) - extraZoom), bounds: [b.west, b.south, b.east, b.north]
          });
          this.map.addLayer({
            id: detailLayerId(layer.id), type: 'raster', source: detailSourceId(layer.id), layout: { visibility },
            paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
          }, OVERLAY_ANCHOR);
        }
      }
    } catch (error) {
      logError('SeaBathyLayers', `attach ${layer.kind}:${layer.name} FAILED`, error);
      this.callbacks.onMessage(`Could not display ${layer.name}`);
    }
  }

  // ---------------------------------------------------------------- queries

  /** Survey depth at a point from the visible depth layers (top first), metres negative down, or null. */
  async depthMetres(lat, lng) {
    for (const layer of this.stackTopFirst) {
      if (!layer.visible) continue;
      const survey = this.depthSourceFor(layer.id);
      if (!survey) continue;
      const b = survey.bounds;
      if (lng < b.west || lng > b.east || lat < b.south || lat > b.north) continue;
      try {
        const v = await survey.sampleExact(lng, lat);
        if (v !== null) return v;
      } catch (error) {
        logError('SeaBathyLayers', 'depth sample FAILED', error);
      }
    }
    return null;
  }

  visibleDepthSurveys() {
    return this.stackTopFirst.filter((l) => l.visible).map((l) => this.depthSourceFor(l.id)).filter(Boolean);
  }

  boundsOf(id) {
    return this.surveyFor(id)?.bounds || this.mbtiles.get(id)?.bounds || null;
  }

  minZoomOf(id) {
    return this.mbtiles.get(id)?.minZoom ?? null;
  }

  creditsOf(layer) {
    // A pack loaded without a credit uses the one written in the file.
    const own = currentCredit(layer.attribution?.trim() || this.mbtiles.get(layer.id)?.attribution?.trim() || '');
    return [own, layer.chart && !layer.chart.fileShore ? COAST_CREDIT : ''].filter(Boolean);
  }

  visibleAttributions() {
    return this.layers.filter((l) => l.visible).flatMap((l) => this.creditsOf(l));
  }

  persist() {
    if (!this.restored) return;
    saveList('layers', this.layers);
    saveList('layers-unavailable', this.unavailable);
  }
}
