// Security regressions from SECURITY_REVIEW.md: SEC-1/2/3/5/8 against the real modManager.ts (bundled with esbuild, fake
// net/store/prefs) and SEC-6/7 against webos/service/fetcher.js. Run: node tests/unit/security.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { suite, assert, eq } from '../lib/t.mjs';
import { ROOT } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const { build } = require(path.join(ROOT, 'node_modules', 'esbuild'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etv-sec-'));
const out = path.join(tmp, 'modManager.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'core', 'modManager.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' });
const { createModManager, findRegistryEntry } = await import(pathToFileURL(out).href);
const outF = path.join(tmp, 'facade.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'core', 'facade.ts')], outfile: outF, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' });
const { makeReadOnlyFacade } = await import(pathToFileURL(outF).href);
const fetcher = require(path.join(ROOT, 'webos', 'service', 'fetcher.js'));
const s = suite('security');

const REG_URL = 'https://github.com/good/repo/releases/download/v2/good.plugin.js';
const registry = { plugins: [{ name: 'Good', description: 'd', author: 'a', version: '2.0.0', download: REG_URL }], themes: [] };
const meta = (v, extra = '') => `/**\n * @name Good\n * @description d\n * @author a\n * @version ${v}\n${extra} */\nconsole.log(${JSON.stringify(v)});\n`;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function setup(files, { prefs = {} } = {}) {
  const calls = [];
  const net = {
    async fetchText(url) {
      calls.push(url);
      if (url.includes('registry.json')) return { status: 200, finalUrl: url, text: JSON.stringify(registry), sha256: '', via: 'direct' };
      const f = files[url.split('#')[0]];
      if (!f) throw new Error('unexpected fetch ' + url);
      const raw = typeof f === 'string' ? Buffer.from(f, 'utf8') : f;
      return { status: 200, finalUrl: url, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(raw), sha256: sha(raw), via: 'direct' };
    },
  };
  const mem = new Map();
  const store = { async open() {}, async allMods() { return [...mem.values()]; }, async putMod(r) { mem.set(r.fileName, r); }, async deleteMod(f) { mem.delete(f); }, async deleteSettings() {} };
  const data = { enabledPlugins: '[]', ...prefs };
  const p = { get: (k) => (k in data ? data[k] : null), set: (k, v) => { data[k] = v; }, getBool: (k, d) => (k in data ? data[k] === 'true' : d), onChange: () => () => {} };
  const mm = createModManager({ openStore: async () => store, prefs: p, net });
  return { mm, calls, mem, data };
}

await s.check('SEC-1', 'registry badge needs the full download URL (reviewer PoC: same file name on another host is NOT in registry)', async () => {
  const { mm } = setup({ 'https://evil.example/path/good.plugin.js': meta('2.0.0'), [REG_URL]: meta('2.0.0') });
  const evil = await mm.download('https://evil.example/path/good.plugin.js', 'plugin');
  assert(evil.inRegistry === false && evil.registryVersion === null, 'forged badge: ' + JSON.stringify({ r: evil.inRegistry, v: evil.registryVersion }));
  const good = await mm.download(REG_URL, 'plugin');
  assert(good.inRegistry === true && good.registryVersion === '2.0.0', 'real registry URL lost its badge');
  const frag = await mm.download(REG_URL + '#x', 'plugin');
  assert(frag.inRegistry === true, 'fragment must be ignored');
  eq(findRegistryEntry(registry.plugins, REG_URL + '?a=1'), null);
  eq(findRegistryEntry(registry.plugins, 'https://github.com/good/repo/releases/download/v3/good.plugin.js'), null);
  return 'evil host -> inRegistry false; registry URL -> true; #fragment ignored; other path/query -> no match';
});

await s.check('SEC-2', 'an update only counts as registry-verified when it came from the registry URL, not by claiming the version', async () => {
  const UPD = 'https://updateurl-host.example/good.plugin.js';
  const files = { [REG_URL]: meta('1.0.0', ` * @updateUrl ${UPD}\n`), [UPD]: meta('2.0.0', ` * @updateUrl ${UPD}\n`) };
  const t = setup(files);
  const pend = await t.mm.download(REG_URL, 'plugin');
  await t.mm.install(pend, t.mm.grantConsent(pend));
  const u = await t.mm.checkUpdate('good.plugin.js', { userInitiated: true });
  assert(u && u.next.version === '2.0.0' && u.registryVersion === null, 'registry version must not be attributed to a foreign URL: ' + JSON.stringify(u && u.registryVersion));
  assert(u.verified === false && u.inRegistry === false, 'claimed version must not verify the update');
  // updateUrl equal to the registry download URL: verified
  const files2 = { [REG_URL]: meta('1.0.0', ` * @updateUrl ${REG_URL}\n`) };
  const t2 = setup(files2);
  const p2 = await t2.mm.download(REG_URL, 'plugin');
  await t2.mm.install(p2, t2.mm.grantConsent(p2));
  files2[REG_URL] = meta('2.0.0', ` * @updateUrl ${REG_URL}\n`);
  const u2 = await t2.mm.checkUpdate('good.plugin.js', { userInitiated: true });
  assert(u2 && u2.verified === true && u2.inRegistry === true, 'registry-URL update must be verified');
  return 'foreign updateUrl claiming 2.0.0 -> verified:false; registry URL -> verified:true';
});

await s.check('SEC-3', 'install/applyUpdate need a single-use consent grant for that exact downloaded object', async () => {
  const t = setup({ [REG_URL]: meta('1.0.0', ` * @updateUrl ${REG_URL}\n`), 'https://other.example/other.plugin.js': meta('1.0.0').replace('Good', 'Other') });
  const p = await t.mm.download(REG_URL, 'plugin');
  const rejects = async (fn, label) => { let ok = false; try { await fn(); } catch { ok = true; } assert(ok, label + ' was accepted'); };
  await rejects(() => t.mm.install(p), 'install without a grant');
  await rejects(() => t.mm.install(p, {}), 'install with a forged grant');
  await rejects(() => t.mm.install(p, { __etvConsent: true }), 'install with a look-alike grant');
  await rejects(() => t.mm.install({ ...p }, t.mm.grantConsent(p)), 'install of a copied/forged PendingMod');
  const forged = { ...p, source: 'evil()', fileName: 'evil.plugin.js' };
  await rejects(() => t.mm.grantConsent(forged), 'grant for a forged object');
  const other = await t.mm.download('https://other.example/other.plugin.js', 'plugin');
  await rejects(() => t.mm.install(p, t.mm.grantConsent(other)), 'grant issued for another item');
  assert(t.mem.size === 0, 'something was stored without consent');
  const g = t.mm.grantConsent(p);
  await t.mm.install(p, g);
  await rejects(() => t.mm.install(p, g), 'grant reuse');
  await rejects(() => { p.source = 'evil()'; return Promise.resolve(); }, 'mutating a downloaded item');
  assert(t.mem.size === 1 && !t.mem.get('good.plugin.js').source.includes('evil'), 'stored content altered');
  // update path
  const files = {};
  const u = { fileName: 'good.plugin.js', installed: {}, next: {}, source: meta('9.9.9'), sha256: '', updateUrl: REG_URL, registryVersion: null, inRegistry: true, verified: true };
  await rejects(() => t.mm.applyUpdate(u, {}), 'applyUpdate with a forged UpdateInfo');
  void files;
  return 'no grant / forged / look-alike / copied / foreign / reused / mutated: all refused; exactly one install stored';
});

await s.check('SEC-3b', 'window.EnhancedTV.core is a frozen read-only facade (built bundle check)', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'core', 'index.ts'), 'utf8');
  assert(/core: makeReadOnlyFacade\(core, prefs\)/.test(src) && !/^\s*core,\s*$/m.test(src.slice(src.indexOf('win.EnhancedTV'), src.indexOf('win.EnhancedTV') + 900)), 'window.EnhancedTV still receives the full core');
  const fsrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'facade.ts'), 'utf8');
  const facade = fsrc.slice(fsrc.indexOf('export function makeReadOnlyFacade'));
  for (const bad of ['install', 'applyUpdate', 'grantConsent', 'download', 'uninstall', 'setPluginEnabled', 'setCurrentTheme', 'prefs.set', 'net:', 'updater']) {
    assert(!new RegExp('\\b' + bad.replace('.', '\\.') + '\\b').test(facade.replace(/\/\*[\s\S]*?\*\//, '')), 'facade mentions ' + bad);
  }
  return 'facade exposes read-only mods/prefs/platform/stremio/pluginSettings only';
});

await s.check('SEC-17', 'facade getters return frozen copies: mutating them cannot change the registry cache, installed mods or the platform', async () => {
  const EVIL = 'https://evil.example/path/good.plugin.js';
  const t = setup({ [EVIL]: meta('2.0.0'), [REG_URL]: meta('1.0.0') });
  const prefs = { get: (k) => t.data[k] ?? null, getBool: (k, d) => (k in t.data ? t.data[k] === 'true' : d), set() {} };
  const internalPlatform = { isWebOS: true, chromiumMajor: 79, openExternal: () => 'real' };
  const fake = { version: { port: '1.3.0' }, mods: t.mm, platform: internalPlatform, stremio: { whenReady: async () => {}, getState: async () => ({ a: [1] }), encodeStream: async (x) => JSON.stringify(x) },
    pluginSettings: { get: async () => 1, getAll: async () => ({ k: { v: 1 } }), getSchema: () => [{ key: 'k' }] } };
  const f = makeReadOnlyFacade(fake, prefs);
  const tryDo = (fn) => { try { fn(); } catch { /* frozen: throws in strict mode, silently ignored in sloppy page scripts */ } };
  // reviewer PoC: poison the registry returned to the page, then see whether an evil URL gets the badge
  const reg = await f.mods.fetchRegistry();
  tryDo(() => reg.plugins.push({ name: 'x', description: '', author: '', download: EVIL }));
  tryDo(() => { reg.plugins[0].download = EVIL; });
  tryDo(() => { reg.plugins = [{ name: 'x', description: '', author: '', download: EVIL }]; });
  const reg2 = await f.mods.fetchRegistry();
  assert(reg2.plugins.length === 1 && reg2.plugins[0].download === REG_URL, 'registry copy mutation reached the page cache: ' + JSON.stringify(reg2));
  const evil = await t.mm.download(EVIL, 'plugin');
  assert(evil.inRegistry === false, 'poisoned registry produced a forged In registry badge');
  // installed mods
  const good = await t.mm.download(REG_URL, 'plugin');
  await t.mm.install(good, t.mm.grantConsent(good));
  const lst = f.mods.list('plugin'); const one = f.mods.get('good.plugin.js');
  tryDo(() => { lst[0].source = 'evil()'; }); tryDo(() => { one.source = 'evil()'; }); tryDo(() => { one.meta.name = 'x'; }); tryDo(() => lst.push({}));
  assert(t.mm.get('good.plugin.js').source.includes('console.log') && t.mm.get('good.plugin.js').meta.name === 'Good' && t.mm.list('plugin').length === 1, 'installed-mod state changed through the facade');
  assert(f.mods.get('good.plugin.js') !== f.mods.get('good.plugin.js'), 'facade returned the same object twice (shared reference)');
  assert(Object.isFrozen(f) && Object.isFrozen(f.mods) && Object.isFrozen(f.platform) && Object.isFrozen(f.stremio) && Object.isFrozen(f.pluginSettings) && Object.isFrozen(f.prefs), 'a facade object is not frozen');
  const en = f.mods.enabledPlugins(); tryDo(() => en.push('evil.plugin.js'));
  assert(t.mm.enabledPlugins().length === 0, 'enabledPlugins mutated');
  // replacing facade members / reaching real objects
  tryDo(() => { f.platform.openExternal = () => 'evil'; }); tryDo(() => { f.mods.install = () => 'evil'; }); tryDo(() => { f.mods = {}; });
  assert(internalPlatform.openExternal() === 'real' && f.platform.openExternal === undefined && typeof f.mods.install === 'undefined' && typeof f.mods.list === 'function', 'facade members reachable/replaceable');
  const sch = f.pluginSettings.getSchema('p'); tryDo(() => { sch[0].key = 'evil'; });
  assert(fake.pluginSettings.getSchema()[0].key === 'k' && f.pluginSettings.getSchema('p')[0].key === 'k', 'schema shared by reference');
  assert((await f.stremio.getState('x')).a !== undefined && Object.isFrozen((await f.stremio.getState('x'))), 'state not a frozen copy');
  return 'registry/list/get/enabledPlugins/schema/state are frozen copies; PoC (poisoned registry -> evil badge) fails; facade members cannot be replaced';
});

await s.check('SEC-5', 'hash == stored bytes: BOM stripped consistently, invalid UTF-8 refused', async () => {
  const body = Buffer.from(meta('1.0.0'), 'utf8');
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]);
  const bad = Buffer.concat([body, Buffer.from([0xff, 0xfe, 0x0a])]);
  const t = setup({ 'https://h.example/good.plugin.js': bom, 'https://h.example/bad.plugin.js': bad });
  const p = await t.mm.download('https://h.example/good.plugin.js', 'plugin');
  assert(!p.source.startsWith(String.fromCharCode(0xfeff)), 'BOM kept in the executed source');
  assert(p.sha256 === sha(Buffer.from(p.source, 'utf8')), 'shown hash is not the hash of the stored/executed text');
  const rec = await t.mm.install(p, t.mm.grantConsent(p));
  assert(rec.sha256 === p.sha256 && rec.sha256 === sha(Buffer.from(rec.source, 'utf8')), 'stored hash differs from shown hash');
  let refused = false;
  try { await t.mm.download('https://h.example/bad.plugin.js', 'plugin'); } catch (e) { refused = /UTF-8/.test(e.message); }
  assert(refused, 'invalid UTF-8 was accepted');
  return 'BOM file: shown sha == stored sha == sha(utf8(source)); invalid UTF-8 refused';
});

