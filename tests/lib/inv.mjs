// INV-SB monitor (SPEC 9.3): no new page/tab, main-frame URL changes only in its hash, no applicationManager luna call,
// the native window.open is never reached. Plus the shared webOS emulation init script and small helpers.
export const WEBOS_UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 WebAppManager';

// Runs before the app scripts: counts calls that reach the native window.open (the sandbox replaces it afterwards and must never call it).
export const INV_INIT = `(function(){
  window.__nativeOpen = 0; window.__lunaCalls = window.__lunaCalls || [];
  var o = window.open; window.open = function(){ window.__nativeOpen++; return null; };
  try { localStorage.getItem('enhancedtv.uiScale') || localStorage.setItem('enhancedtv.uiScale','1'); } catch(e){}
})();`;

// A fake uMediaServer: every com.webos.media call answers like the TV does (returnValue:true, errorCode:0).
export const FAKE_BRIDGE = `
  window.__lunaCalls = window.__lunaCalls || [];
  window.PalmServiceBridge = function () { var self = this; this.onservicecallback = null;
    this.call = function (uri, payload) {
      window.__lunaCalls.push({ uri: String(uri), payload: String(payload) });
      var u = String(uri), reply;
      if (u.indexOf('com.webos.media/') >= 0) reply = { returnValue: true, errorCode: 0, errorText: 'No Error' };
      else if (/applicationManager/.test(u)) reply = { returnValue: true };
      else reply = { returnValue: false, errorCode: -1, errorText: 'not emulated' };
      setTimeout(function(){ if (self.onservicecallback) self.onservicecallback(JSON.stringify(reply)); }, 5);
    };
    this.cancel = function () {}; };
  window.PalmSystem = window.PalmSystem || { identifier: 'io.github.jonathanmercutio2013.stremioenhancedtv', launchParams: '{}', platformBack: function () {}, activate: function () {}, deactivate: function () {}, setWindowProperty: function () {}, addBannerMessage: function () {}, show: function () {}, hide: function () {}, keyboardShow: function () {}, keyboardHide: function () {} };
`;

export function monitor(context, page, appUrl) {
  const base = appUrl.split('#')[0];
  const m = { newPages: [], navs: [], violations: [] };
  context.on('page', (p) => { m.newPages.push(p.url()); });
  page.on('framenavigated', (f) => {
    if (f.parentFrame && f.parentFrame()) return;
    const u = f.url();
    m.navs.push(u);
    if (u.split('#')[0] !== base) m.violations.push('main frame navigated to ' + u.slice(0, 80));
  });
  m.check = async () => {
    const v = m.violations.slice();
    if (m.newPages.length) v.push('new page(s): ' + m.newPages.join(','));
    const r = await page.evaluate(() => ({ native: window.__nativeOpen || 0, am: (window.__lunaCalls || []).filter((c) => /applicationManager|com\.webos\.app\.browser/.test(c.uri + c.payload)).length, href: location.href.split('#')[0] }));
    if (r.native) v.push('native window.open reached x' + r.native);
    if (r.am) v.push('applicationManager luna call x' + r.am);
    if (r.href !== base) v.push('location left the app: ' + r.href.slice(0, 80));
    return v;
  };
  m.assertOk = async (what) => { const v = await m.check(); if (v.length) throw new Error('INV-SB violated' + (what ? ' (' + what + ')' : '') + ': ' + v.join('; ')); };
  return m;
}

/** The in-app external notice (shadow root dialog), if shown. */
export const noticeInfo = (page) => page.evaluate(() => {
  const r = window.__etv.root();
  if (!r) return null;
  const d = r.querySelector('[data-etv-overlay="external-notice"], .etv-external-notice, dialog[open]');
  if (!d) return null;
  const q = d.querySelector('svg');
  return { text: d.textContent.replace(/\s+/g, ' ').trim().slice(0, 900), qr: !!q, qrW: q ? Math.round(q.getBoundingClientRect().width) : 0, overlay: d.getAttribute('data-etv-overlay'), id: d.id, active: (window.__etv.active() || {}).tagName };
});
