// Packages dist/app + dist/service into dist/ipk/<id>_<version>_all.ipk with ares-package (devDependency).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DIST, APP_ID, log, fail, run, rmrf } from './lib.mjs';

const app = path.join(DIST, 'app');
const service = path.join(DIST, 'service');
if (!fs.existsSync(path.join(app, 'appinfo.json'))) fail('dist/app is missing (run assemble first)');
const out = path.join(DIST, 'ipk');
rmrf(out);
fs.mkdirSync(out, { recursive: true });

const ares = path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', 'ares-package.js');
if (!fs.existsSync(ares)) fail('@webos-tools/cli is not installed (run npm ci)');
// --no-minify: ares-package's minifier is ES5-only and would choke on (or mangle) the modern bundle
run(process.execPath, [ares, app, service, '-o', out, '--no-minify'], { cwd: ROOT });

const ipk = fs.readdirSync(out).find((f) => f.endsWith('.ipk'));
if (!ipk) fail('no .ipk produced');
const expected = APP_ID + '_1.3.14_all.ipk';
if (ipk !== expected) fail('unexpected ipk name ' + ipk + ' (expected ' + expected + ')');
const size = fs.statSync(path.join(out, ipk)).size;
log('package OK: dist/ipk/' + ipk + ' (' + (size / 1048576).toFixed(2) + ' MiB)');
