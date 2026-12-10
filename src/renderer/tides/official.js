// Official tide predictions from Maritime Safety Queensland, as on the phone (tides/MsqTides.kt,
// tides/OfficialTides.kt): near one of its gauges they are used instead of the tide model. Each
// gauge's yearly file of highs and lows comes straight from data.qld.gov.au (CC BY 4.0) and is kept,
// so the tides work offline to the end of the year. Where half a cosine between highs and lows is a
// poor fit (the Gulf, Torres Strait, much of the reef coast), the year's 10-minute predictions are
// kept too and the tide is drawn from them.

import { TideCurve, HOUR_MS } from './model.js';

const DAY_MS = 24 * HOUR_MS;
const QLD_MS = 10 * HOUR_MS; // the files are in Queensland time all year
const MAX_DATUM_M = 10;
const MAX_HEIGHT_M = 17;
const DEFAULT_REACH_KM = 15;
/** Highs and lows further apart than this mean missing data. */
const MAX_GAP_MS = 30 * HOUR_MS;
const CURVE_STEP_MS = 30 * 60_000;
/** A leap year of readings every 10 minutes is 52,704; anything far beyond isn't a year. */
const MAX_READINGS = 60_000;
/** MSQ puts out next year's predictions around September. */
const NEXT_YEAR_MONTH = 9;
const NEXT_YEAR_WAIT_MS = 3 * DAY_MS;
/** This year's 10-minute predictions, when not found, are looked for again after this. */
const CURRENT_WAIT_MS = 6 * HOUR_MS;
/** How far a file's position may be from the gauge's: positions are to the minute (under 2 km). */
const SAME_PLACE_M = 5000;
/** Built curves kept beyond the gauges in use: a route's tide window can read several. */
const MAX_CURVES = 4;
const HOST = 'www.data.qld.gov.au';
const CKAN = `https://${HOST}/api/3/action`;

export const QLD_TIDE_CREDIT = 'Tides: Maritime Safety Queensland, © State of Queensland (CC BY 4.0)';

const inQld = (millis) => new Date(millis + QLD_MS);
export const yearAt = (millis) => inQld(millis).getUTCFullYear();
const monthAt = (millis) => inQld(millis).getUTCMonth() + 1;
/** Midnight in Queensland on a date. */
const qldMidnight = (year, month, day) => Date.UTC(year, month - 1, day) - QLD_MS;

