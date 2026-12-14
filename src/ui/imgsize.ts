// Image size cap (beta.25). webOS draws web apps at 1920x1080 at most (LG app-resolution spec), but metadata addons often
// hand TMDB images at their original size: a 3840x2160 backdrop decodes to ~33 MB of memory for a page background
// shown 1920 px wide. TMDB serves fixed sizes in the path (`/t/p/original/` ... `/t/p/w1280/`), also through addon
// proxies that keep that path, so an `original` TMDB image is asked as `w1280` (~3.5 MB decoded) instead.
// Only that exact path segment is touched, nothing else in the URL. If the smaller image fails to load, the element
// goes back to the original URL once. Posters from services with a single size (e.g. rating posters) are not changed.
const ORIGINAL = /\/t\/p\/original\//;
const SMALL = '/t/p/w1280/';
const ORIG_ATTR = 'data-etv-orig-src';

let installed = false;
let nativeSet: (this: Element, name: string, value: string) => void = Element.prototype.setAttribute;

/** The URL to request instead, or null to leave it alone. Exported for tests. */
export function cappedImageUrl(url: string): string | null {
  if (typeof url !== 'string' || url.length > 4096 || !/^https:\/\//i.test(url) || !ORIGINAL.test(url)) return null;
  return url.replace(ORIGINAL, SMALL);
}

function onFail(this: HTMLImageElement): void {
  const orig = this.getAttribute(ORIG_ATTR);
  this.removeEventListener('error', onFail);
  if (!orig) return;
  this.removeAttribute(ORIG_ATTR);
  nativeSet.call(this, 'src', orig); // the original URL, unchanged, without going through the cap again
}

function rewrite(img: HTMLImageElement, value: string): string {
  const small = cappedImageUrl(value);
  if (!small) {
    if (img.hasAttribute(ORIG_ATTR)) { img.removeAttribute(ORIG_ATTR); img.removeEventListener('error', onFail); }
    return value;
  }
  nativeSet.call(img, ORIG_ATTR, value);
  img.removeEventListener('error', onFail);
  img.addEventListener('error', onFail);
  return small;
}

/** Installs the cap for <img> elements: setAttribute('src') (what React uses) and the `src` property. Never throws. */
export function installImageSizeCap(): void {
  if (installed) return;
  installed = true;
  try {
    const native = Element.prototype.setAttribute;
    nativeSet = native;
    Element.prototype.setAttribute = function (this: Element, name: string, value: string): void {
      if ((name === 'src' || name === 'SRC') && this instanceof HTMLImageElement) {
        try { value = rewrite(this, String(value)); } catch { /* keep the value */ }
      }
      return native.call(this, name, value);
    };
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (d && d.set && d.get && d.configurable) {
      const nativeSrc = d.set;
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: d.enumerable,
        get: d.get,
        set(this: HTMLImageElement, value: string) {
          let v = value;
          try { v = rewrite(this, String(value)); } catch { /* keep the value */ }
          nativeSrc.call(this, v);
        },
      });
    }
  } catch { /* leave the platform as is */ }
}
