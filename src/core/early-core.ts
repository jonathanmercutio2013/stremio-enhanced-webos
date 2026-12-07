// Early core compile (SPEC 10.2). Loaded right after gate.js, before any heavy script. Starts a Blob worker that reads
// enhanced-tv/core.wasm (an app file) by XHR, compiles it and posts the WebAssembly.Module back. The core transport (P12)
// hands that Module to the core worker (P13), so the core is instantiated, not compiled. Any failure rejects the promise
// and the core falls back to its inline WASM. ES5 style on purpose (esbuild target es5, no lowering needed).
// Never throws, never blocks, never touches the DOM. No importScripts / fetch / eval / network.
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
          reject(new Error(code));
        }
      };
      worker!.onerror = function () {
        if (settled) return;
        settled = true;
        try { worker!.terminate(); } catch (x) { /* ignore */ }
        worker = null;
        info.reason = 'xhr';
        reject(new Error('xhr'));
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
  } catch (e) { /* the core falls back to the inline copy */ }
})();
