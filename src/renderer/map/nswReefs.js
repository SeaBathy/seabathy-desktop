// The NSW seabed reef extent 2023 (NSW Department of Climate Change, Energy, the Environment and
// Water, CC BY 4.0), as on the phone (map/NswReefs.kt): about 51,600 rocky reef outlines mapped from
// marine lidar, multibeam sonar and aerial photos. Far too much to build in, so the outlines are
// fetched from the department's own map service for the part of the NSW coast on the chart, one map
// tile at a time, and each tile is kept, so an area looked at once works offline after.
//
// Only the service's "Reef" outlines are asked for: its "Unconsolidated" ones are areas where no
// reef shows in the data.

import { api, log } from '../core.js';

const ZOOM = 12;
const N = 2 ** ZOOM;
const QUERY = 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_seabed_reef_extent/MapServer/1/query';
/** Where the data is, with a margin: nothing is asked for outside it. */
const AREA = { west: 149.8, south: -37.6, east: 153.75, north: -28.1 };
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
/** The outlines are drawn from this zoom in, and fetched from a little further in. */
export const MIN_ZOOM = 9.5;
const LOAD_ZOOM = 11;
const MAX_TILES = 64;
const DIR = 'reefs-nsw';
/** The most kept on this computer: the tiles fetched longest ago go first. */
const MAX_BYTES = 50 * 1024 * 1024;
/** The map is given what has come after this many tiles are fetched. */
const SHOW_EVERY = 4;
/** A tile that failed is asked for again after this. */
const RETRY_MS = 2 * 60_000;
/** After finding there is no internet, nothing is fetched for this long, or until it is back. */
const OFFLINE_PAUSE_MS = 20_000;

const tileX = (lng) => Math.max(0, Math.min(N - 1, Math.floor(((lng + 180) / 360) * N)));
function tileY(lat) {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return Math.max(0, Math.min(N - 1, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N)));
}
const lngOf = (x) => (x / N) * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;

/** The tiles over an area, only where the data is, nearest its middle first. */
export function tilesFor(south, west, north, east) {
  const s = Math.max(south, AREA.south);
  const n = Math.min(north, AREA.north);
  const w = Math.max(west, AREA.west);
  const e = Math.min(east, AREA.east);
  if (s >= n || w >= e) return [];
  const [x0, x1, y0, y1] = [tileX(w), tileX(e), tileY(n), tileY(s)];
  const away = (t) => (t.x - (x0 + x1) / 2) ** 2 + (t.y - (y0 + y1) / 2) ** 2;
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ x, y, name: `${ZOOM}_${x}_${y}.json` });
  return out.sort((a, b) => away(a) - away(b));
}

/** Outlines to about 3 m, positions to about 1 m, in a fixed order so pages follow on. */
export function queryUrl({ x, y }, offset) {
  const box = [lngOf(x), latOf(y + 1), lngOf(x + 1), latOf(y)].map((v) => v.toFixed(6)).join('%2C');
  return `${QUERY}?where=REEF%3D%27Reef%27&geometry=${box}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects` +
    '&outFields=OBJECTID&returnGeometry=true&outSR=4326&geometryPrecision=5&maxAllowableOffset=0.00003' +
    `&orderByFields=OBJECTID&resultOffset=${offset}&resultRecordCount=${PAGE_SIZE}&f=geojson`;
}

/** One answer from the service: its outlines, and whether there are more to ask for. */
export function parsePage(body) {
  const root = JSON.parse(body);
  if (root.error) throw new Error(`the reef service answered with an error: ${JSON.stringify(root.error).slice(0, 200)}`);
  if (!Array.isArray(root.features)) throw new Error("the reef service's answer has no reefs list");
  const reefs = [];
  for (const f of root.features) {
    const id = f?.id ?? f?.properties?.OBJECTID;
    if (Number.isFinite(id) && f.geometry) reefs.push({ type: 'Feature', id, geometry: f.geometry, properties: {} });
  }
  return { reefs, more: Boolean(root.exceededTransferLimit || root.properties?.exceededTransferLimit) || root.features.length >= PAGE_SIZE };
}

