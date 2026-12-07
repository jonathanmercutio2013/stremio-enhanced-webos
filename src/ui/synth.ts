import { activeEl } from './dom';
// Synthetic keyboard events for Stremio's own shortcuts. The key manager ignores events dispatched here.
let synthetic = false;
export const isSynthetic = (): boolean => synthetic;

function dispatch(types: string[], key: string, code: string, keyCode: number, target?: EventTarget | null): void {
  const t = (target || (activeEl() as HTMLElement | null) || document.body) as EventTarget;
  synthetic = true;
  try {
    for (const type of types) {
      t.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true } as KeyboardEventInit));
    }
  } finally {
    synthetic = false;
  }
}

/** keydown + keyup, the way Stremio's player listens for Space, arrows, S, A. */
export function synthKey(key: string, code: string, keyCode: number, target?: EventTarget | null): void {
  dispatch(['keydown', 'keyup'], key, code, keyCode, target);
}

/** Escape at the focused element: how Stremio closes modals, menus and leaves the player. */
export function synthEscape(): void {
  dispatch(['keydown'], 'Escape', 'Escape', 27);
}
