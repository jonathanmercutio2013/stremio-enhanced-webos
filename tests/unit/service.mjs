// webOS service unit tests (AC-S1, AC-S2) against webos/service/fetcher.js with injected https/lookup, plus one
// real-network run for AC-S1 (Dual Subtitles GitHub release asset, 302 -> objects host).
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import path from 'node:path';
import { suite, assert, eq } from '../lib/t.mjs';
import { ROOT } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const fetcher = require(path.join(ROOT, 'webos', 'service', 'fetcher.js'));
const s = suite('service');
const MiB = 1024 * 1024;

/** Fake https module. route(opts, resolvedAddress) -> {status, headers, chunks[], hang?}. It honours opts.lookup like Node. */
function fakeHttps(route, log = []) {
  return {
    request(opts, cb) {
      const req = new EventEmitter();
      req.destroyed = false;
      req.destroy = () => { req.destroyed = true; };
      req.end = () => {
        const run = (err, addr) => {
          if (err) { setImmediate(() => req.emit('error', err)); return; }
          const spec = route(opts, addr);
          log.push({ host: opts.hostname, port: opts.port, path: opts.path, headers: opts.headers, addr });
          if (spec.hang) return;
          const res = new EventEmitter();
          res.statusCode = spec.status;
          res.headers = spec.headers || {};
          res.resume = () => {};
          setImmediate(() => {
            cb(res);
            setImmediate(() => { for (const c of spec.chunks || []) { if (req.destroyed) break; res.emit('data', Buffer.isBuffer(c) ? c : Buffer.from(c)); } if (!req.destroyed) res.emit('end'); });
          });
        };
        if (typeof opts.lookup === 'function') opts.lookup(opts.hostname, {}, (e, a) => run(e, a));
        else run(null, opts.hostname);
      };
      return req;
    },
  };
}
const dnsPublic = (h, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } cb(null, o && o.all ? [{ address: '93.184.216.34', family: 4 }] : '93.184.216.34', 4); };
const mk = (route, extra = {}) => { const log = []; const h = fetcher.createHandlers({ https: fakeHttps(route, log), lookup: extra.lookup || dnsPublic, ...extra }); return { h, log }; };
const ok200 = (body = '/** @name x */', headers = {}) => ({ status: 200, headers: { 'content-type': 'text/plain', ...headers }, chunks: [body] });

