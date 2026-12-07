// Tiny Playwright-API facade over puppeteer 2.0.0 (Chromium r706915 = Chromium 79) so the same e2e suites run on webOS 6's engine.
// Only the subset used by tests/lib and tests/e2e is implemented. Enabled with ENGINE=79 (see lib/browser.mjs).
import path from 'node:path';
import { createRequire } from 'node:module';
import { TESTS } from './paths.mjs';

const req = createRequire(path.join(TESTS, 'old-engines', 'pptr79', 'package.json'));
// Chromium 79 cannot parse ?. / ?? that the test page-functions use, so every function is lowered with the repo's esbuild (target chrome79)
// and shipped as an expression string with its (JSON) argument inlined.
const esbuild = createRequire(path.join(TESTS, '..', 'package.json'))('esbuild');
const lower = (src) => esbuild.transformSync('(' + src + ')', { target: 'chrome79' }).code.trim().replace(/;$/, '');
const lit = (a) => (a === undefined ? 'undefined' : JSON.stringify(a));
const callExpr = (fn, arg) => (typeof fn === 'function' ? `(${lower(fn.toString())})(${lit(arg)})` : fn);
const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$');
const MODS = { Control: 'Control', Shift: 'Shift', Alt: 'Alt', Meta: 'Meta' };

class Req { constructor(r) { this.r = r; } url() { return this.r.url(); } method() { return this.r.method(); } headers() { return this.r.headers(); } postData() { return this.r.postData() || null; } failure() { const f = this.r.failure(); return f ? { errorText: f.errorText } : null; } }

