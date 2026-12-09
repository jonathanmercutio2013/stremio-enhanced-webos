// Profile picker autofocus, PIN screen focus and the boot focus settle (SPEC 10.4, B3-3), plus the picker's remote hint (beta.6).
// One MutationObserver (plus a short poll while something is waiting for its first frame) drives all three.
// Rule for all of them: never pull focus back once the user (or the app) has put it somewhere navigable.
import { TILE_SEL, activeEl, isVisible } from './dom';
import { modalOpen } from './overlays';
import { isNavigable } from './spatnav';
import { pinPadKey } from './pinpad';

const PICKER_SEL = '[class*="user-profiles-container-"]';
const PIN_SEL = '[class*="code-modal"]';
const BOOT_CAP_MS = 90000;

function visiblePicker(): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(PICKER_SEL))) if (isVisible(el)) return el;
  return null;
}

function visiblePin(): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(PIN_SEL))) if (isVisible(el)) return el;
  return null;
}

const HINT_CLASS = 'etv-picker-hint';
const HINT_ES = 'Usa las flechas del control para elegir un perfil y OK para entrar. Con el Magic Remote, apunta y haz clic.';
const HINT_EN = 'Use the arrow keys to choose a profile and OK to enter. With the Magic Remote, point and click.';
// beta.7: the picker asks who is watching. The text goes in a data attribute that TV_CSS shows in place of
// Stremio's own title ("Switch profile"); React owns the title's text, not this attribute.
const TITLE_ATTR = 'data-etv-title';
const TITLE_ES = '¿Quién está viendo?';
const TITLE_EN = "Who's watching?";
// The PIN dialog (ModalDialog around PinCodeModal) gets this attribute so TV_CSS can draw it as a card.
const PIN_DIALOG_ATTR = 'data-etv-pin';

/** Spanish when Stremio's interface language is Spanish (profile.settings.interfaceLanguage, e.g. es-ES), else when the TV's is. */
export function hintSpanish(): boolean {
  const es = (l: unknown): boolean => typeof l === 'string' && /^(es|spa)([-_]|$)/i.test(l);
  try {
    const p = JSON.parse(localStorage.getItem('profile') || 'null');
    const ui = p && p.settings && p.settings.interfaceLanguage;
    if (typeof ui === 'string' && ui) return es(ui);
  } catch { /* ignore */ }
  return es(navigator.language || '');
}

/** Remote hint under the picker (beta.6). Appended after React's own children of the content column, which React leaves alone. */
function ensureHint(picker: HTMLElement): void {
  if (picker.querySelector('.' + HINT_CLASS)) return;
  const content = Array.from(picker.children).find((c) => /(^|\s)content-/.test(c.getAttribute('class') || '')) as HTMLElement | undefined;
  if (!content) return;
  const d = document.createElement('div');
  d.className = HINT_CLASS;
  d.setAttribute('aria-hidden', 'true');
  d.textContent = hintSpanish() ? HINT_ES : HINT_EN;
  content.appendChild(d);
}

/** "Who's watching?" title (beta.7). */
function ensureTitle(picker: HTMLElement): void {
  const t = picker.querySelector<HTMLElement>('[class*="title-container-"]');
  if (!t) return;
  const want = hintSpanish() ? TITLE_ES : TITLE_EN;
  if (t.getAttribute(TITLE_ATTR) !== want) t.setAttribute(TITLE_ATTR, want);
}

/** Marks the dialog around a PIN screen (beta.7). */
function markPinDialog(pin: HTMLElement): void {
  const d = pin.closest<HTMLElement>('[class*="modal-dialog-container-"]');
  if (d && !d.hasAttribute(PIN_DIALOG_ATTR)) d.setAttribute(PIN_DIALOG_ATTR, '');
}

const hasClass = (el: Element, part: string): boolean => (el.getAttribute('class') || '').indexOf(part) >= 0;

/** Tile choice: the selected one (not locked), else the first not locked, else the first. Returns the rule used by index only. */
function pickTile(tiles: HTMLElement[]): { el: HTMLElement; rule: 'selected' | 'first-unlocked' | 'first' } | null {
  if (!tiles.length) return null;
  const sel = tiles.find((t) => hasClass(t, 'selected-') && !hasClass(t, 'locked-'));
  if (sel) return { el: sel, rule: 'selected' };
  const free = tiles.find((t) => !hasClass(t, 'locked-'));
  if (free) return { el: free, rule: 'first-unlocked' };
  return { el: tiles[0], rule: 'first' };
}

