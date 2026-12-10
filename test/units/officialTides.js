// The phone's MsqTidesTest, MsqIntervalTest and OfficialTidesTest, with the same made-up files.
import test from 'node:test';
import assert from 'node:assert/strict';
import STATIONS from '../../src/renderer/data/msq_stations.json';
import { StationIndex, OfficialTides, NotPublished, parseHighsLows, parseInterval, packInterval, unpackInterval, curveThrough, curveThroughInterval, curveMean, between, zoneMinutes, isDataQld, yearAt } from '../../src/renderer/tides/official.js';
import { shownHeight, showsChartDatum, heightAboveDatum, holdsAt, TideMode, TideDatum } from '../../src/renderer/tides/store.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const aest = (y, mo, d, h = 12, mi = 0) => Date.UTC(y, mo - 1, d, h - 10, mi);
const near = (a, b, within) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`);
const pad = (n) => String(n).padStart(2, '0');
/** Rows are { t, ind, height }, [t] being Queensland clock time held as if it were UTC. */
const local = (t) => {
  const d = new Date(t);
  return { date: `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
};
const headerTime = (t) => `${local(t).date.replaceAll('/', ' ')} ${local(t).time}`;

/** Highs and lows every 6 h 12 min: lows near 1 m, highs near 5 m, carrying on from year to year. */
function yearRows(year) {
  const rows = [];
  let high = false;
  for (let t = Date.UTC(2025, 0, 1, 2, 41), i = 0; new Date(t).getUTCFullYear() <= year; t += 372 * 60_000, i++, high = !high) {
    if (new Date(t).getUTCFullYear() !== year) continue;
    const wobble = 0.3 * Math.sin(i / 30);
    rows.push({ t, ind: high ? 1 : -1, height: high ? 5 + wobble : 1 - wobble / 2 });
  }
  return rows;
}

function csv(rows, { id = '060010A', lat = '-21 17', lng = ' 149 18', zone = '1000E', datum = 'LOWEST ASTRONOMICAL TIDE DATUM', dataClass = 'HILO', valid = rows.length, last = rows.length ? headerTime(rows[rows.length - 1].t) : null, minutes = null } = {}) {
  return [
    'Tidal readings provided on 30 Oct 2025 14:54 by:-', 'IDENTIFICATION',
    `Tidal Station Number                       =,${id}`, 'Tidal Station Name                         =,HALF TIDE TUG HARBOUR',
    `Latitude  Degrees Minutes                  =,${lat}`, `Longitude Degrees Minutes                  =,${lng}`,
    `Time Zone                                  =,${zone}`, 'Station Datum                              =,LOWEST ASTRONOMICAL TIDE',
    `Data Class                                 =,${dataClass}`,
    ...(minutes ? [`The readings have a fixed interval minutes    =,${minutes}`] : []),
    `Readings in this file are referred to       ,${datum}`,
    '      which is the following height (metres) above/below the Station Datum    =,0.000 ,',
    `Number of valid readings                   =,${valid}`, 'Date and time of first reading             =,01 01 2026 02:41',
    ...(last ? [`Date and time of last reading              =,${last}`] : []),
    'Date of Minimum Height                     =,12 08 2026 16:42', 'Date       , Time  ,Ind , Reading',
    ...rows.map((r) => `${local(r.t).date} , ${local(r.t).time} , ${String(r.ind).padStart(2)} , ${r.height.toFixed(3).padStart(7)}`), ''
  ].join('\r\n');
}

/** A tide with a strong once-a-day part, where half cosines fit badly. */
const mixed = (t) => {
  const hours = (t - Date.UTC(2025, 0, 1)) / HOUR;
  return Math.round((2 + 1.1 * Math.cos((2 * Math.PI * hours) / 12.42) + 0.7 * Math.cos((2 * Math.PI * hours) / 23.93 + 1)) * 1000) / 1000;
};
function tenRows(year) {
  const rows = [];
  for (let t = Date.UTC(year, 0, 1); new Date(t).getUTCFullYear() === year; t += 600_000) rows.push({ t, ind: 9, height: mixed(t) });
  return rows;
}
const turning = (rows) => rows.slice(1, -1).flatMap((r, i) => {
  const [a, c] = [rows[i].height, rows[i + 2].height];
  return r.height > a && r.height >= c ? [{ ...r, ind: 1 }] : r.height < a && r.height <= c ? [{ ...r, ind: -1 }] : [];
});
const STRAIT = { id: '777001', lat: '-20 24', lng: ' 148 54' };
const tenCsv = (rows, o = {}) => csv(rows, { ...STRAIT, dataClass: 'INTERVAL', minutes: 10, ...o });