/** [show](data) gets the outlines for the chart whenever they change. */
export class NswReefs {
  constructor(map, show) {
    this.map = map;
    this.show = show;
    this.data = { type: 'FeatureCollection', features: [] };
    this.shown = '';
    this.on = false;
    this.request = 0;
    this.memory = new Map(); // tile name -> its reefs
    this.failed = new Map(); // tile name -> when
    this.offlineUntil = 0;
    map.on('moveend', () => this.refresh());
  }

  setOn(value) {
    this.on = value;
    // Switched off: whatever is being fetched stops at the next tile.
    this.request++;
    if (value) this.refresh();
  }

  online() {
    this.offlineUntil = 0;
    this.refresh();
  }

  async kept(tile) {
    if (this.memory.has(tile.name)) return this.memory.get(tile.name);
    const body = await api.loadFile(DIR, tile.name);
    if (!body) return null;
    try {
      return this.remember(tile, JSON.parse(body));
    } catch {
      return null; // unreadable: fetched again
    }
  }

  remember(tile, reefs) {
    this.memory.set(tile.name, reefs);
    while (this.memory.size > MAX_TILES * 2) this.memory.delete(this.memory.keys().next().value);
    return reefs;
  }

  async download(tile) {
    const reefs = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await api.httpGet(queryUrl(tile, reefs.length), { timeoutMs: 30000 });
      if (result.status === 0) throw Object.assign(new Error(result.error || 'no answer'), { offline: true });
      if (!result.ok) throw new Error(`the reef service answered ${result.status}`);
      const answer = parsePage(result.body);
      reefs.push(...answer.reefs);
      if (!answer.more || !answer.reefs.length) break;
    }
    await api.saveFile(DIR, tile.name, JSON.stringify(reefs));
    return this.remember(tile, reefs);
  }

  publish(have) {
    const names = [...have.keys()].sort().join();
    if (names === this.shown) return;
    this.shown = names;
    // Each reef once: one across a tile edge comes with both tiles, and drawn twice its fill would be twice as strong.
    const reefs = new Map();
    for (const tile of have.values()) for (const reef of tile) reefs.set(reef.id, reef);
    this.data = { type: 'FeatureCollection', features: [...reefs.values()] };
    this.show(this.data);
  }

  /** Shows the outlines kept for the chart on screen at once, then fetches the rest, a few at a time. */
  async refresh() {
    if (!this.on || this.map.getZoom() < LOAD_ZOOM) return;
    const b = this.map.getBounds();
    const tiles = tilesFor(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()).slice(0, MAX_TILES);
    if (!tiles.length) return;
    const mine = ++this.request;
    const current = () => mine === this.request;
    const have = new Map();
    const missing = [];
    for (const tile of tiles) {
      const reefs = await this.kept(tile);
      if (!current()) return;
      if (reefs) have.set(tile.name, reefs);
      else missing.push(tile);
    }
    if (have.size) this.publish(have);
    let fresh = 0;
    let fetched = 0;
    for (const tile of missing) {
      if (!current() || Date.now() < this.offlineUntil) break;
      if (Date.now() - (this.failed.get(tile.name) ?? -Infinity) < RETRY_MS) continue;
      try {
        have.set(tile.name, await this.download(tile));
        this.failed.delete(tile.name);
        fetched++;
        if (++fresh === SHOW_EVERY && current()) {
          this.publish(have);
          fresh = 0;
        }
      } catch (error) {
        log('NswReefs', `tile ${tile.name} not fetched: ${error.message}`);
        if (error.offline) {
          this.offlineUntil = Date.now() + OFFLINE_PAUSE_MS;
          break;
        }
        this.failed.set(tile.name, Date.now());
      }
    }
    if (fresh && current()) this.publish(have);
    if (fetched) await this.prune();
  }

  async prune() {
    const files = (await api.listFiles(DIR)).sort((a, b) => b.modified - a.modified);
    let total = 0;
    for (const f of files) {
      total += f.size;
      if (total > MAX_BYTES) await api.deleteFile(DIR, f.name);
    }
  }
}
