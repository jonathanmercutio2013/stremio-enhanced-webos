// PIN pad (beta.5): every Stremio PIN field (PinCode.tsx: the profile PIN screen, the PIN gate and Settings → profile
// security) gets an on-screen 0-9 keypad and never opens the webOS keyboard.
// - The PIN's own <input> becomes readonly + inputmode=none (Chromium shows no virtual keyboard for a readonly field),
//   leaves D-pad navigation (data-etv-skip) and hands focus to the pad whenever it gets it (autoFocus, error refocus, pointer click).
// - Digits are written the way a user would type them: the native value setter plus an 'input' event, so React's onChange
//   (which keeps digits only, max 4) runs unchanged. Stremio still decides when the PIN is complete and checks it.
// - The remote's number keys and Backspace work while the pad has focus.
// - beta.7: the bottom row is [empty, 0, delete]; the empty cell is a spacer that never takes focus.
import { h, activeEl, isVisible, staticHtml } from './dom';

const INPUT_SEL = '[class*="pin-code-"] input';
const MARK = 'data-etv-pad-input';
const PAD_CLASS = 'etv-pinpad';
const CODE_LENGTH = 4;

// Backspace-with-a-cross icon for the delete key (static markup, no user data).
const BACK_ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><path fill="currentColor" d="M22 5v14a2 2 0 0 1-2 2H8.4a2 2 0 0 1-1.5-.7L1.3 13.3a2 2 0 0 1 0-2.6l5.6-7A2 2 0 0 1 8.4 3H20a2 2 0 0 1 2 2zm-5.3 2.3a1 1 0 0 0-1.4 0L13 9.6l-2.3-2.3a1 1 0 0 0-1.4 1.4l2.3 2.3-2.3 2.3a1 1 0 1 0 1.4 1.4l2.3-2.3 2.3 2.3a1 1 0 0 0 1.4-1.4L14.4 11l2.3-2.3a1 1 0 0 0 0-1.4z"/></svg>';

const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

