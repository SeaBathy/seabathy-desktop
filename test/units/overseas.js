// Overseas high detail with GMRT not answering, the credit inside the files, and the flow lines' spread.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as GeoTIFF from 'geotiff';
import * as overseas from '../../src/renderer/depths/overseas.js';
import { writeGeoTiff } from '../../src/renderer/depths/composite.js';
import { keepShare } from '../../src/renderer/conditions/flowLines.js';

const box = (cols, rows, dx, west, north) => ({ cols, rows, dx, dy: dx, west, north, east: west + cols * dx, south: north - rows * dx, cell: dx * 111000 });
const creditOf = async (blob) => {
  const image = await (await GeoTIFF.fromArrayBuffer(await blob.arrayBuffer())).getImage(0);
  return image.fileDirectory.Copyright?.replace(/\0/g, '');
};

test('a depth file carries its credit in plain letters', async () => {
  const grid = box(20, 10, 0.001, 7, 41);
  const blob = await writeGeoTiff(new Float32Array(200).fill(-12.5), grid, { credit: 'Depths: Toitū Te Whenua © LINZ' });
  assert.equal(await creditOf(blob), 'Depths: Toitu Te Whenua (c) LINZ');
  assert.equal(await creditOf(await writeGeoTiff(new Float32Array(200), grid)), undefined);
});

test('without GMRT the finer depths are still saved, uncredited to GMRT, and it says so', async () => {
  const grid = box(60, 60, 0.0005, 7, 41);
  const source = box(80, 80, 0.001, 6.98, 41.02);
  const emodnet = await (await writeGeoTiff(new Float32Array(6400).fill(-30), source)).arrayBuffer();
  const net = (gmrt) => ({
    GeoTIFF, proj4: null, signal: new AbortController().signal,
    tiff: async (url) => {
      if (!/gmrt/i.test(url)) return emodnet;
      if (gmrt) return emodnet;
      throw new Error('GMRT sent an empty file');
    }
  });
  const alone = await overseas.build({}, [{ id: 'emodnet' }], { grid }, net(false));
  assert.equal(alone.fillerMissing, true);
  assert.deepEqual(alone.used, ['emodnet']);
  assert.match(await creditOf(alone.blob), /^Depths: EMODnet/);
  const both = await overseas.build({}, [{ id: 'emodnet' }], { grid }, net(true));
  assert.equal(both.fillerMissing, false);
});

test('zooming out keeps the share of flow lines the old view covers', () => {
  assert.equal(keepShare(-400, -100), 0.25);
  assert.equal(keepShare(-100, -400), 1);
  assert.equal(keepShare(0, -100), 1);
});
