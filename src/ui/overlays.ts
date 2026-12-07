// Enhanced overlays: the overlay stack (what the Back key closes first, SPEC 3.1 step 2), the TV
// dialog builders (alert, prompt, confirm, option list, source viewer, image viewer) and toasts.
import { isNavigable, pickTarget } from './spatnav';
import { activeEl, h, focusables, isVisible, setOverlayShadow } from './dom';
import { NOGAP_CSS, SETTINGS_CSS, TV_CSS } from './styles';

interface Entry {
  id: string;
  el: HTMLElement;
  cancel: () => void;
  modal: boolean;
  opener: HTMLElement | null;
}
const stack: Entry[] = [];

let overlayShadowRoot: ShadowRoot | null = null;
/** Inline !important so no page stylesheet (a theme) can hide, move, fade or clip the host. */
const HOST_STYLE = [
  'all: initial', 'display: block', 'position: fixed', 'top: 0', 'left: 0', 'right: 0', 'bottom: 0', 'width: auto', 'height: auto',
  'margin: 0', 'padding: 0', 'border: 0', 'visibility: visible', 'opacity: 1', 'transform: none', 'filter: none', 'clip-path: none',
  'mask: none', 'z-index: 2147483647', 'pointer-events: none', 'overflow: visible', 'zoom: 1', 'contain: none', 'content-visibility: visible', 'isolation: isolate',
].map((d) => d + ' !important').join('; ');

/** The shadow tree gets the same CSS as the page, with the html.* state classes read through :host-context. */
function shadowCss(): string {
  return (TV_CSS + SETTINGS_CSS + NOGAP_CSS).replace(/html\.(etv-[a-z]+)/g, ':host-context(html.$1)')
    + `\n:host { all: initial; } .etv-shadow-root { all: initial; display: block; font-family: 'PlusJakartaSans', Arial, Helvetica, sans-serif; color: #fff; }`
    + '\n.etv-shadow-root > * { pointer-events: auto; }'
    + '\ndialog.etv-top { display: none; }'
    + '\ndialog.etv-top[open] { display: block !important; position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important; color: inherit; overflow: visible !important; visibility: visible !important; opacity: 1 !important; transform: none !important; filter: none !important; clip-path: none !important; pointer-events: auto !important; }'
    + '\ndialog.etv-top::backdrop { background: transparent; }'
    // Stremio's own CSS-module classes (the plugin settings toggle) do not reach into the shadow tree: restate them
    + '\n.toggle-container-lZfHP { box-sizing: border-box; flex: none; display: flex; align-items: center; width: 84px; height: 44px; padding: 5px; border-radius: 22px; background: rgba(255, 255, 255, 0.2); cursor: pointer; }'
    + '\n.toggle-container-lZfHP .toggle-toOWM { width: 34px; height: 34px; border-radius: 50%; background: #fff; transition: transform 0.15s; }'
    + '\n.toggle-container-lZfHP.checked { background: var(--primary-accent-color, #7b5bf5); }'
    + '\n.toggle-container-lZfHP.checked .toggle-toOWM { transform: translateX(40px); }';
}

let overlayHost: HTMLElement | null = null;
function topLayerDialogOpen(): boolean {
  return !!(overlayShadowRoot && overlayShadowRoot.querySelector('dialog.etv-top[open]'));
}
/** Keeps the host the last child of <body>, but only while no modal dialog is open (a move would end its top-layer state). */
function keepHostLast(): void {
  const b = document.body;
  if (!overlayHost || !b || b.lastElementChild === overlayHost || topLayerDialogOpen()) return;
  b.appendChild(overlayHost);
}

