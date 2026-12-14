// Early core compile (SPEC 10.2). Loaded right after gate.js, before any heavy script. Starts a Blob worker that reads
// enhanced-tv/core.wasm (an app file) by XHR, compiles it and posts the WebAssembly.Module back. The core transport (P12)
// hands that Module to the core worker (P13), so the core is instantiated, not compiled. Any failure rejects the promise
// and P12/P16 hand the core worker the bytes of core.wasm instead (main.js has no inline copy since beta.25).
// beta.25 rescue: if the file cannot be READ by XHR at all (a webOS build that refuses file XHR), the same WASM is
// loaded from enhanced-tv/core-wasm.js (base64, a plain <script> from the app folder, only in that case) and compiled
// here. ES5 style on purpose (esbuild target es5, no lowering needed).
// Never throws, never blocks. No importScripts / fetch / eval / network; the DOM is touched only by the rescue.
declare var __ETV_CORE_WASM_BYTES__: number;
declare var __ETV_PERF__: boolean | undefined;

(function () {
  var win = window as any;
  var now = function (): number { return Math.round(performance.now()); };
  // SEC-B3-1: the three globals are read-only, non-configurable bindings (a plugin cannot swap or delete them); only the
  // timing fields inside the __etvEarly object stay mutable, because P12 and this script write them. startupInfo() whitelists them.
  var lock = function (name: string, value: unknown): void {
    try { Object.defineProperty(win, name, { value: value, writable: false, configurable: false, enumerable: true }); } catch (e) { /* ignore */ }
  };
  var info: any = { earlyStartMs: now(), path: null, reason: null };
  lock('__etvEarly', info);
  try {
    if (win.__ETV_UNSUPPORTED__) { info.reason = 'unavailable'; return; }
    if (typeof WebAssembly !== 'object' || typeof Worker !== 'function' || typeof Blob !== 'function' ||
        typeof URL !== 'function' || typeof URL.createObjectURL !== 'function') { info.reason = 'unavailable'; return; }
    if (typeof __ETV_PERF__ !== 'undefined' && __ETV_PERF__) {
      try {
        var fl = JSON.parse(localStorage.getItem('etv.perf.flags') || 'null');
        if (fl && typeof fl === 'object' && fl.noEarlyCore === true) { info.reason = 'unavailable'; return; }
      } catch (e) { /* invalid flags: behave normally */ }
    }
    var url = location.href.replace(/[#?].*$/, '').replace(/[^\/]*$/, '') + 'enhanced-tv/core.wasm';
    var src =
      'var t0=performance.now();postMessage({ready:1});var x=new XMLHttpRequest();x.open("GET",' + JSON.stringify(url) + ');' +
      'x.responseType="arraybuffer";' +
      'x.onload=function(){var b=x.response;var t1=performance.now();' +
      'if(!b||b.byteLength!==' + String(__ETV_CORE_WASM_BYTES__) + '){postMessage({error:"size"});return}' +
      'WebAssembly.compile(b).then(function(m){postMessage({module:m,readMs:t1-t0,compileMs:performance.now()-t1,bytes:b.byteLength})},' +
      'function(){postMessage({error:"compile"})})};' +
      'x.onerror=function(){postMessage({error:"xhr"})};x.send();';
    var rescue = function (resolve: (m: unknown) => void, reject: (e: Error) => void): void {
      try {
        var t0 = now();
        var s = document.createElement('script');
        s.src = 'enhanced-tv/core-wasm.js';
        s.onerror = function () { reject(new Error('xhr')); };
        s.onload = function () {
          try {
            var b64 = win.__etvCoreWasmB64; try { delete win.__etvCoreWasmB64; } catch (x) { win.__etvCoreWasmB64 = null; }
            var bin = typeof b64 === 'string' ? atob(b64) : '';
            if (bin.length !== __ETV_CORE_WASM_BYTES__) { info.reason = 'size'; reject(new Error('size')); return; }
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            var t1 = now();
            WebAssembly.compile(bytes).then(function (m) {
              info.rescue = 'script'; info.readMs = t1 - t0; info.compileMs = now() - t1; info.moduleAtMs = now(); info.wasmBytes = bytes.length;
              resolve(m);
            }, function () { info.reason = 'compile'; reject(new Error('compile')); });
          } catch (x) { reject(new Error('xhr')); }
        };
        (document.head || document.documentElement).appendChild(s);
      } catch (x) { reject(new Error('xhr')); }
    };
    var worker: Worker | null = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    var settled = false;
    var doReject: (e: Error) => void = function () { /* replaced below */ };
    var coreModule = new Promise(function (resolve, reject) {
      doReject = reject;
      worker!.onmessage = function (e: MessageEvent) {
        var d = e.data || {};
        if (d.ready) { info.workerReadyMs = now(); return; }
        if (settled) return;
        settled = true;
        try { worker!.terminate(); } catch (x) { /* ignore */ }
        worker = null;
        if (d.module) {
          info.moduleAtMs = now(); info.readMs = Math.round(d.readMs); info.compileMs = Math.round(d.compileMs); info.wasmBytes = d.bytes;
          resolve(d.module);
        } else {
          var code = d.error === 'xhr' || d.error === 'size' || d.error === 'compile' ? d.error : 'compile';
          info.reason = code;
          if (code === 'xhr') rescue(resolve, reject); else reject(new Error(code));
        }
      };
      worker!.onerror = function () {
        if (settled) return;
        settled = true;
        try { worker!.terminate(); } catch (x) { /* ignore */ }
        worker = null;
        info.reason = 'xhr';
        rescue(resolve, reject);
      };
    });
    coreModule.catch(function () { /* never an unhandled rejection */ });
    lock('__etvCoreModule', coreModule);
    lock('__etvCoreAbort', function () {
      if (settled) return;
      settled = true;
      try { worker && worker.terminate(); } catch (x) { /* ignore */ }
      worker = null;
      info.reason = 'timeout';
      doReject(new Error('timeout'));
    });
  } catch (e) { /* P12/P16: the core worker gets the file's bytes instead */ }
})();