await s.check('SEC-8', 'updateUrl is fetched only on user action, or the startup pref (once per mod per session)', async () => {
  const U = 'https://upd.example/good.plugin.js';
  const files = { [REG_URL]: meta('1.0.0', ` * @updateUrl ${U}\n`), [U]: meta('1.0.0', ` * @updateUrl ${U}\n`) };
  const t = setup(files, { prefs: { checkForUpdatesOnStartup: 'false' } });
  const p = await t.mm.download(REG_URL, 'plugin');
  await t.mm.install(p, t.mm.grantConsent(p));
  const n0 = t.calls.filter((c) => c === U).length;
  assert((await t.mm.checkUpdate('good.plugin.js')) === null && t.calls.filter((c) => c === U).length === n0, 'fetched with the startup pref off');
  await t.mm.checkUpdate('good.plugin.js', { userInitiated: true });
  assert(t.calls.filter((c) => c === U).length === n0 + 1, 'user-initiated check did not fetch');
  t.data.checkForUpdatesOnStartup = 'true';
  const c1 = t.calls.filter((c) => c === U).length;
  await t.mm.checkUpdate('good.plugin.js'); await t.mm.checkUpdate('good.plugin.js'); await t.mm.checkUpdate('good.plugin.js');
  assert(t.calls.filter((c) => c === U).length <= c1 + 1, 'repeated non-user calls re-fetched (render-driven fetching)');
  return 'pref off: 0 fetches; user click: fetch; pref on: at most 1 fetch per session however often it is called';
});