const D = 'https://www.data.qld.gov.au/dataset';
const index = StationIndex.parse({
  separate: [{ name: 'Behind the island', south: -21, west: 149.5, north: -20.9, east: 149.6 }],
  stations: [
    { id: '060010A', name: 'Half Tide Tug Harbour', lat: -21.2833, lng: 149.3, reachKm: 15, dataset: 'half-tide', years: { 2026: `${D}/a/q060010a_half-tide_2026_hilo.csv`, 2027: `${D}/a/q060010a_half-tide_2027_hilo.csv` } },
    { id: '100826', name: 'Mackay', lat: -21.1, lng: 149.2167, reachKm: 15, dataset: 'mackay', years: {}, mslAboveLatM: 2.9 },
    { id: '999001', name: 'Up the River', lat: -20.95, lng: 149.35, reachKm: 8, dataset: 'up-the-river', years: {} },
    { id: '777001', name: 'Strait Island', lat: -20.4, lng: 148.9, reachKm: 15, dataset: 'strait', years: { 2026: `${D}/s/q777001_strait_2026_hilo.csv`, 2027: `${D}/s/q777001_strait_2027_hilo.csv` },
      mslAboveLatM: 2, useInterval: true, intervalDataset: 'strait-interval', intervalYears: { 2026: `${D}/i/p777001_strait_2026_10min.csv`, 2027: `${D}/i/p777001_strait_2027_10min.csv` } }
  ]
});
const half = index.byId('060010A');
const strait = index.byId('777001');
const ckan = (dataset) => `https://www.data.qld.gov.au/api/3/action/package_show?id=${dataset}`;
const listing = (...urls) => JSON.stringify({ result: { resources: urls.map((url) => ({ url })) } });

/** A made-up data.qld.gov.au and disk. */
function setUp() {
  const env = { served: {}, asked: [], offline: false, disk: new Map() };
  const files = {
    list: async () => [...env.disk].map(([name, text]) => ({ name, size: text.length, modified: 1 })),
    load: async (name) => env.disk.get(name) ?? null,
    save: async (name, text) => { env.disk.set(name, text); return text.length; },
    remove: async (name) => { env.disk.delete(name); }
  };
  const fetchText = async (url) => {
    env.asked.push(url);
    if (env.offline) throw new Error('No internet connection');
    return env.served[url] ?? null;
  };
  env.tides = () => new OfficialTides({ index, files, fetchText });
  env.years = (station, suffix = '.hilo') => [...env.disk.keys()].filter((n) => n.startsWith(`${station.id}_`) && n.endsWith(suffix)).map((n) => Number(n.split('_')[1].slice(0, 4))).sort();
  return env;
}
const november = aest(2026, 11, 22);

// ------------------------------------------------------------------ gauges

test('the nearest gauge within reach, and none in waters of their own', () => {
  assert.equal(index.nearest(-21.27, 149.31).id, '060010A');
  assert.equal(index.nearest(-21.14, 149.24).id, '100826');
  assert.equal(index.nearest(-21.28, 149.54), null);
  // 10 km from the river gauge: inside the usual 15 km but outside its 8 km.
  assert.equal(index.nearest(-20.86, 149.35), null);
  assert.equal(index.nearest(-20.92, 149.35).id, '999001');
  const close = { id: 'X', name: 'Close by', lat: -20.95, lng: 149.52, reachM: 15_000, years: {} };
  const more = new StationIndex([...index.stations, close], index.separate);
  assert.equal(more.nearest(-20.95, 149.49).id, 'X');
  assert.equal(more.nearest(-20.95, 149.53), null);
});

