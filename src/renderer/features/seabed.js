// Free seabed depths, downloaded for an area the person draws on the chart and kept as a GeoTIFF
// that then works like any survey, offline and in 3D, as in the Android and web apps:
//
// - Worldwide: GMRT (Global Multi-Resolution Topography, CC BY 4.0), which blends ship surveys
//   with the GEBCO grid. Its server picks the finest detail that fits about 55 MB.
// - High detail, Australian waters: the IMAS multi-resolution bathymetry composite (Flukes 2026,
//   CC BY 4.0), 10 m on the shelf, cut out by IMAS's own map server. When IMAS doesn't answer, the
//   same sources are put together here from AusSeabed (see depths/australia.js).
// - High detail elsewhere: the USA, Canada, Europe, New Zealand and the Pacific islands, each from
//   its own maker's server, with GMRT under them (see depths/overseas.js).
//
// Every request goes from this computer straight to the depths' makers; nothing is hosted or
// shipped by SeaBathy.

import * as GeoTIFF from 'geotiff';
import proj4 from 'proj4';
import { api, toast, log, logError, isOnline } from '../core.js';
import { el, body, caption, button, showPanel } from '../ui/panels.js';
import { loadGeoTiff, setLoading, closeSidePanel } from '../app.js';
import * as overseas from '../depths/overseas.js';
import * as australia from '../depths/australia.js';
import { pickArea } from '../depths/areaPicker.js';

export const SEABED_CREDIT = 'Depths: GMRT, Ryan et al. 2009 (CC BY 4.0)';
export const HIGH_DETAIL_CREDIT = 'Depths: IMAS multi-resolution bathymetry composite, Flukes 2026 (CC BY 4.0)';
const MAX_SPAN_DEG = 4;
const MAX_SPAN_KM = 440;
/** The smallest area worth asking GMRT for, and of high detail. */
const MIN_SPAN_DEG = 0.25;
const HIGH_DETAIL_MIN_SPAN_DEG = 0.03;
const MAX_LAT = 85;
const MAX_LNG = 180;

/** Australian waters, roughly: the EEZ and the external territories nearest the mainland. */
const AUSTRALIA = { west: 92, east: 172, south: -60, north: -8 };
/** The most one high-detail download covers each way, as on the phone. */
const HIGH_DETAIL_SPAN_KM = 110;
/** The composite's own cell, metres. It is held in GDA2020 Australian Albers (EPSG:9473). */
const HIGH_DETAIL_CELL_M = 10;
const ALBERS = '+proj=aea +lat_0=0 +lon_0=132 +lat_1=-18 +lat_2=-36 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
/** The most cells one high-detail download holds: about 40 km square at the full 10 m. A bigger area comes coarser. */
const HIGH_DETAIL_CELLS = 16_000_000;
const BYTES_PER_CELL = 2.4;
const COVERAGE = 'bathy_composites__Aus_multires_bathymetry_composite_EEZ';
const IMAS_WCS = 'https://geoserver.imas.utas.edu.au/geoserver/bathy_composites/wcs';

const formatBytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);
const detailText = (metres) => `${metres < 10.5 ? 10 : Math.round(metres)} m`;
const capital = (text) => text[0].toUpperCase() + text.slice(1);

// ---------------------------------------------------------------- areas

/**
 * The area to ask for, from a box on the chart; east may be past 180 when the date line is inside
 * it. It is never smaller than [minSpan] degrees each way.
 */
export function seabedArea(south, west, north, east, centreLat, centreLng, minSpan = MIN_SPAN_DEG) {
  let w = west;
  let e = east;
  // Back into -180..180, on the side of the date line the box's middle is on.
  const centre = ((centreLng + 540) % 360) - 180;
  const shift = centre - centreLng;
  w += shift;
  e += shift;
  if (e > MAX_LNG) e = MAX_LNG;
  if (w < -MAX_LNG) w = -MAX_LNG;
  const trimmed = north - south > MAX_SPAN_DEG || e - w > MAX_SPAN_DEG;
  const fit = (lo, hi, middle) => {
    const span = Math.min(MAX_SPAN_DEG, Math.max(minSpan, hi - lo));
    const at = hi - lo > MAX_SPAN_DEG ? middle : (lo + hi) / 2;
    return [at - span / 2, at + span / 2];
  };
  const [s, n] = fit(south, north, centreLat);
  const [a, b] = fit(w, e, centre);
  return {
    south: Math.max(-MAX_LAT, s), west: Math.max(-MAX_LNG, a),
    north: Math.min(MAX_LAT, n), east: Math.min(MAX_LNG, b), trimmed
  };
}