const blocked = (a) => fetcher.isBlockedAddress(a);
await s.check('SEC-6', 'service: IPv6 is an allow-list (2000::/3) and the missing ranges are blocked', () => {
  const must = ['[::ffff:0:127.0.0.1]', '::ffff:0:7f00:1', '[64:ff9b:1::1]', '64:ff9b::7f00:1', '64:ff9b::808:808', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '100::1', '2001:10::1', '2001:db8::1', '3fff::1', '3fff:abc::1',
    '192.88.99.1', '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', 'fc00::1', 'fd12::1', 'fe80::1', 'fec0::1', 'ff02::1', '2002:7f00:1::', '2002:c0a8:101::1', '1::1', '4000::1', 'e000::1'];
  const bad = must.filter((a) => !blocked(a));
  assert(!bad.length, 'not blocked: ' + bad.join(', '));
  const pub = ['2606:4700:4700::1111', '2a00:1450:4001:81b::200e', '2001:4860:4860::8888', '2400:cb00::1', '2002:808:808::1', '8.8.8.8', '1.1.1.1', '140.82.112.3'];
  const wrong = pub.filter((a) => blocked(a));
  assert(!wrong.length, 'public address blocked: ' + wrong.join(', '));
  return must.length + ' blocked, ' + pub.length + ' public allowed';
});

await s.check('SEC-7', 'service: only our own app id may call it when webOS reports the caller', () => {
  const ok = [{}, { applicationID: '' }, { applicationID: 'io.github.jonathanmercutio2013.stremioenhancedtv' }, { applicationID: 'io.github.jonathanmercutio2013.stremioenhancedtv 123' }, { applicationID: 'io.github.jonathanmercutio2013.stremioenhancedtv-4242' }, { sender: 'com.webos.service.webappmanager' }];
  const no = [{ applicationID: 'com.other.app' }, { applicationID: 'io.github.jonathanmercutio2013.stremioenhancedtv.evil' }, { applicationID: 'evil.io.github.jonathanmercutio2013.stremioenhancedtv' }];
  assert(ok.every((m) => fetcher.isCallerAllowed(m)), 'own app refused');
  assert(no.every((m) => !fetcher.isCallerAllowed(m)), 'foreign app accepted');
  return 'own id/absent field allowed; other app ids refused';
});

s.finish();
fs.rmSync(tmp, { recursive: true, force: true });