class Page {
  constructor(p, ctx) {
    this._p = p; this._ctx = ctx; this.keyboard = this._kb(); this.mouse = p.mouse;
    this._listeners = [];
  }
  _kb() {
    const k = this._p.keyboard;
    return {
      press: async (key) => {
        const parts = key.length > 1 && key.includes('+') ? key.split('+') : [key];
        const mods = parts.slice(0, -1), main = parts[parts.length - 1];
        for (const m of mods) await k.down(MODS[m] || m);
        await k.press(main);
        for (const m of mods.reverse()) await k.up(MODS[m] || m);
      },
      type: (t, o) => k.type(t, o), down: (x) => k.down(x), up: (x) => k.up(x),
    };
  }
  context() { return this._ctx; }
  on(ev, cb) {
    const p = this._p;
    if (ev === 'framenavigated') p.on('framenavigated', (f) => cb({ url: () => f.url(), parentFrame: () => f.parentFrame() }));
    else if (ev === 'console') p.on('console', (m) => cb({ text: () => m.text(), type: () => m.type(), location: () => m.location() || {} }));
    else if (ev === 'pageerror') p.on('pageerror', cb);
    else if (ev === 'request') p.on('request', (r) => cb(new Req(r)));
    else if (ev === 'requestfailed') p.on('requestfailed', (r) => cb(new Req(r)));
    else p.on(ev, cb);
  }
  async goto(url, o = {}) {
    const wu = o.waitUntil === 'commit' ? 'domcontentloaded' : (o.waitUntil || 'load');
    return this._p.goto(url, { waitUntil: wu, timeout: o.timeout ?? 60000 });
  }
  reload(o = {}) { return this._p.reload({ waitUntil: o.waitUntil || 'load', timeout: o.timeout ?? 60000 }); }
  evaluate(fn, arg) { return this._p.evaluate(callExpr(fn, arg)); }
  waitForFunction(fn, arg, o = {}) { return this._p.waitForFunction(callExpr(fn, arg), { timeout: o.timeout ?? 30000, polling: o.polling ?? 'raf' }); }
  // puppeteer 2.0 evaluates waitForSelector in its isolated utility world, where the main-world shadow-root shim does not exist.
  // Poll in the main world instead (document.querySelector there falls back into the #etv-overlay-root shadow tree).
  async waitForSelector(sel, o = {}) {
    const st = o.state || 'visible', timeout = o.timeout ?? 30000, t0 = Date.now();
    const probe = callExpr((sel) => {
      const e = document.querySelector(sel);
      if (!e) return 0;
      const cs = getComputedStyle(e), r = e.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0 ? 2 : 1; // 1 attached, 2 visible
    }, sel);
    for (;;) {
      const v = await this._p.evaluate(probe);
      if (st === 'attached' && v >= 1) return true;
      if (st === 'visible' && v === 2) return true;
      if ((st === 'detached' && v === 0) || (st === 'hidden' && v < 2)) return true;
      if (Date.now() - t0 > timeout) throw new Error(`waiting for selector "${sel}" (${st}) failed: timeout ${timeout}ms exceeded`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  waitForTimeout(ms) { return new Promise((r) => setTimeout(r, ms)); }
  screenshot(o) { return this._p.screenshot(o); }
  setViewportSize({ width, height }) { return this._p.setViewport({ width, height, deviceScaleFactor: 1 }); }
  url() { return this._p.url(); }
  workers() { return this._p.workers(); }
  close() { return this._p.close(); }
}

class Context {
  constructor(browser, ictx, opts) { this._b = browser; this._c = ictx; this._opts = opts; this._init = []; this._routes = []; this._pages = []; }
  async addInitScript(s) { s = esbuild.transformSync(String(s), { target: 'chrome79' }).code; this._init.push(s); for (const p of this._pages) await p.evaluateOnNewDocument(s); }
  async route(glob, handler) { this._routes.push({ re: globRe(glob), handler }); for (const p of this._pages) await this._arm(p); }
  async _arm(p) {
    if (p.__armed || !this._routes.length) return;
    p.__armed = true;
    await p.setRequestInterception(true);
    p.on('request', async (r) => {
      if (r.isNavigationRequest && false) return;
      const m = this._routes.find((x) => x.re.test(r.url()));
      try {
        if (!m) return await r.continue();
        const route = {
          request: () => new Req(r),
          fulfill: ({ status = 200, headers = {}, body = '', contentType }) => r.respond({ status, headers: contentType ? { ...headers, 'content-type': contentType } : headers, body }),
          continue: () => r.continue(), abort: () => r.abort(),
        };
        await m.handler(route);
      } catch { /* request already handled */ }
    });
  }
  // Playwright-style context.on('page'): fires only for pages NOT created by newPage() (popups / window.open / target=_blank).
  on(ev, cb) {
    if (ev !== 'page') return;
    this._b._b.on('targetcreated', async (t) => {
      if (t.type() !== 'page' || t.browserContext() !== this._c || this._creating) return;
      cb({ url: () => t.url() });
    });
  }
  async newPage() {
    this._creating = true;
    try { return await this._newPage(); } finally { setTimeout(() => { this._creating = false; }, 300); }
  }
  async _newPage() {
    const p = await this._c.newPage();
    await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    if (this._opts.userAgent) await p.setUserAgent(this._opts.userAgent);
    for (const s of this._init) await p.evaluateOnNewDocument(s);
    this._pages.push(p);
    await this._arm(p);
    return new Page(p, this);
  }
  async newCDPSession(page) { const s = await page._p.target().createCDPSession(); return { send: (m, a) => s.send(m, a), detach: () => s.detach() }; }
  close() { return this._c.close(); }
}

class Browser {
  constructor(b) { this._b = b; }
  async newContext(opts = {}) { return new Context(this, await this._b.createIncognitoBrowserContext(), opts); }
  version() { return this._b.version(); }
  close() { return this._b.close(); }
}

export async function launch79({ args = [] } = {}) {
  const puppeteer = req('puppeteer');
  const b = await puppeteer.launch({ headless: true, defaultViewport: null, args: ['--no-sandbox', '--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required', ...args] });
  return new Browser(b);
}