function writeValue(input: HTMLInputElement, v: string): void {
  if (valueSetter) valueSetter.call(input, v); else input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function padOf(input: HTMLInputElement): HTMLElement | null {
  const id = input.getAttribute(MARK);
  return id ? document.querySelector<HTMLElement>('.' + PAD_CLASS + '[data-for="' + id + '"]') : null;
}

function firstKey(pad: HTMLElement | null): HTMLButtonElement | null {
  return pad ? pad.querySelector<HTMLButtonElement>('button[data-key="1"]') : null;
}

/** The next pad in document order after this one (Settings has PIN + confirm PIN). */
function nextPad(pad: HTMLElement): HTMLElement | null {
  // Visible pads only: Stremio also mounts a hidden PinCodeModal copy (the mobile BottomSheet) next to the real one.
  const pads = Array.from(document.querySelectorAll<HTMLElement>('.' + PAD_CLASS)).filter((p) => p === pad || isVisible(p));
  const i = pads.indexOf(pad);
  return i >= 0 && i + 1 < pads.length ? pads[i + 1] : null;
}

function press(input: HTMLInputElement, pad: HTMLElement, key: string): void {
  const cur = (input.value || '').replace(/\D/g, '');
  if (key === 'back') writeValue(input, cur.slice(0, -1));
  else if (key === 'clear') writeValue(input, '');
  else if (/^\d$/.test(key) && cur.length < CODE_LENGTH) {
    const v = cur + key;
    writeValue(input, v);
    if (v.length === CODE_LENGTH) {
      // Settings: go on to the confirm field. The profile PIN screen closes by itself once Stremio accepts the code.
      const next = nextPad(pad);
      const k = firstKey(next);
      if (k && next && !next.contains(activeEl())) setTimeout(() => { if (k.isConnected) k.focus({ preventScroll: true }); }, 0);
    }
  }
}

let seq = 0;

function attach(input: HTMLInputElement): void {
  const box = input.closest<HTMLElement>('[class*="pin-code-"]');
  const wrapper = box && box.parentElement;
  if (!box || !wrapper || !wrapper.parentElement) return;
  const id = 'p' + (++seq);
  input.setAttribute(MARK, id);
  input.readOnly = true;
  input.setAttribute('inputmode', 'none');
  input.setAttribute('data-etv-skip', '');
  input.tabIndex = -1;

  const small = !!box.querySelector('[class*="small-"]');
  const pad = h('div', { class: PAD_CLASS + (small ? ' etv-pinpad-small' : ''), role: 'group', attrs: { 'aria-label': 'PIN keypad' } }) as HTMLElement;
  pad.setAttribute('data-for', id);
  const keys: Array<[string, string, string]> = [
    ['1', '1', '1'], ['2', '2', '2'], ['3', '3', '3'],
    ['4', '4', '4'], ['5', '5', '5'], ['6', '6', '6'],
    ['7', '7', '7'], ['8', '8', '8'], ['9', '9', '9'],
    ['', '', ''], ['0', '0', '0'], ['back', '', 'Delete'],
  ];
  for (const [key, label, aria] of keys) {
    if (!key) {
      const gap = document.createElement('div');
      gap.className = 'etv-pinkey-spacer';
      gap.setAttribute('aria-hidden', 'true');
      pad.appendChild(gap);
      continue;
    }
    const b = h('button', { type: 'button', class: 'etv-pinkey' + (key.length > 1 ? ' etv-pinkey-fn' : ''), attrs: { 'aria-label': aria }, text: label }) as HTMLButtonElement;
    if (key === 'back') b.appendChild(staticHtml(BACK_ICON));
    b.setAttribute('data-key', key);
    // mousedown would move focus to the readonly input under the pointer in some layouts; keep it on the key.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { e.preventDefault(); press(input, pad, key); });
    pad.appendChild(b);
  }
  pad.addEventListener('keydown', (e) => {
    const kc = e.keyCode;
    let key = '';
    if (kc >= 48 && kc <= 57) key = String(kc - 48);
    else if (kc >= 96 && kc <= 105) key = String(kc - 96);
    else if (kc === 8 || kc === 46) key = 'back';
    if (!key || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat || key === 'back') press(input, pad, key);
  });
  // After the PinCode wrapper, as its sibling: React only adds/removes the error line inside the wrapper.
  wrapper.parentElement.insertBefore(pad, wrapper.nextSibling);
  if (activeEl() === input) firstKey(pad)?.focus({ preventScroll: true });
}

function scan(): void {
  for (const input of Array.from(document.querySelectorAll<HTMLInputElement>(INPUT_SEL))) {
    if (!input.hasAttribute(MARK)) attach(input);
  }
  // A pad whose PIN field is gone (modal closed, form re-rendered) goes too.
  for (const pad of Array.from(document.querySelectorAll<HTMLElement>('.' + PAD_CLASS))) {
    const id = pad.getAttribute('data-for');
    const input = id ? document.querySelector('[' + MARK + '="' + id + '"]') : null;
    if (!input) pad.remove();
  }
}

/** For profiles.ts: the key to focus when a PIN screen opens (null until the pad exists). */
export function pinPadKey(root: ParentNode): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('.' + PAD_CLASS + ' button[data-key="1"]');
}

export function installPinPad(): void {
  // Focus that lands on a padded PIN input (Stremio's autoFocus, its refocus after a wrong PIN, a pointer click) goes to the pad.
  window.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || t.tagName !== 'INPUT' || !t.hasAttribute(MARK)) return;
    const k = firstKey(padOf(t as HTMLInputElement));
    if (k) k.focus({ preventScroll: true });
  }, true);
  let pending = false;
  const onMutation = (): void => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; scan(); }, 0);
  };
  try { new MutationObserver(onMutation).observe(document.documentElement, { childList: true, subtree: true }); } catch { /* ignore */ }
  scan();
}
