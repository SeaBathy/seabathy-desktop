'use strict';

// Tides test: `electron test/tides.js <tif> <outDir> [lat] [lng]`. In a throwaway profile, with a
// connection: picks a tide spot on the map, checks which tides it gets, then plans a route across the
// survey and checks its tide window.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('tides.js')) + 1);
const tif = path.resolve(args[0]);
const outDir = path.resolve(args[1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-tides-')));
require('../src/main.js');

const errors = [];
const failures = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};
const oneLine = (text) => text.replace(/\s*\n\s*/g, ' | ');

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
  const press = (label) => js(`const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent && x.textContent.startsWith(${JSON.stringify(label)})).pop(); b?.click(); return Boolean(b);`);
  const panel = () => js(`return [...document.querySelectorAll('.pd-card')].pop()?.innerText || '';`);

  await wait(2500);
  await press('I agree');
  await js(`await window.seabathyTest.loadGeoTiff(await window.seabathy.tifFromPath(${JSON.stringify(tif)}));`);
  await wait(3500);
  if (args[2]) await js(`app.map.jumpTo({ center: [${Number(args[3])}, ${Number(args[2])}], zoom: 12 });`);

  await js(`document.querySelector('.tide-chip').click();`);
  await wait(600);
  await js(`[...document.querySelectorAll('.pd-row')].find((r) => r.innerText.includes('Pick on the map')).click();`);
  await wait(400);
  check(await press('Save this spot'), 'tide spot picked');
  for (let i = 0; i < 20 && !(await panel()).startsWith('Name this spot'); i++) await wait(250);
  check(await press('Save'), 'tide spot named');
  for (let i = 0; i < 120 && !/HIGHS AND LOWS/.test(await panel()); i++) await wait(500);
  await wait(2500);
  const tides = await panel();
  console.log(`     ${oneLine(tides).slice(0, 900)}`);
  check(/Official prediction|Modelled tide/.test(tides), 'says which tides these are');
  check(/HIGHS AND LOWS/.test(tides), 'highs and lows listed');
  console.log(`     chip: ${await js(`return document.querySelector('.tide-chip').textContent;`)}`);
  console.log(`     chart credits: ${await js(`return document.getElementById('credits').title;`)}`.replaceAll('\n', ' | '));
  await shot('tides.png');
  await js(`[...document.querySelectorAll('.pd-card')].pop().querySelector('.pd-body, .pd-scroll, div')?.scrollTo?.(0, 1e6);`);
  await press('Close');

  // A route across the survey, from corner to corner.
  await js(`const b = app.overlays.visibleDepthSurveys()[0].model.corners || null;
    const c = app.map.getBounds(); const at = (x, y) => [c.getSouth() + (c.getNorth() - c.getSouth()) * y, c.getWest() + (c.getEast() - c.getWest()) * x];
    for (const [x, y] of [[0.45, 0.2], [0.5, 0.55], [0.7, 0.75]]) features.route.addPoint(...at(x, y));
    document.getElementById('btn-route-legs').click();`);
  for (let i = 0; i < 40 && !/TOTAL/.test(await panel()); i++) await wait(250);
  await wait(500);
  const legs = await panel();
  console.log(`     ${oneLine(legs)}`);
  check(/TIDE WINDOW/.test(legs), 'tide window in the route legs');
  check(/Leaving now/.test(legs), 'says what water there is leaving now');
  await js(`document.querySelector('.tide-window')?.scrollIntoView({ block: 'center' });`);
  await wait(300);
  await shot('legs.png');

  check(errors.length === 0, `no renderer errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  app.exit(failures.length ? 1 : 0);
}
