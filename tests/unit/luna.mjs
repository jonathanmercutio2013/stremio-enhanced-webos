// T1 / AC-P2a (SPEC 9.2): luna shim success/failure rule, onComplete, subscriptions, lunaTrace ring buffer,
// openExternal always EXTERNAL_BLOCKED. platform.ts is bundled with the repo's esbuild and run against a stub bridge.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { suite, assert, eq } from '../lib/t.mjs';
import { ROOT, ARTIFACTS } from '../lib/paths.mjs';

const esbuild = createRequire(path.join(ROOT, 'package.json'))('esbuild');
const s = suite('luna-unit');
fs.mkdirSync(ARTIFACTS, { recursive: true });
const out = path.join(ARTIFACTS, 'tmp-platform.mjs');
esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src', 'core', 'platform.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent', define: { __ETV_BUILD__: '"1.3.0-beta.2"' } });

// minimal browser globals
globalThis.window = globalThis;
globalThis.document = { addEventListener: () => {} };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/79.0.3945.79' }, configurable: true });
let reply = null, lastCall = null, cancels = 0, multi = null;
globalThis.PalmServiceBridge = function () {
  const self = this; this.onservicecallback = null;
  this.call = (uri, payload) => { lastCall = { uri, payload }; setTimeout(() => { for (const r of (multi || [reply])) self.onservicecallback(typeof r === 'string' ? r : JSON.stringify(r)); }, 0); };
  this.cancel = () => { cancels++; };
};
const mod = await import(pathToFileURL(out).href + '?' + Date.now());
const { lunaRequest, isLunaFailure, createPlatform } = mod;
const call = (resp, opts = {}) => new Promise((resolve) => {
  reply = resp; multi = opts.multi || null;
  const log = { s: 0, f: 0, c: 0 };
  lunaRequest('luna://com.webos.media', { method: 'selectTrack', parameters: { type: 'audio', mediaId: 'm1', index: 1 }, subscribe: !!opts.subscribe,
    onSuccess: () => { log.s++; }, onFailure: () => { log.f++; }, onComplete: () => { log.c++; } });
  setTimeout(() => resolve(log), 40);
});

