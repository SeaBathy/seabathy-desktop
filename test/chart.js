'use strict';

// Make a chart test: `electron test/chart.js <tif> <outDir>`. Opens a depth survey in a throwaway profile,
// makes a chart of it, changes the chart's settings, saves a copy, and checks it comes back after a restart
// of the page.

const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const [tifArg, outArg] = process.argv.slice(-2);
const tif = path.resolve(tifArg);
const outDir = path.resolve(outArg);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-chart-')));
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

  const card = () => js(`return document.querySelector('.layer-card')?.innerText || '';`);
  const settled = async () => {
    for (let i = 0; i < 120 && !(await js(`return app.map.loaded() && app.map.areTilesLoaded();`)); i++) await wait(250);
    await wait(500);
  };
  const choose = async (title, option) => {
    await js(`[...document.querySelectorAll('.pd-row')].find((r) => r.firstChild.textContent === ${JSON.stringify(title)}).click();`);
    await wait(150);
    return option === undefined || press(option);
  };
  const type = async (text) => {
    await js(`[...document.querySelectorAll('.pd-input')].pop().value = ${JSON.stringify(text)};`);
    return press('Save');
  };
  const openLayers = async () => {
    await js(`document.getElementById('btn-menu').click();`);
    await wait(400);
  };

  await openLayers();
  check(await press('MAKE A CHART'), 'MAKE A CHART button on the depth layer');
  await wait(300);
  console.log(`     ${(await panel()).replace(/\s*\n\s*/g, ' | ').slice(0, 900)}`);
  await shot('chart-settings.png');
  const started = Date.now();
  await press('Make chart');
  await settled();
  console.log(`     drawn in ${Date.now() - started} ms`);
  check(await js(`return app.overlays.stackTopFirst[0].kind === 'CHART';`), 'the chart is the top layer');
  check(await js(`return app.overlays.visibleAttributions().some((c) => c.startsWith('Coastline'));`), 'the coastline is credited');
  await shot('chart-whole.png');
  for (const zoom of [2, 4]) {
    await js(`app.map.jumpTo({ zoom: app.map.getZoom() + 2 });`);
    const from = Date.now();
    await settled();
    console.log(`     two zooms closer (${zoom}): ${Date.now() - from} ms`);
    await shot(`chart-plus${zoom}.png`);
  }
  await js(`app.map.jumpTo({ zoom: app.map.getZoom() - 3 });`);

  // The settings again: a refused entry, then soundings, a safety depth and a highlight on a paper chart.
  await openLayers();
  check(/Chart from /.test(await card()), `the chart's card: ${(await card()).replace(/\s*\n\s*/g, ' | ')}`);
  await shot('chart-card.png');
  await press('CHART SETTINGS');
  await choose('Lines every', 'Your own depths…');
  await type('five');
  check(await js(`return document.getElementById('toast').textContent.startsWith('Lines every');`), 'a spacing that is not a number is refused');
  check(await type('2'), 'lines every 2 m');
  await choose('Colours', 'Paper chart');
  await choose('Safety depth');
  await type('5');
  await choose('Highlight');
  await type('20-30');
  await js(`[...document.querySelectorAll('.switch-row')].find((r) => r.innerText.startsWith('Soundings')).click();`);
  console.log(`     ${(await panel()).replace(/\s*\n\s*/g, ' | ').slice(0, 1200)}`);
  await press('Make again');
  await settled();
  await shot('chart-paper.png');
  const kept = await js(`const c = app.overlays.stackTopFirst[0].chart; return [c.lines, c.colours, c.safetyDepth, c.highlightTo, c.soundings].join();`);
  check(kept === '2,PAPER,5,30,true', `settings kept: ${kept}`);

  // A copy for another map program.
  await openLayers();
  await press('SAVE A COPY');
  await wait(2500);
  const saved = fs.readdirSync(outDir).find((f) => f.endsWith('.geojson'));
  const copy = saved && JSON.parse(fs.readFileSync(path.join(outDir, saved), 'utf8'));
  check(copy?.features.length > 10, `${saved}: ${copy?.features.filter((f) => f.geometry.type === 'LineString').length} lines, ${copy?.features.filter((f) => f.geometry.type === 'Point').length} soundings, ${(fs.statSync(path.join(outDir, saved)).size / 1e6).toFixed(1)} MB`);
  const b = await js(`const { west, south, east, north } = app.overlays.boundsOf(app.overlays.stackTopFirst[0].id); return [west, south, east, north];`);
  check(copy?.features.every((f) => [f.geometry.coordinates].flat(f.geometry.type === 'Point' ? 0 : 1).every(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])), 'all of it inside the survey');

  // Without its depth layer the chart still draws and reads depths; and both come back after a restart.
  await js(`const depth = app.overlays.layers.find((l) => l.kind === 'GEOTIFF'); app.overlays.remove(depth.id);`);
  await wait(800);
  const read = await js(`const c = app.map.getCenter(); return app.overlays.depthMetres(c.lat, c.lng);`);
  check(Number.isFinite(read), `depth at the middle from the chart alone: ${read}`);
  win.webContents.reload();
  await wait(5000);
  check(await js(`return app.overlays.layers.length === 1 && app.overlays.layers[0].kind === 'CHART' && !app.overlays.unavailable.length;`), 'the chart comes back after a restart');
  await settled();
  await shot('chart-again.png');

  check(!errors.length, errors.length ? `renderer errors:\n${errors.join('\n')}` : 'no renderer errors');
  app.exit(failures.length ? 1 : 0);
}
