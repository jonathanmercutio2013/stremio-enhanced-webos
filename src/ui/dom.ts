// Small DOM helpers. All dynamic strings are inserted as text (SPEC 6.3): there is no innerHTML
// with dynamic data anywhere in the UI. innerHTML is used only for static, trusted SVG markup.
import type { EnhancedCore } from '../core';

let coreRef: EnhancedCore | null = null;
export function setCore(c: EnhancedCore): void { coreRef = c; }
export function core(): EnhancedCore {
  if (!coreRef) throw new Error('UI used before core was set');
  return coreRef;
}

type Kid = Node | string | null | undefined | false;
export interface Props {
  class?: string; id?: string; text?: string; title?: string; style?: string;
  tabindex?: number | string; role?: string; type?: string; value?: string; placeholder?: string;
  href?: string; name?: string; src?: string; alt?: string;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  on?: Record<string, (e: any) => void>;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'on') {
        for (const [ev, fn] of Object.entries(v as Record<string, (e: any) => void>)) node.addEventListener(ev, fn);
      } else if (k === 'attrs') {
        for (const [ak, av] of Object.entries(v as Record<string, unknown>)) {
          if (av === undefined || av === null || av === false) continue;
          node.setAttribute(ak, av === true ? '' : String(av));
        }
      } else if (k === 'value' && (node instanceof HTMLInputElement)) node.value = String(v);
      else node.setAttribute(k, String(v));
    }
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return node;
}

/** Parse STATIC, trusted markup (icons) into an element. Never pass external data here. */
export function staticHtml(markup: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as HTMLElement;
}

export function waitForElm(selector: string, timeout = 10000): Promise<Element> {
  return new Promise((resolve, reject) => {
    const found = document.querySelector(selector);
    if (found) return resolve(found);
    const obs = new MutationObserver(() => {
      const el = document.querySelector(selector);
      if (el) { obs.disconnect(); clearTimeout(t); resolve(el); }
    });
    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
    const t = setTimeout(() => { obs.disconnect(); reject(new Error('Timeout waiting for ' + selector)); }, timeout);
  });
}

export function isVisible(el: Element): boolean {
  const he = el as HTMLElement;
  if (!he.getClientRects || he.getClientRects().length === 0) return false;
  const cs = getComputedStyle(he);
  return cs.visibility !== 'hidden' && cs.display !== 'none';
}

// Plus the picker tiles (TILE_SEL) and Stremio buttons that ship with tabindex=-1 but are real D-pad targets: the radios of a roving-tabindex group
// (interface zoom), the action buttons of Addons cards, and the header back / fullscreen buttons.
/** Profile picker tiles (Profile.less `profile-…`, SPEC 10.4). The picker container scopes it; the modal and menu classes that also start with profile- are excluded. */
export const TILE_SEL = '[class*="user-profiles-container-"] [class*="profile-"]:not([class*="profile-modal"]):not([class*="profile-menu"])';

export const FOCUSABLE = TILE_SEL + ',a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),[role="radio"],[class*="addon-container"] [class*="button-container"][tabindex="-1"],[class*="horizontal-nav-bar-container"] [class*="button-container"][tabindex="-1"],[class*="floating-nav"] [class*="button-container"][tabindex="-1"],[class*="warning-container"] [class*="actions"] > [class*="button-container"][tabindex="-1"]';

/** Detail-page information shown as links by Stremio (IMDb rating, genre pills): not focus targets on the TV (beta.12). */
export const INFO_ONLY = '.facts-ScZPy .imdb-RkdxN, .links-r016z .pill-dDgpt, .links-CeqYr .pill-NOEIy';

export function focusables(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => isVisible(el) && !el.hasAttribute('data-etv-skip') && !el.matches(INFO_ONLY));
}

export function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const he = el as HTMLElement;
  if (he.isContentEditable) return true;
  const tag = he.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    // A PIN field driven by the on-screen pad (pinpad.ts) is readonly: nothing to type, no keyboard to reopen.
    if ((he as HTMLInputElement).readOnly && he.hasAttribute('data-etv-pad-input')) return false;
    const type = (he as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'file', 'color', 'image'].includes(type);
  }
  return false;
}

export function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }

export function fileBase(fileName: string): string {
  return fileName.replace(/\.plugin\.js$/, '').replace(/\.theme\.css$/, '');
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?';
  if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MiB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KiB';
  return n + ' B';
}