function distanceM(aLat, aLng, bLat, bLng) {
  const p1 = (aLat * Math.PI) / 180;
  const p2 = (bLat * Math.PI) / 180;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((((bLng - aLng) * Math.PI) / 180) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// ------------------------------------------------------------------ gauges

/**
 * The gauges that come with the app (data/msq_stations.json). A spot uses the nearest one within
 * that gauge's reach (15 km; 8 km up rivers), unless it is in water with tides of its own.
 */
export class StationIndex {
  constructor(stations, separate) {
    this.stations = stations;
    this.separate = separate;
  }

  static parse(root) {
    const links = (o) => Object.fromEntries(Object.entries(o || {}).filter(([y]) => /^\d{4}$/.test(y)));
    return new StationIndex(root.stations.map((o) => ({
      id: o.id,
      name: o.name,
      lat: o.lat,
      lng: o.lng,
      reachM: (o.reachKm ?? DEFAULT_REACH_KM) * 1000,
      dataset: o.dataset,
      years: links(o.years),
      mslAboveLatM: Number.isFinite(o.mslAboveLatM) && o.mslAboveLatM >= 0 && o.mslAboveLatM <= MAX_DATUM_M ? o.mslAboveLatM : null,
      useInterval: o.useInterval === true && Boolean(o.intervalDataset),
      intervalDataset: o.intervalDataset || null,
      intervalYears: links(o.intervalYears)
    })), root.separate || []);
  }

  /** The water with tides of its own that a spot is in, or null. */
  separateAt(lat, lng) {
    return this.separate.find((a) => lat >= a.south && lat <= a.north && lng >= a.west && lng <= a.east) || null;
  }

  /** The gauge whose predictions hold at a spot, or null for the tide model there. */
  nearest(lat, lng) {
    if (this.separateAt(lat, lng)) return null;
    let best = null;
    let bestM = Infinity;
    for (const s of this.stations) {
      // Beyond any gauge's reach: saves the distance sum for most.
      if (Math.abs(s.lat - lat) > 0.25 || Math.abs(s.lng - lng) > 0.3) continue;
      const m = distanceM(lat, lng, s.lat, s.lng);
      if (m <= s.reachM && m < bestM) {
        best = s;
        bestM = m;
      }
    }
    return best;
  }

  byId(id) {
    return this.stations.find((s) => s.id === id) || null;
  }
}

// ------------------------------------------------------------------ MSQ's files

/** "1000E" is 600 (minutes ahead of UTC), "0930E" 570; null when it isn't a zone. */
export function zoneMinutes(code) {
  const m = /^(\d{2})(\d{2})([EW])$/.exec(String(code || '').trim());
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes > 14 * 60 ? null : (m[3] === 'E' ? minutes : -minutes);
}

/** "-21 17" (degrees and minutes) is -21.2833; NaN when missing. */
function degrees(text) {
  const parts = String(text || '').trim().split(/\s+/);
  const d = Number.parseInt(parts[0], 10);
  const m = parts[1] === undefined ? 0 : Number(parts[1]);
  return d + (parts[0].startsWith('-') ? -1 : 1) * (m / 60);
}

/** A date and time as the file's zone has it, in UTC milliseconds; null when there is no such time. */
function timeOf(day, month, year, hour, minute, zone) {
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) return null;
  const t = Date.UTC(year, month - 1, day, hour, minute);
  return new Date(t).getUTCDate() === day ? t - zone * 60_000 : null;
}

/**
 * Reads the header ("Tidal Station Number =,060010A", position, zone, datum, how many readings) and
 * the "Date , Time , Ind , Reading" rows [wanted] says to keep. A file to any datum but the lowest
 * astronomical tide is refused.
 */
function readRows(text, wanted) {
  const fields = new Map();
  const rows = [];
  let datum = '';
  let zone = null;
  let readings = false;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!readings) {
      const at = line.indexOf('=,');
      if (at >= 0) fields.set(line.slice(0, at).trim(), line.slice(at + 2).trim().replace(/,+$/, '').trim());
      else if (line.startsWith('Date') && line.includes('Reading')) {
        zone = zoneMinutes(fields.get('Time Zone'));
        if (zone === null) throw new Error('Tide file has no time zone');
        readings = true;
      } else if (line.startsWith('Readings in this file are referred to')) datum = line.slice(line.indexOf(',') + 1).trim();
      continue;
    }
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const ind = parts[2].trim();
    if (!wanted(ind)) continue;
    const reading = parts[3].trim();
    const height = Number(reading);
    if (!reading || !Number.isFinite(height) || height < -2 || height > MAX_HEIGHT_M) continue;
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(parts[0].trim());
    const c = /^(\d{2}):(\d{2})$/.exec(parts[1].trim());
    const millis = d && c ? timeOf(+d[1], +d[2], +d[3], +c[1], +c[2], zone) : null;
    if (millis !== null) rows.push({ millis, ind, height });
  }
  if (!fields.get('Tidal Station Number')) throw new Error('Not a tide prediction file');
  if (!/LOWEST ASTRONOMICAL TIDE/i.test(datum)) throw new Error("Tide file isn't to chart datum (LAT)");
  const field = (start) => [...fields].find(([k]) => k.startsWith(start))?.[1];
  return { fields, field, rows, zone, stationId: fields.get('Tidal Station Number'), lat: degrees(field('Latitude')), lng: degrees(field('Longitude')) };
}

/** A file cut short (a broken download) has fewer readings than its header says, or ends early. */
function checkComplete(raw, count, lastMillis) {
  const expected = Number.parseInt(raw.fields.get('Number of valid readings'), 10);
  if (count < expected) throw new Error(`Tide file is incomplete (${count} of ${expected} readings)`);
  const m = /^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2})$/.exec((raw.fields.get('Date and time of last reading') || '').trim());
  const last = m && timeOf(+m[1], +m[2], +m[3], +m[4], +m[5], raw.zone);
  if (last && last !== lastMillis) throw new Error('Tide file is incomplete (ends early)');
}