function overlayRoot(): HTMLElement {
  if (!overlayShadowRoot) {
    document.getElementById('etv-overlay-root')?.remove();
    const host = document.createElement('div');
    host.id = 'etv-overlay-root';
    host.setAttribute('style', HOST_STYLE);
    overlayShadowRoot = host.attachShadow({ mode: 'open' });
    setOverlayShadow(overlayShadowRoot);
    const style = document.createElement('style');
    style.textContent = shadowCss();
    overlayShadowRoot.appendChild(style);
    const inner = document.createElement('div');
    inner.className = 'etv-shadow-root';
    overlayShadowRoot.appendChild(inner);
    (document.body || document.documentElement).appendChild(host);
    // keep the host the last child of <body> so it paints above everything that appears later
    overlayHost = host;
    new MutationObserver(() => {
      // NEW-3: re-parenting the host would drop an open <dialog> out of the top layer, so never move it while one is open
      keepHostLast();
      if (host.getAttribute('style') !== HOST_STYLE) host.setAttribute('style', HOST_STYLE);
    }).observe(document.body || document.documentElement, { childList: true, attributes: false });
  }
  return overlayShadowRoot.querySelector('.etv-shadow-root') as HTMLElement;
}

function updateRootState(): void {
  const modal = stack.some((e) => e.modal);
  document.documentElement.classList.toggle('etv-overlay-open', modal);
  const app = document.getElementById('app');
  if (app) {
    if (modal) app.setAttribute('inert', ''); else app.removeAttribute('inert');
  }
}

export interface PushOptions {
  id: string;
  el: HTMLElement;
  cancel: () => void;
  modal?: boolean;
  initialFocus?: HTMLElement | null;
  /** attach to this parent instead of the overlay root (non-modal HUDs) */
  parent?: HTMLElement;
}