// ---- icons (static markup) ---------------------------------------------------------------------
export const ICON_PATHS = {
  PLUGIN: 'M413.7 246.1H386c-0.53-0.01-1.03-0.23-1.4-0.6-0.37-0.37-0.59-0.87-0.6-1.4v-77.2a38.94 38.94 0 0 0-11.4-27.5 38.94 38.94 0 0 0-27.5-11.4h-77.2c-0.53-0.01-1.03-0.23-1.4-0.6-0.37-0.37-0.59-0.87-0.6-1.4v-27.7c0-27.1-21.5-49.9-48.6-50.3-6.57-0.1-13.09 1.09-19.2 3.5a49.616 49.616 0 0 0-16.4 10.7 49.823 49.823 0 0 0-11 16.2 48.894 48.894 0 0 0-3.9 19.2v28.5c-0.01 0.53-0.23 1.03-0.6 1.4-0.37 0.37-0.87 0.59-1.4 0.6h-77.2c-10.5 0-20.57 4.17-28 11.6a39.594 39.594 0 0 0-11.6 28v70.4c0.01 0.53 0.23 1.03 0.6 1.4 0.37 0.37 0.87 0.59 1.4 0.6h26.9c29.4 0 53.7 25.5 54.1 54.8 0.4 29.9-23.5 57.2-53.3 57.2H50c-0.53 0.01-1.03 0.23-1.4 0.6-0.37 0.37-0.59 0.87-0.6 1.4v70.4c0 10.5 4.17 20.57 11.6 28s17.5 11.6 28 11.6h70.4c0.53-0.01 1.03-0.23 1.4-0.6 0.37-0.37 0.59-0.87 0.6-1.4V441.2c0-30.3 24.8-56.4 55-57.1 30.1-0.7 57 20.3 57 50.3v27.7c0.01 0.53 0.23 1.03 0.6 1.4 0.37 0.37 0.87 0.59 1.4 0.6h71.1a38.94 38.94 0 0 0 27.5-11.4 38.958 38.958 0 0 0 11.4-27.5v-78c0.01-0.53 0.23-1.03 0.6-1.4 0.37-0.37 0.87-0.59 1.4-0.6h28.5c27.6 0 49.5-22.7 49.5-50.4s-23.2-48.7-50.3-48.7Z',
  THEME: 'M4 3h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm2 9h6a1 1 0 0 1 1 1v3h1v6h-4v-6h1v-2H5a1 1 0 0 1-1-1v-2h2v1zm11.732 1.732l1.768-1.768 1.768 1.768a2.5 2.5 0 1 1-3.536 0z',
  MARKETPLACE: 'M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-1.99.9-1.99 2L3 20c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm7 17H5V8h14v12zm-7-8c-1.66 0-3-1.34-3-3H7c0 2.76 2.24 5 5 5s5-2.24 5-5h-2c0 1.66-1.34 3-3 3z',
  PLAYER: 'M10 16.5l6-4.5-6-4.5v9zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
  ABOUT: 'M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10zm-1-11v6h2v-6h-2zm0-4v2h2V7h-2z',
  // original: a TV outline with a stand
  TV: 'M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v9h16V6H4z',
} as const;

export function icon24(path: string): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="icon"><g><path fill="none" d="M0 0h24v24H0z"></path><path d="' + path + '" style="fill: currentcolor;"></path></g></svg>';
}
export function iconPlugin(): string {
  return '<svg icon="addons-outline" class="icon" viewBox="0 0 512 512" style="fill: currentcolor;"><path d="' + ICON_PATHS.PLUGIN + '" style="stroke:currentcolor;stroke-linecap:round;stroke-linejoin:round;stroke-width:32;fill: currentColor;"></path></svg>';
}
export const TWO_COLUMNS_ICON = '<svg viewBox="0 0 24 24" class="etv-mini-icon" style="fill: currentcolor;"><rect x="3" y="4" width="8" height="7" rx="1.5"></rect><rect x="13" y="4" width="8" height="7" rx="1.5"></rect><rect x="3" y="13" width="8" height="7" rx="1.5"></rect><rect x="13" y="13" width="8" height="7" rx="1.5"></rect></svg>';
export const ONE_COLUMN_ICON = '<svg viewBox="0 0 24 24" class="etv-mini-icon" style="fill: currentcolor;"><rect x="3" y="4" width="18" height="4.5" rx="1.25"></rect><rect x="3" y="9.75" width="18" height="4.5" rx="1.25"></rect><rect x="3" y="15.5" width="18" height="4.5" rx="1.25"></rect></svg>';
export const WIDE_LIST_ICON = '<svg viewBox="0 0 24 24" class="etv-mini-icon" style="fill: none; stroke: currentcolor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;"><path d="M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3"></path></svg>';
export const NARROW_LIST_ICON = '<svg viewBox="0 0 24 24" class="etv-mini-icon" style="fill: none; stroke: currentcolor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;"><path d="M10 5v14M14 5v14M2 12h5M5 9l3 3-3 3M22 12h-5M19 9l-3 3 3 3"></path></svg>';

/** Element.replaceChildren (Chromium 86+) for Chromium 79. */
export function replaceKids(el: Element, ...nodes: Array<Node | string>): void {
  while (el.firstChild) el.removeChild(el.firstChild);
  for (const n of nodes) el.appendChild(typeof n === 'string' ? document.createTextNode(n) : n);
}

// ---- overlay shadow root (SEC-4): Enhanced dialogs live in a shadow tree so page themes cannot restyle or hide them
let overlayShadow: ShadowRoot | null = null;
export function setOverlayShadow(s: ShadowRoot | null): void { overlayShadow = s; }
/** document.activeElement, looking into the overlay shadow root. */
export function activeEl(): HTMLElement | null {
  let a = document.activeElement as HTMLElement | null;
  if (a && overlayShadow && a === overlayShadow.host) a = (overlayShadow.activeElement as HTMLElement | null) || a;
  return a;
}
/** First element of an event's composed path (the real target even inside the overlay shadow root). */
export function realTarget(e: Event): HTMLElement | null {
  const p = e.composedPath ? e.composedPath() : [];
  return (p[0] as HTMLElement | undefined) || (e.target as HTMLElement | null);
}