test("the list that comes with the app has Queensland's gauges", () => {
  const all = StationIndex.parse(STATIONS);
  assert.equal(all.stations.length, 77);
  assert.equal(new Set(all.stations.map((s) => s.id)).size, 77);
  for (const s of all.stations) {
    assert.ok(Object.keys(s.years).length && Object.values({ ...s.years, ...s.intervalYears }).every(isDataQld), s.name);
    assert.ok(s.mslAboveLatM >= 0.3 && s.mslAboveLatM <= 6, s.name);
  }
  assert.equal(all.nearest(-20.268, 148.718).name, 'Shute Harbour');
  assert.equal(all.nearest(-27.94, 153.41).name, 'Gold Coast Seaway');
  assert.equal(all.nearest(-27.468, 153.05).name, 'Port Office Brisbane River');
  assert.equal(all.separateAt(-26.82, 153.12).name, 'Pumicestone Passage');
  assert.equal(all.nearest(-26.82, 153.12), null);
  assert.equal(all.nearest(-33.86, 151.21), null);
});

// ------------------------------------------------------------------ files

test('reads highs and lows in Queensland time above LAT', () => {
  const rows = [{ t: Date.UTC(2026, 0, 1, 2, 41), ind: -1, height: 0.94 }, { t: Date.UTC(2026, 0, 1, 9, 4), ind: 1, height: 6.47 }, { t: Date.UTC(2026, 0, 1, 15, 41), ind: -1, height: 1.28 }];
  const p = parseHighsLows(`${csv(rows)}garbage , line\r\n31/12/2026 , 25:99 ,  1 ,   5.000\r\n02/01/2026 , 03:34 ,  9 ,   0.800\r\n`);
  assert.equal(p.stationId, '060010A');
  assert.equal(p.stationName, 'HALF TIDE TUG HARBOUR');
  near(p.lat, -21.2833, 1e-3);
  near(p.lng, 149.3, 1e-3);
  assert.equal(p.extremes.length, 3);
  // 02:41 in Queensland on 1 January is 16:41 UTC on 31 December.
  assert.equal(p.extremes[0].timeMillis, Date.parse('2025-12-31T16:41:00Z'));
  assert.deepEqual(p.extremes.map((e) => [e.heightM, e.isHigh]), [[0.94, false], [6.47, true], [1.28, false]]);
});

test('refuses files to another datum, without a zone, of another kind or cut short', () => {
  const rows = yearRows(2026);
  const ten = rows.slice(0, 10);
  assert.throws(() => parseHighsLows(csv(ten, { datum: 'MEAN SEA LEVEL' })));
  assert.throws(() => parseHighsLows(csv(ten, { zone: '' })));
  assert.throws(() => parseHighsLows(csv(ten, { dataClass: 'INTERVAL' })));
  assert.throws(() => parseHighsLows('<html>not a tide file</html>'));
  assert.equal(parseHighsLows(csv(rows)).extremes.length, rows.length);
  assert.throws(() => parseHighsLows(csv(rows.slice(0, 1000), { valid: rows.length })));
  assert.throws(() => parseHighsLows(csv(rows.slice(0, 1000), { last: '31 12 2026 23:44' })));
  assert.throws(() => parseHighsLows(csv(rows).slice(0, -12)));
  assert.deepEqual(['1000E', '0930E', '0500W', 'AEST'].map(zoneMinutes), [600, 570, -300, null]);
});

test('reads a year of 10-minute predictions and keeps it small, to the millimetre', () => {
  const rows = tenRows(2026);
  const y = parseInterval(tenCsv(rows));
  assert.equal(y.heightsM.length, 365 * 144);
  assert.equal(y.startMillis, aest(2026, 1, 1, 0));
  const back = unpackInterval(packInterval(y));
  assert.equal(back.endMillis, y.endMillis);
  for (let i = 0; i < rows.length; i += 997) near(back.heightsM[i], rows[i].height, 1e-9);
  assert.ok(packInterval(y).length < tenCsv(rows).length / 5);
  assert.throws(() => parseInterval(tenCsv(rows.filter((_, i) => i !== 500))), /gap/);
  assert.throws(() => parseInterval(tenCsv(rows.slice(0, 900), { valid: rows.length })));
  assert.throws(() => parseInterval(tenCsv(rows, { datum: 'MEAN SEA LEVEL' })));
  assert.throws(() => unpackInterval('{"version":1,"step":0,"mm":[1,2]}'));
});