/** Registers an overlay. Returns an idempotent remover (it does not call cancel). */
export function pushOverlay(o: PushOptions): () => void {
  const cur0 = activeEl();
  const opener = cur0 instanceof HTMLElement && cur0 !== document.body ? cur0 : null;
  const modal = o.modal !== false;
  const entry: Entry = { id: o.id, el: o.el, cancel: o.cancel, modal, opener };
  stack.push(entry);
  // SEC-T2: modal UI goes into the browser's TOP LAYER (<dialog>.showModal()), which paints above any z-index,
  // so no page stylesheet (a theme's fixed max-z-index cover, a body::after, ...) can paint over the consent UI.
  let dlg: HTMLDialogElement | null = null;
  const root = o.parent || overlayRoot();
  keepHostLast();
  if (modal && !o.parent && typeof (document.createElement('dialog') as any).showModal === 'function') {
    dlg = document.createElement('dialog');
    dlg.className = 'etv-top';
    dlg.addEventListener('cancel', (e) => e.preventDefault()); // Esc/Back are handled by the overlay stack
    dlg.appendChild(o.el);
    root.appendChild(dlg);
    try { dlg.showModal(); } catch { /* not attachable: fall through to a plain overlay */ }
  } else {
    root.appendChild(o.el);
  }
  updateRootState();
  if (modal) {
    const target = o.initialFocus || focusables(o.el)[0];
    if (target) target.focus({ preventScroll: true });
  }
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    o.el.remove();
    if (dlg) { try { dlg.close(); } catch { /* ignore */ } dlg.remove(); keepHostLast(); }
    updateRootState();
    if (entry.modal && entry.opener && document.contains(entry.opener) && isVisible(entry.opener)) {
      try { entry.opener.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  };
}

export function overlayOpen(): boolean { return stack.length > 0; }
export function modalOpen(): boolean { return stack.some((e) => e.modal); }
export function topOverlay(): { id: string; el: HTMLElement; modal: boolean } | null {
  const e = stack[stack.length - 1];
  return e ? { id: e.id, el: e.el, modal: e.modal } : null;
}
export function hasOverlay(id: string): boolean { return stack.some((e) => e.id === id); }
export function closeOverlayById(id: string): void {
  const e = stack.find((x) => x.id === id);
  if (e) e.cancel();
}
/** Back key: closes the top overlay as Cancel. */
export function cancelTopOverlay(): boolean {
  const e = stack[stack.length - 1];
  if (!e) return false;
  e.cancel();
  return true;
}

// ---- focus movement inside a modal (the Stremio polyfill must not walk out of it) -----------------
export function moveFocusIn(root: HTMLElement, key: string): boolean {
  const list = focusables(root);
  if (list.length === 0) return false;
  const cur = activeEl() as HTMLElement | null;
  if (!cur || !root.contains(cur)) { list[0].focus({ preventScroll: true }); return true; }

  // A focused scroller consumes Up/Down while it can still scroll in that direction.
  if (cur.hasAttribute('data-etv-scroll') && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const max = cur.scrollHeight - cur.clientHeight;
    const dir = key === 'ArrowDown' ? 1 : -1;
    if ((dir > 0 && cur.scrollTop < max - 1) || (dir < 0 && cur.scrollTop > 0)) {
      cur.scrollTop += dir * Math.max(80, cur.clientHeight * 0.6);
      return true;
    }
  }
  if (key === 'Tab') {
    const i = list.indexOf(cur);
    list[(i + 1) % list.length].focus({ preventScroll: true });
    return true;
  }
  const best = pickTarget(cur, list.filter(isNavigable), key);
  if (best) { best.focus({ preventScroll: false }); best.scrollIntoView({ block: 'nearest' }); }
  return true; // swallow the key either way: never let focus leave the modal
}

// ---- dialogs -------------------------------------------------------------------------------------
export interface DialogButton<T> { label: string; value: T; primary?: boolean; id?: string; danger?: boolean }

export interface DialogOptions<T> {
  id?: string;
  title: string;
  kind?: 'info' | 'warning' | 'error' | 'question' | 'none';
  body?: Array<Node | string>;
  buttons: DialogButton<T>[];
  cancelValue: T;
  /** index of the button that gets initial focus (default 0) */
  focusButton?: number;
  /** element inside the body that gets initial focus instead of a button */
  focusEl?: () => HTMLElement | null;
  wide?: boolean;
  /**
   * Called synchronously, in the same call stack as the click / keydown / Back that chose the value, BEFORE the promise
   * resolves. For actions that only work inside a trusted input event (webOS deactivate, SPEC 10.3).
   */
  onChoose?: (value: T) => void;
}

export function dialog<T>(o: DialogOptions<T>): Promise<T> {
  return new Promise<T>((resolve) => {
    const id = o.id || 'dialog';
    let done = false;
    let remove: () => void = () => {};
    const finish = (v: T) => {
      if (done) return;
      done = true;
      remove();
      if (o.onChoose) { try { o.onChoose(v); } catch { /* a callback must never break the dialog */ } }
      resolve(v);
    };
    const btns = o.buttons.map((b) => h('div', {
      class: 'etv-btn' + (b.primary ? ' etv-btn-primary' : '') + (b.danger ? ' etv-btn-danger' : ''),
      tabindex: 0, role: 'button', title: b.label, id: b.id,
      on: { click: () => finish(b.value) },
    }, h('div', { class: 'etv-btn-label', text: b.label })));
    const body = h('div', { class: 'etv-modal-body' }, ...(o.body || []).map((n) => (typeof n === 'string' ? h('p', { class: 'etv-modal-text', text: n }) : n)));
    const el = h('div', { class: 'etv-modal-backdrop', id: 'etv-' + id, attrs: { 'data-etv-overlay': id } },
      h('div', { class: 'etv-modal' + (o.wide ? ' etv-modal-wide' : ''), role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': o.title } },
        h('div', { class: 'etv-modal-content' },
          h('div', { class: 'etv-modal-title', text: o.title }),
          body,
          h('div', { class: 'etv-modal-buttons' }, ...btns))));
    remove = pushOverlay({
      id, el, cancel: () => finish(o.cancelValue), modal: true,
      initialFocus: (o.focusEl && o.focusEl()) || btns[Math.min(o.focusButton ?? 0, btns.length - 1)] || null,
    });
  });
}

/** Plugin showAlert / Updater alerts. Resolves with the pressed button index; Back = cancelId. */
export function showAlertDialog(alertType: string, title: string, message: string, buttons: string[]): Promise<number> {
  const labels = Array.isArray(buttons) && buttons.length ? buttons.map(String) : ['OK'];
  const cancelId = labels.length > 1 ? 1 : 0;
  const kind = (['info', 'warning', 'error', 'question', 'none'].includes(alertType) ? alertType : 'none') as DialogOptions<number>['kind'];
  return dialog<number>({
    id: 'alert', title: String(title ?? ''), kind,
    body: [h('p', { class: 'etv-modal-text etv-pre', text: String(message ?? '') })],
    buttons: labels.map((label, i) => ({ label, value: i, primary: i === 0 })),
    cancelValue: cancelId,
  });
}

export function showPromptDialog(promptId: string, title: string, message: string, defaultValue = ''): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const id = 'prompt-modal-' + String(promptId).replace(/[^A-Za-z0-9_-]/g, '');
    let done = false;
    let remove: () => void = () => {};
    const finish = (v: string | null) => { if (done) return; done = true; remove(); resolve(v); };
    const input = h('input', {
      id: id + '-input', class: 'search-input-bAgAh text-input-hnLiz etv-input', type: 'text', tabindex: 0,
      attrs: { autocorrect: 'off', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', size: 1 },
    });
    input.value = String(defaultValue ?? '');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(input.value); }
    });
    const cancelBtn = h('div', { id: id + '-cancel', class: 'etv-btn', tabindex: 0, role: 'button', title: 'Cancel', on: { click: () => finish(null) } }, h('div', { class: 'etv-btn-label', text: 'Cancel' }));
    const saveBtn = h('div', { id: id + '-save', class: 'etv-btn etv-btn-primary', tabindex: 0, role: 'button', title: 'Submit', on: { click: () => finish(input.value) } }, h('div', { class: 'etv-btn-label', text: 'Submit' }));
    const el = h('div', { class: 'etv-modal-backdrop', id, attrs: { 'data-etv-overlay': 'prompt' } },
      h('div', { class: 'etv-modal', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': title } },
        h('div', { class: 'etv-modal-content' },
          h('div', { class: 'etv-modal-title', text: String(title ?? '') }),
          h('div', { class: 'etv-modal-body' },
            h('p', { class: 'etv-modal-text etv-pre', text: String(message ?? '') }),
            h('label', { class: 'search-bar-k7MXd search-bar-container-p4tSt etv-input-label' }, input)),
          h('div', { class: 'etv-modal-buttons' }, cancelBtn, saveBtn))));
    remove = pushOverlay({ id: 'prompt', el, cancel: () => finish(null), modal: true, initialFocus: input });
  });
}

