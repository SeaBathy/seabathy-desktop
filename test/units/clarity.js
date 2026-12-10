// The phone's WaterClarityTest and BoxCycleTest, for the parts Desktop has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GeoGrid, SatelliteGrid, SatelliteKind, ConditionsArea, visibilityMetres } from '../../src/renderer/conditions/data.js';
import { parseErddapCsv, satellite, satelliteUrls } from '../../src/renderer/conditions/client.js';
import { ColourChoice as C, ColourScale } from '../../src/renderer/conditions/picture.js';
import { mapsOfRow, readingText, stepOf, values, visibilityText } from '../../src/renderer/features/conditions.js';
import { NavFormat, DepthUnit, loadNavSettings } from '../../src/renderer/nav/units.js';

const near = (a, b, within = 1e-4) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
const format = (changes = {}) => new NavFormat({ ...loadNavSettings().units, ...changes });

test('the clarity comes from Aqua MODIS, blended over five days', () => {
  const [url] = satelliteUrls(SatelliteKind.WATER_CLARITY, -27.5, 153.2, -27.0, 153.6);
  // Five days, no height, north first, and a cell beyond the area.
  assert.ok(url.startsWith('https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdMH1kd4901day_R2022NRT.csv?Kd_490%5Blast-4:1:last%5D%5B(-26.958):1:(-27.542)%5D'), url);
  // A big area is thinned to keep the download small.
  assert.ok(satelliteUrls(SatelliteKind.WATER_CLARITY, -30, 150, -20, 160)[0].includes(':3:'));
});

test('a source that has stalled gives way to a fresher one', async () => {
  const csv = (day) => `time,altitude,latitude,longitude,chlor_a
UTC,m,degrees_north,degrees_east,mg m^-3
${day}T12:00:00Z,0.0,-20,149,0.2`;
  const ask = async (days) => {
    const asked = [];
    const get = async (url) => {
      const day = days[asked.push(url) - 1];
      if (!day) throw new Error('down');
      return csv(day);
    };
    const picture = await satellite(SatelliteKind.CHLOROPHYLL, -20, 149, -19, 150, 10, { get, pause: async () => {}, now: Date.UTC(2026, 11, 10) });
    return [new Date(picture.dateMillis).toISOString().slice(0, 10), asked.length];
  };
  assert.deepEqual(await ask(['2026-12-08']), ['2026-12-08', 1]);
  assert.deepEqual(await ask(['2026-11-20', '2026-12-07']), ['2026-12-07', 2]);
  // None fresh: the newest there is, rather than nothing.
  assert.deepEqual(await ask(['2026-11-10', '2026-11-20', null]), ['2026-11-20', 3]);
});

test('days are blended on a log scale', () => {
  const grid = parseErddapCsv(['time,altitude,latitude,longitude,kd_490', 'UTC,m,degrees_north,degrees_east,m^-1',
    '2026-11-09T12:00:00Z,0.0,-27.0,153.2,0.1', '2026-11-09T12:00:00Z,0.0,-27.0,153.24,NaN',
    '2026-11-11T12:00:00Z,0.0,-27.0,153.2,1.0', '2026-11-11T12:00:00Z,0.0,-27.0,153.24,0.05'].join('\n'), SatelliteKind.WATER_CLARITY);
  near(grid.values[0], 0.3162);
  near(grid.values[1], 0.05);
  assert.equal(grid.dateMillis, Date.parse('2026-11-11T12:00:00Z'));
});

test('visibility is about 1.7 over Kd490, within what means anything', () => {
  for (const [kd, metres] of [[0.2, 8.5], [0.05, 34], [0.016, 60], [30, 0.5]]) near(visibilityMetres(kd), metres);
  assert.ok([NaN, 0, undefined].every((v) => Number.isNaN(visibilityMetres(v))));
  assert.deepEqual([8.4, 2.44, 3, 60].map((v) => visibilityText(v, format({ depth: DepthUnit.METRES }))), ['8 m', '2.4 m', '3 m', '60 m']);
  const scale = ColourScale.forChoice(C.WATER_CLARITY, [0.1, 0.2]);
  for (const [metres, at] of [[0.5, 0], [1, 0], [Math.sqrt(30), 0.5], [30, 1], [45, 1]]) near(scale.position(metres), at, 1e-9);
});

/** A small area of sea with these satellite maps ([name, value]). */
function areaOf(...maps) {
  const grid = new GeoGrid([-20, -19.5, -19], [149, 149.5, 150]);
  const satellites = Object.fromEntries(maps.map(([name, value]) => [name, new SatelliteGrid(SatelliteKind[name], grid, 0, new Float32Array(9).fill(value))]));
  return new ConditionsArea({ id: 'a', name: 'Test', south: -20, west: 149, north: -19, east: 150, fetchedMillis: 0, forecast: null, satellites });
}

test('the Sea and Water lines step through the maps the area has', () => {
  const all = areaOf(['SEA_TEMP', 25], ['CHLOROPHYLL', 0.2], ['SEA_LEVEL', 8], ['WATER_CLARITY', 0.1], ['SALINITY', 35.2]);
  assert.deepEqual(mapsOfRow('Sea', all), [C.SEA_TEMP_SATELLITE, C.CHLOROPHYLL]);
  assert.deepEqual(mapsOfRow('Water', all), [C.SEA_LEVEL, C.WATER_CLARITY, C.SALINITY]);
  assert.deepEqual(mapsOfRow('Water', areaOf(['SALINITY', 35])), [C.SALINITY]);
  assert.deepEqual(mapsOfRow('Sun', all), []);
  const sea = mapsOfRow('Sea', all);
  // Any sea temperature map is the temperature's step; another line's map is no step of this one.
  assert.deepEqual([C.SEA_TEMP_SATELLITE, C.SEA_TEMP_BREAKS, C.CHLOROPHYLL, C.WIND].map((c) => stepOf(sea, c)), [0, 0, 1, -1]);
});

test("a line says only its map's reading while that map shows", () => {
  const a = areaOf(['SEA_TEMP', 25], ['CHLOROPHYLL', 0.2], ['SEA_LEVEL', 8], ['WATER_CLARITY', 0.1], ['SALINITY', 35.2]);
  const lines = values(a, -19.4, 149.6, Date.UTC(2026, 11, 10), format({ depth: DepthUnit.METRES }));
  const line = (row) => lines.find((v) => v.row === row);
  assert.match(line('Water').text, /^Sea level .* · visibility about 17 m \(estimate\) · salinity 35\.2$/);
  const water = mapsOfRow('Water', a);
  assert.equal(readingText(line('Water'), water, C.WATER_CLARITY), 'Visibility about 17 m (estimate) · 2 of 3');
  assert.equal(readingText(line('Water'), water, C.WIND), line('Water').text);
  assert.match(readingText(line('Sea'), mapsOfRow('Sea', a), C.SEA_TEMP_BREAKS), /^Surface temp .* · 1 of 2$/);
  const noClarity = { ...line('Water'), parts: line('Water').parts.filter((p) => p.choice !== C.WATER_CLARITY) };
  assert.equal(readingText(noClarity, water, C.WATER_CLARITY), 'Water clarity: no reading here · 2 of 3');
});
