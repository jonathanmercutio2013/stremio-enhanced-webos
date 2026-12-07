// Bundle entry (SPEC 4.2): core.boot(), then ui.installEarly(core), then ui.start(core) on DOMContentLoaded.
// The gate (src/boot/gate.js) sets window.__ETV_UNSUPPORTED__ on engines that cannot run the WASM core;
// in that case enhanced-tv does nothing.
import { installPerf, timed } from './perf'; // first import: its top level records the script-start mark
import core from './core';
import * as ui from './ui';

(function main(): void {
  if ((window as unknown as { __ETV_UNSUPPORTED__?: boolean }).__ETV_UNSUPPORTED__) return;
  installPerf();
  timed('core-boot', () => core.boot());
  timed('ui-install-early', () => ui.installEarly(core));
  const go = () => { void ui.start(core); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true });
  else go();
})();
