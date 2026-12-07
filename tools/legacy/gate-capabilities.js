  // LEGACY build (Chromium 79+): the core is rebuilt without reference-types, so there is no externref check here.
  // Fragment spliced into src/boot/gate.js by tools/assemble.mjs (backend-owned; src/boot/gate.js stays frontend-owned).
  // Sets the capability classes consumed by the legacy CSS fallbacks (tools/postcss-legacy.cjs).
  function flexGapSupported() {
    try {
      var d = document.createElement('div');
      d.style.cssText = 'display:flex;flex-direction:column;row-gap:7px;position:absolute;visibility:hidden;';
      d.innerHTML = '<i style="display:block;height:0"></i><i style="display:block;height:0"></i>';
      root.appendChild(d);
      var ok = d.offsetHeight === 7;
      root.removeChild(d);
      return ok;
    } catch (e) { return true; }
  }
  function focusVisibleSupported() {
    try { document.querySelector(':focus-visible'); return true; } catch (e) { return false; }
  }
  function scalePropSupported() {
    try { return !!(window.CSS && CSS.supports && CSS.supports('scale', '1')); } catch (e) { return true; }
  }
  var cls = [];
  if (!flexGapSupported()) cls.push('etv-nogap');
  if (!focusVisibleSupported()) cls.push('etv-nofv');
  if (!scalePropSupported()) cls.push('etv-noscaleprop');
  try { if (!(window.CSS && CSS.supports && CSS.supports('aspect-ratio', '1 / 1'))) cls.push('etv-noar'); } catch (e) { /* ignore */ }
  if (cls.indexOf('etv-nofv') >= 0) {
    // stremio-web calls querySelector(':focus-visible') (MainNavBars); unsupported selectors throw on Chromium < 86
    var wrapSel = function (proto, name) {
      var orig = proto && proto[name];
      if (!orig) return;
      proto[name] = function (s) {
        if (typeof s === 'string' && s.indexOf(':focus-visible') >= 0) arguments[0] = s.split(':focus-visible').join(':focus');
        return orig.apply(this, arguments);
      };
    };
    var names = ['querySelector', 'querySelectorAll', 'matches', 'closest'];
    for (var ni = 0; ni < names.length; ni++) {
      wrapSel(window.Element && Element.prototype, names[ni]);
      wrapSel(window.Document && Document.prototype, names[ni]);
      wrapSel(window.DocumentFragment && DocumentFragment.prototype, names[ni]);
    }
  }
  if (cls.length) root.className += (root.className ? ' ' : '') + cls.join(' ');

  var majorNow = chromiumMajor();
  if (typeof WebAssembly !== 'object' || (majorNow !== null && majorNow < 79)) {
