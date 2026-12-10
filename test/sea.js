'use strict';

// Sea maps test: `electron test/sea.js <outDir> [lat] [lng]`. In a throwaway profile, with a connection:
// sets the spot, downloads its satellite maps, and clicks through the maps of the Sea and Water lines.
// The forecast server is made unreachable, to save its daily allowance (FORECAST=1 lets it through).

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('sea.js')) + 1);
const outDir = path.resolve(args[0]);
const lat = Number(args[1] || -19.8);
const lng = Number(args[2] || 149.3);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'seabathy-sea-')));
if (!process.env.FORECAST) app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.open-meteo.com 127.0.0.1:9');
require('../src/main.js');

const failures = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', () => run(win).catch((e) => {
    console.error(e);
    app.exit(1);
  }));
});

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(`(async () => { const { app, features } = window.seabathyTest; ${code} })()`, true);
  const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
  const press = (label) => js(`const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent && x.textContent.startsWith(${JSON.stringify(label)})).pop(); b?.click(); return Boolean(b);`);
  const box = () => js(`return document.querySelector('.cond-box').innerText;`);
  const lines = () => js(`return [...document.querySelectorAll('.cond-row')].filter((r) => r.offsetParent).map((r) => (r.classList.contains('active') ? '> ' : '') + r.innerText.trim());`);
  const card = () => js(`const c = document.querySelector('.cond-card'); return c && c.offsetParent ? c.innerText.replace(/\\s*\\n\\s*/g, ' | ') : '';`);
  /** Clicks the box line that reads [pattern]. */
  const click = (pattern) => js(`const r = [...document.querySelectorAll('.cond-row')].find((x) => x.offsetParent && ${pattern}.test(x.innerText)); r?.click(); return Boolean(r);`);

  await wait(2500);
  await press('I agree');
  await js(`app.map.jumpTo({ center: [${lng}, ${lat}], zoom: 7 });`);
  await wait(1500);
  await js(`document.querySelector('.cond-box').click();`);
  await wait(500);
  await js(`[...document.querySelectorAll('.pd-row')].find((r) => r.innerText.startsWith('Spot')).click();`);
  await wait(300);
  check(await press('Set'), 'spot set');
  for (let i = 0; i < 240 && !/surface temp/i.test(await box()); i++) await wait(1000);
  await js(`const t = document.querySelector('.cond-box-toggle'); if (t.title !== 'Show less') t.click();`);
  await wait(800);
  let list = await lines();
  console.log(`     ${list.join('\n     ')}`);
  check(list.some((l) => /^Surface temp .* · chlorophyll/.test(l)), 'the Sea line has both readings');
  check(list.some((l) => /visibility about \d+ m \(estimate\)/i.test(l)), 'the Water line has a visibility');

  const steps = [
    [/^Surface temp/, /^> Surface temp [^·]+ · 1 of 2$/, /Sea temperature \(satellite\)/, '1-temperature.png'],
    [/^Surface temp/, /^> Chlorophyll [^·]+ · 2 of 2$/, /Chlorophyll.*5 days to/, '2-chlorophyll.png'],
    [/^Chlorophyll/, null, null, null],
    [/^Sea level/, /^> Sea level [^·]+ · 1 of 3$/, /Sea level and eddies/, '3-sea-level.png'],
    [/^Sea level/, /^> Visibility about [^·]+ · 2 of 3$/, /Water clarity \(satellite estimate\).*5 days to/, '4-clarity.png'],
    [/^Visibility/, /^> Salinity [^·]+ · 3 of 3$/, /Salinity \(satellite\)/, '5-salinity.png'],
    [/^Salinity/, null, null, null]
  ];
  for (const [line, reads, legend, name] of steps) {
    check(await click(line), `click the line that reads ${line}`);
    await wait(2500);
    list = await lines();
    const text = await card();
    if (reads) {
      console.log(`     ${text}`);
      check(list.some((l) => reads.test(l)), `it now reads ${reads}: ${list.find((l) => l.startsWith('>'))}`);
      check(legend.test(text), `the card says ${legend}`);
      await shot(name);
    } else {
      check(!list.some((l) => l.startsWith('>')) && !text, 'after the last map the line hides it');
    }
  }
  console.log(`     ${await js(`return [...document.querySelectorAll('.credit-line, .maplibregl-ctrl-attrib, #credit')].map((e) => e.innerText).join(' | ');`)}`);
  console.log(failures.length ? `${failures.length} FAILED` : 'all passed');
  app.exit(failures.length ? 1 : 0);
}