// ------------------------------------------------------------------ curves

test('the curve passes through the official highs and lows', () => {
  const { extremes } = parseHighsLows(csv(yearRows(2026)));
  const built = curveThrough(extremes, aest(2026, 6, 1));
  const mean = built.meanAboveLatM;
  near(mean, 3, 0.1);
  for (const e of extremes.slice(0, 200)) near(built.curve.heightAt(e.timeMillis) + mean, e.heightM, 1e-9);
  const [a, b] = extremes.slice(10, 12);
  near(built.curve.heightAt((a.timeMillis + b.timeMillis) / 2) + mean, (a.heightM + b.heightM) / 2, 0.01);
  near(built.curve.heightAt(a.timeMillis + (b.timeMillis - a.timeMillis) / 4) + mean, between(a.heightM, b.heightM, 0.25), 0.005);
  // The highs and lows listed are exactly the published ones.
  const [from, to] = [aest(2026, 6, 1, 0), aest(2026, 6, 2, 0)];
  assert.deepEqual(built.curve.extremes(from, to).map((e) => e.timeMillis), extremes.filter((e) => e.timeMillis >= from && e.timeMillis <= to).map((e) => e.timeMillis));
  assert.equal(curveThrough(extremes, aest(2026, 6, 1), 2.9).meanAboveLatM, 2.9);
  near(mean, curveMean(extremes), 1e-9);
});

test('the curve stops at a gap, and where a low is missing', () => {
  const rows = yearRows(2026);
  const day = (r) => new Date(r.t);
  const gapped = parseHighsLows(csv(rows.filter((r) => !(day(r).getUTCMonth() === 2 && day(r).getUTCDate() >= 10 && day(r).getUTCDate() <= 14)))).extremes;
  assert.equal(curveThrough(gapped, aest(2026, 3, 12, 0)), null);
  const after = curveThrough(gapped, aest(2026, 6, 1));
  assert.equal(after.curve.heightAt(aest(2026, 3, 1, 0)), null);
  assert.notEqual(after.curve.heightAt(aest(2026, 3, 20, 0)), null);
  const missing = rows.findIndex((r) => day(r).getUTCMonth() === 2 && r.ind === -1);
  const two = parseHighsLows(csv(rows.filter((_, i) => i !== missing))).extremes;
  const at = two.findIndex((e, i) => e.isHigh && two[i + 1]?.isHigh);
  assert.equal(curveThrough(two, (two[at].timeMillis + two[at + 1].timeMillis) / 2), null);
});

test('the curve follows the 10-minute predictions and lists the published highs and lows', () => {
  const years = [2026, 2027].map((y) => parseInterval(tenCsv(tenRows(y))));
  const extremes = [2026, 2027].flatMap((y) => parseHighsLows(csv(turning(tenRows(y)), STRAIT)).extremes);
  const { curve, fromInterval } = curveThroughInterval(years, extremes, november, 2);
  assert.ok(fromInterval);
  for (let i = 0; i < 50; i++) near(curve.heightAt(november + i * 600_000) + 2, mixed(november + 10 * HOUR + i * 600_000), 1e-9);
  assert.equal(yearAt(curve.endMillis), 2027);
  const listed = curve.extremes(november, november + 2 * DAY).map((e) => e.timeMillis);
  assert.deepEqual(listed, extremes.filter((e) => e.timeMillis >= november && e.timeMillis <= november + 2 * DAY).map((e) => e.timeMillis));
  // Without them, found on the curve within minutes.
  const found = curveThroughInterval(years, null, november, 2).curve.extremes(november, november + 2 * DAY);
  found.forEach((e, i) => near(e.timeMillis, listed[i], 10 * 60_000));
  // Years that don't follow on make separate curves.
  assert.equal(yearAt(curveThroughInterval([years[0], parseInterval(tenCsv(tenRows(2028)))], null, november, 2).curve.endMillis), 2026);
});