const V = [
  ['{returnValue:true, errorCode:0, errorText:"No Error"} (uMediaServer success)', { returnValue: true, errorCode: 0, errorText: 'No Error' }, true],
  ['{returnValue:true}', { returnValue: true }, true],
  ['{}', {}, true],
  ['{errorCode:"0"}', { errorCode: '0' }, true],
  ['{returnValue:true, errorCode:0, mediaId:"x", extra:1}', { returnValue: true, errorCode: 0, mediaId: 'x', extra: 1 }, true],
  ['{returnValue:false, errorCode:-1}', { returnValue: false, errorCode: -1 }, false],
  ['{returnValue:false}', { returnValue: false }, false],
  ['{errorCode:-1000, errorText:"x"}', { errorCode: -1000, errorText: 'x' }, false],
  ['{returnValue:true, errorCode:"-1"}', { returnValue: true, errorCode: '-1' }, false],
];
for (const [name, resp, ok] of V) {
  await s.check('AC-P2a-' + (ok ? 'success' : 'failure'), name + ' -> ' + (ok ? 'onSuccess' : 'onFailure'), async () => {
    const r = await call(resp);
    eq([r.s, r.f, r.c], ok ? [1, 0, 1] : [0, 1, 1], 'success/failure/complete counts');
    return JSON.stringify(r);
  });
}
await s.check('AC-P2a-invalid', 'non-JSON response is a failure (onFailure + onComplete)', async () => {
  const r = await call('garbage');
  eq([r.s, r.f, r.c], [0, 1, 1]);
});
await s.check('AC-P2a-rule', 'exported isLunaFailure: non-objects are not failures; returnValue===false or truthy non-"0" errorCode are', () => {
  assert(!isLunaFailure(null) && !isLunaFailure(undefined) && !isLunaFailure('x') && !isLunaFailure(0), 'non-object');
  assert(isLunaFailure({ returnValue: false }) && isLunaFailure({ errorCode: 5 }) && isLunaFailure({ errorCode: 'E' }), 'failures');
  assert(!isLunaFailure({ errorCode: 0 }) && !isLunaFailure({ errorCode: '0' }) && !isLunaFailure({ returnValue: true, errorCode: 0 }), 'successes');
});
await s.check('AC-P2a-oneshot', 'one-shot: onComplete exactly once, bridge cancelled, uri/method/parameters reach the bridge', async () => {
  const c0 = cancels; const r = await call({ returnValue: true, errorCode: 0 });
  eq(r.c, 1); assert(cancels === c0 + 1, 'bridge.cancel not called for one-shot');
  assert(lastCall.uri === 'luna://com.webos.media/selectTrack', lastCall.uri);
  eq(JSON.parse(lastCall.payload), { type: 'audio', mediaId: 'm1', index: 1 });
});
await s.check('AC-P2a-subscription', 'subscription delivers several responses, onComplete per response, subscribe:true sent, not cancelled', async () => {
  const c0 = cancels; const r = await call(null, { subscribe: true, multi: [{ returnValue: true, a: 1 }, { returnValue: true, a: 2 }, { returnValue: false, errorCode: 3 }] });
  eq([r.s, r.f, r.c], [2, 1, 3]); assert(cancels === c0, 'subscription was cancelled');
  assert(JSON.parse(lastCall.payload).subscribe === true, 'subscribe flag missing');
});
await s.check('B2-lunaTrace', 'lunaTrace keeps {t,uri,method,ok,returnValue,errorCode} only (no params/payload), follows the success rule, one-shots only', async () => {
  const p = createPlatform();
  const n0 = p.lunaTrace().length;
  await call({ returnValue: true, errorCode: 0, errorText: 'No Error', secret: 'PAYLOAD-LEAK' });
  await call({ returnValue: false, errorCode: -1 });
  await call(null, { subscribe: true, multi: [{ returnValue: true }] });
  const t = p.lunaTrace(); const last2 = t.slice(-2);
  eq(t.length, Math.min(30, n0 + 2), 'subscription must not be traced');
  assert(last2[0].ok === true && last2[0].method === 'selectTrack' && last2[0].returnValue === true && last2[0].errorCode === 0, JSON.stringify(last2[0]));
  assert(last2[1].ok === false, JSON.stringify(last2[1]));
  eq(Object.keys(last2[0]).sort().join(','), 'errorCode,method,ok,returnValue,t,uri');
  assert(!JSON.stringify(t).includes('PAYLOAD-LEAK') && !JSON.stringify(t).includes('mediaId'), 'trace leaks payload/params');
});
await s.check('B2-ring', 'ring buffer capped at 30 entries, newest last', async () => {
  const p = createPlatform();
  for (let i = 0; i < 40; i++) await new Promise((res) => { reply = { returnValue: true, errorCode: 0 }; multi = null; lunaRequest('luna://x', { method: 'm' + i, onComplete: res }); });
  const t = p.lunaTrace(); eq(t.length, 30); eq(t[29].method, 'm39'); eq(t[0].method, 'm10');
});
await s.check('B2-nobridge', 'without a bridge: async failure, traced ok=false, onFailure + onComplete run', async () => {
  const saved = globalThis.PalmServiceBridge; delete globalThis.PalmServiceBridge;
  try {
    const r = await new Promise((res) => { const l = { f: 0, c: 0 }; lunaRequest('luna://x', { method: 'nb', onFailure: () => l.f++, onComplete: () => { l.c++; setTimeout(() => res(l), 10); } }); });
    eq([r.f, r.c], [1, 1]);
    const t = createPlatform().lunaTrace().slice(-1)[0]; assert(t.method === 'nb' && t.ok === false, JSON.stringify(t));
  } finally { globalThis.PalmServiceBridge = saved; }
});
await s.check('B3-openExternal', 'platform.openExternal always rejects EXTERNAL_BLOCKED, never uses the bridge or window.open; bundle has no applicationManager/browser id', async () => {
  const p = createPlatform(); lastCall = null; let opened = 0; globalThis.open = () => { opened++; };
  for (const u of ['https://example.com', 'stremio:///x', 'magnet:?xt=urn:btih:0', '']) {
    let err = null; try { await p.openExternal(u); } catch (e) { err = e; }
    assert(err && err.code === 'EXTERNAL_BLOCKED', 'url ' + u + ' -> ' + (err && (err.code || err.message)));
  }
  assert(lastCall === null && opened === 0, 'bridge or window.open used');
  assert(!/applicationManager|com\.webos\.app\.browser/.test(fs.readFileSync(out, 'utf8')), 'platform bundle still references applicationManager/browser');
});
await s.check('B6-buildLabel', 'buildLabel is the esbuild define (1.3.0-beta.2)', () => { eq(createPlatform().buildLabel, '1.3.0-beta.2'); });
fs.rmSync(out, { force: true });
s.finish();