/** The area a box drawn on the chart asks for; never smaller than [minSpan] degrees each way. */
const areaOfBox = (box, minSpan) =>
  seabedArea(box.south, box.west, box.north, box.east, (box.south + box.north) / 2, (box.west + box.east) / 2, minSpan);

/** "Seabed 20.15S 148.95E (0.30°)": the same area gets the same file. */
export function seabedName(area, kind = 'Seabed') {
  const lat = (area.south + area.north) / 2;
  const lng = (area.west + area.east) / 2;
  // High detail boxes can be a couple of kilometres apart, so their names carry one more figure.
  const digits = kind === 'Seabed' ? 2 : 3;
  return `${kind} ${Math.abs(lat).toFixed(digits)}${lat < 0 ? 'S' : 'N'} ${Math.abs(lng).toFixed(digits)}${lng < 0 ? 'W' : 'E'} (${Math.max(area.north - area.south, area.east - area.west).toFixed(digits)}°)`;
}

export const seabedUrl = (a) => `${overseas.servers.gmrt}?` +
  `north=${a.north.toFixed(5)}&south=${a.south.toFixed(5)}&east=${a.east.toFixed(5)}&west=${a.west.toFixed(5)}&layer=topo&format=geotiff&resolution=high`;

const inAustralianWaters = (area) =>
  area.east > AUSTRALIA.west && area.west < AUSTRALIA.east && area.north > AUSTRALIA.south && area.south < AUSTRALIA.north;

/** [area], or its middle [HIGH_DETAIL_SPAN_KM] each way when it is bigger. */
export function highDetailArea(area) {
  const kmPerDegLng = 111.32 * Math.max(0.05, Math.cos((((area.south + area.north) / 2) * Math.PI) / 180));
  const maxLat = (HIGH_DETAIL_SPAN_KM / 110.57) * 0.98;
  const maxLng = (HIGH_DETAIL_SPAN_KM / kmPerDegLng) * 0.98;
  if (area.north - area.south <= maxLat && area.east - area.west <= maxLng) return { ...area, trimmed: false };
  const mid = (lo, hi, cap) => {
    const half = Math.min(hi - lo, cap) / 2;
    const centre = (lo + hi) / 2;
    return [centre - half, centre + half];
  };
  const [south, north] = mid(area.south, area.north, maxLat);
  const [west, east] = mid(area.west, area.east, maxLng);
  return { south, west, north, east, trimmed: true };
}

const toAlbers = (lngLat) => proj4('EPSG:4326', ALBERS, lngLat);

/**
 * What to ask IMAS's server for: the box round [area] in the composite's own grid, and how much it
 * must be thinned. Asking in its own grid means the server only cuts the piece out: exact cells,
 * and quick.
 */
export function highDetailPlan(area, forward = toAlbers) {
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const [e, n] = forward([area.west + ((area.east - area.west) * i) / 4, area.south + ((area.north - area.south) * j) / 4]);
      e0 = Math.min(e0, e); e1 = Math.max(e1, e);
      n0 = Math.min(n0, n); n1 = Math.max(n1, n);
    }
  }
  const snap = (v, up) => (up ? Math.ceil(v / HIGH_DETAIL_CELL_M) : Math.floor(v / HIGH_DETAIL_CELL_M)) * HIGH_DETAIL_CELL_M;
  [e0, n0, e1, n1] = [snap(e0, false), snap(n0, false), snap(e1, true), snap(n1, true)];
  const full = ((e1 - e0) / HIGH_DETAIL_CELL_M) * ((n1 - n0) / HIGH_DETAIL_CELL_M);
  const scale = full > HIGH_DETAIL_CELLS ? Math.floor(Math.sqrt(HIGH_DETAIL_CELLS / full) * 1000) / 1000 : 1;
  return { e0, n0, e1, n1, scale, detail: HIGH_DETAIL_CELL_M / scale, cells: full * scale * scale, bytes: full * scale * scale * BYTES_PER_CELL };
}

