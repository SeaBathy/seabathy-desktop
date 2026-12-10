'use strict';

// Download test, online: `electron test/download.js <outDir> [high|world] [lat] [lng] [zoom]`.
// Starts the real app with throwaway settings and Documents folders, opens "Get seabed depths",
// draws a box on the chart with the mouse as a person would, downloads it, and checks the layer,
// its credit and the saved file. Small areas only: it uses the depth makers' real servers.
// BLOCK=<host> makes one server unreachable, to try what happens without it. STOP=1 clicks Cancel
// part way, and checks that nothing is kept.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('download.js')) + 1);
const outDir = path.resolve(args[0]);
const kind = args[1] === 'world' ? 'world' : 'high';
const lat = Number(args[2] ?? -19.75);
const lng = Number(args[3] ?? 149.2);
const zoom = Number(args[4] ?? 11);
fs.mkdirSync(outDir, { recursive: true });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-download-'));
app.setPath('userData', path.join(temp, 'data'));
fs.mkdirSync(path.join(temp, 'documents'));
app.setPath('documents', path.join(temp, 'documents'));

if (process.env.BLOCK) app.commandLine.appendSwitch('host-resolver-rules', `MAP ${process.env.BLOCK} 127.0.0.1:9`);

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

const js = (win, code) => win.webContents.executeJavaScript(code, true);
async function shot(win, name) {
  fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
}
const press = (win, text) => js(win, `(() => {
  const b = [...document.querySelectorAll('button')].reverse().find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
  b?.click();
  return Boolean(b);
})()`);

async function run(win) {
  await wait(3000);
  await press(win, 'I agree');
  await js(win, `void window.seabathyTest.app.map.jumpTo({ center: [${lng}, ${lat}], zoom: ${zoom} })`);
  await wait(1500);
  await js(win, `void window.seabathyTest.features.seabed.show()`);
  await wait(400);
  await shot(win, `${kind}-1-choice.png`);
  await js(win, `document.getElementById('seabed-${kind}').click()`);
  await wait(500);

  // The box, drawn with the mouse round the middle of the chart.
  const [w, h] = win.getContentSize();
  const from = { x: Math.round(w / 2 - 110), y: Math.round(h / 2 - 130) };
  const to = { x: Math.round(w / 2 + 110), y: Math.round(h / 2 + 60) };
  const mouse = (type, p, extra = {}) => win.webContents.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount: 1, ...extra });
  mouse('mouseMove', from);
  mouse('mouseDown', from);
  for (let i = 1; i <= 10; i++) {
    mouse('mouseMove', { x: Math.round(from.x + ((to.x - from.x) * i) / 10), y: Math.round(from.y + ((to.y - from.y) * i) / 10) }, { modifiers: ['leftButtonDown'] });
    await wait(30);
  }
  mouse('mouseUp', to);
  await wait(6000);
  const bar = await js(win, `document.querySelector('.area-bar')?.innerText || ''`);
  check(/km/.test(bar), `box drawn: ${bar.replace(/\s*\n\s*/g, ' | ')}`);
  await shot(win, `${kind}-2-box.png`);

  const go = await js(win, `(() => { const b = document.querySelector('.area-bar .primary'); const ok = b && !b.disabled; if (ok) b.click(); return ok; })()`);
  check(go, 'download can start');
  if (process.env.STOP) {
    await wait(Number(process.env.STOP) * 1000);
    check(await js(win, `(() => { const b = document.getElementById('loading-cancel'); const ok = !b.hidden && Boolean(b.offsetParent); b.click(); return ok; })()`), 'Cancel offered and clicked');
    await wait(3000);
    check(await js(win, `document.getElementById('loading').hidden && !window.seabathyTest.app.overlays.layers.length`), 'stopped, with no layer added');
    const kept = fs.readdirSync(temp, { recursive: true }).filter((f) => /\.tif|_sources\.txt/i.test(String(f)));
    check(!kept.length, `nothing kept on disk ${kept.join(', ')}`);
    await wait(15000);
    check(await js(win, `!window.seabathyTest.app.overlays.layers.length && !document.querySelector('.pd-card')`), 'and nothing turns up later');
    check(!errors.length, `no renderer errors ${errors.join(' | ')}`);
    return app.exit(failures.length ? 1 : 0);
  }
  const started = Date.now();
  let layer = null;
  let said = '';
  while (Date.now() - started < 240000 && !layer) {
    await wait(1000);
    const now = await js(win, `(() => {
      const { app } = window.seabathyTest;
      const l = app.overlays.layers.find((x) => x.kind === 'GEOTIFF');
      return { layer: l && { id: l.id, name: l.name, source: l.source, attribution: l.attribution, partial: l.partial || false },
        text: document.getElementById('loading').hidden ? '' : document.getElementById('loading-text').textContent,
        failed: [...document.querySelectorAll('.pd-card')].map((c) => c.innerText).join('\\n') };
    })()`);
    if (now.text && now.text !== said) console.log(`     ${now.text}`);
    said = now.text || said;
    if (now.failed) {
      check(false, `the app said: ${now.failed.replace(/\s*\n\s*/g, ' | ')}`);
      break;
    }
    layer = now.layer;
  }
  check(Boolean(layer), `layer loaded in ${Math.round((Date.now() - started) / 1000)} s: ${layer?.name}`);
  if (layer) {
    console.log(`     credit: ${layer.attribution}`);
    check(/CC BY|public domain|NOAA|GMRT|IMAS/i.test(layer.attribution), 'layer carries its credit');
    const file = fs.statSync(layer.source);
    const sidecar = fs.readdirSync(path.dirname(layer.source)).find((f) => f.endsWith('_sources.txt'));
    check(file.size > 10000 && layer.source.startsWith(temp), `file saved (${(file.size / 1e6).toFixed(2)} MB)`);
    check(Boolean(sidecar), `credit saved beside it (${sidecar})`);
    fs.copyFileSync(layer.source, path.join(outDir, `${kind}.tif`));
    await wait(4000);
    const centre = await js(win, `(() => { const b = window.seabathyTest.app.overlays.boundsOf(${JSON.stringify(layer.id)}); return window.seabathyTest.app.overlays.depthMetres((b.north + b.south) / 2, (b.east + b.west) / 2).then((d) => ({ d, b })); })()`);
    check(Number.isFinite(centre.d) && centre.d > -12000 && centre.d < 3000, `depth at its middle ${centre.d?.toFixed?.(1)} m`);
    const { lngIn, latIn } = { lngIn: lng > centre.b.west - 0.05 && lng < centre.b.east + 0.05, latIn: lat > centre.b.south - 0.05 && lat < centre.b.north + 0.05 };
    check(lngIn && latIn, `it lies where the box was drawn (${centre.b.south.toFixed(3)} to ${centre.b.north.toFixed(3)}, ${centre.b.west.toFixed(3)} to ${centre.b.east.toFixed(3)})`);
    await js(win, `void window.seabathyTest.app.overlays.setContours(${JSON.stringify(layer.id)}, { on: true, metres: null })`);
    await wait(3000);
    await shot(win, `${kind}-3-layer.png`);
  }
  check(!errors.length, errors.length ? `renderer errors:\n${errors.join('\n')}` : 'no renderer errors');
  app.exit(failures.length ? 1 : 0);
}