/** A year of highs and lows: heights in metres above the lowest astronomical tide. */
export function parseHighsLows(text) {
  const raw = readRows(text, (ind) => ind === '1' || ind === '-1');
  const kind = raw.fields.get('Data Class');
  if (kind !== undefined && !/^HILO$/i.test(kind)) throw new Error('Not a high and low tide file');
  const extremes = raw.rows.map((r) => ({ timeMillis: r.millis, heightM: r.height, isHigh: r.ind === '1' })).sort((a, b) => a.timeMillis - b.timeMillis);
  if (extremes.length < 2) throw new Error('No tides in the file');
  checkComplete(raw, extremes.length, extremes[extremes.length - 1].timeMillis);
  return { stationId: raw.stationId, stationName: raw.fields.get('Tidal Station Name') || '', lat: raw.lat, lng: raw.lng, extremes };
}

/** A year of 10-minute predictions: every reading must be there, evenly spaced. */
export function parseInterval(text) {
  const raw = readRows(text, (ind) => ind !== '');
  if (!/^INTERVAL$/i.test(raw.fields.get('Data Class') || '')) throw new Error('Not a 10-minute tide file');
  const minutes = Number.parseInt(raw.field('The readings have a fixed interval'), 10);
  if (!(minutes >= 1 && minutes <= 60)) throw new Error("10-minute tide file doesn't say how far apart its readings are");
  const { rows } = raw;
  if (rows.length < 2 || rows.length > MAX_READINGS) throw new Error('No tides in the file');
  const step = minutes * 60_000;
  for (let i = 1; i < rows.length; i++) if (rows[i].millis - rows[i - 1].millis !== step) throw new Error('10-minute tide file has a gap');
  checkComplete(raw, rows.length, rows[rows.length - 1].millis);
  return intervalYear(raw.stationId, raw.lat, raw.lng, rows[0].millis, step, Float64Array.from(rows, (r) => r.height));
}

function intervalYear(stationId, lat, lng, startMillis, stepMillis, heightsM) {
  return { stationId, lat, lng, startMillis, stepMillis, heightsM, endMillis: startMillis + (heightsM.length - 1) * stepMillis };
}

/** A year of 10-minute predictions kept small: whole millimetres, each from the one before. */
export function packInterval(y) {
  let last = 0;
  const mm = Array.from(y.heightsM, (h) => {
    const v = Math.round(h * 1000);
    const d = v - last;
    last = v;
    return d;
  });
  return JSON.stringify({ version: 1, id: y.stationId, lat: y.lat, lng: y.lng, start: y.startMillis, step: y.stepMillis, mm });
}

export function unpackInterval(text) {
  const o = JSON.parse(text);
  if (o.version !== 1 || !(o.step > 0) || !(o.mm?.length >= 2 && o.mm.length <= MAX_READINGS)) throw new Error('Saved 10-minute tide file is damaged');
  let v = 0;
  return intervalYear(o.id, o.lat, o.lng, o.start, o.step, Float64Array.from(o.mm, (d) => (v += d) / 1000));
}

// ------------------------------------------------------------------ curves

/** Half a cosine from [from] (u = 0) to [to] (u = 1), the way tide tables are read between their times. */
export const between = (from, to, u) => (from + to) / 2 + ((from - to) / 2) * Math.cos(Math.PI * u);

/** The mean level of the half-cosine curve through highs and lows. */
export function curveMean(extremes) {
  let weighted = 0;
  let span = 0;
  for (let i = 1; i < extremes.length; i++) {
    const dt = extremes[i].timeMillis - extremes[i - 1].timeMillis;
    if (dt <= 0) continue;
    weighted += ((extremes[i].heightM + extremes[i - 1].heightM) / 2) * dt;
    span += dt;
  }
  return span > 0 ? weighted / span : extremes.reduce((a, e) => a + e.heightM, 0) / extremes.length;
}