export const highDetailUrl = (plan) => `${IMAS_WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${COVERAGE}&format=image/tiff` +
  `&subset=E(${plan.e0},${plan.e1})&subset=N(${plan.n0},${plan.n1})${plan.scale < 1 ? `&scalefactor=${plan.scale}` : ''}` +
  '&geotiff:compression=DEFLATE&geotiff:tiling=true&geotiff:tilewidth=256&geotiff:tileheight=256';

/** True when a box drawn on the chart crosses the 180° line, where only the part on its middle's side downloads. */
export function crossesDateLine(box) {
  const middle = (box.west + box.east) / 2;
  const shift = (((middle + 540) % 360) - 180) - middle;
  return box.west + shift < -MAX_LNG || box.east + shift > MAX_LNG;
}

const DATE_LINE_NOTE = 'This box crosses 180°: only the part on the side of its middle downloads. Draw it on one side to choose which.';

/** What the box's line says, with the note about the 180° line first when the box crosses it. */
function withDateLine(drawn, said) {
  if (!crossesDateLine(drawn)) return said;
  if (said && typeof said === 'object') return said.text ? { ...said, text: `${DATE_LINE_NOTE} ${said.text}` } : said;
  return `${DATE_LINE_NOTE} ${said}`;
}

// ---------------------------------------------------------------- fetching

/** A server that hasn't sent anything for this long isn't going to. */
const ANSWER_TIMEOUT_MS = 120000;
const RETRY_WAIT_MS = 1500;

/** A failure whose message is for the person as it stands. [server]: the depths' server let them down, not this computer or the area. */
class Told extends Error {
  constructor(message, { server = false } = {}) {
    super(message);
    this.server = server;
  }
}
class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'AbortError';
  }
}

/** A TIFF starts "II*" or "MM" then 42; anything else is the service saying why it sent none. */
const looksLikeTiff = (b) => b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42));

/** Why a map server sent words instead of a file, from its reply. */
function serverSaid(bytes) {
  const said = /<(?:ows:)?ExceptionText>([\s\S]*?)<\//.exec(new TextDecoder().decode(bytes.subarray(0, 4000)))?.[1] || '';
  return said.replace(/\s+/g, ' ').trim().slice(0, 160);
}

let nextRequest = 1;
const listening = new Map();
api.onGetProgress(({ id, bytes }) => listening.get(id)?.(bytes));

/** One request through the main process, stopped when [signal] is aborted. */
async function get(url, { signal, onBytes = null, ...options }) {
  if (signal?.aborted) throw new Cancelled();
  const id = `seabed-${nextRequest++}`;
  const stop = () => api.cancelGet(id);
  if (onBytes) listening.set(id, onBytes);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const result = await api.httpGet(url, { binary: true, timeoutMs: ANSWER_TIMEOUT_MS, ...options, id });
    if (signal?.aborted || result.error === 'cancelled') throw new Cancelled();
    return result;
  } finally {
    listening.delete(id);
    signal?.removeEventListener('abort', stop);
  }
}

/** Why [who] didn't answer, for the person. */
function unanswered(who, result) {
  if (result.error === 'offline') return new Told('No internet: the depths need a connection to download.');
  if (result.error === 'timeout') return new Told(`${capital(who)} took too long to answer. It may be busy: try again in a few minutes, or draw a smaller box.`, { server: true });
  if (result.got) return new Told(`The download from ${who} was cut off part-way (${formatBytes(result.got)} had arrived). Check the connection and try again.`, { server: true });
  return new Told(`${capital(who)} did not answer. It may be down for a moment, or something on this computer or its connection (a VPN, security software, a work network) is stopping the request. Try again in a few minutes.`, { server: true });
}
const busy = (status) => status === 429 || status >= 500;

const EMPTY_TRIES = 6;
const EMPTY_WAIT_MS = 1500;