export function chooseOption<T extends string>(o: { title: string; options: Array<{ label: string; value: T; description?: string }>; selected?: T | null }): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    let done = false;
    let remove: () => void = () => {};
    const finish = (v: T | undefined) => { if (done) return; done = true; remove(); resolve(v); };
    const rows = o.options.map((opt) => h('div', {
      class: 'etv-option-row' + (opt.value === o.selected ? ' etv-selected' : ''),
      tabindex: 0, role: 'option', attrs: { 'aria-selected': opt.value === o.selected ? 'true' : 'false', 'data-value': opt.value },
      on: { click: () => finish(opt.value) },
    }, h('div', { class: 'etv-option-label', text: opt.label }),
    opt.description ? h('div', { class: 'etv-option-desc', text: opt.description }) : null,
    opt.value === o.selected ? h('div', { class: 'etv-option-dot' }) : null));
    const list = h('div', { class: 'etv-option-list', role: 'listbox' }, ...rows);
    const cancel = h('div', { class: 'etv-btn', tabindex: 0, role: 'button', title: 'Cancel', on: { click: () => finish(undefined) } }, h('div', { class: 'etv-btn-label', text: 'Cancel' }));
    const el = h('div', { class: 'etv-modal-backdrop', id: 'etv-option-list', attrs: { 'data-etv-overlay': 'option-list' } },
      h('div', { class: 'etv-modal', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': o.title } },
        h('div', { class: 'etv-modal-content' },
          h('div', { class: 'etv-modal-title', text: o.title }),
          h('div', { class: 'etv-modal-body' }, list),
          h('div', { class: 'etv-modal-buttons' }, cancel))));
    const initial = rows.find((r) => r.classList.contains('etv-selected')) || rows[0] || cancel;
    remove = pushOverlay({ id: 'option-list', el, cancel: () => finish(undefined), modal: true, initialFocus: initial });
  });
}