// ------------------------------------------------------------------ which tides a spot gets

test('near a gauge with its predictions saved, the tides are official, offline too', async () => {
  const env = setUp();
  env.served[half.years[2026]] = csv(yearRows(2026));
  env.served[half.years[2027]] = csv(yearRows(2027));
  const t = env.tides();
  assert.equal(await t.choose('place', -21.27, 149.31), half);
  assert.equal(t.forecast('place', november), null);
  assert.ok(await t.needsDownload(half, november));
  await t.download(half, november);
  const f = t.forecast('place', november);
  assert.equal(f.station, half);
  assert.equal(f.requestLat, -21.27);
  assert.equal(yearAt(f.curve.endMillis), 2027);
  assert.ok(f.storedBytes > 50_000);
  assert.equal(await t.needsDownload(half, november), false);
  assert.equal(await t.savedUntilAt(-21.29, 149.29, november), aest(2028, 1, 1, 0) - 60_000);
  assert.equal(await t.savedUntilAt(-21.28, 149.54, november), null);
  env.offline = true;
  const later = env.tides();
  await later.choose('place', -21.27, 149.31);
  assert.ok(later.forecast('place', aest(2027, 3, 1)));
  assert.equal((await later.forecastAt(-21.29, 149.29, november)).station, half);
  // Moving the place away goes back to the model.
  await later.choose('place', -21.28, 149.54);
  assert.equal(later.forecast('place', november), null);
});

test('away from the gauges nothing is asked for', async () => {
  const env = setUp();
  const t = env.tides();
  assert.equal(await t.choose('place', -21.28, 149.54), null);
  assert.equal(await t.forecastAt(-21.28, 149.54, november), null);
  assert.equal(env.asked.length, 0);
});

test("next year's not out yet is looked for again in a few days, but a failed connection soon", async () => {
  const env = setUp();
  env.served[half.years[2026]] = csv(yearRows(2026));
  const t = env.tides();
  await t.download(half, aest(2026, 6, 1));
  // Before September, next year's isn't looked for at all.
  assert.equal(await t.needsDownload(half, aest(2026, 6, 1)), false);
  env.offline = true;
  await assert.rejects(t.download(half, november));
  assert.ok(await t.needsDownload(half, november + HOUR));
  env.offline = false;
  env.served[ckan(half.dataset)] = listing(half.years[2026]);
  await t.download(half, november);
  assert.deepEqual(env.years(half), [2026]);
  assert.equal(await t.needsDownload(half, november + HOUR), false);
  assert.ok(await t.needsDownload(half, november + HOUR, true));
  assert.ok(await t.needsDownload(half, november + 4 * DAY));
});