/** What the downloads fetch with: every failure is told plainly, and one that may pass is tried once more. */
function downloadNet(progress) {
  const { signal } = progress;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function ask(url, who, options = {}) {
    for (let attempt = 1; ; attempt++) {
      const result = await get(url, { signal, ...options });
      const failed = result.status === 0 || busy(result.status);
      if (!failed) return result;
      if (attempt >= 2 || result.error === 'offline' || result.error === 'timeout') {
        if (result.status === 0) throw unanswered(who, result);
        throw new Told(`${capital(who)} is busy or having trouble just now (it answered ${result.status}). Try again in a few minutes.`, { server: true });
      }
      await pause(RETRY_WAIT_MS * attempt);
    }
  }
  const refused = (who, result) => new Told(`${capital(who)} answered ${result.status}, not the depths. Try again later.`, { server: true });
  const own = (bytes) => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer);
  return {
    GeoTIFF, proj4, signal,
    progress: (fraction, text) => progress.set(fraction, text),
    async json(url, who) {
      progress.set(null, 'Finding which depths cover this box…');
      const result = await ask(url, who, { binary: false });
      if (!result.ok) throw refused(who, result);
      return JSON.parse(result.body);
    },
    /** A GeoTIFF a server cuts out on request, as an ArrayBuffer. */
    async tiff(url, who, { asking = `Asking ${who}… this can take a minute`, noData = `${capital(who)} sent no depths for this box. Try again later, or choose Worldwide.` } = {}) {
      progress.set(null, asking);
      const onBytes = (bytes) => progress.set(null, `Downloading the depths: ${formatBytes(bytes)}`);
      let result = await ask(url, who, { onBytes });
      // GMRT's server answers with an empty file about one time in three, and the same request works a moment later.
      for (let tries = 1; result.ok && !result.body?.length; tries++) {
        if (tries >= EMPTY_TRIES) throw new Told(`${capital(who)} sent an empty file ${EMPTY_TRIES} times. It may be busy: try again in a minute.`, { server: true });
        progress.set(null, `${capital(who)} sent an empty file. Asking again…`);
        await pause(EMPTY_WAIT_MS);
        result = await ask(url, who, { onBytes });
      }
      // A map server explains a refusal in the body of a "400"; anything else is a failure.
      if (!result.ok && result.status !== 400) throw refused(who, result);
      if (!looksLikeTiff(result.body)) {
        throw new Told(/too (big|large)|exceed|limit/i.test(serverSaid(result.body))
          ? 'That area is more than the depth service will send at once. Draw a smaller box and try again.' : noData);
      }
      return own(result.body);
    },
    async range(url, headers, _signal, who) {
      const result = await ask(url, who, { range: headers.Range || headers.range || null });
      if (!result.ok) throw refused(who, result);
      return { status: result.status, headers: { get: (name) => (name.toLowerCase() === 'content-range' ? result.contentRange : null) }, data: own(result.body) };
    },
    async size(url, _signal, who) {
      return Number((await ask(url, who, { head: true })).contentLength) || 2 ** 40;
    }
  };
}

/** The quick questions asked while the box is drawn. */
async function quickJson(url) {
  const result = await api.httpGet(url, { timeoutMs: 20000 });
  if (!result.ok) throw new Error(result.error || String(result.status));
  return JSON.parse(result.body);
}

// ---------------------------------------------------------------- the feature

