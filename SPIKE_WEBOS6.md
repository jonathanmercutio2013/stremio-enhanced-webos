# Spike: webOS 6 (Chromium 79) support

Status: spike proven end to end on Chromium 79.0.3945.0 and Chromium 108 (2026-12-05). Nothing in `tools/`, `dist/` or `.work/` was changed. All work is in the git-ignored `.work-core/` and `.work79/` (listed in `.git/info/exclude`).

**Result: the app runs on Chromium 79 from `file://` at 1920x1080.** The rebuilt core boots in the Blob worker, the Board renders live catalogs, there are 0 page errors, and a local WebM plays through the real player route. Recommendation: replace the target with a single "legacy" build (minimum webOS 6); see section 7.

## 1. Core rebuilt without reference-types

Source: `github.com/Stremio/stremio-core`, tag `stremio-core-web-v0.69.5` = commit `feff147bc1be9585ecde5a902065704b8d7414d7`, directory `stremio-core-web`. Toolchain: Docker `rust:1.95` (the repo's `rust-toolchain.toml` says 1.95; no Windows MSVC needed). `wasm-bindgen-cli` 0.2.121 = the version in `Cargo.lock`. The project's own `scripts/build.sh` is `wasm-pack build --target web` + `babel`; I replicated it step by step (wasm-pack would download its own wasm-bindgen).

Two obstacles, both solved:

1. `-C target-cpu=mvp` alone is not enough. The pre-built `std` objects are compiled with the generic CPU, so the linked module still carries `reference-types`/`multivalue` in its `target_features` section (which makes wasm-bindgen 0.2.121 pick the externref path and abort with `failed to find __wbindgen_externref_table_alloc`) and encodes every `call_indirect` with an overlong table index (`call-indirect-overlong`), which Chromium 79 rejects (`expected table index 0, found 0`). Instruction-level the module is MVP-clean: `wasm-validate --disable-reference-types --disable-multi-value` passes once the section is dropped and wasm-bindgen re-encodes it. Fix: drop the `target_features` section before running wasm-bindgen (`strip-section.mjs`), then wasm-bindgen (walrus) re-emits plain `call_indirect`.
2. `wasm-pack`'s `wasm-opt` step is replaced by binaryen 132 (already a devDependency) with explicit feature flags.

Commands (run from the repo root; scripts are in the ignored `.work-core/`):

```sh
git clone --depth 1 --branch stremio-core-web-v0.69.5 https://github.com/Stremio/stremio-core .work-core/src
cd .work-core
sh run-docker.sh build                                           # cargo build, RUSTFLAGS below, -> out/raw.wasm
node strip-section.mjs out/raw.wasm out/raw-stripped.wasm target_features
sh run-docker.sh bindgen                                         # wasm-bindgen 0.2.121 --target web --no-typescript -> out/wasm_build/
(cd src/stremio-core-web && npm ci && mkdir -p wasm_build && cp ../../out/wasm_build/stremio_core_web.js wasm_build/ \
  && npx babel wasm_build/stremio_core_web.js --config-file ./.babelrc --out-file ../../out/stremio_core_web.js \
  && npx babel src/bridge.js --config-file ./.babelrc --out-file ../../out/bridge.js \
  && npx babel src/worker.js --config-file ./.babelrc --out-file ../../out/worker.js)
cp out/wasm_build/stremio_core_web_bg.wasm out/stremio_core_web_bg.wasm
node ../node_modules/binaryen/bin/wasm-opt out/stremio_core_web_bg.wasm -Os --enable-bulk-memory --enable-sign-ext \
  --enable-nontrapping-float-to-int --enable-mutable-globals --disable-reference-types --disable-multivalue \
  --strip-target-features -o out/core_opt.wasm
mkdir ../.work79/core && cp out/core_opt.wasm ../.work79/core/stremio_core_web_bg.wasm && cp out/stremio_core_web.js out/bridge.js out/worker.js ../.work79/core/
```

`build-core.sh` (runs inside the container; `STAGE` = `build` or `bindgen`):

```sh
export RUSTFLAGS="-C target-cpu=mvp -C target-feature=+mutable-globals,+sign-ext,+nontrapping-fptoint,+bulk-memory"
cargo build --release --target wasm32-unknown-unknown --locked --lib            # in /src/stremio-core-web
wasm-bindgen --target web --no-typescript --out-dir /out/wasm_build --out-name stremio_core_web /out/raw-stripped.wasm
```

`strip-section.mjs` is a 12-line wasm custom-section remover (walk sections, skip id 0 whose name is `target_features`).

Evidence (wabt 1.0.36, wasm2wat of the final `core_opt.wasm`):

| Check | npm 0.69.5 | rebuilt |
|---|---|---|
| size | 5,202,841 B | 4,788,930 B |
| `externref` / `table.get/set/grow` | 137 / 105 | **0 / 0** |
| multi-value result types | 8 | **0** (`wasm-validate --disable-multi-value` OK) |
| `memory.copy` / `memory.fill` (bulk-memory, Chromium 75) | 7363 | 7277 |
| sign-ext ops (74) | 0 used | 181 |
| `trunc_sat` (nontrapping-fptoint, 75) | 13 | 13 |
| mutable-globals (74) | yes | yes |
| i64 in any import/export signature (needs BigInt integration, Chromium 85) | none | **none** (73 imported funcs, 17 exported funcs, `sigcheck.mjs`) |
| `WebAssembly.validate` in Chromium 79 | **false** (`invalid local type`) | **true**, `WebAssembly.compile` OK |

API parity:
- `bridge.js` and `worker.js` rebuilt from the tag's sources with the project's `.babelrc` are **byte-identical** to the ones in the npm package. They are reused as-is.
- Glue exports: identical set `analytics, decode_stream, dispatch, encode_stream, get_state, initSync, initialize_runtime, start, default` (+ `__esModule`).
- wasm exports: the same 17 public functions/memory; the only differences are internal: npm has `__externref_table_alloc/dealloc` and `__wbindgen_externrefs`, the rebuild has `__wbindgen_add_to_stack_pointer`. Imports differ the same way (`__wbindgen_init_externref_table` replaced by `__wbindgen_object_clone_ref/drop_ref`, the old heap-handle scheme).
- The glue and the wasm come from the same wasm-bindgen run. P6 (the `new URL(..., document.baseURI)` try/catch) matches exactly once in the rebuilt glue and applies unchanged.

Remaining post-MVP features in the output: bulk-memory (75), sign-ext (74), nontrapping-fptoint (75), mutable-globals (74). All are <= Chromium 79. Nothing needs BigInt integration, multi-value or reference-types.

## 2. Test engine

`puppeteer@2.0.0` downloads Chromium r706915: `navigator.userAgent` = `HeadlessChrome/79.0.3945.0`. Setup: `mkdir .work79/pptr && cd .work79/pptr && npm init -y && npm i puppeteer@2.0.0`. Also used: Playwright 1.28.1 (Chromium 108.0.5359.29) from `tests/node_modules` for comparison.

Limit: open-source Chromium has no H.264/AAC, so the "public HTTP MP4" cannot be decoded on either engine. The player was exercised with the same local WebM-over-HTTP-with-Range the test suite uses (`tests/artifacts/media/test-480x270-24s.webm`). The MP4 path on the TV goes through the webOS media pipeline and must be checked on the device.

## 3. The legacy build (`.work79/`)

How it is built (all scripts in `.work79/`, none touch `.work/` or `dist/`):

```sh
node .work79/build79.mjs        # = tools/build-web.mjs with: browserslist "chrome >= 79", .work79/core copied over the npm core + P6, babel rule widened to /\.[cm]?js$/
node .work79/build-tv79.mjs     # esbuild target chrome79 + prelude (replaceChildren) + legacy CSS for TV_CSS/SETTINGS_CSS
node .work79/assemble79.mjs     # copies the build, gate79.js, enhanced-tv79; runs postcss-legacy.cjs over the final main.css
node .work79/rebuild79.mjs      # shortcut: webpack passes + build-tv79 + assemble79 (after editing the plugin)
```

Gate (`.work79/gate79.js`, still ES5): no externref check; blocks only Chromium < 79 ("Requires webOS TV 6+ (Chromium 79+)"; tested with a Chrome/68 UA). It sets capability classes on `<html>` only when needed: `etv-nogap` (flex gap unsupported, measured on a probe element), `etv-nofv` (`:focus-visible` unsupported), `etv-noscaleprop`, `etv-noar` (aspect-ratio unsupported). On Chromium 108 none of these is set, so the legacy build behaves exactly like the modern one.

### CSS audit (final `main.css`, 493,680 chars for the modern build)

| Feature (first Chromium) | Rules | Handling |
|---|---|---|
| flex `gap` (84) | 421 gap rules: 416 flex, 15 grid (native), 1 other, **6 unresolved** | margins under `html.etv-nogap`: row `>*+*{margin-left}` (227), column `>*+*{margin-top}` (130), wrap `>*{margin-bottom}` + `>*:not(:last-child){margin-right}` + container `margin-bottom` reduced by the row gap (43) |
| `aspect-ratio` (88) | 21 | float/padding-top `::before` + clearing `::after` under `html.etv-noar` |
| `:focus-visible` (86) | 54 selectors | clone with `html.etv-nofv ...:focus`; JS shim in the gate rewrites `:focus-visible` in `querySelector/All`, `matches`, `closest` (stremio-web calls `querySelector(':focus-visible')` in MainNavBars and it throws otherwise) |
| `inset` shorthand (87) | 11 | expanded to top/right/bottom/left (unconditional) |
| `dvw/dvh/svh/lvh` (108) | 7 | replaced by `vw/vh` (unconditional) |
| `overflow: clip` (90) | 2 | preceded by `overflow: hidden` |
| logical props (87-89): `padding-inline/block`, `scroll-padding-block-start`, `inline-size` | 2+ | physical equivalents |
| `scale:` property (104) | 4 | clone with `transform: scale()` under `html.etv-noscaleprop` |
| `:is()` (88) | 213 | already expanded to plain selector lists by the existing cssnano/autoprefixer when browserslist is `chrome >= 79` (0 `:is(` left; the plugin also expands them if present) |
| `color-mix` (111) | 130 | already handled by P2 (`@supports not`) |
| `mask-image` unprefixed (120) | 15 | autoprefixer adds `-webkit-mask-image` (15) |
| `text-wrap: nowrap` (114) | 4 | P2 |
| `:has()` (105) | 2 | **not handled**: dropped (`.route-content:has(>.details)`, `html:has(.bottom-sheet.open) .floating-nav`) |
| `@container` (105) + `container-type` | 6 + 4 | **not handled**: ignored (`details-viewport (height < 20rem)`, Peek/preview components) |
| `@property`, `@starting-style`, `view-transition-name`, `accent-color`, `color-scheme`, `scrollbar-width` (10, hidden scrollbars) | few | ignored by 79 (cosmetic); no visible scrollbars in any screenshot |
| `clamp()/min()/max()`, `backdrop-filter`, `ResizeObserver`, `IntersectionObserver`, private fields | many | supported in 79 |

Totals: about 520 CSS rules changed or added for 79 (421 gap + 21 aspect-ratio + 54 focus-visible + 11+2+2+7+4), plus 20 gap rules in the enhanced layer (TV_CSS/SETTINGS_CSS) and 4 inline-style gap uses in `settings.ts` (attribute-selector fallbacks). Not covered: 6 gap rules whose element could not be classified as flex/grid (color-picker, placeholder `.lines`, tray `.picks`, subtitles-menu-compact chips; all cosmetic), `:has` (2), `@container` (6), 1 `.thumbnail` (135x135 instead of 16:9, series video list).

Verification inside Chromium 79 (not just static): `gap-audit.cjs` walks 10 routes and checks every visible non-wrapping flex container with a computed gap: **0 uncompensated** after the fixes (31 before; the first attempt failed because css-modules hashed the `.etv-nogap` class, so the transforms now run as a post-process over the final `main.css`). `ar-audit.cjs`: 3 of the 21 aspect-ratio rules match elements on the visited routes; 1 had collapsed to height 0 (`.card`, now 653x261 = 2.5:1) and 1 `.thumbnail` is still off.

### JS audit

Real problems found and fixed (3):
1. **Untranspiled `?.`/`??`** (6 + 7 sites) in react-aria's pre-bundled `.cjs` (`dist/exports/index.cjs`), because babel-loader's rule was `/\.js$/`. In Chromium 79 this is a `SyntaxError` that blanks the whole app. Fix: babel rule `/\.[cm]?js$/` (es-check `es2019` on `main.js` is clean afterwards).
2. `querySelector(':focus-visible')` throws on 79 (see CSS table); gate shim.
3. `Element.prototype.replaceChildren` (86) used 7 times in the enhanced settings; 6-line polyfill prelude in the esbuild banner.

APIs that are used but guarded in the source (no action): `crypto.randomUUID` (try/catch, Blob URL fallback), `WeakRef`/`FinalizationRegistry` (typeof checks), `checkVisibility` (optional call), `Intl.DisplayNames` (try/catch). `Array.prototype.at`, `Object.hasOwn`, `structuredClone`, `replaceAll`, `Promise.any`, `findLast`, `AbortSignal.timeout`, `Intl.Segmenter`, `toSorted`, `groupBy`, `URL.canParse` are **not used** by the bundles (grep of `main.js`, `902.js`, `818.js`, `enhanced-tv.js`; `js-audit.cjs`), and core-js usage mode adds nothing unused. At runtime on 79 these are `undefined`; if a future upstream update starts using them, core-js usage mode will polyfill the ones it knows (all of those except `AbortSignal.timeout/any`, `WeakRef`, `Intl.*`, `crypto.randomUUID`, which it cannot).

## 4. Run on Chromium 79

`node .work79/run-shots.cjs p79 .work79/app .work79/shots/c79-legacy c79-legacy` (file:// `index.html`, 1920x1080, `enhancedtv.uiScale=1` like the test suite).

- Core boots: `window.core` exists, `core.getState('ctx')` returns `profile,contentSettings,streamPresets`; the WASM instantiates in the Blob worker.
- Board renders live catalogs (60 catalog items at steady state; 3.4-4.5 s to first posters in most runs).
- **Page errors: 0.** Console: only the CSP notice `'wasm-unsafe-eval' invalid source` (Chromium 79 doesn't know the keyword; `'unsafe-eval'` is also in the CSP, so WASM compiles) and a 404 for a remote resource.
- Player: `#/player/<encodeStream({url})>` with a WebM over HTTP+Range: `currentTime` > 2 s, playing, 480x270, no error.
- Screenshots (all in `.work79/shots/c79-legacy/`): `01-board.png`, `02-discover.png`, `03-detail.png` (Shawshank Redemption), `04-settings.png`, `05-enhanced-themes|plugins|marketplace|player|tv|about.png`, `06-player.png`. Same sets: `c108-legacy/` (legacy build on 108) and `c108-modern/` (current `dist/app` copy on 108). `diff-*.png` in `c79-legacy/` are red-pixel diffs against `c108-modern`.

Visual comparison (`imgdiff.cjs`, % pixels differing by >24/255):
- **Legacy build on Chromium 108 vs modern on 108: 0.00% on 9 of 11 screens** (the other two differ by live catalog content/timing only: 0.14% and 0.4-0.5%). So the legacy build changes nothing on new engines.
- Legacy on 79 vs modern on 108: board 0.9%, detail 1.1%, settings 0.5%, enhanced themes/plugins 0.5-1.2%, discover 4.3%, enhanced about/tv/player 3.4-4.4%, marketplace 3.1%. What is left is sub-pixel text/poster rounding of 1-2 px and a few facts rows with 5-10 px different spacing (the 6 unresolved gap rules, e.g. the facts row in the discover side panel), IMDb badge slightly smaller. No overlap, clipping or missing elements were found. Before the fixes the nav icons, toast buttons, detail facts, settings rows and marketplace cards were visibly packed (gap missing) and a 26 px vertical shift on the detail page came from wrap containers' trailing margin.
- Live catalogs make board/discover diffs noisy; the numbers above are from runs where both showed loaded posters.

## 5. Dual vs single measurements (Chromium 108, headless, this PC; not a TV)

| | modern (current `dist/app`) | legacy (single build) |
|---|---|---|
| IPK-equivalent tar.gz of `app/` | 9.82 MB (real IPK 9.79 MB) | 9.97 MB (+1.5%) |
| dual (modern + legacy-specific scripts/css/enhanced-tv, shared assets) | 18.42 MB (+88%) | - |
| `main.js` | 18.16 MB | 17.63 MB (wasm 4.79 MB vs 5.20 MB) |
| page `load` (median of 5, alternating runs) | 1382 ms | 1567 ms |
| core ready (median of 5) | 2972 ms | 2570 ms |
| posters loaded (median of 5, live network) | 8311 ms | 4904 ms |
| JS heap after load | 78 MB | 73 MB |
| pixels vs modern | - | 0.00% on 9/11 screens |

Interpretation: no measurable benefit of the modern build on new engines; the legacy build is not slower here (the 3 s poster-time gap is unexplained network/cache variance or the smaller, optimized wasm; either way it is not worse). The PC numbers say nothing about a TV CPU: confirm on a webOS 24/25 TV before dropping the modern build for good.

## 6. Test matrix (for the tester)

| Engine | Expected | How |
|---|---|---|
| Chromium 79 (webOS 6) | legacy loads, Board + live catalogs, player, 0 page errors | `puppeteer@2.0.0` (r706915 = 79.0.3945.0) |
| Chromium 87-94 (webOS 22/23) | legacy loads (no externref before 96, so a dual gate must pick legacy; a single legacy build needs nothing) | no easy binary; pick a puppeteer release from its Chromium revision table and verify `navigator.userAgent` (roughly 5.x ≈ 87, 7.x ≈ 90, 10.x ≈ 92-93, 13.x ≈ 94-95; unverified here) |
| Chromium 108 (webOS 24) | modern loads (dual) / legacy loads (single); pixel-identical (0.00% on 9/11 screens) | Playwright 1.28.1 |
| Chromium 113/116 | same as 108 | `tests/old-engines/pw113`, `pw116` |
| Chromium < 79 (webOS 5 and older) | gate blocks with "Requires webOS TV 6+ (Chromium 79+)", `window.__ETV_UNSUPPORTED__ = true`, no core | verified with a Chrome/68 user agent in the 79 binary (`gate-old.cjs`); a real old engine is not available |

Extra checks the tester should add: (a) data written by one build is read by the other (localStorage and IndexedDB of `file://` pages are shared, but verify when a dual IPK is chosen); (b) gap/aspect-ratio classes are absent on 108 (`document.documentElement.className`).

## 7. Recommendation

**Replace the target with one legacy build (minimum webOS 6 / Chromium 79). Do not ship the dual IPK unless the TV tests show a real benefit.** Rationale: the legacy output is pixel-identical on Chromium 108, not slower, 1.5% bigger (dual is +88%), removes the externref gate and the whole class of "which build for which engine" bugs (webOS 22/23 included for free), and keeps one set of tests.

If the product still wants dual (preferred design requested by the coordinator), the shape that works:
- One IPK, two full app folders `modern/` and `legacy/` (each with its own `index.html`, CSP, scripts, styles, enhanced-tv; images/fonts shared via a common folder), plus a tiny ES5 root `index.html` as the app's `main`. The launcher runs capability detection (`WebAssembly.validate` of the externref module as in `src/boot/gate.js`, plus any other modern-only need) and `location.replace`s to `modern/index.html` or `legacy/index.html`. Below Chromium 79 it shows the existing "TV too old" screen with the new floor (webOS 6). Legacy is the fallback for anything below the modern threshold (including 87-94).
- The enhanced-tv layer is built twice (esbuild `chrome108` and `chrome79` + prelude + legacy CSS); storage keys, IndexedDB names and the settings schema are untouched, so both builds read the same data. `file://` pages share one storage origin in Chromium, but verify with the test in section 6.
- Cost: +88% IPK (about 18.4 MB), two sets of tests, two rebuilt-vs-npm cores to keep in sync. Benefit measured so far: none.

How to integrate into the main pipeline (replace-the-target variant; a `--target=webos6` flag would reuse the same stages):
1. `tools/build-core.mjs`: the Docker stage above (cached by tag; input: tag + `rust:1.95`; output `core/{stremio_core_web.js,_bg.wasm,bridge.js,worker.js}` plus a check that `bridge.js`/`worker.js` equal the npm ones, `wasm-validate --disable-reference-types --disable-multi-value`, and a Chromium 79 `WebAssembly.compile`). The `.wasm` becomes a build artifact, not a download; pin the commit and record its hash in the notices.
2. `build-web.mjs`: `browserslist: chrome >= 79`, copy the rebuilt core over the npm one before P6, babel rule `/\.[cm]?js$/` (add as a patch to P1).
3. `assemble.mjs`: run `postcss-legacy.cjs` over the final `main.css` (it needs the whole stylesheet to resolve cross-file `display` for gap rules); `build-tv.mjs`: esbuild `chrome79`, the replaceChildren prelude and the legacy-CSS onLoad plugin for `styles.ts`.
4. `src/boot/gate.js`: drop the externref check, floor at Chromium 79, add the four capability classes and the `:focus-visible` shim (`.work79/gate79.js` is a drop-in; the file stays ES5). Update the unsupported message, SPEC 1.2/B-WASM and DEVIATIONS (webOS 6+, the rebuilt core, no more "WASM lowering impossible").
5. `check-build.mjs`: threshold 79, assert `es-check es2019` on the three bundles (class fields are fine in 79 but acorn needs `es2022` for `enhanced-tv.js`), zero `externref` in the wasm, and an automated Chromium 79 run (puppeteer 2.0.0) in the suite.

## 8. Remaining gaps and risks

- **Real webOS 6 TV not tested.** Puppeteer's 79.0.3945.0 is upstream Chromium; LG's build has its own patches, codecs, memory limits and a slower CPU. Compile time of the 4.8 MB wasm and heap use on the TV are unknown. H.264 playback and the webOS-specific media path cannot be verified here.
- The WASM is a self-built artifact (upstream publishes only the externref build): needs CI reproducibility and a re-run on every core bump; wasm-opt output size/behaviour depends on binaryen 132.
- CSS not covered: `:has()` (2 rules), `@container` (6), 6 gap rules unresolved, `.thumbnail` aspect-ratio, wrap containers approximate the gap (no first-line/last-line exactness), `margin` on children of gapped containers is overridden by the gap margin where the child already had its own.
- Settings/enhanced screens were compared at one state each; interaction with the D-pad on 79 (focus ring via `:focus` instead of `:focus-visible` only on 79) was not re-run through the whole `tests/e2e` suite.
- The Chromium 87-94 row of the test matrix has no local engine.
