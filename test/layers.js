'use strict';

// Layers test, online: `electron test/layers.js <outDir>`. Turns on the zones, fishing layers and
// ready-made maps in a throwaway profile, clicks what they draw, and checks the details and credits.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-layers-')));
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
  const go = async (lat, lng, zoom, ms = 800) => {
    await js(`app.map.jumpTo({ center: [${lng}, ${lat}], zoom: ${zoom} });`);
    for (let i = 0; i < 60 && !(await js(`return app.map.loaded() && app.map.areTilesLoaded();`)); i++) await wait(250);
    await wait(ms);
  };
  /** Clicks the first feature drawn by [layer] and answers with the details shown. */
  const clickOn = async (layer) => {
    const at = await js(`const f = app.map.queryRenderedFeatures({ layers: [${JSON.stringify(layer)}] }).find((x) => x.geometry.type === 'Point');
      if (!f) return null; const p = app.map.project(f.geometry.coordinates); return { x: p.x, y: p.y, n: f.properties.n };`);
    if (!at) return null;
    await js(`const ll = app.map.unproject([${at.x}, ${at.y}]); app.map.fire('click', { lngLat: ll, point: { x: ${at.x}, y: ${at.y} }, originalEvent: { target: app.map.getCanvas() } });`);
    await wait(300);
    return js(`return document.querySelector('.map-info')?.innerText || '';`);
  };
  const credits = () => js(`return document.getElementById('credits').title;`);

  await wait(3000);
  await js(`[...document.querySelectorAll('button')].find((x) => x.textContent === 'I agree')?.click();`);
  check(await js(`return document.getElementById('basemap').value;`) === 'osm', 'a new install starts on the light map');
  check(await js(`return Boolean(document.querySelector('.maplibregl-ctrl-scale')?.textContent);`), 'scale bar shown');

  // Gold Coast: wrecks, artificial reefs and shark gear.
  await js(`for (const id of ['wrecks', 'reefs', 'closures']) app.fishing.set(id, true); app.style.refreshAttribution();`);
  await go(-27.95, 153.46, 12);
  for (const [layer, word] of [['fishing-wrecks', 'Hazard'], ['fishing-reefs', 'Artificial reef'], ['fishing-shark-gear', 'Shark Control Program']]) {
    // A drumline can sit on top of a wreck, and would take its click: shown last.
    if (layer === 'fishing-shark-gear') { await js(`app.fishing.set('sharkGear', true); app.style.refreshAttribution();`); await wait(1500); }
    const said = await clickOn(layer);
    check(said?.includes(word), `${layer}: ${(said || 'nothing').replace(/\s*\n\s*/g, ' | ').slice(0, 170)}`);
  }
  await js(`app.fishing.set('sharkGear', false);`);
  await wait(800);
  await clickOn('fishing-wrecks');
  check(/^https:\/\/(museum\.wa|www\.environment)\.gov\.au\//.test(await js(`return document.querySelector('.map-info-link')?.href || '';`)), 'wreck has a History link');
  await js(`app.fishing.set('sharkGear', true); app.style.refreshAttribution();`);
  await shot('gold-coast.png');
  check(/Underwater Cultural Heritage/.test(await credits()) && /Shark Control Program/.test(await credits()), 'their credits are listed');
  check(await js(`return Boolean(document.querySelector('.credit-more'));`), 'the credit line is shortened');

  // Whitsundays: the rebuilt zones, with the closure there too.
  await js(`app.zones.setMode('ALL'); app.zones.setNames(true);`);
  await go(-20.06, 148.95, 11);
  const zone = await js(`const p = app.map.project([148.95, -20.06]); const i = app.fishing.withClosure(p, app.zones.describe(p)); return i && [i.badge, i.title, i.subtitle, ...i.lines].filter(Boolean).join(' | ');`);
  check(Boolean(zone), `zone in the Whitsundays: ${zone}`);
  await shot('whitsundays.png');
  // Tasmania's reserves are new in the rebuilt zones.
  await go(-43.04, 147.34, 12);
  const tas = await js(`return [...new Set(app.map.queryRenderedFeatures({ layers: ['zones-fill'] }).map((f) => f.properties.src + ': ' + f.properties.n))];`);
  check(tas.some((t) => t.startsWith('TAS LIST')), `Tasmanian reserves (${tas.slice(0, 3).join(', ')})`);

  // Sydney: rocky reefs fetched from NSW.
  await js(`app.zones.setMode('OFF'); app.zones.setNames(false); app.fishing.set('nswReefs', true);`);
  await go(-33.83, 151.31, 13, 6000);
  const reefs = await js(`return { n: app.fishing.nsw.data.features.length, kept: (await window.seabathy.listFiles('reefs-nsw')).length };`);
  check(reefs.n > 0 && reefs.kept > 0, `NSW reefs fetched and kept (${reefs.n} outlines, ${reefs.kept} tiles)`);
  await shot('sydney.png');

  // Mackay: the coast at low tide, and Copernicus's shallow depths.
  for (const [word, file] of [['low tide', 'low-tide.png'], ['Satellite-estimated', 'copernicus.png']]) {
    await js(`features.onlineMaps.showOnlineLayers();`);
    await js(`[...document.querySelectorAll('.preset-row')].find((r) => r.textContent.includes(${JSON.stringify(word)})).click();`);
    await go(-21.12, 149.24, file === 'low-tide.png' ? 12 : 9, 2000);
    const id = await js(`return app.overlays.stackTopFirst[0].id;`);
    const loaded = await js(`return app.map.isSourceLoaded(Object.keys(app.map.getStyle().sources).find((s) => s.includes(${JSON.stringify(id)})));`);
    check(loaded, `${word} layer loaded`);
    await shot(file);
    await js(`app.overlays.remove(${JSON.stringify(id)});`);
  }

  // Positions in the format picked.
  const shown = await js(`const before = document.getElementById('coords').textContent; return before;`);
  check(/°\d\d\.\d{3}'S/.test(shown), `position ${shown}`);
  check(!errors.length, errors.length ? `renderer errors:\n${errors.join('\n')}` : 'no renderer errors');
  app.exit(failures.length ? 1 : 0);
}
