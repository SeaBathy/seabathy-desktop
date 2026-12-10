'use strict';

// Fishing and planning tools test: `electron test/tools.js <tif> <outDir>`. Opens a depth survey in a
// throwaway profile, finds structure in it, saves a mark, exports the chart for a plotter, and plans a
// drift over the mark from a made-up forecast.

const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const [tifArg, outArg] = process.argv.slice(-2);
const tif = path.resolve(tifArg);
const outDir = path.resolve(outArg);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-tools-')));
// Every "Save as" goes to the test's folder under the name offered.
dialog.showSaveDialog = async (_win, { defaultPath }) => ({ canceled: false, filePath: path.join(outDir, path.basename(defaultPath)) });
require('../src/main.js');

const errors = [];
const failures = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', ({ level, message }) => {
    if (level === 'error') errors.push(message);
  });
  win.webContents.once('did-finish-load', () => run(win).catch((e) => {
    console.error(e);
    app.exit(1);
  }));
});

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(`(async () => { const { app, features } = window.seabathyTest; ${code} })()`, true);
  const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
  const press = (label) => js(`const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent && x.textContent === ${JSON.stringify(label)}).pop(); b?.click(); return Boolean(b);`);
  const panel = () => js(`return [...document.querySelectorAll('.pd-card')].pop()?.innerText || '';`);

  await wait(2500);
  await press('I agree');
  await js(`await window.seabathyTest.loadGeoTiff(await window.seabathy.tifFromPath(${JSON.stringify(tif)}));`);
  await wait(3500);

  // Find structure.
  await js(`document.getElementById('btn-menu').click();`);
  await wait(400);
  await shot('layer-card.png');
  check(await press('STRUCTURE'), 'STRUCTURE button on the depth layer');
  for (let i = 0; i < 60 && !(await panel()); i++) await wait(250);
  await wait(800);
  const list = await panel();
  console.log(`     ${list.replace(/\s*\n\s*/g, ' | ').slice(0, 420)}`);
  check(/1\. (Pinnacle|Ledge|Drop-off|Hole)/.test(list), 'structure listed');
  await shot('structure-list.png');
  check(await press('SAVE'), 'a mark saved as a waypoint');
  check(await js(`return app.waypoints.all.length === 1 && app.waypoints.all[0].icon === 'fish';`), `waypoint: ${await js(`return app.waypoints.all[0]?.name;`)}`);
  await press('Close');
  await wait(400);
  check(await js(`return !document.querySelector('.map-chip').hidden;`), '"Clear structure" shown once the list is closed');
  const card = await js(`const f = app.map.queryRenderedFeatures({ layers: ['structure-dot'] })[0]; const p = app.map.project(f.geometry.coordinates);
    app.map.fire('click', { lngLat: app.map.unproject(p), point: p, originalEvent: { target: app.map.getCanvas() } }); await new Promise((r) => setTimeout(r, 300)); return document.querySelector('.map-info')?.innerText || '';`);
  check(/All marks/.test(card), `a click on a mark: ${card.replace(/\s*\n\s*/g, ' | ').slice(0, 160)}`);
  await shot('structure-mark.png');

  // Export for a chartplotter, with the zones on.
  await js(`app.zones.setMode('ALL'); features.plotter.show();`);
  await wait(2500);
  console.log(`     ${(await panel()).replace(/\s*\n\s*/g, ' | ').slice(0, 520)}`);
  await shot('plotter.png');
  await press('Export');
  const file = path.join(outDir, 'seabathy-plotter.gpx');
  for (let i = 0; i < 60 && !fs.existsSync(file); i++) await wait(250);
  await wait(300);
  const gpx = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const names = [...gpx.matchAll(/<trk><name>([^<]*)/g)].map((m) => m[1]);
  check(names.some((n) => /contour/.test(n)), `plotter file: ${(gpx.match(/<wpt /g) || []).length} waypoints, ${names.length} tracks (${names.slice(0, 3).join(', ')}…), ${(gpx.length / 1024).toFixed(0)} kB`);
  const reread = await js(`const d = new DOMParser().parseFromString(${JSON.stringify(gpx)}, 'application/xml'); return !d.querySelector('parsererror') && d.documentElement.getAttribute('version');`);
  check(reread === '1.1', 'the file is valid XML, GPX 1.1');

  await js(`document.querySelector('.map-chip').click();`);
  await wait(300);
  check(await js(`return document.querySelector('.map-chip').hidden && !features.structure.shownMarks().length;`), 'marks cleared');
  // Drift planner: a steady 0.5 m/s current to the east and no wind, saved as a sea conditions area.
  await js(`const c = app.map.getCenter(); const lats = [c.lat - 0.5, c.lat + 0.5]; const lngs = [c.lng - 0.5, c.lng + 0.5]; const start = Math.floor(Date.now() / 3600000) * 3600000;
    const times = Array.from({ length: 49 }, (_, i) => start + i * 3600000);
    const field = (v) => btoa(String.fromCharCode(...new Uint8Array(new Float32Array(49 * 4).fill(v).buffer)));
    const area = { id: 'test', name: 'Test', south: lats[0], north: lats[1], west: lngs[0], east: lngs[1], fetchedMillis: Date.now() };
    await window.seabathy.saveFile('conditions', 'test.area', JSON.stringify({ version: 1, ...area, forecast: { grid: { lats, lngs }, times, fields: { CURRENT_U: field(0.5), CURRENT_V: field(0), WIND_U: field(0), WIND_V: field(0) } }, satellites: {} }));
    await window.seabathy.saveFile('conditions', 'test.sum', JSON.stringify({ ...area, forecastUntilMillis: times[48], satellites: [] }));`);
  await js(`await features.conditions.rescan(); await features.drift.show();`);
  await wait(800);
  const drift = await panel();
  console.log(`     ${drift.replace(/\s*\n\s*/g, ' | ')}`);
  check(/Start 90 m from the mark, 270°T \(W of it\)/.test(drift), 'drift planned: 3 minutes at 0.5 m/s, from the west');
  await shot('drift.png');
  check(await press('Save the start as a waypoint') && await js(`return app.waypoints.all.some((w) => w.name === 'Drift start');`), 'its start saved as a waypoint');
  await press('Close');
  await wait(400);
  check(await js(`const c = [...document.querySelectorAll('.map-chip')].find((x) => x.textContent.includes('drift')); const was = !c.hidden; c.click(); return was && c.hidden;`), '"Clear drift" clears it');

  check(!errors.length, errors.length ? `renderer errors:\n${errors.join('\n')}` : 'no renderer errors');
  app.exit(failures.length ? 1 : 0);
}
