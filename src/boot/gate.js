/*
 * Stremio Enhanced TV (unofficial) - gate and splash. ES5 on purpose: this file must run on
 * engines that cannot parse the rest of the bundle. It is copied verbatim into the IPK.
 *
 * 1. Shows a black splash (icon + "Loading...") until Stremio has rendered into #app.
 * 2. Checks that the engine can run the stremio-core WASM (reference-types, externref) and, if not,
 *    shows a full-screen "unsupported" message and sets window.__ETV_UNSUPPORTED__ = true.
 */
(function () {
  'use strict';
  var root = document.documentElement;

  function chromiumMajor() {
    var m = /Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent || '');
    return m ? parseInt(m[1], 10) : null;
  }

  function supportsWasmExternref() {
    try {
      if (typeof WebAssembly !== 'object' || typeof WebAssembly.validate !== 'function') return false;
      // (module (type (func (param externref))))
      var bytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x05, 0x01, 0x60, 0x01, 0x6f, 0x00]);
      return WebAssembly.validate(bytes) === true;
    } catch (e) {
      return false;
    }
  }

  function el(tag, id, css, text) {
    var node = document.createElement(tag);
    if (id) node.id = id;
    if (css) node.setAttribute('style', css);
    if (text) node.appendChild(document.createTextNode(text));
    return node;
  }

  var BASE = 'position:fixed;top:0;left:0;right:0;bottom:0;background:#000;color:#fff;z-index:2147483647;' +
    'display:flex;flex-direction:column;align-items:center;justify-content:center;' +
    'font-family:Arial,Helvetica,sans-serif;text-align:center;';

  try {
    var style = document.createElement('style');
    style.id = 'etv-gate-style';
    style.appendChild(document.createTextNode('html,body{background:#000}'));
    (document.head || root).appendChild(style);
  } catch (e) { /* ignore */ }

  if (!supportsWasmExternref()) {
    window.__ETV_UNSUPPORTED__ = true;
    var major = chromiumMajor();
    var box = el('div', 'etv-gate', BASE);
    box.appendChild(el('div', null, 'font-size:56px;font-weight:bold;margin-bottom:32px;', 'Stremio Enhanced TV'));
    box.appendChild(el('div', 'etv-gate-unsupported', 'font-size:34px;line-height:1.5;max-width:1400px;padding:0 60px;',
      "This TV's web engine (Chromium " + (major === null ? 'unknown' : major) +
      ') is too old. Requires webOS TV 24+ (Chromium 108+).'));
    root.appendChild(box);
    try { window.stop(); } catch (e2) { /* ignore */ }
    return;
  }

  var gate = el('div', 'etv-gate', BASE);
  var img = el('img', null, 'width:128px;height:128px;margin-bottom:28px;');
  img.setAttribute('src', 'largeIcon.png'); // 130px source for the 128px splash (crisp)
  img.setAttribute('alt', '');
  img.onerror = function () { img.style.display = 'none'; };
  gate.appendChild(img);
  gate.appendChild(el('div', null, 'font-size:34px;opacity:.8;', 'Loading\u2026'));
  root.appendChild(gate);

  var done = false;
  function hide() {
    if (done) return;
    done = true;
    if (gate.parentNode) gate.parentNode.removeChild(gate);
  }
  function ready() {
    var app = document.getElementById('app');
    return !!(app && app.children.length > 0);
  }
  function check() {
    if (ready()) hide();
    return done;
  }
  var timer = setInterval(function () { if (check()) clearInterval(timer); }, 200);
  if (typeof MutationObserver === 'function') {
    var mo = new MutationObserver(function () { if (check()) mo.disconnect(); });
    mo.observe(root, { childList: true, subtree: true });
  }
  // Never leave the splash up forever (a broken build should show its own error, not a black screen).
  setTimeout(function () { hide(); }, 30000);
})();