test('a year that is not all there or for another place is refused, and a saved one is replaced', async () => {
  const env = setUp();
  const firstHalf = csv(yearRows(2026).filter((r) => new Date(r.t).getUTCMonth() < 6));
  const march = aest(2026, 3, 1);
  env.served[half.years[2026]] = firstHalf;
  await assert.rejects(env.tides().download(half, march), /doesn't cover/);
  env.served[half.years[2026]] = csv(yearRows(2026), { lat: '-19 14' });
  await assert.rejects(env.tides().download(half, march), /another place/);
  assert.deepEqual(env.years(half), []);
  env.disk.set('060010A_2026.hilo', firstHalf);
  const later = env.tides();
  await later.load(half);
  assert.deepEqual(env.years(half), []);
  env.served[half.years[2026]] = csv(yearRows(2026));
  await later.download(half, march);
  assert.deepEqual(env.years(half), [2026]);
});

test("a year not in the app's list is found on data.qld.gov.au, and old years are dropped", async () => {
  const env = setUp();
  const url = `${D}/a/q060010a_half-tide_2028_hilo.csv`;
  env.served[half.years[2026]] = csv(yearRows(2026));
  env.served[half.years[2027]] = csv(yearRows(2027));
  const t = env.tides();
  await t.download(half, november);
  await assert.rejects(env.tides().download(half, aest(2028, 2, 1)), NotPublished);
  env.served[ckan(half.dataset)] = listing('http://tmr.qld.gov.au/elsewhere/q060010a_2028_hilo.csv', url);
  env.served[url] = csv(yearRows(2028));
  await t.download(half, aest(2028, 2, 1));
  assert.deepEqual(env.years(half), [2027, 2028]);
  assert.equal(env.asked.some((u) => u.includes('tmr.qld.gov.au')), false);
  assert.deepEqual(['https://www.data.qld.gov.au/x.csv?ETag=1', 'http://www.data.qld.gov.au/x.csv', 'https://www.data.qld.gov.au.example.com/x.csv', 'https://user@www.data.qld.gov.au/x.csv', 'not a url'].map(isDataQld), [true, false, false, false, false]);
});

test('a poorly fitting gauge keeps its 10-minute predictions, and does without them when it must', async () => {
  const env = setUp();
  for (const y of [2026, 2027]) env.served[strait.years[y]] = csv(turning(tenRows(y)), STRAIT);
  const t = env.tides();
  await t.choose('place', -20.41, 148.91);
  await t.download(strait, november);
  assert.equal(t.forecast('place', november).tenMinute, false);
  // The 10-minute file is looked for again after a few hours.
  assert.equal(await t.needsDownload(strait, november + HOUR), false);
  assert.ok(await t.needsDownload(strait, november + 7 * HOUR));
  for (const y of [2026, 2027]) env.served[strait.intervalYears[y]] = tenCsv(tenRows(y));
  await t.download(strait, november + 7 * HOUR);
  const f = t.forecast('place', november);
  assert.ok(f.tenMinute);
  near(f.curve.heightAt(november) - f.lowestTideM, mixed(november + 10 * HOUR), 1e-9);
  assert.deepEqual(env.years(strait, '.ten'), [2026, 2027]);
  const later = env.tides();
  await later.choose('place', -20.41, 148.91);
  assert.ok(later.forecast('place', november).tenMinute);
});

// ------------------------------------------------------------------ heights

test('official heights show above LAT exactly, whatever the settings', async () => {
  const env = setUp();
  env.served[half.years[2026]] = csv(yearRows(2026));
  const t = env.tides();
  await t.choose('place', -21.27, 149.31);
  const now = aest(2026, 6, 1);
  await t.download(half, now);
  const f = t.forecast('place', now);
  const high = parseHighsLows(csv(yearRows(2026))).extremes.find((e) => e.isHigh && e.timeMillis > now);
  const base = { mode: TideMode.MODEL, datum: TideDatum.CHART_DATUM, chartDatumAuto: true, chartDatumBelowMslM: 0, manualHeightM: 0 };
  // A typed chart datum is for the model: official predictions keep their own.
  for (const s of [base, { ...base, datum: TideDatum.MEAN_SEA_LEVEL }, { ...base, chartDatumAuto: false, chartDatumBelowMslM: 1 }]) {
    near(shownHeight(s, f, high.timeMillis), high.heightM, 1e-9);
    assert.ok(showsChartDatum(s, f));
  }
  near(heightAboveDatum(base, f, high.timeMillis), high.heightM, 1e-9);
  near(heightAboveDatum({ ...base, datum: TideDatum.MEAN_SEA_LEVEL }, f, high.timeMillis), high.heightM + f.lowestTideM, 1e-9);
  // A manual height keeps the typed one.
  near(heightAboveDatum({ ...base, mode: TideMode.MANUAL, datum: TideDatum.MEAN_SEA_LEVEL, chartDatumAuto: false, chartDatumBelowMslM: 1, manualHeightM: 2.5 }, f, now), 1.5, 1e-9);
  // It holds only where its own gauge applies; modelled tides hold within 50 km.
  const here = (g, lat, lng) => holdsAt(g, lat, lng, index.nearest(lat, lng));
  assert.ok(here(f, -21.29, 149.29));
  assert.ok(!here(f, -21.12, 149.22) && !here(f, -21.28, 149.54));
  const model = { ...f, station: undefined };
  assert.ok(here(model, -21.12, 149.22) && !here(model, -20.5, 149.31));
});
