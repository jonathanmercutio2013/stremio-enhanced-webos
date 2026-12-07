// Checks for the rebuilt stremio-core-web (SPEC B-WASM): MVP-only features, no externref, same public API as the npm package.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { ROOT, fail, log } from './lib.mjs';

const req = createRequire(path.join(ROOT, 'package.json'));

// Features Chromium 79 supports (bulk-memory 75, sign-ext 74, nontrapping fp-to-int 75, mutable-globals 74). NOT reference-types (96), multi-value (85).
export const ALLOWED = { reference_types: false, multi_value: false, bulk_memory: true, sat_float_to_int: true, sign_extension: true, mutable_globals: true };

/** Validates `buf` under the Chromium 79 feature set and asserts there is no externref / table op. Returns a summary. */
export async function assertChromium79Wasm(buf, label) {
  const wabt = await req('wabt')();
  let mod;
  try {
    mod = wabt.readWasm(buf, ALLOWED);
    mod.validate();
  } catch (e) {
    fail(label + ': wasm needs post-Chromium-79 features (reference-types / multi-value): ' + String(e.message).split('\n').slice(0, 2).join(' '));
  }
  const wat = mod.toText({});
  for (const bad of ['externref', 'table.get', 'table.set', 'table.grow', 'v128', 'return_call']) {
    if (wat.includes(bad)) fail(label + ': wasm contains ' + bad);
  }
  const m = new WebAssembly.Module(buf);
  const imps = WebAssembly.Module.imports(m).filter((i) => i.kind === 'function').length;
  return { bytes: buf.length, imports: imps, exports: WebAssembly.Module.exports(m).length, bulkMemoryOps: (wat.match(/memory\.(copy|fill)/g) || []).length };
}

const globExports = (js) => [...js.matchAll(/exports\.(\w+)\s*=/g)].map((m) => m[1]).sort();
const wasmPublic = (buf) => WebAssembly.Module.exports(new WebAssembly.Module(buf)).map((e) => e.name).filter((n) => !n.startsWith('__')).sort();

/** The rebuilt core must expose the same public API as the npm package (bridge.js / worker.js reused byte-for-byte). */
export function diffAgainstNpm(npmDir, coreDir) {
  const read = (d, f) => fs.readFileSync(path.join(d, f));
  for (const f of ['bridge.js', 'worker.js']) {
    if (!read(npmDir, f).equals(read(coreDir, f))) fail('rebuilt core: ' + f + ' differs from the npm package');
  }
  const a = globExports(read(npmDir, 'stremio_core_web.js').toString('utf8'));
  const b = globExports(read(coreDir, 'stremio_core_web.js').toString('utf8'));
  if (JSON.stringify(a) !== JSON.stringify(b)) fail('rebuilt core: glue exports differ. npm=' + a + ' new=' + b);
  const wa = wasmPublic(read(npmDir, 'stremio_core_web_bg.wasm'));
  const wb = wasmPublic(read(coreDir, 'stremio_core_web_bg.wasm'));
  if (JSON.stringify(wa) !== JSON.stringify(wb)) fail('rebuilt core: wasm public exports differ. npm=' + wa + ' new=' + wb);
  log('core API identical to npm: glue exports [' + a.join(',') + '], ' + wa.length + ' public wasm exports, bridge.js/worker.js byte-identical');
}

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Extracts the inlined data-URL wasm modules from a JS bundle. */
export function inlinedWasm(js) {
  const out = [];
  const re = /data:application\/wasm;base64,([A-Za-z0-9+/=]+)/g;
  let m;
  while ((m = re.exec(js))) out.push(Buffer.from(m[1], 'base64'));
  return out;
}