export function create(app) {
  /** A layer of [credit]'s depths that covers [area] at about the same detail, or null. [credit] is a credit or a test of one. */
  function alreadyHeld(area, credit) {
    const same = typeof credit === 'function' ? credit : (attribution) => attribution === credit;
    const span = Math.max(area.north - area.south, area.east - area.west);
    return app.overlays.layers.find((layer) => {
      const b = app.overlays.depthSourceFor(layer.id)?.bounds;
      if (!b || layer.chart || layer.partial || !same(layer.attribution || '')) return false;
      const held = Math.max(b.north - b.south, b.east - b.west);
      const slack = held * 0.02;
      return area.west >= b.west - slack && area.east <= b.east + slack && area.south >= b.south - slack && area.north <= b.north + slack && span >= held * 0.6;
    }) || null;
  }

  function goTo(layer) {
    if (!layer.visible) {
      app.overlays.setVisible(layer.id, true);
      app.layerPanel.rebuild();
    }
    const b = app.overlays.boundsOf(layer.id);
    if (b) app.map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: 48 });
    toast(`${layer.name} is already loaded`);
  }

  /** Shows a layer already loaded, or a file already downloaded; false when there is neither. */
  async function useHeld(area, name, credit, fallbackCredit) {
    const layer = alreadyHeld(area, credit);
    if (layer) {
      goTo(layer);
      return true;
    }
    const saved = await api.findSeabed(name);
    if (!saved) return false;
    const loaded = app.overlays.layers.find((l) => l.source === saved.info.path);
    if (loaded) goTo(loaded);
    else await loadGeoTiff(saved.info, { attribution: saved.credit || fallbackCredit });
    return true;
  }

  /**
   * Runs [work](progress) under the progress card, keeps the GeoTIFF it makes and shows it. It
   * answers { bytes, credits, partial, replaces }. Any failure is explained, and nothing is kept.
   * [instead] is another way to get depths here, offered when the server failed.
   */
  async function fetchAndKeep(title, name, work, instead = null) {
    const stop = new AbortController();
    const progress = { signal: stop.signal, set: (fraction, text) => { if (!stop.signal.aborted) setLoading(title, text, { fraction, onCancel: () => stop.abort() }); } };
    progress.set(null, 'Starting…');
    log('Seabed', `download ${name}`);
    let made;
    let info;
    try {
      made = await work(progress);
      if (stop.signal.aborted) throw new Cancelled();
      progress.set(null, 'Saving the depths…');
      info = await api.saveSeabed(made.partial ? `${name} - ${made.missing || 'surveys missing'}` : name, made.bytes, made.credits);
    } catch (error) {
      setLoading(null);
      if (stop.signal.aborted || error?.name === 'AbortError') {
        toast('Stopped. Nothing was kept.');
        return;
      }
      logError('Seabed', 'download FAILED', error);
      const why = error instanceof Told || error instanceof overseas.NothingHere ? error.message : `Something went wrong while getting the depths: ${error.message}`;
      showFailure(why, error instanceof Told && error.server ? instead : null);
      return;
    }
    setLoading(null);
    const layer = await loadGeoTiff(info, { attribution: made.credits.join(' • '), heights: true, partial: Boolean(made.partial) });
    if (!layer) return;
    if (made.replaces && app.overlays.layers.includes(made.replaces)) app.overlays.remove(made.replaces.id);
    if (made.partial) toast(made.partial, 10000);
  }

  function showFailure(why, instead) {
    const content = body();
    content.append(caption(why, 0));
    if (instead) content.append(caption(instead.text, 8));
    const handle = showPanel(instead ? instead.title : "Couldn't get the depths", content, instead
      ? { actionLabel: instead.label, onAction: () => { handle.dismiss(); instead.run(); } } : {});
  }

  // ---- worldwide

  async function getWorldwide(area) {
    const name = seabedName(area);
    if (await useHeld(area, name, SEABED_CREDIT, SEABED_CREDIT)) return;
    if (!(await isOnline())) {
      toast('No internet: the seabed depths need a connection to download');
      return;
    }
    await fetchAndKeep('Seabed depths', name, async (progress) => ({
      bytes: new Uint8Array(await downloadNet(progress).tiff(seabedUrl(area), overseas.SOURCES.gmrt.who, {
        asking: 'Asking the depth service… this can take a minute', noData: 'The depth service has no data for this area.'
      })),
      credits: [SEABED_CREDIT]
    }));
  }

  async function pickWorldwide() {
    const box = await pickArea(app.map, {
      title: 'SEABED DEPTHS', maxKm: MAX_SPAN_KM, maxDegrees: MAX_SPAN_DEG,
      describe: (drawn) => withDateLine(drawn, 'From GMRT. The size depends on the box: far less for a small one, 55 MB at the very most.')
    });
    if (box) await getWorldwide(areaOfBox(box));
  }

  /** The worldwide depths for the same place as a high-detail box, offered when the high-detail servers fail. */
  const worldwideInstead = (area) => ({
    title: "High detail isn't available right now",
    text: 'You can get the worldwide depths for this area instead. They come from a different server (GMRT) and are coarser.',
    label: 'Get worldwide depths',
    run: () => getWorldwide(areaOfBox(area))
  });

  // ---- high detail, Australia

  /** A layer of Australian high detail: IMAS's composite, or the same sources put together from AusSeabed. */
  const australianHighDetail = (attribution) => attribution === HIGH_DETAIL_CREDIT || attribution.includes(australia.CREDITS.model) || attribution.includes(australia.CREDITS.survey);

  async function fromAusSeabed(area, progress, imasFailed) {
    progress.set(0, "IMAS's server isn't sending depths, so they are being put together from AusSeabed instead…");
    try {
      const found = australia.survey(area);
      const plan = australia.planFor(area, found, HIGH_DETAIL_CELLS);
      if (!plan) throw new Told('AusSeabed has no depths in this box.');
      const made = await australia.build(area, found, plan, downloadNet(progress));
      const tried = made.surveysTried || 0;
      const missed = made.surveysSkipped || 0;
      // Not one survey could be read: that is the coarse model alone, not high detail.
      if (tried > 0 && missed >= tried) throw new Told(`AusSeabed's data store didn't send any of the ${tried === 1 ? 'survey' : `${tried} surveys`} in this box just now. Try again later.`);
      return {
        bytes: new Uint8Array(await made.blob.arrayBuffer()), credits: made.credits,
        partial: missed > 0 ? `The depths are saved, but ${missed} of ${tried} AusSeabed surveys couldn't be read just now, so the coarser depth model shows in their place. Get High detail here again later to fill them in.` : null
      };
    } catch (error) {
      if (progress.signal.aborted || error?.name === 'AbortError') throw error;
      throw new Told(`${imasFailed.message} The same depths couldn't be put together from AusSeabed either: ${error.message}`, { server: true });
    }
  }

  async function getAustralia(area, plan) {
    const name = seabedName(area, 'High detail');
    if (await useHeld(area, name, australianHighDetail, HIGH_DETAIL_CREDIT)) return;
    if (!(await isOnline())) {
      toast('No internet: the seabed depths need a connection to download');
      return;
    }
    // A layer some AusSeabed surveys were missing from gives way to the whole one.
    const stale = app.overlays.layers.find((l) => l.partial && l.name.startsWith(name)) || null;
    await fetchAndKeep('High-detail depths', name, async (progress) => {
      let made;
      try {
        const bytes = await downloadNet(progress).tiff(highDetailUrl(plan), "IMAS's server", {
          asking: "Asking IMAS's server to cut out this area… up to a minute", noData: 'IMAS has no depths for this box.'
        });
        made = { bytes: new Uint8Array(bytes), credits: [HIGH_DETAIL_CREDIT] };
      } catch (error) {
        // Cancel is told as it is; IMAS failing in any other way is not the end.
        if (progress.signal.aborted || !(error instanceof Told) || !(await isOnline())) throw error;
        made = await fromAusSeabed(area, progress, error);
      }
      return { ...made, replaces: stale };
    }, worldwideInstead(area));
  }

  // ---- high detail elsewhere

  const fineCredits = Object.entries(overseas.SOURCES).filter(([id]) => id !== 'gmrt').map(([, s]) => s.credit);

  async function getOverseas(area, surveyed) {
    const name = seabedName(area, 'High detail');
    if (await useHeld(area, name, (attribution) => fineCredits.some((credit) => attribution.includes(credit)), '')) return;
    if (!(await isOnline())) {
      toast('No internet: the seabed depths need a connection to download');
      return;
    }
    await fetchAndKeep('High-detail depths', name, async (progress) => {
      const net = downloadNet(progress);
      // What was found while the box was drawn, unless a server couldn't be asked then.
      const found = surveyed && !surveyed.unknown ? surveyed : await overseas.survey(area, net, { strict: true });
      const plan = overseas.planFor(area, found.found, HIGH_DETAIL_CELLS);
      if (!plan) throw new Told(`${found.place || 'Here'}: no high-detail depths in this box. Try the worldwide depths.`);
      const made = await overseas.build(area, found.found, plan, net);
      return {
        bytes: new Uint8Array(await made.blob.arrayBuffer()), credits: made.credits, missing: 'gaps not filled',
        partial: made.fillerMissing
          ? "The depths are saved, but GMRT, which fills round them, didn't answer just now, so there are gaps where they stop. Get High detail here again later to fill them."
          : null
      };
    }, worldwideInstead(area));
  }

  const NO_HIGH_DETAIL = 'No high-detail depths here. Cancel and choose Worldwide.';

  /** The person draws the area, sees where it is, what it will get and the size, then it downloads. */
  async function pickHighDetail() {
    const areaOf = (box) => highDetailArea(areaOfBox(box, HIGH_DETAIL_MIN_SPAN_DEG));
    const surveys = new Map();
    const surveyOf = (area) => {
      const key = [area.west, area.south, area.east, area.north].map((v) => v.toFixed(5)).join(',');
      if (!surveys.has(key)) surveys.set(key, overseas.survey(area, { proj4, json: quickJson }));
      return surveys.get(key);
    };
    let latest = 0;
    const describe = async (drawn) => {
      const area = areaOf(drawn);
      if (overseas.inAustralia(area)) {
        const plan = highDetailPlan(area);
        return plan.scale < 1
          ? `Australia: about ${detailText(plan.detail)} detail, ${formatBytes(plan.bytes)}. A smaller box comes at the full 10 m.`
          : `Australia: the full 10 m detail, about ${formatBytes(plan.bytes)}.`;
      }
      if (!overseas.sourcesFor(area).length) return { text: NO_HIGH_DETAIL, ok: false };
      // The servers are asked once the box has stopped changing.
      const mine = ++latest;
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (mine !== latest) return { text: '', ok: false };
      const found = await surveyOf(area);
      const plan = overseas.planFor(area, found.found, HIGH_DETAIL_CELLS);
      if (!plan) return { text: `${found.place}: no high-detail depths in this box. Cancel and choose Worldwide.`, ok: false };
      return overseas.describe(found.place, found.found, plan, formatBytes);
    };
    const box = await pickArea(app.map, { title: 'HIGH-DETAIL DEPTHS', maxKm: HIGH_DETAIL_SPAN_KM, describe: async (drawn) => withDateLine(drawn, await describe(drawn)) });
    if (!box) return;
    const area = areaOf(box);
    if (overseas.inAustralia(area)) await getAustralia(area, highDetailPlan(area));
    else if (!overseas.sourcesFor(area).length) toast(NO_HIGH_DETAIL);
    else await getOverseas(area, await surveyOf(area).catch(() => null));
  }

  /** "Get seabed depths": which depths, then the person draws the area on the chart. */
  function show() {
    const c = app.map.getCenter();
    const b = app.map.getBounds();
    // What is on screen only decides whether high detail is offered.
    const onScreen = seabedArea(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), c.lat, c.lng);
    const high = inAustralianWaters(onScreen) || overseas.touchesOverseas(onScreen);
    const content = body();
    content.append(caption('Downloads depths for an area you draw on the chart, and adds them as a layer that also works in 3D and offline.', 0));
    let handle;
    const choose = (run) => () => {
      handle.dismiss();
      closeSidePanel();
      run();
    };
    if (high) {
      content.append(
        el('div', 'pd-section', 'HIGH DETAIL'),
        caption('Australia: all waters, 10 m on the shelf. USA: all coasts, Hawaii and the US islands at about 3 m; Alaska in parts; the Great Lakes coarser. Canada: surveyed coasts and harbours. New Zealand: coasts surveyed by lidar since 2024, to about 25 m deep. Pacific islands: reef shallows to about 10 m, a satellite estimate. Europe: all seas, about 115 m.', 0),
        caption(`Each is sent by its maker's own server. Up to about ${HIGH_DETAIL_SPAN_KM} km across, and a smaller box comes sharper.`, 4)
      );
      const go = button('High detail: draw the area', choose(pickHighDetail), { primary: true });
      go.id = 'seabed-high';
      go.style.margin = '8px 0 4px';
      content.append(go);
    }
    content.append(
      el('div', 'pd-section', 'WORLDWIDE'),
      caption(`From GMRT, which blends ship surveys with the global GEBCO grid: best where ships have surveyed, much coarser elsewhere. Up to about ${MAX_SPAN_KM} km across and 55 MB; a smaller area comes sharper.`, 0)
    );
    const world = button('Worldwide: draw the area', choose(pickWorldwide), { primary: !high });
    world.id = 'seabed-world';
    world.style.margin = '8px 0 4px';
    content.append(world, caption('Not for navigation.', 8));
    handle = showPanel('Get seabed depths', content);
  }

  return { name: 'seabed', show, getWorldwide, getAustralia, getOverseas, areaOfBox, highDetailArea };
}