export function installProfiles(settleFocus: () => void): void {
  const t0 = Date.now();
  let wasPicker = false;
  let pickerEngaged = false;
  let pinSeenAt = 0;
  let pinHandled = false;
  let bootDone = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRun = 0;
  let trailing = false;

  const inside = (root: Element, el: Element | null): boolean => !!el && root.contains(el);

  const run = (): void => {
    lastRun = Date.now();
    let again = false;
    let bootAgain = false;
    const picker = visiblePicker();
    // beta.9: TV_CSS hides the top bar (logo, avatar) while the picker is on screen.
    document.documentElement.classList.toggle('etv-picker', !!picker);
    if (picker) {
      wasPicker = true;
      ensureHint(picker);
      ensureTitle(picker);
      // Tiles are plain divs: give them a tabindex so they can hold focus. React does not own that attribute.
      const tiles = Array.from(picker.querySelectorAll<HTMLElement>(TILE_SEL)).filter((t) => isVisible(t));
      for (const t of tiles) if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');

      const pin = visiblePin();
      if (pin) {
        markPinDialog(pin);
        if (!pinSeenAt) pinSeenAt = Date.now();
        if (!pinHandled) {
          const a = activeEl();
          const key = pinPadKey(pin);
          if (a && inside(pin, a) && a.closest('.etv-pinpad')) pinHandled = true; // already on the PIN pad (pinpad.ts)
          else if (key && Date.now() - pinSeenAt >= 150) {
            key.focus({ preventScroll: true });
            pinHandled = true;
          } else if (!key && Date.now() - pinSeenAt >= 150) {
            // No pad (a PIN screen without Stremio's PinCode markup): the pad is built on the next tick after its field
            // appears, so by now it would exist. Fall back to the field itself, as in beta.3.
            const inputs = Array.from(pin.querySelectorAll<HTMLInputElement>('input')).filter((i) => i.type !== 'hidden' && !i.disabled);
            const target = inputs.find((i) => !i.value) || inputs[0];
            if (target) target.focus({ preventScroll: true });
            pinHandled = true;
          } else again = true;
        }
      } else {
        pinSeenAt = 0; pinHandled = false;
        if (!pickerEngaged) {
          const a = activeEl();
          if (inside(picker, a)) pickerEngaged = true;
          else if (!modalOpen()) {
            const choice = pickTile(tiles);
            if (choice && isNavigable(choice.el)) {
              choice.el.focus({ preventScroll: true });
              if (inside(picker, activeEl())) pickerEngaged = true; else again = true;
            } else again = true;
          }
        }
      }
      bootDone = true;
    } else {
      pinSeenAt = 0; pinHandled = false;
      if (wasPicker) {
        // The picker closed (profile chosen) or was replaced: focus settles on the Board as after a route change.
        wasPicker = false; pickerEngaged = false;
        [60, 300, 800].forEach((ms) => setTimeout(() => { if (!visiblePicker()) settleFocus(); }, ms));
      }
      if (!bootDone) {
        if (Date.now() - t0 > BOOT_CAP_MS) bootDone = true;
        else {
          settleFocus();
          const a = activeEl();
          if (a && a !== document.body && isNavigable(a)) bootDone = true; else bootAgain = true;
        }
      }
    }
    if (again) schedule(150); else if (bootAgain) schedule(500);
  };

  const schedule = (ms: number): void => {
    if (pollTimer) return;
    pollTimer = setTimeout(() => { pollTimer = null; run(); }, ms);
  };

  const onMutation = (): void => {
    // Run now when quiet; otherwise one trailing run. Keeps a busy page (player subtitles) cheap.
    if (Date.now() - lastRun >= 50) run();
    else if (!trailing) { trailing = true; setTimeout(() => { trailing = false; run(); }, 60); }
  };

  try { new MutationObserver(onMutation).observe(document.documentElement, { childList: true, subtree: true }); } catch { /* ignore */ }
  // Boot: the Board and the picker render asynchronously (up to 25 s on the TV); keep going until something holds focus.
  setTimeout(run, 800);
  schedule(500);
}