/**
 * The curve through official highs and lows around a time: only the unbroken run that holds it. A
 * run breaks where two are too far apart, or two highs or two lows come together (one is missing).
 * Heights are from [meanAboveLatM] (mean sea level above LAT), like the model's, or from the run's
 * own mean; null when that time isn't covered.
 */
export function curveThrough(extremes, aroundMillis, meanAboveLatM = null) {
  const sorted = [];
  for (const e of [...extremes].sort((a, b) => a.timeMillis - b.timeMillis)) {
    if (!sorted.length || e.timeMillis > sorted[sorted.length - 1].timeMillis) sorted.push(e);
  }
  let start = 0;
  let run = null;
  for (let i = 1; i <= sorted.length; i++) {
    const broken = i === sorted.length || sorted[i].timeMillis - sorted[i - 1].timeMillis > MAX_GAP_MS || sorted[i].isHigh === sorted[i - 1].isHigh;
    if (!broken) continue;
    if (i - start >= 2 && aroundMillis >= sorted[start].timeMillis && aroundMillis <= sorted[i - 1].timeMillis) run = sorted.slice(start, i);
    start = i;
  }
  if (!run) return null;
  const mean = meanAboveLatM ?? curveMean(run);
  const times = [];
  const heights = [];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1];
    const b = run[i];
    const dt = b.timeMillis - a.timeMillis;
    const steps = Math.max(2, Math.round(dt / CURVE_STEP_MS));
    for (let k = 0; k < steps; k++) {
      times.push(a.timeMillis + Math.round((dt * k) / steps));
      heights.push(between(a.heightM, b.heightM, k / steps) - mean);
    }
  }
  const last = run[run.length - 1];
  times.push(last.timeMillis);
  heights.push(last.heightM - mean);
  return { curve: new TideCurve(times, heights, run.map((e) => ({ ...e, heightM: e.heightM - mean }))), meanAboveLatM: mean, fromInterval: false };
}

/**
 * The curve through years of 10-minute predictions around a time: only the unbroken run of years
 * that holds it. The highs and lows listed are the published ones when given, else found on the curve.
 */
export function curveThroughInterval(years, extremes, aroundMillis, meanAboveLatM) {
  const runs = [];
  for (const y of [...years].sort((a, b) => a.startMillis - b.startMillis)) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (last && y.stepMillis === last.stepMillis && y.startMillis === last.endMillis + last.stepMillis) run.push(y);
    else runs.push([y]);
  }
  const run = runs.find((r) => aroundMillis >= r[0].startMillis && aroundMillis <= r[r.length - 1].endMillis);
  if (!run) return null;
  const count = run.reduce((n, y) => n + y.heightsM.length, 0);
  const times = new Float64Array(count);
  const heights = new Float64Array(count);
  let i = 0;
  for (const y of run) {
    for (let k = 0; k < y.heightsM.length; k++, i++) {
      times[i] = y.startMillis + k * y.stepMillis;
      heights[i] = y.heightsM[k] - meanAboveLatM;
    }
  }
  const known = extremes && extremes.filter((e) => e.timeMillis >= times[0] && e.timeMillis <= times[count - 1]).map((e) => ({ ...e, heightM: e.heightM - meanAboveLatM }));
  return { curve: new TideCurve(times, heights, known), meanAboveLatM, fromInterval: true };
}

// ------------------------------------------------------------------ what is saved

/** True when highs and lows run from end to end of [year] with none missing. */
function coversYear(extremes, year) {
  if (extremes.length < 2) return false;
  if (extremes[0].timeMillis > qldMidnight(year, 1, 2) || extremes[extremes.length - 1].timeMillis < qldMidnight(year, 12, 30)) return false;
  return extremes.every((e, i) => yearAt(e.timeMillis) === year && (i === 0 || e.timeMillis - extremes[i - 1].timeMillis <= MAX_GAP_MS));
}

/** True when 10-minute readings run from the first day of [year] to its last, all inside it. */
function intervalCoversYear(y, year) {
  const start = qldMidnight(year, 1, 1);
  const next = qldMidnight(year + 1, 1, 1);
  return y.startMillis >= start && y.startMillis <= start + DAY_MS && y.endMillis >= next - DAY_MS && y.endMillis < next;
}