// ---- AC-S1 -----------------------------------------------------------------------------------------------------
await s.check('AC-S1a', 'real network: fetchText downloads the Dual Subtitles release asset (follows the 302) and returns the correct sha256', async () => {
  const reg = await (await fetch('https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-registry/refs/heads/main/registry.json')).json();
  const dual = reg.plugins.find((p) => p.name === 'Dual Subtitles');
  assert(dual && /github\.com\/.*\/releases\/download\//.test(dual.download), 'registry entry not found / not a release URL: ' + JSON.stringify(dual));
  const h = fetcher.createHandlers();
  const r = await h.fetchText({ url: dual.download });
  assert(r.returnValue === true, 'returnValue false: ' + JSON.stringify(r).slice(0, 300));
  assert(r.status === 200, 'status ' + r.status);
  assert(new URL(r.finalUrl).host !== 'github.com', 'did not follow the redirect: ' + r.finalUrl);
  const ref = Buffer.from(await (await fetch(dual.download)).arrayBuffer());
  eq(r.sha256, crypto.createHash('sha256').update(ref).digest('hex'), 'sha256 mismatch vs independent download');
  eq(r.bytes, ref.length);
  assert(r.text.includes('@name'), 'metadata block not in text');
  return `status ${r.status} bytes ${r.bytes} sha256 ${r.sha256} finalUrl host ${new URL(r.finalUrl).host}; contentType ${r.contentType}`;
});
await s.check('AC-S1b', 'ping returns service id', async () => {
  const r = await fetcher.createHandlers().ping();
  assert(r.returnValue === true && r.service === 'io.github.jonathanmercutio2013.stremioenhancedtv.service', JSON.stringify(r));
  return JSON.stringify(r);
});
await s.check('AC-S1c', '302 then 200 (stub): follows redirect, returns sha256 of the final body, relative Location works', async () => {
  const body = 'hello /** @name a */';
  const { h, log } = mk((o) => (o.path === '/a' ? { status: 302, headers: { location: '/b?x=1' } } : ok200(body)));
  const r = await h.fetchText({ url: 'https://example.com/a' });
  assert(r.returnValue, JSON.stringify(r));
  eq(r.sha256, crypto.createHash('sha256').update(body).digest('hex'));
  eq(r.finalUrl, 'https://example.com/b?x=1');
  return `${log.length} hops`;
});
await s.check('AC-S1d', 'requests carry no cookies/authorization, generic UA, identity encoding', async () => {
  const { h, log } = mk(() => ok200());
  await h.fetchText({ url: 'https://example.com/a.js' });
  const hd = Object.fromEntries(Object.entries(log[0].headers).map(([k, v]) => [k.toLowerCase(), v]));
  assert(!hd.cookie && !hd.authorization && !hd['proxy-authorization'], 'auth/cookie header sent');
  eq(hd['user-agent'], 'StremioEnhancedTV-ModFetcher');
  return JSON.stringify(hd);
});

// ---- AC-S2 -----------------------------------------------------------------------------------------------------
for (const u of ['http://example.com/a.plugin.js', 'ftp://example.com/a', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi', 'gopher://example.com/']) {
  await s.check('AC-S2a', 'rejects non-https URL ' + u, async () => {
    const { h, log } = mk(() => ok200());
    const r = await h.fetchText({ url: u });
    assert(r.returnValue === false && r.errorCode === 'NOT_HTTPS', JSON.stringify(r));
    assert(log.length === 0, 'a request was made');
    return r.errorCode;
  });
}
for (const u of ['https://user:pw@example.com/a', 'https://example.com@127.0.0.1/a']) {
  await s.check('AC-S2a', 'rejects credentials / userinfo trick ' + u, async () => {
    const { h, log } = mk(() => ok200());
    const r = await h.fetchText({ url: u });
    assert(r.returnValue === false && !log.some((l) => l.host === '127.0.0.1'), JSON.stringify(r) + ' ' + JSON.stringify(log));
    return r.errorCode;
  });
}
for (const bad of [undefined, null, 5, {}, '', 'x'.repeat(2100)]) {
  await s.check('AC-S2a', 'bad payload url ' + String(bad).slice(0, 20), async () => {
    const { h } = mk(() => ok200());
    const r = await h.fetchText({ url: bad });
    assert(r.returnValue === false, JSON.stringify(r));
    const r2 = await h.fetchText(undefined);
    assert(r2.returnValue === false, 'undefined payload not handled');
    return r.errorCode;
  });
}
const PRIVATE_URLS = [
  'https://127.0.0.1/a', 'https://127.1/a', 'https://0x7f.0.0.1/a', 'https://2130706433/a', 'https://0177.0.0.1/a', 'https://0x7f000001/a',
  'https://10.0.0.1/a', 'https://10.255.255.255/a', 'https://172.16.0.1/a', 'https://172.31.255.255/a', 'https://192.168.1.1/a',
  'https://169.254.169.254/latest/meta-data', 'https://100.64.0.1/a', 'https://100.127.255.255/a', 'https://0.0.0.0/a', 'https://224.0.0.1/a', 'https://240.0.0.1/a', 'https://255.255.255.255/a',
  'https://192.0.0.1/a', 'https://198.18.0.1/a', 'https://192.0.2.1/a',
  'https://[::1]/a', 'https://[::]/a', 'https://[::ffff:127.0.0.1]/a', 'https://[::ffff:7f00:1]/a', 'https://[::ffff:10.0.0.1]/a', 'https://[fe80::1]/a', 'https://[fc00::1]/a', 'https://[fd12:3456::1]/a', 'https://[ff02::1]/a',
  'https://[64:ff9b::7f00:1]/a', 'https://[2002:7f00:1::]/a',
  'https://localhost/a', 'https://localhost./a', 'https://foo.localhost/a', 'https://LOCALHOST/a', 'https://metadata.google.internal/a', 'https://intranet/a', 'https://printer.local/a', 'https://svc.internal/a',
];
for (const u of PRIVATE_URLS) {
  await s.check('AC-S2b', 'blocks private/loopback target literal ' + u, async () => {
    const { h, log } = mk(() => ok200()); // public DNS stub: only the literal/hostname rules can catch these
    const r = await h.fetchText({ url: u });
    assert(r.returnValue === false, 'NOT BLOCKED: ' + JSON.stringify(r).slice(0, 200));
    assert(!log.length, 'connection attempted: ' + JSON.stringify(log));
    return r.errorCode;
  });
}
for (const [label, addrs] of [['10.0.0.5', ['10.0.0.5']], ['loopback', ['127.0.0.1']], ['link-local', ['169.254.169.254']], ['CGNAT', ['100.64.1.1']], ['IPv6 ULA', ['fd00::1']], ['mixed public+private', ['93.184.216.34', '192.168.0.9']], ['IPv4-mapped loopback', ['::ffff:127.0.0.1']]]) {
  await s.check('AC-S2b', 'blocks hostname that DNS-resolves to private (' + label + ')', async () => {
    const { h, log } = mk(() => ok200(), { lookup: (host, o, cb) => { if (typeof o === 'function') cb = o; cb(null, addrs.map((a) => ({ address: a, family: a.includes(':') ? 6 : 4 }))); } });
    const r = await h.fetchText({ url: 'https://evil.example.com/a.js' });
    assert(r.returnValue === false && r.errorCode === 'BLOCKED_ADDRESS', JSON.stringify(r));
    assert(!log.length, 'connection made to blocked address');
    return r.errorCode;
  });
}
await s.check('AC-S2b', 'allows ordinary public targets (sanity: not over-blocking)', async () => {
  for (const u of ['https://example.com/a', 'https://raw.githubusercontent.com/x/y/z.js', 'https://1.1.1.1/a', 'https://[2606:4700:4700::1111]/a', 'https://172.15.0.1/a', 'https://172.32.0.1/a', 'https://100.63.255.255/a', 'https://100.128.0.1/a']) {
    const { h } = mk(() => ok200());
    const r = await h.fetchText({ url: u });
    assert(r.returnValue === true, 'wrongly blocked ' + u + ': ' + JSON.stringify(r));
  }
  return '8 public targets allowed';
});
await s.check('AC-S2b', 'redirect to a private IP / to a host resolving private is blocked', async () => {
  for (const loc of ['https://127.0.0.1/x', 'https://169.254.169.254/x', 'https://[::1]/x', 'https://localhost/x']) {
    const { h } = mk((o) => (o.hostname === 'example.com' ? { status: 302, headers: { location: loc } } : ok200()));
    const r = await h.fetchText({ url: 'https://example.com/a' });
    assert(r.returnValue === false && r.errorCode === 'BLOCKED_ADDRESS', loc + ' -> ' + JSON.stringify(r));
  }
  const { h } = mk((o) => (o.hostname === 'example.com' ? { status: 302, headers: { location: 'https://rebind.test/x' } } : ok200()), { lookup: (host, o, cb) => { if (typeof o === 'function') cb = o; cb(null, [{ address: host === 'rebind.test' ? '10.1.1.1' : '93.184.216.34', family: 4 }]); } });
  const r = await h.fetchText({ url: 'https://example.com/a' });
  assert(r.returnValue === false && r.errorCode === 'BLOCKED_ADDRESS', JSON.stringify(r));
  return 'ok';
});
await s.check('AC-S2c', 'redirect to http: is rejected (NOT_HTTPS); non-https scheme redirects too', async () => {
  for (const loc of ['http://example.com/x', 'ftp://example.com/x', 'file:///etc/passwd']) {
    const { h } = mk((o) => (o.path === '/a' ? { status: 301, headers: { location: loc } } : ok200()));
    const r = await h.fetchText({ url: 'https://example.com/a' });
    assert(r.returnValue === false && r.errorCode === 'NOT_HTTPS', loc + ' -> ' + JSON.stringify(r));
  }
  return 'ok';
});
await s.check('AC-S2d', 'exactly 5 redirects succeed, 6 redirects fail with TOO_MANY_REDIRECTS', async () => {
  const chain = (n) => (o) => { const i = parseInt(o.path.slice(1), 10); return i < n ? { status: 302, headers: { location: '/' + (i + 1) } } : ok200(); };
  const r5 = await mk(chain(5)).h.fetchText({ url: 'https://example.com/0' });
  assert(r5.returnValue === true, '5 redirects should pass: ' + JSON.stringify(r5));
  const r6 = await mk(chain(6)).h.fetchText({ url: 'https://example.com/0' });
  assert(r6.returnValue === false && r6.errorCode === 'TOO_MANY_REDIRECTS', '6 redirects: ' + JSON.stringify(r6));
  const loop = await mk(() => ({ status: 302, headers: { location: '/loop' } })).h.fetchText({ url: 'https://example.com/loop' });
  assert(loop.returnValue === false && loop.errorCode === 'TOO_MANY_REDIRECTS', 'redirect loop: ' + JSON.stringify(loop));
  return 'ok';
});
await s.check('AC-S2e', 'body over 2 MiB rejected (declared content-length, and streamed without length); exactly 2 MiB accepted', async () => {
  const big = Buffer.alloc(2 * MiB + 1, 0x61);
  const r1 = await mk(() => ({ status: 200, headers: { 'content-length': String(big.length) }, chunks: [big] })).h.fetchText({ url: 'https://example.com/a' });
  assert(r1.returnValue === false && r1.errorCode === 'TOO_LARGE', 'declared: ' + JSON.stringify(r1).slice(0, 200));
  const chunks = []; for (let i = 0; i < 40; i++) chunks.push(Buffer.alloc(64 * 1024, 0x61));
  const r2 = await mk(() => ({ status: 200, headers: {}, chunks })).h.fetchText({ url: 'https://example.com/a' });
  assert(r2.returnValue === false && r2.errorCode === 'TOO_LARGE', 'streamed (2.5MiB, no length): ' + JSON.stringify(r2).slice(0, 200));
  const lie = await mk(() => ({ status: 200, headers: { 'content-length': '10' }, chunks })).h.fetchText({ url: 'https://example.com/a' });
  assert(lie.returnValue === false && lie.errorCode === 'TOO_LARGE', 'lying content-length: ' + JSON.stringify(lie).slice(0, 200));
  const exact = Buffer.alloc(2 * MiB, 0x61);
  const r3 = await mk(() => ({ status: 200, headers: {}, chunks: [exact] })).h.fetchText({ url: 'https://example.com/a' });
  assert(r3.returnValue === true && r3.bytes === 2 * MiB, 'exactly 2 MiB: ' + JSON.stringify(r3).slice(0, 200));
  const r4 = await mk(() => ({ status: 200, headers: {}, chunks: [Buffer.alloc(2 * MiB + 1, 0x61)] })).h.fetchText({ url: 'https://example.com/a' });
  assert(r4.returnValue === false && r4.errorCode === 'TOO_LARGE', '2 MiB + 1: ' + JSON.stringify(r4).slice(0, 200));
  return 'declared/streamed/lying/exact/+1 all behave';
});
await s.check('AC-S2f', 'non-2xx -> HTTP with status; binary (NUL) body -> NOT_TEXT; timeout -> TIMEOUT', async () => {
  const r404 = await mk(() => ({ status: 404, headers: {}, chunks: ['nope'] })).h.fetchText({ url: 'https://example.com/a' });
  assert(r404.returnValue === false && r404.errorCode === 'HTTP' && r404.status === 404, JSON.stringify(r404));
  const bin = await mk(() => ({ status: 200, headers: {}, chunks: [Buffer.from([0x68, 0, 0x69])] })).h.fetchText({ url: 'https://example.com/a' });
  assert(bin.returnValue === false && bin.errorCode === 'NOT_TEXT', JSON.stringify(bin));
  const t0 = Date.now();
  const to = await mk(() => ({ hang: true }), { timeoutMs: 300 }).h.fetchText({ url: 'https://example.com/a' });
  assert(to.returnValue === false && to.errorCode === 'TIMEOUT' && Date.now() - t0 < 2000, JSON.stringify(to));
  return 'ok';
});
await s.check('AC-S2g', 'default total timeout is 15 s and cap 2 MiB, 5 redirects (constants exported)', () => {
  eq([fetcher.TIMEOUT_MS, fetcher.MAX_BYTES, fetcher.MAX_REDIRECTS], [15000, 2 * MiB, 5]);
});
await s.check('AC-S2h', 'concurrency limit: the 5th simultaneous request is refused (BUSY)', async () => {
  const { h } = mk(() => ({ hang: true }), { timeoutMs: 400 });
  const ps = Array.from({ length: 6 }, () => h.fetchText({ url: 'https://example.com/a' }));
  const rs = await Promise.all(ps);
  const busy = rs.filter((r) => r.errorCode === 'BUSY').length;
  assert(busy >= 1, 'no BUSY among ' + JSON.stringify(rs.map((r) => r.errorCode)));
  return JSON.stringify(rs.map((r) => r.errorCode));
});
await s.check('AC-S2i', 'connection uses the validated address (DNS-rebinding: lookup result is what is connected to)', async () => {
  let calls = 0;
  const { h, log } = mk(() => ok200(), { lookup: (host, o, cb) => { if (typeof o === 'function') cb = o; calls++; cb(null, [{ address: calls === 1 ? '93.184.216.34' : '127.0.0.1', family: 4 }]); } });
  const r = await h.fetchText({ url: 'https://example.com/a' });
  assert(r.returnValue === true, JSON.stringify(r));
  eq(log[0].addr, '93.184.216.34');
  return 'connected address ' + log[0].addr + ', lookup calls ' + calls;
});
await s.check('AC-S2j', 'handler errors never leak internals and never reject (createHandlers contract)', async () => {
  const h = fetcher.createHandlers({ https: { request() { throw new Error('boom /secret/path'); } }, lookup: dnsPublic });
  const r = await h.fetchText({ url: 'https://example.com/a' });
  assert(r.returnValue === false && !/secret/.test(JSON.stringify(r)), JSON.stringify(r));
  return JSON.stringify(r);
});
s.finish();