export function viewSource(o: { title: string; source: string; openUrl?: string; onOpenExternal?: (url: string) => void; transpiled?: () => string | null }): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    let remove: () => void = () => {};
    const finish = () => { if (done) return; done = true; remove(); resolve(); };
    const pre = h('pre', { class: 'etv-source', tabindex: 0, attrs: { 'data-etv-scroll': '1' }, text: o.source });
    const buttons: Node[] = [];
    if (o.openUrl && o.onOpenExternal) {
      const url = o.openUrl;
      const cb = o.onOpenExternal;
      buttons.push(h('div', { class: 'etv-btn', tabindex: 0, role: 'button', title: 'Open in browser', on: { click: () => cb(url) } }, h('div', { class: 'etv-btn-label', text: 'Open in browser' })));
    }
    const alt = o.transpiled ? o.transpiled() : null;
    if (alt !== null) {
      let showingAlt = false;
      const label = h('div', { class: 'etv-btn-label', text: 'Show transpiled for this TV' });
      buttons.push(h('div', { class: 'etv-btn', id: 'etv-source-transpiled', tabindex: 0, role: 'button', title: 'Show the code this TV actually runs', on: { click: () => {
        showingAlt = !showingAlt;
        pre.textContent = showingAlt ? alt : o.source;
        label.textContent = showingAlt ? 'Show original' : 'Show transpiled for this TV';
      } } }, label));
    }
    buttons.push(h('div', { class: 'etv-btn etv-btn-primary', tabindex: 0, role: 'button', title: 'Close', on: { click: finish } }, h('div', { class: 'etv-btn-label', text: 'Close' })));
    const el = h('div', { class: 'etv-modal-backdrop', id: 'etv-source-viewer', attrs: { 'data-etv-overlay': 'source-viewer' } },
      h('div', { class: 'etv-modal etv-modal-wide etv-modal-tall', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': o.title } },
        h('div', { class: 'etv-modal-content' },
          h('div', { class: 'etv-modal-title', text: o.title }),
          h('div', { class: 'etv-modal-body etv-modal-body-fill' }, pre),
          h('div', { class: 'etv-modal-buttons' }, ...buttons))));
    remove = pushOverlay({ id: 'source-viewer', el, cancel: finish, modal: true, initialFocus: pre });
  });
}

export function viewImage(url: string, alt: string): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    let remove: () => void = () => {};
    const finish = () => { if (done) return; done = true; remove(); resolve(); };
    const img = h('img', { class: 'etv-image-full', src: url, alt });
    img.referrerPolicy = 'no-referrer';
    const holder = h('div', { class: 'etv-image-holder', tabindex: 0, role: 'button', title: 'Close', on: { click: finish } }, img);
    const el = h('div', { class: 'etv-modal-backdrop etv-image-viewer', id: 'etv-image-viewer', attrs: { 'data-etv-overlay': 'image-viewer' } }, holder);
    remove = pushOverlay({ id: 'image-viewer', el, cancel: finish, modal: true, initialFocus: holder });
  });
}

// ---- toasts (SPEC S04): Stremio's toast container and classes -------------------------------------
const TOAST_STATUS = { success: 'success-eIDTa', fail: 'error-quyOd', info: 'info-KEWq8' } as const;
export type ToastStatus = keyof typeof TOAST_STATUS;

export function createToast(toastId: string, title: string, message: string, status: ToastStatus, timeoutMs = 3000): void {
  let container = document.querySelector<HTMLElement>('[class*="toasts-container-"]');
  if (!container) {
    container = document.getElementById('etv-toasts');
    if (!container) {
      container = h('div', { id: 'etv-toasts', class: 'etv-toasts' });
      document.body.appendChild(container);
    }
  }
  document.getElementById(toastId)?.remove();
  const toast = h('div', { id: toastId, class: 'toast-item-container-nG0uk button-container-zVLH6 ' + TOAST_STATUS[status] + ' etv-toast', tabindex: -1, role: 'status' },
    h('div', { class: 'icon-container-rjAiH' }),
    h('div', { class: 'info-container-xD9V6' },
      h('div', { class: 'title-container-VFReJ', text: title }),
      h('div', { class: 'message-container-znkCj', text: message })));
  container.appendChild(toast);
  setTimeout(() => toast.remove(), timeoutMs);
}
