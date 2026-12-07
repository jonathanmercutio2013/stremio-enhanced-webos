// REG-79: community plugins are written for current Chromium (optional chaining, ??, ...). webOS 6 runs Chromium 79,
// which cannot even parse them. On engines that cannot parse a plugin as stored, the stored ORIGINAL source is
// transpiled at load time with Sucrase (pure JS, no eval). The original is what the consent dialog shows and what the
// SHA-256 covers; the transpiled text is never stored, only derived (same input and engine give the same output).
import { transform } from 'sucrase';
import { flag, mark, span } from '../perf';
declare const __ETV_PERF__: boolean; // esbuild define: false in the release, so the transpile-cache code is dropped (SEC-B3-3)

/** True when this engine compiles `code` (compile only, nothing runs). */
function compiles(code: string): boolean {
  try { new Function(code); return true; } catch { return false; }
}

/** Tiny feature probe: does this engine parse the modern syntax plugins use? */
export function engineParsesModernSyntax(): boolean {
  return compiles('var a={};return a?.b ?? 1;');
}

export interface Prepared { code: string; transpiled: boolean }

/** Returns the code to run for a plugin source, or throws Error('NEEDS_NEWER_ENGINE') when it cannot be made to run here. */
export function prepareSource(source: string, sha256?: string): Prepared {
  // The plugin body is wrapped in try { ... } inside a function, so compile it the same way.
  const endProbe = span('transpile:probe');
  const direct = compiles(source);
  endProbe();
  if (direct) return { code: source, transpiled: false };
  // Perf experiment only (flag transpileCache, perf build only, off by default): derived output keyed by the stored
  // SHA-256 of the original and the engine. Never present in the normal build.
  const ck = __ETV_PERF__ && flag('transpileCache') && sha256 ? 'etv.tc.' + sha256 + '.' + engineTag() : '';
  if (ck) {
    try { const hit = localStorage.getItem(ck); if (hit) { mark('transpile:cache-hit'); return { code: hit, transpiled: true }; } } catch { /* ignore */ }
  }
  let out: string;
  const endSucrase = span('transpile:sucrase');
  try {
    out = transform(source, { transforms: [], disableESTransforms: false }).code;
  } catch {
    endSucrase();
    throw new Error('NEEDS_NEWER_ENGINE');
  }
  endSucrase();
  if (!compiles(out)) throw new Error('NEEDS_NEWER_ENGINE');
  if (ck) { try { localStorage.setItem(ck, out); } catch { /* quota */ } }
  return { code: out, transpiled: true };
}
function engineTag(): string { const m = /Chrome\/(\d+)/.exec(navigator.userAgent); return m ? m[1] : '0'; }

/** Transpiled text for the "transpiled for this TV" view; null when the source runs as stored. */
export function transpiledView(source: string): string | null {
  try { const p = prepareSource(source); return p.transpiled ? p.code : null; } catch { return null; }
}

/** Runtime APIs newer than Chromium 79 that registry plugins use. Added only when missing. */
export function installApiPolyfills(): void {
  const w = window as any;
  const def = (proto: any, name: string, fn: unknown) => {
    if (!proto[name]) Object.defineProperty(proto, name, { value: fn, writable: true, configurable: true, enumerable: false });
  };
  def(Array.prototype, 'at', function (this: any[], n: number) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return n < 0 || n >= this.length ? undefined : this[n]; });
  def(String.prototype, 'at', function (this: string, n: number) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return n < 0 || n >= this.length ? undefined : this.charAt(n); });
  def(String.prototype, 'replaceAll', function (this: string, search: unknown, rep: any) {
    if (search instanceof RegExp) {
      if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
      return this.replace(search, rep);
    }
    return this.replace(new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), rep);
  });
  def(Array.prototype, 'findLast', function (this: any[], fn: (v: any, i: number, a: any[]) => unknown, t?: unknown) { for (let i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return this[i]; return undefined; });
  def(Array.prototype, 'findLastIndex', function (this: any[], fn: (v: any, i: number, a: any[]) => unknown, t?: unknown) { for (let i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return i; return -1; });
  if (w.crypto && typeof w.crypto.randomUUID !== 'function' && typeof w.crypto.getRandomValues === 'function') {
    // RFC 4122 v4 from crypto.getRandomValues (Chromium 92+ has it natively)
    try {
      Object.defineProperty(Object.getPrototypeOf(w.crypto), 'randomUUID', { configurable: true, writable: true, value: function (): string {
        const b = new Uint8Array(16);
        w.crypto.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        const x = Array.prototype.map.call(b, (v: number) => (v + 0x100).toString(16).slice(1)) as string[];
        return x.slice(0, 4).join('') + '-' + x.slice(4, 6).join('') + '-' + x.slice(6, 8).join('') + '-' + x.slice(8, 10).join('') + '-' + x.slice(10).join('');
      } });
    } catch { /* ignore */ }
  }
  def(Object, 'hasOwn', (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k));
  if (w.AbortSignal && typeof w.AbortSignal.timeout !== 'function') {
    w.AbortSignal.timeout = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  }
}