/** True for an https address on data.qld.gov.au, the only place tide files come from. */
export function isDataQld(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === HOST && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** data.qld.gov.au has no predictions for that year yet. */
export class NotPublished extends Error {}

/** The two kinds of yearly file: highs and lows (kept as published), and 10-minute predictions (kept small). */
const HILO = {
  suffix: '.hilo', checked: '', pattern: (year) => new RegExp(`_${year}_hilo(?:_[a-z]+)?\\.csv$`, 'i'),
  links: (s) => s.years, dataset: (s) => s.dataset,
  parse: parseHighsLows, pack: (_y, text) => text, unpack: parseHighsLows, whole: (y, year) => coversYear(y.extremes, year)
};
const INTERVAL = {
  suffix: '.ten', checked: '_10min', pattern: (year) => new RegExp(`_${year}_10mins?(?:_[a-z]+)?(?:\\.csv)+$`, 'i'),
  links: (s) => s.intervalYears, dataset: (s) => s.intervalDataset,
  parse: parseInterval, pack: (y) => packInterval(y), unpack: unpackInterval, whole: intervalCoversYear
};
const CHECKED = 'checked.json';
const fileName = (station, kind, year) => `${station.id.replace(/[^A-Za-z0-9]/g, '')}_${year}${kind.suffix}`;

/**
 * The official tides saved on this PC. [files] keeps them ({ list, load, save, remove }); [fetchText]
 * downloads a link's text, or null where there is nothing (a 404), and throws when the connection fails.
 */
export class OfficialTides {
  constructor({ index, files, fetchText }) {
    this.index = index;
    this.files = files;
    this.fetchText = fetchText;
    this.saved = new Map(); // gauge id -> { hilo: Map(year -> file), ten: Map(year -> file), bytes }
    this.chosen = new Map(); // a tide place's key -> { station, lat, lng }
    this.curves = new Map(); // gauge id -> { from, built }
    this.checked = null; // "gauge_year" -> when it was last looked for
    this.queue = Promise.resolve();
  }

  stationAt(lat, lng) {
    return this.index.nearest(lat, lng);
  }

  /** From now on [key] uses the predictions of the gauge near a spot, reading what is saved; with none near, the model. */
  async choose(key, lat, lng) {
    const station = this.index.nearest(lat, lng);
    if (!station) {
      this.chosen.delete(key);
      return null;
    }
    await this.load(station);
    this.chosen.set(key, { station, lat, lng });
    return station;
  }

  forget(key) {
    this.chosen.delete(key);
  }

  /** [key]'s official tides when what is saved covers [now]; null means the model. */
  forecast(key, now = Date.now()) {
    const c = this.chosen.get(key);
    return c ? this.forecastFor(c.station, c.lat, c.lng, now) : null;
  }

  /** Official tides at a spot from what is saved, without choosing them for a place. */
  async forecastAt(lat, lng, now = Date.now()) {
    const station = this.index.nearest(lat, lng);
    if (!station) return null;
    await this.load(station);
    return this.forecastFor(station, lat, lng, now);
  }

  forecastFor(station, lat, lng, now) {
    const built = this.curve(station, now);
    if (!built?.curve.covers(now)) return null;
    const saved = this.saved.get(station.id);
    return {
      requestLat: lat, requestLng: lng, modelLat: station.lat, modelLng: station.lng,
      modelDistanceM: distanceM(lat, lng, station.lat, station.lng),
      fetchedMillis: saved.modified || now,
      curve: built.curve,
      savedUntilMillis: built.curve.endMillis,
      storedBytes: [...saved.bytes.values()].reduce((a, b) => a + b, 0),
      // The curve's heights are from the mean level, which is this far above LAT.
      lowestTideM: -built.meanAboveLatM,
      station,
      tenMinute: built.fromInterval
    };
  }

  kinds(station) {
    return station.useInterval ? [HILO, INTERVAL] : [HILO];
  }

  has(station, kind, year) {
    return this.saved.get(station.id)?.[kind.suffix]?.has(year) === true;
  }

  /** Reads a gauge's saved files the first time it is wanted. A damaged one is dropped, to be downloaded again. */
  async load(station) {
    if (this.saved.has(station.id)) return;
    const entry = { [HILO.suffix]: new Map(), [INTERVAL.suffix]: new Map(), bytes: new Map(), modified: 0 };
    const prefix = fileName(station, { suffix: '' }, '');
    for (const f of await this.files.list()) {
      const kind = [HILO, INTERVAL].find((k) => f.name.startsWith(prefix) && f.name.endsWith(k.suffix));
      const year = kind && Number(f.name.slice(prefix.length, -kind.suffix.length));
      if (!year) continue;
      try {
        const file = kind.unpack(await this.files.load(f.name));
        this.check(station, kind, year, file);
        entry[kind.suffix].set(year, file);
        entry.bytes.set(f.name, f.size);
        entry.modified = Math.max(entry.modified, f.modified || 0);
      } catch {
        await this.files.remove(f.name);
      }
    }
    if (!this.saved.has(station.id)) this.saved.set(station.id, entry);
  }

  /** A year's file must be for this place (a gauge can be replaced, but not moved far) and cover the whole year. */
  check(station, kind, year, file) {
    if (!(distanceM(file.lat, file.lng, station.lat, station.lng) <= SAME_PLACE_M)) throw new Error(`The tide file for ${station.name} is for another place.`);
    if (!kind.whole(file, year)) throw new Error(`The tide file for ${station.name} doesn't cover all of ${year}.`);
  }

  async readChecked() {
    if (this.checked) return;
    let saved = {};
    try {
      saved = JSON.parse(await this.files.load(CHECKED)) || {};
    } catch {
      // Looked for again.
    }
    this.checked ??= new Map(Object.entries(saved));
  }

  async noteChecked(key, now) {
    this.checked.set(key, now);
    await this.files.save(CHECKED, JSON.stringify(Object.fromEntries(this.checked)));
  }

  /** What a gauge is missing that may be had now: [{ kind, year, wait }]. This year's highs and lows always count. */
  missing(station, now) {
    const year = yearAt(now);
    const list = this.kinds(station).map((kind) => ({ kind, year, wait: kind === HILO ? 0 : CURRENT_WAIT_MS }));
    if (monthAt(now) >= NEXT_YEAR_MONTH) list.push(...this.kinds(station).map((kind) => ({ kind, year: year + 1, wait: NEXT_YEAR_WAIT_MS })));
    return list.filter((m) => !this.has(station, m.kind, m.year));
  }

  /** True when there is something to download for a gauge that hasn't been looked for lately (any time with [ignoreWait]). */
  async needsDownload(station, now = Date.now(), ignoreWait = false) {
    await this.load(station);
    await this.readChecked();
    return this.missing(station, now).some(({ kind, year, wait }) => ignoreWait || now - (this.checked.get(`${station.id}_${year}${kind.checked}`) || 0) >= wait);
  }

  /**
   * Downloads what a gauge is missing: this year's highs and lows (failing if they can't be had),
   * then this year's 10-minute predictions where they're used, and next year's once they are out.
   * Whatever comes is kept; a failed connection is reported after the rest is tried.
   */
  download(station, now = Date.now()) {
    const run = this.queue.then(() => this.downloadNow(station, now));
    this.queue = run.catch(() => {});
    return run;
  }

  async downloadNow(station, now) {
    await this.load(station);
    await this.readChecked();
    const year = yearAt(now);
    let failed = null;
    for (const { kind, year: y } of this.missing(station, now)) {
      try {
        await this.save(station, kind, y, now);
      } catch (error) {
        if (kind === HILO && y === year) throw error;
        // Not out yet: looked for again later.
        if (!(error instanceof NotPublished)) failed ??= error;
      }
    }
    await this.prune(year);
    this.curves.delete(station.id);
    if (failed) throw failed;
  }

  async save(station, kind, year, now) {
    const note = () => this.noteChecked(`${station.id}_${year}${kind.checked}`, now);
    const listed = isDataQld(kind.links(station)[year]) ? kind.links(station)[year] : null;
    // A failed connection throws from here before anything is noted, so it is tried again soon.
    let text = listed && await this.fetchText(listed);
    if (!text) {
      const found = await this.lookUp(kind.dataset(station), kind.pattern(year));
      if (found && found !== listed) text = await this.fetchText(found);
    }
    await note();
    if (!text) throw new NotPublished(`The official tides for ${station.name} in ${year} aren't out yet.`);
    const file = kind.parse(text);
    this.check(station, kind, year, file);
    const name = fileName(station, kind, year);
    const size = await this.files.save(name, kind.pack(file, text));
    // Only once the file is in place, so what is in memory is what a restart finds.
    const entry = this.saved.get(station.id);
    entry[kind.suffix].set(year, file);
    entry.bytes.set(name, size);
    entry.modified = now;
  }

  /** A year's link from the dataset's record on data.qld.gov.au, if it lists one. */
  async lookUp(dataset, pattern) {
    if (!/^[a-z0-9_-]+$/.test(dataset || '')) return null;
    const body = await this.fetchText(`${CKAN}/package_show?id=${dataset}`);
    try {
      return JSON.parse(body).result.resources.map((r) => r.url).find((u) => pattern.test(u) && isDataQld(u)) || null;
    } catch {
      return null;
    }
  }

  /**
   * The curve around [now]: from the 10-minute predictions where they're used and saved for this
   * year, else half cosines through the highs and lows; this year with the saved years either side.
   */
  curve(station, now) {
    const saved = this.saved.get(station.id);
    if (!saved) return null;
    const year = yearAt(now);
    const hilo = saved[HILO.suffix];
    const ten = saved[INTERVAL.suffix];
    const fine = station.useInterval && ten.has(year);
    const from = fine ? ten : hilo;
    if (!from.has(year)) return null;
    const run = [year - 1, year, year + 1].filter((y) => from.has(y));
    const listed = run.every((y) => hilo.has(y));
    const key = `${fine ? 'i' : 'h'}${run}${listed}`;
    const cached = this.curves.get(station.id);
    if (cached?.key === key && cached.built.curve.covers(now)) return cached.built;
    // Heights from mean sea level: the gauge's own, or this calendar year's mean, so it doesn't move as years come and go.
    const extremes = listed ? run.flatMap((y) => hilo.get(y).extremes) : null;
    const own = station.mslAboveLatM;
    const built = fine
      ? curveThroughInterval(run.map((y) => ten.get(y)), extremes, now, own ?? ten.get(year).heightsM.reduce((a, b) => a + b, 0) / ten.get(year).heightsM.length)
      : curveThrough(extremes, now, own ?? curveMean(hilo.get(year).extremes));
    if (!built) return null;
    this.curves.set(station.id, { key, built });
    const inUse = new Set([station.id, ...[...this.chosen.values()].map((c) => c.station.id)]);
    for (const id of [...this.curves.keys()]) if (this.curves.size > MAX_CURVES && !inUse.has(id)) this.curves.delete(id);
    return built;
  }

  /** Deletes saved years before last year, of any gauge. */
  async prune(year) {
    for (const f of await this.files.list()) {
      const m = /_(\d{4})\.(?:hilo|ten)$/.exec(f.name);
      if (m && Number(m[1]) < year - 1) await this.files.remove(f.name);
    }
    for (const entry of this.saved.values()) {
      for (const kind of [HILO, INTERVAL]) for (const y of [...entry[kind.suffix].keys()]) if (y < year - 1) entry[kind.suffix].delete(y);
      for (const name of [...entry.bytes.keys()]) if (Number(/_(\d{4})\./.exec(name)[1]) < year - 1) entry.bytes.delete(name);
    }
  }

  /** The end of the official tides saved for a spot, from the file names alone; null with none for this year on. */
  async savedUntilAt(lat, lng, now = Date.now()) {
    const station = this.index.nearest(lat, lng);
    if (!station) return null;
    const prefix = fileName(station, { suffix: '' }, '');
    const years = (await this.files.list()).filter((f) => f.name.startsWith(prefix) && f.name.endsWith(HILO.suffix)).map((f) => Number(f.name.slice(prefix.length, -HILO.suffix.length)));
    const last = Math.max(...years, 0);
    return last >= yearAt(now) ? qldMidnight(last + 1, 1, 1) - 60_000 : null;
  }
}
