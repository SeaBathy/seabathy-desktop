// Unit tests of the sums: `node test/units.mjs`. Each file in test/units is bundled the way the app
// is (it has the app's data files in it) and run with Node's own test runner.
import { build } from 'esbuild';
import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';

const out = mkdtempSync(join(tmpdir(), 'seabathy-units-'));
const entryPoints = readdirSync('test/units').filter((f) => f.endsWith('.js')).map((f) => join('test/units', f));
// The app's modules look for their window; the sums tested here never use it.
await build({ entryPoints, bundle: true, format: 'esm', platform: 'node', outdir: out, outExtension: { '.js': '.mjs' }, banner: { js: 'globalThis.window ??= globalThis;' }, loader: { '.txt': 'text', '.geojson': 'json' }, logLevel: 'warning' });
const { status } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...readdirSync(out).map((f) => join(out, f))], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(status);
