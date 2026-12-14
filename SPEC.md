# Stremio Enhanced TV (unofficial) — SPEC

Port of **Stremio Enhanced 1.3.0** (MIT, Electron) to **LG webOS TV** as a developer-mode IPK.
Owner of this document: PM. Every decision here is final for the v1 build; changes go through the PM.

---

## 0. Decisions at a glance

| Topic | Decision |
|---|---|
| Architecture | Bundle a local production build of **stremio-web 6.1.3** in the IPK, plus an **enhanced-tv** layer (re-implementation of Enhanced's preload in page context), loaded from `file://` by the webOS Web App Manager (WAM). |
| Minimum TV | **webOS TV 6 (Chromium 79)**, one IPK for webOS 6 and later (6, 22, 23, 24, 25). The npm `stremio-core-web` WASM needs reference-types (Chromium 96+), so the build rebuilds the core from source without it (§B-WASM). webOS 5 (Chromium 68) and older get a clear "unsupported" screen. |
| JS/CSS target | browserslist `chrome >= 79` for babel (app + `node_modules`, `.js/.cjs/.mjs`), core-js polyfills and autoprefixer. Output syntax must pass `es-check es2019` and contain no `?.`/`??`. Legacy CSS fallbacks are applied to the final `main.css` (§1.5). |
| Video | stremio-video **WebOsVideo** on the TV (native media pipeline, luna track switching), and HTMLVideo on PC Chromium. Requires a patch: stremio-web reports the platform as `webos` but stremio-video expects `webOS`. |
| Streaming server | None on the TV. Debrid and HTTP streams play directly. Torrents work through a LAN server URL (a PC or NAS running Stremio Service) set in Stremio's own streaming settings. Running server.js in a webOS JS service is rejected (§1.6). |
| webOS JS service | One small service, used only to fetch plugin and theme files when CORS blocks a direct fetch (GitHub release assets). |
| Mod storage | Plugins, themes and plugin settings live in IndexedDB (localStorage fallback). Preference keys keep upstream's localStorage names. |
| App id / title | `io.unofficial.stremioenhancedtv` / "Stremio Enhanced TV (unofficial)", version `1.3.0`. Icons are original. |

---

## 1. Architecture

### 1.1 Chosen approach and why

Enhanced desktop is `BrowserWindow.loadURL("https://web.stremio.com/")` plus a preload script with Node access (`src/main.ts`, `src/constants/index.ts` `URLS.STREMIO_WEB`, `src/preload/index.ts`). A webOS web app cannot inject scripts into a remote page: WAM has no preload or userscript hook, and an iframe of web.stremio.com is cross-origin, so its DOM is unreachable. The only way to get "Enhanced" behaviour on webOS is to **own the page**:

1. Build `upstream/stremio-web` (6.1.3) locally with a small patch set (§1.8) and ship it as the app's `index.html`.
2. Load `enhanced-tv.js` in `<head>` before Stremio's scripts. It does what the preload did: history patch, core capture, settings injection, the mod system, the plugin runtime and player enhancements. It also adds the TV layer (remote keys, focus, Back, VKB, 10-foot styling).

Fidelity evidence:
- The live `https://web.stremio.com/` main.js contains version `"6.1.3"`. That is exactly the vendored source.
- The live main.css contains the hashed class names that Enhanced and community plugins hard-code (`button-container-zVLH6`, `toggle-container-lZfHP`, `player-container-wIELK`, `control-bar-buttons-menu-container-M6L0_`, `slider-hBDOf`, `selected-S7SeK`, `toast-item-container-nG0uk`, `install-button-container-yfcq5`, `label-OnWh2`, `modal-container-OuxEF`).
- css-loader uses `localIdentName: '[local]-[hash:base64:5]'`, which hashes the relative path plus the local name. An unmodified folder layout and css-loader config therefore reproduce the same names. **This must not change (AC-B4).**

### 1.2 Alternatives considered (rejected)

| Alternative | Why rejected |
|---|---|
| Hosted app pointing at web.stremio.com | No script injection on webOS. Enhanced features would be impossible. |
| Local HTTP proxy service on the TV that rewrites web.stremio.com and injects the layer | Needs a long-lived JS service on the TV (webOS stops idle services), adds a moving part, and depends on a remote build we don't control. Bundling the identical 6.1.3 source is simpler and deterministic. |
| Native rewrite (Enact, or C++ with mpv) | Not "the same app", and impossible in one day. |
| Rebuild stremio-core-web WASM without reference-types to reach webOS 5–23 | Needs Rust 1.95 nightly `-Zbuild-std` plus a matching wasm-bindgen, from stremio-core source that isn't vendored. It would diverge from the shipped binary, and older engines also lack CSS the UI relies on (flex `gap` <84, `aspect-ratio` <88, `:has` <105, container queries <105/106). Out of scope. |

### 1.3 Runtime model

```
webOS WAM (Chromium 108+), origin file://  (index.html in /media/developer/apps/usr/palm/applications/<id>/)
 ├─ <head>: CSP meta → enhanced-tv/gate.js (ES5) → enhanced-tv/enhanced-tv.js → stremio-web CSS/JS
 ├─ stremio-web React app (HashRouter, spatial-navigation-polyfill already bundled by Stremio)
 │    └─ core Worker (Blob URL, WASM inlined as data: URL)  ⇄ api.strem.io, addons (CORS: ACAO *)
 ├─ enhanced-tv: core (backend) + ui (frontend) — page context, same globals as Stremio
 └─ luna bus: com.webos.media (WebOsVideo), applicationManager (open browser), our service (mod fetch)
Playback: <video> → TV hardware pipeline. HTTP/debrid direct; torrents via optional LAN streaming server.
```

### 1.4 Origin, CORS, persistence

- **Origin**: `file://` (opaque, "null"). Verified with curl: `api.strem.io` (preflight and POST), Cinemeta, `raw.githubusercontent.com` (registry and raw-hosted mods), `api.github.com` all answer `Access-Control-Allow-Origin: *`, so they work from a null origin.
- **CORS gap**: `github.com/.../releases/download/...` answers `302` **without** ACAO. Under CORS enforcement, about half of the 33 registry plugins can't be fetched directly. Mitigation: `net.fetchText` tries a direct `fetch()` first. On a network or CORS `TypeError` it calls our webOS JS service (`fetchText`, §4.4), which fetches server-side. On PC there is no service, so the UI shows a clear error toast (expected, AC-M5).
- **Updater URL**: desktop uses `github.com/.../raw/main/version`, which 301-redirects without ACAO. The TV uses the CORS-enabled equivalent `https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-community/main/version` (verified: 200, ACAO *, body `1.3.0`). The releases API stays `api.github.com` (301 carries ACAO *).
- **file:// constraints handled at build time**:
  - The core Worker is created from a Blob of embedded source, not `new Worker('<hash>/scripts/worker.js')`, because worker URLs on file:// are refused by stock Chromium.
  - The WASM is inlined as a `data:` URL because `fetch()` doesn't support `file:`.
  - wasm-bindgen's top-level `new URL('/stremio_core_web.js', document.baseURI)` throws on a `blob:` base, so it is made safe (P6).
  - `interfaceScale.ts` reads `cssRules` of same-origin sheets. On file:// `location.origin` ("file://") ≠ `new URL(href).origin` ("null"), and cross-file `cssRules` throws, so it gets a robust check plus try/catch (P8).
  - Fallback, only if the tester proves Blob workers fail under file:// in Chromium 108: use a file worker (`new Worker('<hash>/scripts/worker.js')`) and keep the WASM inlined. The PC suite then runs with `--allow-file-access-from-files`, recorded as a deviation, and TV check T1 confirms it.
- **Persistence**:
  - Stremio Core persists through `localStorage` (worker → bridge → `localStorage.getItem/setItem`, see `stremio-core-web/worker.js`): profile, authKey, library and settings, unchanged.
  - Enhanced preference keys keep upstream names in localStorage (§4.5).
  - Mod code (often 10–160 KB; Dual Subtitles is 162 KB) goes to **IndexedDB** to avoid pressure on the ~5 MB localStorage quota that Stremio's library also uses. A localStorage fallback is used only if IndexedDB can't be opened.
  - WAM persists both per app id. Data survives reboots and reinstalls of the same id, and is wiped on uninstall.
- **No service worker**: `SERVICE_WORKER_DISABLED=true`, and Workbox is removed.

### 1.5 Engine target

- **WASM evidence**: the npm `stremio_core_web_bg.wasm` (0.69.5) has a `target_features` section listing `+mutable-globals +nontrapping-fptoint +bulk-memory +reference-types +multivalue`. Validation with wabt fails without `reference_types` (`expected valid param type (got -0x11)` = externref), without `bulk_memory`, and without `sat_float_to_int`. The build therefore swaps in a core rebuilt from the same tag without reference-types and multi-value (§B-WASM). The rebuilt core needs only sign-ext, mutable-globals, nontrapping-fptoint and bulk-memory (all Chromium 75 or older), so the minimum is **webOS TV 6 (Chromium 79)**.
- LG engines by version, for reference: webOS 5 = Chromium 68, 6 = 79, 22 = 87, 23 = 94, 24 = 108, 25 = 120. The IPK runs on webOS 6 and later. The gate checks capability, not model.
- **Gate** (`gate.js`, ES5): derived at assemble time from the frontend-owned `src/boot/gate.js` (tools/assemble.mjs replaces the externref probe with `tools/legacy/gate-capabilities.js`). It blocks only Chromium < 79 or a missing `WebAssembly` object, with the full-screen message "This TV's web engine (Chromium N, parsed from UA) is too old. Requires webOS TV 6+ (Chromium 79+)." and sets `window.__ETV_UNSUPPORTED__ = true`, which enhanced-tv checks before doing anything. It also probes the engine and adds capability classes to `<html>`: `etv-nogap` (flex gap, Chromium < 84), `etv-nofv` (`:focus-visible`, < 86), `etv-noscaleprop` (`scale`, < 104), `etv-noar` (`aspect-ratio`, < 88). On `etv-nofv` engines it shims `querySelector/querySelectorAll/matches/closest` so `:focus-visible` selectors map to `:focus` instead of throwing.
- **JS**:
  - babel-loader runs on `src` **and** `node_modules` (`.js`, `.cjs`, `.mjs`, patch P10), excluding `core-js`, `@babel/runtime` and the wasm glue. It uses `@babel/preset-env` with targets from browserslist `chrome >= 79`, `useBuiltIns: 'usage'`, `corejs: 3`.
  - enhanced-tv is built with esbuild `target: chrome79`, format iife, plus an `Element.replaceChildren` polyfill (Chromium 86) as a banner.
- **CSS** (stremio-web uses features newer than 79): `color-mix()` (Chromium 111) appears in 34 files, all as `color-mix(in srgb, <var|@less> N%, transparent)`. Because declarations containing `var()` are only validated at computed-value time, a preceding fallback declaration does **not** work. The backend's PostCSS plugin therefore emits, for every rule containing `color-mix`, a duplicate rule inside `@supports not (color: color-mix(in srgb, red 50%, transparent))` with the value resolved to `rgba()` from the default dark theme's variables.
  - `text-wrap: nowrap` (114) gets a preceding `white-space: nowrap`.
  - `@starting-style`, `interpolate-size`, `scrollbar-*` degrade harmlessly and are ignored.
  - **Legacy transforms** (`tools/postcss-legacy.cjs`, run in assemble over the final `main.css`, and in build-tv over the enhanced-tv CSS, because css-modules hash class names): `:is()` expansion, `inset`, `dvh`, logical properties and `overflow: clip` rewrites (always), plus fallbacks gated by `html.etv-*` classes that never match on engines supporting the feature: flex/grid `gap` to margins (`etv-nogap`), `:focus-visible` clones under `:focus` (`etv-nofv`), `scale:` to `transform` (`etv-noscaleprop`), `aspect-ratio` to padding boxes (`etv-noar`). On Chromium 108 the legacy build renders pixel-identically to a modern build.
  - Documented gaps on Chromium 79: `:has()` (105) and `@container` (105) rules are not emulated (cosmetic only), and `.thumbnail` replaced elements may ignore the aspect-ratio fallback.
  - Autoprefixer (already in the cssnano preset) adds `-webkit-mask-image`.

### 1.6 Streaming server

- **Default: no server.** Debrid and HTTP streams (`stream.url`) go straight to `<video>`: stremio-video picks `withVideoParams(withHTMLSubtitles(WebOsVideo))` when `streamingServerURL` is null. Stremio Web's existing "server unavailable" toast covers torrent streams. Addon streams that need the server to proxy headers (`notWebReady`/`proxyHeaders`) won't play, just as on web.stremio.com without a server.
- **LAN server (ADAPT of desktop auto-start)**: the user sets `http://<pc-ip>:11470` in Stremio's own Settings → Streaming server URL (`App/StreamingServerUrlModal`). Then `withStreamingServer(WebOsVideo)` handles torrents and transcoding. The Enhanced **TV** page explains this and links to that setting.
- **Rejected: running server.js in a webOS JS service**:
  1. Stremio asked Enhanced to stop distributing server.js (changelog v1.0.1).
  2. It needs FFmpeg/FFprobe binaries for the TV SoC, and we can't ship or verify them.
  3. TV JS services run an old bundled Node and are stopped when idle or under memory pressure.
  4. Torrent caching on TV flash is small and wears it.
  5. Developer-mode services have no guaranteed lifetime.

### 1.7 Video player

- stremio-video 0.3.0 (verified source) ships `WebOsVideo`. It drives a real `<video>` element, then uses `luna://com.webos.media` (via `window.webOS.service.request`) for embedded audio and subtitle track selection and subtitle styling, and `luna://com.webos.service.config` to unlock DTS/TrueHD from the EDID.
- stremio-video selects it only when `commandArgs.platform === 'webOS'`. stremio-web passes `platform.name`, which is Bowser's lowercased OS name (`webos`), so **P4 is required**.
- `window.webOS.service.request` comes from LG's webOSTV.js, which we **do not vendor**. Backend implements a compatible shim over `window.WebOSServiceBridge || window.PalmServiceBridge` that supports `method`, `parameters`, `onSuccess`, `onFailure`, `onComplete` and `subscribe`.
- YouTube trailers use stremio-video's `YouTubeIFrameVideo` on webOS (CSP `frame-src`).
- HTMLVideo (hls.js, libass-wasm via Blob worker) remains the path on PC Chromium, which the automated tests use.

### 1.8 stremio-web build patches (backend; applied to a copy in `.work/`, never to `upstream/`)

| # | File | Change |
|---|---|---|
| P1 | `webpack.config.js` | `COMMIT_HASH = process.env.COMMIT_HASH \|\| 'stremio-web-6.1.3'` (no `git rev-parse`). `SERVICE_WORKER_DISABLED: true`. Remove `WorkboxPlugin`. babel on `node_modules` (§1.5). `devtool: false`. Two-pass build: worker first (`.wasm` → `asset/inline`), then main embeds the worker output as `asset/source`. The loaders, css-loader options and `localIdentName` stay unchanged. |
| P2 | `webpack.config.js` + `tools/postcss-tv-fallbacks.js` | PostCSS step for the `color-mix` and `text-wrap` fallbacks (§1.5). |
| P3 | `package.json` (work copy) | `"browserslist": ["chrome >= 79"]`, add `core-js@3`. |
| P4 | `src/common/Platform/device.ts` | `name = 'webOS'` when `window.webOSSystem \|\| window.PalmSystem` exists or UA contains `Web0S`/`webOS`. Otherwise unchanged. |
| P5 | `src/core/createTransport.ts` | `new Worker(URL.createObjectURL(new Blob([workerSource], {type:'text/javascript'})))`. |
| P6 | `@stremio/stremio-core-web/stremio_core_web.js` (loader string-replace) | Wrap `new URL('/stremio_core_web.js', document.baseURI).href` in try/catch. **Assert exactly one match or fail the build.** |
| P7 | `src/common/Platform/Platform.tsx` | `openExternal` keeps Stremio's whitelist and warning-URL logic, then calls `window.EnhancedTV.openExternal(finalUrl)` if present, otherwise `window.open`. |
| P8 | `src/common/interfaceScale.ts` | Robust same-origin test plus try/catch around `cssRules`. The effective scale is `profileScale × window.EnhancedTV.uiScale()`. Expose `window.EnhancedTV.reapplyScale` so the TV scale setting re-applies without touching the account-synced profile setting. |
| P9 | `src/index.html` | Remove the remote `cast_sender.js` (no Cast sender on TV; Chromecast service stays inert) and `appleid.auth.js`. Insert the CSP meta, `enhanced-tv/gate.js` and `enhanced-tv/enhanced-tv.js` right after `<meta charset>`, before any Stremio tag. Remove `<link rel="manifest">`. **Beta.3 (§10.2):** also insert `enhanced-tv/early-core.js` between `gate.js` and `enhanced-tv.js`. |
| P12 | `src/core/createTransport.ts` (applied after P5) | Beta.3 (§10.2): `init` awaits the early-compiled core module (`window.__etvCoreModule`, 45 s timeout) and passes it as `wasmModule`. Any error or timeout falls back to today's inline WASM. |
| P13 | `@stremio/stremio-core-web/worker.js` (JSON search/replace like P6) | Beta.3 (§10.2): `initialize_api` receives `{module_or_path: args.wasmModule}` when it is a `WebAssembly.Module`, otherwise today's inline WASM. **Assert exactly one match or fail the build.** |

Any extra patch must be added to this table by the PM first.

---

## 2. Feature parity matrix

Source of truth: `upstream/stremio-enhanced` (`main.ts`, `controllers/*`, `preload/**`, `components/*`, `core/*`, `constants` STORAGE_KEYS/IPC/ENHANCED_API, README, changelog v0.3–v1.3.0).
PORT = same behaviour. ADAPT = TV equivalent, described. IMPOSSIBLE = concrete reason; the UI still shows the item disabled with that reason (About/Player pages), so nothing disappears silently.

### 2.1 App shell

| ID | Feature (source) | Class | TV behaviour / reason |
|---|---|---|---|
| F01 | Loads Stremio Web (`URLS.STREMIO_WEB`) | ADAPT | Bundled 6.1.3, the same version live today. No dependency on the remote site. |
| F02 | Black background at start (`backgroundColor`) | PORT | `html,body{background:#000}`. The gate shows icon and "Loading…" until `#app` has children. |
| F03 | Single instance, focus on second launch (`requestSingleInstanceLock`) | ADAPT | webOS is single-instance. `handlesRelaunch: true` plus a `webOSRelaunch` listener handles new launch params without reloading. |
| F04 | `stremio://` protocol: addon manifest → `#/addons?addon=`, other links → player deeplink | ADAPT | Launch params `url` or `contentTarget` (`(webOSSystem\|PalmSystem).launchParams`, or relaunch detail). A manifest URL navigates to `#/addons?addon=<enc>`. Other `stremio://` links go to Stremio's DeepLinkHandler route. |
| F05 | Auto-start streaming server (Service / server.js), `--no-stremio-server` | ADAPT | No local server (§1.6). LAN server URL via Stremio settings. TV page has help and a deep link. |
| F06 | Stremio Service detect/download/install (setup, zip fallback, Flatpak, winget) | IMPOSSIBLE | No executables or installers on webOS. Apps can't install native packages. |
| F07 | server.js mode: placement instructions, FFmpeg/FFprobe download, start, `stremio-server.log`, Windows choice dialog | IMPOSSIBLE | §1.6: redistribution disallowed, no FFmpeg for the TV SoC, no long-lived Node process. |
| F08 | server.js update check (Cargo.toml) | IMPOSSIBLE | No local server.js. Stremio Settings already shows the LAN server version. |
| F09 | "Kill Stremio Service on exit" toggle (`autokillService`) | IMPOSSIBLE | No local service process. Shown disabled. |
| F10 | Streaming server reload on start (`reloadServer`) | PORT | `stremio.reloadStreamingServer()` 1.5 s after load. |
| F11 | Chromium switches (PNA off, connection limit, proxy bypass, QUIC, async DNS, no throttling) | IMPOSSIBLE | WAM accepts no command-line switches. File:// counts as the "local" address space, so LAN server requests aren't PNA-blocked; this is verified on the TV (checklist T9). |
| F12 | GPU/ANGLE backend, hardware acceleration toggle, HEVC flags (`gpuController`) | IMPOSSIBLE | The app can't configure WAM's GPU. Decoding always runs on the TV hardware pipeline (always on). Shown disabled with that note. |
| F13 | Window transparency, transparent themes, custom title bar, min/max/close/drag | IMPOSSIBLE | Fullscreen surface, no window manager, nothing behind the app. Shown disabled. |
| F14 | Window bounds/maximized persistence (`WindowState`) | IMPOSSIBLE | Always 1920×1080 fullscreen. |
| F15 | System tray, close-to-tray, tray menu (Show/Quit) | IMPOSSIBLE | No tray on webOS. Note: webOS already suspends the app on Home and resumes it from the launcher. Shown disabled. |
| F16 | External links open in the OS browser (`setWindowOpenHandler`) | ADAPT | Confirm modal, then `luna://com.webos.applicationManager/launch {id:"com.webos.app.browser", params:{target:url}}`. On PC: `window.open`. |
| F17 | DevTools (F12, Ctrl+Shift+I, `--devtools`) | ADAPT | `ares-inspect --app <id>` remote inspector (developer mode). Documented on the About page. |
| F18 | F11 fullscreen, Esc exits fullscreen synced with `escExitFullscreen` | ADAPT | Always fullscreen. Back-key semantics (§3.1) replace Esc handling. |
| F19 | Zoom Ctrl+= / Ctrl+- | ADAPT | Stremio's own Interface scale setting (synced) plus a device-local **TV UI scale** (100/125/150 %, default 125 %) via P8. |
| F20 | Reload Ctrl+R / Ctrl+Shift+R | ADAPT | "Reload app" button on the TV page. The upstream "Reload is required to disable plugins" link is kept. |
| F21 | Logging (winston, per-class loggers, stdout and files) | ADAPT | `console` with `[Enhanced][scope]` prefixes, visible through ares-inspect. No files. |
| F22 | Update check: on-start toggle, manual button, "no update" and "failed" alerts, modal with GitHub release notes | ADAPT | Same flow. Compares upstream latest against base `1.3.0`. Notes rendered as escaped plain text. Modal says the TV port must be rebuilt to update. |
| F23 | Download and run update installer (exe/dmg/AppImage) | IMPOSSIBLE | A web app can't install an IPK. Updating means rebuilding and `ares-install` from a PC. The modal says so. |

### 2.2 Player

| ID | Feature (source) | Class | TV behaviour / reason |
|---|---|---|---|
| P01 | Embedded libmpv: hwdec, 4K HDR, tone mapping, zero-copy, software fallback (`mpvPlayerController`, `mpvShellBridge`) | ADAPT | TV media pipeline through WebOsVideo: hardware decode, HDR10/HLG/Dolby Vision by the TV, DTS/TrueHD passthrough per EDID. |
| P02 | Stock Stremio controls over mpv: seek, volume, speed, audio tracks, embedded/addon/ASS subs, auto language, side drawer, statistics, next video, continue watching | ADAPT | Stremio Web's player UI on WebOsVideo. Embedded tracks via luna. Addon subtitles (incl. ASS via libass-wasm) via withHTMLSubtitles. Speed via `playbackRate`. Remote mapping §3.2. |
| P03 | Secondary subtitles (mpv `secondary-sid`) | ADAPT | Enhanced player panel: choose a second **addon/external** text track (SRT/VTT, fetched and parsed by enhanced-tv) rendered as a top overlay synced to `currentTime`. Embedded tracks can't be read in parallel: the TV pipeline renders exactly one. |
| P04 | GLSL upscalers and shaders (Anime4K, FSRCNNX, ArtCNN, CAS), ShaderManager downloads, Ctrl+Shift+U menu | IMPOSSIBLE | They need mpv's GPU render pipeline. webOS composites `<video>` on a hardware video plane that page WebGL can't post-process. |
| P05 | Stats for Nerds overlay (`I`) | ADAPT | Blue key. `I` stays Stremio's own info menu: upstream only overrides it when embedded mpv is active, which never applies here. Shows resolution, dropped/total frames (`getVideoPlaybackQuality`), buffer ahead, rate, volume, time, implementation (WebOsVideo/HTMLVideo), stream host, and Stremio `videoParams`. When the stream is served by a streaming server: peers and speed from `<base>/stats.json`, as upstream. |
| P06 | Thumbnail preview (ThumbFast) and toggle | IMPOSSIBLE | Frames come from a second libmpv instance. On webOS the decoded video sits on a hardware plane (no canvas readback path), and a second concurrent decoder would compete with playback. Stremio's seek-bar time tooltip remains. |
| P07 | Chapter ticks, chapter tooltips, Alt+←/→ chapter skip, toggle | IMPOSSIBLE | Neither the HTML5 media API nor the luna media calls used by WebOsVideo expose container chapters. |
| P08 | Frame interpolation toggle | IMPOSSIBLE | mpv `display-resample`/`tscale`. Motion smoothing is the TV's own picture setting (TruMotion), which apps can't control. |
| P09 | Aspect ratio override (Default/16:9/16:10/21:9/4:3/Crop) plus Shift+A cycle with toast | ADAPT | CSS geometry on the `<video>` (forced-ratio box; Crop = `object-fit: cover`). Cycled from the Enhanced player panel (Red key) with the same toast. Persisted in `enhancedtv.aspectRatio`. Shift+A also cycles it on a keyboard. |
| P10 | HTML5 fallback: embedded subtitles JIT extraction via server HLS (`EmbeddedSubtitles`) | ADAPT | On webOS not needed (luna provides embedded tracks). On the HTMLVideo path ported as-is (needs a streaming server). |
| P11 | HTML5 fallback: enable audio-track menu from `video.audioTracks` (`AudioTracks`) | ADAPT | Same split as P10. |
| P12 | Volume persistence (`VolumePersistency`, key `stremio_enhanced_volume_state`) | PORT | Same code on the `<video>` element. Remote volume keys remain TV system volume. |
| P13 | External player: VLC/MPV/PotPlayer, custom paths, auto-detect, subs and start time, progress sync (`TimeChanged`), mark watched ≥90 % | IMPOSSIBLE | No third-party player executables. webOS apps can only launch apps by id, and there's no documented system player that accepts a URL plus subtitles plus start time. Shown disabled. |
| P14 | React DOM `removeChild` guard in player (`patchReactDom`) | PORT | Installed in boot. |

### 2.3 Mods (themes, plugins, marketplace, plugin API)

| ID | Feature (source) | Class | TV behaviour / reason |
|---|---|---|---|
| M01 | Themes list with name/version/description/author (`theme-item`) | PORT | All metadata HTML-escaped (upstream didn't escape). |
| M02 | "Default" theme entry | PORT | |
| M03 | Apply theme, persist `currentTheme`, Applied/Apply button state | PORT | `<style id="activeTheme">` with the stored CSS, appended last in `<head>` (replaces the `file://` link). |
| M04 | Theme `@requirements` check → "Missing Required Plugins" alert | PORT | Alert via TV modal. |
| M05 | Install themes by dropping into the folder, "Open Themes Folder" | ADAPT | "Install theme from URL" (prompt with VKB, https only, `.theme.css` name) plus Marketplace. |
| M06 | Plugins list with metadata (`plugin-item`) | PORT | Escaped. |
| M07 | Enable/disable toggle. Load on enable. Disable needs a reload (notice with link) | PORT | Same semantics. The notice has a focusable "Reload now" button. |
| M08 | "Toggle All Plugins" | PORT | Same logic (enable all if none enabled, else disable all plus reload notice). |
| M09 | Install plugins by dropping into the folder, "Open Plugins Folder" | ADAPT | "Install plugin from URL" (https, `.plugin.js`, consent §6). |
| M10 | Plugin wrapper: scoped `StremioEnhancedAPI` shadow, try/catch crash isolation (`modController.loadPlugin`) | PORT | Same wrapper text, executed in page context with `//# sourceURL=enhanced-plugin/<file>`. |
| M11 | Plugin settings: `registerSettings` schema validation (input/toggle/select), settings button shown, settings modal, save on close, get/getAll/save, `onSettingsSaved`, clear on disable | PORT | Values stored in IndexedDB instead of `<name>.plugin.json`. Same return semantics (`getSetting` on a missing config rejects as upstream). Select is a TV option list (§3.4). |
| M12 | Plugin `showAlert(type,title,message,buttons)` → Electron message box, returns index | ADAPT | Focus-trapped TV modal that returns the button index (Back = cancelId, matching upstream `cancelId: buttons.length>1?1:0`). |
| M13 | Plugin `showPrompt` | PORT | Same modal plus VKB behaviour. |
| M14 | Plugin `logger.info/warn/error` | ADAPT | `console` with `[plugin:<name>]` prefix. |
| M15 | Plugin `player.on/once/off/getState` (play, pause, seeked, timeupdate, ended, trackchange) | ADAPT | Derived from `<video>` events plus Stremio core `player` state. `getState()` keeps the same keys (`paused,time,duration,seeking,ended,path,tracks,sid,aid,vid,secondarySid`). Tracks mapped to `{id,type,lang,title,selected,external}`. |
| M16 | Plugin `mpv.set/command/observe` | ADAPT | Mapped subset: `pause`, `time-pos` (set = seek), `duration`, `volume` (0–100), `mute`, `speed`, `seeking`, `eof-reached`, `path`, `track-list`, `aid`/`sid` (read-only). Commands `seek <s> [relative\|absolute]`, `cycle pause`, `stop`, `set`. Anything else is a no-op plus a warning. |
| M17 | Plugin `shell.setShaderPreset` | IMPOSSIBLE | No shaders (P04). Resolves `false`. |
| M18 | Plugin `shell.getPlaybackStats` | ADAPT | Returns the P05 data in the `PlaybackStats` shape (fields not available are `null`). |
| M19 | Plugin `shell.requestThumbnail` | IMPOSSIBLE | P06. Resolves `null`. |
| M20 | Plugin downloads API (`enqueueDownloads` … `onDownloadProgress`, local library HTTP server) | IMPOSSIBLE | No user filesystem, folder picker or disk-space API for web apps. Quota-bound IndexedDB is unfit for multi-GB video, and there's no local HTTP server to serve files to the player. All 15 functions exist and reject with `Error('Downloads are not available on webOS')` (`onDownloadProgress` is a no-op). |
| M21 | Update check via `@updateUrl`, Update button, apply | PORT | Uses `net.fetchText` (direct, then service). https only. |
| M22 | Plugin update not in registry → warning Yes/No/"View Source Code" | ADAPT | Same text and buttons. "View Source Code" opens an in-app scrollable source viewer (the new code), with an extra "Open in browser" button (F16). |
| M23 | Marketplace: fetch registry, cache, loading/empty/error plus Retry | PORT | |
| M24 | Marketplace search | PORT | VKB (§3.3). |
| M25 | Cards: preview image (click = open full image), type icon, version, author, description, "Open repository" | ADAPT | Preview opens an in-app full-screen image viewer. Repository opens the LG browser (F16). |
| M26 | Install/uninstall with live state sync. Uninstalling the active theme → Default. Uninstalling an enabled plugin removes it from `enabledPlugins` | PORT | Install adds the consent step (§6). |
| M27 | "Submit your themes and plugins here" link | ADAPT | Opens the LG browser (F16). |
| M28 | List layout controls: 1/2 columns, narrow/wide (`enhanced_list_columns`, `enhanced_list_width`) | PORT | |
| M29 | Metadata parser (`/** @name @description @author @version [@updateUrl @source @license @homepage @requirements] */`) | PORT | Identical rules (required keys, requirements JSON or CSV). |
| M30 | Load enabled plugins on startup | PORT | On `window load`, as upstream. |

### 2.4 Settings UI and internals

| ID | Feature (source) | Class | TV behaviour / reason |
|---|---|---|---|
| S01 | "Stremio Enhanced" nav group in Settings (Themes, Plugins, Marketplace, Player, About), routes `#/settings/enhanced/<id>`, native-looking classes copied from Stremio, highlight handling (`settingsBuilder`) | PORT | Same selectors (valid for 6.1.3). Adds a **TV** item (`#/settings/enhanced/tv`, §3.6). |
| S02 | Player page (thumbnail, chapters, interpolation, aspect, stats/shader help, shader grid) | ADAPT | Aspect ratio, secondary subtitles help, stats key help, remote key legend. Thumbnail, chapters, interpolation and shaders appear as disabled rows with their IMPOSSIBLE reasons. |
| S03 | About page: developer credit (REVENGE977), version | PORT | Plus "TV port (unofficial), based on Stremio Enhanced 1.3.0 (MIT) and Stremio Web 6.1.3 (GPL-2.0)", and the disabled rows for F09/F12/F13/F15/P13/D01. |
| S04 | Toasts in Stremio's toast container (`createToast`) | PORT | |
| S05 | `pushState`/`replaceState` → `hashchange` patch | PORT | In boot. |
| S06 | Core capture (`window.services` trap, `__permanentCore`) | PORT | Plus a compat alias: when `window.services` lacks `core`, expose a non-enumerable `services.core = { transport: window.core, getState, dispatch }`. Plugins like AniSkip call `window.services.core.transport.getState`, which 6.1.3 no longer provides. Harmless superset. |
| S07 | Default settings init (`initializeUserSettings`) | PORT | Only keys that are meaningful on TV (§4.5). |

### 2.5 Integrations

| ID | Feature (source) | Class | TV behaviour / reason |
|---|---|---|---|
| D01 | Discord Rich Presence: toggle, watching/paused/exploring/menu, posters, late Discord start, external player, autoplay next (`DiscordPresence`, `discordTracker`) | IMPOSSIBLE | Discord RPC talks to a local Discord client over IPC on the same machine. There's no Discord desktop client on webOS. Shown disabled. |
| A01 | AniSkip (README feature; shipped as registry plugin "Stremio AniSkip") | PORT | Runs unmodified through the plugin runtime. It needs inline-script and eval CSP (it injects `<script>` text), hashed classes (`player-container-wIELK`, `slider-hBDOf`, …), `video`, and `crypto.randomUUID` (Chromium 92). Verified in AC-M6. |

**Counts: PORT 28 · ADAPT 29 · IMPOSSIBLE 19 (76 rows).**
IMPOSSIBLE: F06, F07, F08, F09, F11, F12, F13, F14, F15, F23, P04, P06, P07, P08, P13, M17, M19, M20, D01.

---

## 3. TV requirements

### 3.1 Back key (keyCode 461; also `key` `GoBack`/`BrowserBack`) — first match wins

1. webOS VKB visible (`keyboardStateChange` detail.visibility) → do nothing (the system closes it).
2. An Enhanced overlay is open (alert, prompt, consent, plugin settings, source viewer, image viewer, option list, exit confirm, player panel, stats overlay) → close it as Cancel.
3. A Stremio overlay is open (modal dialog, popup/menu, context menu, bottom sheet, player side menus) → dispatch a synthetic `keydown` Escape (`key:'Escape', code:'Escape', keyCode:27`, bubbling) at `document.activeElement`, which is how Stremio closes them.
4. Focus is in a text input → blur it and focus its nearest focusable container.
5. On `#/player` → synthetic Escape. This is Stremio's `exit` shortcut, which goes back.
6. Any route other than home (`#/` board) → `history.back()`. If there's no in-app history (deep-link launch), go to `#/`.
7. Home with nothing open → "Exit Stremio Enhanced TV?" (Exit / Cancel; Back = Cancel). Exit → `window.close()`. **Superseded in beta.3 by §10.3** (Leave minimizes the app).

`appinfo.disableBackHistoryAPI: true` makes WAM deliver 461 to the page.

### 3.2 Remote keys

| Key (keyCode) | Outside player | In player |
|---|---|---|
| Arrows (37–40) | Spatial navigation (Stremio's bundled spatial-navigation-polyfill, keyMode ARROW) | Controls hidden: ←/→ seek (Stremio shortcuts), ↑/↓ show controls and focus play/pause. Controls shown: move focus. |
| OK (13) | Activate focused element. Non-native focusables (`[tabindex]`, `role=button`) get `click()` from a late bubble listener only if no earlier handler called `preventDefault` (no double activation). | Controls hidden: play/pause (synthetic Space). |
| Back (461) | §3.1 | §3.1 |
| Play 415 / Pause 19 | — | Play / pause (synthetic Space only when the state differs) |
| Stop 413 | — | Exit player (synthetic Escape) |
| FF 417 / RW 412 | — | Synthetic ArrowRight / ArrowLeft (seek) |
| Red 403 | — | Enhanced player panel (aspect ratio cycle and list, secondary subtitles, stats toggle) |
| Green 404 | — | Subtitles menu (synthetic `S`) |
| Yellow 405 | — | Audio menu (synthetic `A`) |
| Blue 406 | — | Stats for Nerds |
| Ch+ 33 / Ch− 34 | Page up/down in scrollable lists | — |
| 0–9 | Stremio shortcuts (1–6 tabs, 0 search), suppressed while typing | Same |

All key handling is one capture-phase `keydown` listener on `window`, registered in `<head>` before Stremio's scripts so it runs first. It ignores events while an editable element has focus, except Back and arrows leaving the field (§3.3).

### 3.3 Focus, pointer, keyboard

- Every interactive Enhanced element is focusable with `tabindex="0"`. Upstream uses `-1` on toggles and buttons, which the polyfill skips. There's a visible TV focus ring (4 px accent outline, 2 px offset; cards scale 1.04). The ring is shown when `html.etv-dpad` is set and hidden while the Magic Remote pointer is visible (`html.etv-pointer`, via `cursorStateChange`).
- After a route change, if `document.activeElement === body`, focus the first focusable in the route content (Board: first nav item).
- Modals trap focus and restore it to the opener when they close. Initial focus goes to the primary button (or the input, for prompts).
- **Magic Remote**: pointer hover focuses the focusable under it (`focus({preventScroll:true})`), click = OK, wheel scrolls natively. When the pointer hides, D-pad resumes from the current focus.
- **VKB**: focusing a text input shows the webOS keyboard (system behaviour). OK on an input that's already focused re-opens it (blur, then focus). Up/Down leave the field. Left/Right move the caret and leave at the ends (polyfill `handlingEditableElement`). Enter submits (search: Stremio's own; Enhanced prompt: Submit).
- **No native `<select>`** in Enhanced UI. Use an option-list modal instead (aspect ratio, plugin `select` settings, scale).

### 3.4 10-foot readability

- Viewport 1920×1080 (`resolution` in appinfo).
- Device-local **TV UI scale** default 125 % (P8). The user's synced Stremio interface scale is never written.
- Enhanced pages: body text ≥ 24 px and headings ≥ 32 px at 100 % scale, rows ≥ 64 px high, and modals within a 90 % safe area.
- **Performance mode** (default on, TV page toggle, key `enhancedtv.perfMode`) overrides `backdrop-filter: none` and disables non-essential transitions and animations. Stremio uses `backdrop-filter` in 25 style files, which is costly on TV GPUs.

### 3.5 Launch and exit

- Cold start shows the gate splash (black, icon, "Loading…") until Stremio renders.
- Launch params are handled on start and on `webOSRelaunch` (F04).
- Exit only through the §3.1 confirm (or system Home/Exit). Home suspends the app, which is webOS default. (Beta.3: see §10.3.)

### 3.6 TV settings page (`#/settings/enhanced/tv`)

- TV UI scale (100/125/150).
- Performance mode.
- Streaming server help: text plus a button to Stremio's streaming server URL setting.
- Remote key legend.
- Reload app.
- Exit app.
- Diagnostics: webOS/SDK version, model, Chromium version, app version, and IndexedDB status, from `luna://com.webos.service.tv.systemproperty/getSystemInfo` and the UA. Shown locally only.

### 3.7 appinfo.json (backend; `webos/appinfo.json`)

```json
{
  "id": "io.unofficial.stremioenhancedtv",
  "version": "1.3.0",
  "vendor": "Unofficial community build",
  "type": "web",
  "main": "index.html",
  "title": "Stremio Enhanced TV (unofficial)",
  "icon": "icon.png",
  "largeIcon": "largeIcon.png",
  "iconColor": "#1d2027",
  "resolution": "1920x1080",
  "disableBackHistoryAPI": true,
  "handlesRelaunch": true,
  "transparent": false
}
```

- Service id: `io.unofficial.stremioenhancedtv.service`.
- Icons: `icon.png` 80×80 and `largeIcon.png` 130×130, **original design**:
  - Since beta.24: rounded square of graphite glass (gradient `#3a3e47` to `#101216`, a soft sheen across the top).
  - An "E" of a gold-to-coral stem and three slanted bars in gold `#ffc95e`, amber `#f08a3c` and coral `#e2564f`.
  - (Before beta.24: navy square, gold TV outline, white "E", amber dot.)
  - No purple, no play-triangle mark, no Stremio artwork or wordmark.
  - Generated by `tools/make-icons.py` (Pillow 13 is available). Both script and PNGs are committed.

---

## 4. Work breakdown, ownership, interface

### 4.1 Repository layout and strict ownership

| Path | Owner | Contents |
|---|---|---|
| `SPEC.md` | PM | This document |
| `upstream/**` | nobody (read-only) | Vendored sources. Backend commits it untouched in its first commit (no `node_modules`). |
| `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore` | Backend | Root tooling. Scripts listed in 4.3. |
| `tools/**` | Backend | `build-web.mjs` (copy to `.work/`, apply patches, `npx pnpm@11.8.0 install --frozen-lockfile`, two-pass webpack), `postcss-tv-fallbacks.js`, `build-tv.mjs` (esbuild), `assemble.mjs`, `package.mjs` (ares-package), `make-icons.py`, `notices.mjs` |
| `patches/stremio-web/**` | Backend | P1–P9 as `git apply`-able patches plus the P6 replace spec |
| `webos/appinfo.json`, `webos/icons/**` | Backend | |
| `webos/service/**` | Backend | `package.json`, `services.json`, `index.js` (JS service) |
| `src/core/**` | Backend | Platform shim, prefs, storage, mod manager, plugin-settings store, net, updater, Stremio bridge, metadata parser, boot hooks |
| `src/entry.ts` | Frontend | Bundle entry: `core.boot()`, then `ui.installEarly(core)`, then `ui.start(core)` |
| `src/boot/gate.js` | Frontend | ES5 gate and splash (copied verbatim by `assemble`) |
| `src/ui/**` | Frontend | Keys/focus/Back/VKB/pointer, TV styles, settings injection and all Enhanced pages, theme application, plugin runtime (`window.StremioEnhancedAPI` plus the scoped wrapper), marketplace UI, consent/alert/prompt/option-list/source/image modals, toasts, update modal, player enhancements (P03, P05, P09, P10, P11, P12, M15, M16, M18), React DOM guard wiring, exit confirm, TV page |
| `tests/**` (own `package.json`) | Tester | Playwright 1.28.1, es-check, http-server, unit tests for core and service, reports |
| `SECURITY_REVIEW.md` | Security lead | Final review |

Rules:
- Frontend imports from core **only** through `src/core/index.ts`.
- Backend never touches `src/ui`, and frontend never touches `tools`, `patches`, `webos` or `src/core`.
- Contract changes are requested through the PM and recorded here.

### 4.2 How the bundle is loaded

- `dist/app/index.html` `<head>` order:
  1. `<meta charset>`
  2. CSP meta (§6)
  3. `<script src="enhanced-tv/gate.js">`
  4. `<script src="enhanced-tv/enhanced-tv.js">`
  5. Stremio's CSS and scripts
- `enhanced-tv.js` is an esbuild iife (`target: chrome79`, no source map in the IPK) built from `src/entry.ts`. It runs synchronously before Stremio.
- `entry.ts` calls `core.boot()`, which:
  - installs the history patch, the `services`/`onCoreEvent` traps and the React DOM guard;
  - installs the `window.webOS.service` shim;
  - defines `window.EnhancedTV = { openExternal, uiScale, reapplyScale, core }`, which P7 and P8 use. `core` here is a frozen **read-only facade** (SEC-3): read-only `mods` (list/get/isInstalled/fetchRegistry/enabledPlugins/currentTheme), `prefs.get/getBool`, `platform`, `stremio`, `pluginSettings`, `parseMetadata`, `isNewerVersion`. Nothing that downloads, installs, updates, removes or enables code, writes prefs, or fetches URLs is reachable from the page. The UI gets the full core by module import.
- Then `ui.installEarly(core)` (key listener, root classes). On `DOMContentLoaded`, `ui.start(core)` awaits `core.mods.ready()`, applies the theme and wires routes. Plugins load on `window load`.

### 4.3 Build pipeline (backend)

- `npm run build:web`: `.work/stremio-web` ← copy of `upstream/stremio-web`, plus patches, plus pnpm install, plus webpack → `.work/stremio-web/build`.
- `npm run build:tv`: `tsc --noEmit`, plus esbuild → `.work/enhanced-tv/enhanced-tv.js`.
- `npm run assemble` → `dist/app/`, which contains:
  - the web build;
  - `enhanced-tv/{gate.js,enhanced-tv.js}`;
  - `appinfo.json`, `icon.png`, `largeIcon.png`;
  - `THIRD_PARTY_NOTICES.txt`: Stremio Web GPL-2.0 notice plus a pointer to the source in the repo, Enhanced MIT, stremio-core-web/stremio-video MIT, and generated npm license list.
  - It also produces `dist/service/`.
- `npm run package`: `ares-package dist/app dist/service -o dist/ipk` using devDependency `@webos-tools/cli@3.2.6` (needs Node ≥ 20; we have 22) → `dist/ipk/io.unofficial.stremioenhancedtv_1.3.0_all.ipk`.
- `npm run build`: all of the above. The build must fail loudly on any patch, P6 match or assertion failure.

### 4.4 webOS JS service (`webos/service`)

- Implemented with `require('webos-service')`, plain CommonJS, Node `https` only (no fetch, no deps).
- Methods:
  - `ping`.
  - `fetchText {url}` → `{returnValue, status, finalUrl, contentType, bytes, sha256, text}`.
- Rules:
  - `https:` only, initially and on every redirect (≤ 5).
  - 2 MiB cap, 15 s timeout.
  - Reject `localhost`, loopback, private, link-local and CGNAT targets (literal and DNS-resolved).
  - No cookies or auth headers. Generic UA `StremioEnhancedTV-ModFetcher`.
  - Errors `{returnValue:false, errorCode, errorText}`.
- The handler logic lives in a pure module (`fetcher.js`) so tests run it under Node 22 with a stubbed `webos-service`.

### 4.5 Storage keys

- localStorage, upstream names:
  - `enabledPlugins` (JSON array of file names)
  - `currentTheme` (`"Default"` or file name)
  - `checkForUpdatesOnStartup` (`"true"` default)
  - `enhanced_list_columns`, `enhanced_list_width`
  - `stremio_enhanced_volume_state`
- Not written on TV: `discordrichpresence`, `autokillService`, `externalPlayer*`, `closeToTray`.
- New keys:
  - `enhancedtv.uiScale` (`"1"|"1.25"|"1.5"`, default `"1.25"`)
  - `enhancedtv.perfMode` (`"true"`)
  - `enhancedtv.aspectRatio`
- IndexedDB `enhancedtv` v1:
  - `mods` {keyPath `fileName`}: `{fileName, type:'plugin'|'theme', source, meta, installedFrom, registryVersion, sha256, installedAt, updatedAt}`
  - `pluginSettings` {keyPath `plugin`}: `{plugin, values}`
- Fallback: localStorage `enhancedtv.mod.<fileName>` / `enhancedtv.settings.<plugin>`.
- Stremio's own keys (`profile` etc.) are never read or written by enhanced-tv. The bridge uses only `window.core`.

### 4.6 Core contract (`src/core/index.ts`, backend implements; types are binding)

```ts
export type ModType = 'plugin' | 'theme';
export interface MetaData { name: string; description: string; author: string; version: string;
  updateUrl?: string; source?: string; license?: string; homepage?: string; requirements?: string[]; }
export interface RegistryEntry { name: string; description: string; author: string; version?: string;
  preview?: string; download: string; repo?: string; }
export interface InstalledMod { fileName: string; type: ModType; source: string; meta: MetaData;
  installedFrom: string | null; registryVersion: string | null; sha256: string; installedAt: number; updatedAt: number; }
export interface PendingMod { fileName: string; type: ModType; source: string; meta: MetaData;
  url: string; sha256: string; bytes: number; inRegistry: boolean; registryVersion: string | null; }
export interface UpdateInfo { fileName: string; installed: MetaData; next: MetaData; source: string;
  sha256: string; updateUrl: string; registryVersion: string | null; inRegistry: boolean; }
export type ErrorCode = 'NETWORK' | 'CORS_BLOCKED' | 'HTTP' | 'TOO_LARGE' | 'NOT_HTTPS' | 'INVALID_NAME'
  | 'INVALID_METADATA' | 'STORAGE' | 'NOT_FOUND' | 'SERVICE_UNAVAILABLE';
export class EnhancedError extends Error { code: ErrorCode; }

export interface Platform {
  readonly isWebOS: boolean; readonly chromiumMajor: number | null;
  deepLink(): string | null;                       // normalized launch-param URL (F04)
  onRelaunch(cb: (deepLink: string | null) => void): void;
  onKeyboardVisibility(cb: (v: boolean) => void): void; isKeyboardVisible(): boolean;
  onPointerVisibility(cb: (v: boolean) => void): void;
  openExternal(url: string): Promise<void>; exit(): void;
  deviceInfo(): Promise<{ modelName?: string; sdkVersion?: string; firmwareVersion?: string; chromium?: string }>;
}
export interface Prefs { get(key: string): string | null; set(key: string, v: string): void;
  getBool(key: string, def: boolean): boolean; onChange(cb: (key: string) => void): () => void; }
export interface ModManager {
  ready(): Promise<void>;                                  // open DB, load cache
  list(type: ModType): InstalledMod[];                     // sync, from cache
  get(fileName: string): InstalledMod | null; isInstalled(fileName: string): boolean;
  fetchRegistry(force?: boolean): Promise<{ plugins: RegistryEntry[]; themes: RegistryEntry[] }>;
  download(url: string, type: ModType): Promise<PendingMod>;   // fetch + validate, NOT saved
  install(p: PendingMod, grant: ConsentGrant): Promise<InstalledMod>;   // grant = grantConsent(p), made only after the consent dialog says yes (single use, bound to the exact object and its sha256)
  grantConsent(target: PendingMod | UpdateInfo): ConsentGrant;
  uninstall(fileName: string): Promise<void>;              // also enabledPlugins/currentTheme/settings cleanup (M26)
  checkUpdate(fileName: string, o?: { userInitiated?: boolean }): Promise<UpdateInfo | null>;   // fetches only on user action, or once per session when 'checkForUpdatesOnStartup' is on
  applyUpdate(u: UpdateInfo, grant: ConsentGrant): Promise<InstalledMod>;   // UpdateInfo.verified = bytes came from the registry's download URL
  enabledPlugins(): string[]; setPluginEnabled(fileName: string, on: boolean): void;
  currentTheme(): string; setCurrentTheme(fileNameOrDefault: string): void;
  onChange(cb: () => void): () => void;
}
export interface PluginSettingsStore {                     // upstream SettingsApiController semantics
  get(plugin: string, key: string): Promise<unknown>; getAll(plugin: string): Promise<Record<string, unknown>>;
  save(plugin: string, key: string, value: unknown): Promise<boolean>;
  onSaved(plugin: string, cb: (all: Record<string, unknown>) => void): void;   // replaces previous cb
  registerSchema(plugin: string, schema: unknown): Promise<true>;            // validates like upstream
  getSchema(plugin: string): unknown[] | null; clearSchema(plugin: string): boolean;
}
export interface StremioBridge { whenReady(): Promise<void>; getState<T = any>(model: string): Promise<T>;
  dispatch(action: object, model?: string): Promise<void>; encodeStream(stream: object): Promise<string>;
  onNewState(cb: (args: unknown) => void): () => void; reloadStreamingServer(): void; }
export interface Updater { check(): Promise<{ current: string; latest: string; hasUpdate: boolean; notes: string }>; }
export interface Net { fetchText(url: string, o?: { timeoutMs?: number; maxBytes?: number }):
  Promise<{ status: number; finalUrl: string; text: string; sha256: string; via: 'direct' | 'service' }>; }
export interface Logger { info(m: string): void; warn(m: string): void; error(m: string): void; }
export interface EnhancedCore {
  readonly version: { port: '1.3.0'; enhanced: '1.3.0'; stremioWeb: '6.1.3' };
  boot(): void; platform: Platform; prefs: Prefs; mods: ModManager; pluginSettings: PluginSettingsStore;
  stremio: StremioBridge; updater: Updater; net: Net;
  parseMetadata(text: string): MetaData | null; isNewerVersion(a: string, b: string): boolean;
  logger(scope: string): Logger;
}
declare const core: EnhancedCore; export default core;
```

- `download()` validates:
  - https;
  - file name = URL basename ending in `.plugin.js`/`.theme.css`, `[A-Za-z0-9._-]` only;
  - metadata present;
  - size ≤ 2 MiB.
- It sets `inRegistry` / `registryVersion` by matching `download` URLs ending with the file name, as upstream `getRegistryPluginVersion`.

### 4.7 Plugin-facing API (frontend implements on `window.StremioEnhancedAPI`)

The flat object has exactly upstream's keys:
- `info`, `warn`, `error`
- `getSetting`, `getSettings`, `saveSetting`, `registerSettings`, `getRegisteredSettings`, `clearRegisteredSettings`, `onSettingsSaved`
- `showAlert`, `showPrompt`
- `applyTheme`
- `setHardwareAcceleration`/`getHardwareAcceleration` (resolve `true`/no-op)
- `launchExternalPlayer` (resolves `{success:false,error}`), `getExternalPlayerPaths` (all null)
- `isAvailable` (false), `getBackendInfo`, `command`, `setProperty`, `getProperty`, `stop`, `getPlaybackStats`, `getChapters` (`[]`), `getPlayerPrefs`, `setShaderPreset`, `setThumbnailPreview`, `setChapterMarkers`, `setFrameInterpolation`, `setAspectRatio` (works), `requestThumbnail`, `onChaptersUpdated`, `onThumbnailReady`
- `mpv`, `shell`, `player`
- the 15 downloads functions

The per-plugin scoped wrapper is upstream's `modController.loadPlugin` text. Impossible functions resolve or reject as stated in §2 and never throw synchronously.

### 4.8 Task lists

- **Backend**:
  1. Contract stub of `src/core/index.ts` committed **first** (types plus throwing stubs) so frontend can compile.
  2. `tools/build-web.mjs` plus patches P1–P9, PostCSS plugin.
  3. Core modules: platform shim, prefs, IndexedDB store, mod manager, plugin settings, net with service fallback, updater, Stremio bridge, boot hooks, metadata parser.
  4. Service.
  5. Icons, appinfo, notices.
  6. Assemble and package.
  7. Commit `upstream/` untouched.
- **Frontend**:
  1. Gate.
  2. Key manager, Back state machine, focus, pointer, VKB.
  3. TV styles, scale and perf mode.
  4. Settings injection and pages (Themes, Plugins, Marketplace, Player, About, TV) ported from `settingsBuilder`, `settingsInjector` and components, escaped.
  5. Modals and toasts.
  6. Theme application.
  7. Plugin runtime and API.
  8. Marketplace UI with consent.
  9. Update modal.
  10. Player panel: aspect, secondary subs, stats; P10/P11/P12; player API.
  11. Deep-link handling.
  12. Exit confirm.
- **Tester**: §5, looping with the devs until all AC pass.
- **Security lead**: §6 → `SECURITY_REVIEW.md`.

---

## 5. Acceptance criteria and test plan

All automated tests run on this Windows PC, from `tests/`.

- **Browser**: Playwright **1.28.1** Chromium (= Chromium 108, the webOS 24 engine), installed with `npx playwright@1.28.1 install chromium`. If that download is unavailable, mark the run **BLOCKED**, run on current Chromium and record it. Never skip silently.
- **Page**: `file://` URL of the **extracted IPK** (`data.tar.gz` → `usr/palm/applications/io.unofficial.stremioenhancedtv/index.html`), viewport 1920×1080, launch flag `--autoplay-policy=no-user-gesture-required`, no other flags.
- **Keys**: remote keys are sent with CDP `Input.dispatchKeyEvent` (`windowsVirtualKeyCode` 461/403–406/415/19/413/417/412). Arrows and Enter use `page.keyboard`. **No mouse** in the navigation tests.

**Build and package**
- AC-B1: `npm run build` succeeds from a clean clone (after `npm ci`), with no manual steps.
- AC-B2: `dist/ipk/*.ipk` exists. The extracted contents include `appinfo.json` (fields as §3.7), both icons at the right pixel sizes, `index.html`, `enhanced-tv/gate.js`, `enhanced-tv/enhanced-tv.js`, `THIRD_PARTY_NOTICES.txt` and the service files with the service id.
- AC-B3: `npx es-check es2022` passes on every `.js` in the app except `gate.js`, which passes `es5`. No `fetch(` of `file:`. The worker is not loaded by file URL.
- AC-B4: Built CSS contains all ten class names listed in §1.1.
- AC-B5: Every built CSS rule containing `color-mix(` has a matching `@supports not (...)` fallback. `index.html` contains no `http(s)://` `<script src>`. `cast_sender` and `appleid` are absent.

**Runtime (Chromium 108, file://)**
- AC-R1: The app boots to the Board with no uncaught errors. `window.core` exists. The core init is OK (WASM loaded from the data URL, Blob worker).
- AC-R2: Gate: with `WebAssembly.validate` stubbed to false (init script), the unsupported screen shows and enhanced-tv does nothing.
- AC-R3: Network capture during the whole suite: no requests to `sentry.io` or analytics hosts other than Stremio's own `api.strem.io`. The authKey value (from `localStorage.profile` after an optional test login) appears only in requests to `api.strem.io`.
- AC-R4: Reload keeps the Stremio profile/settings and all Enhanced keys.

**Navigation (D-pad only)**
- AC-N1: Board → Discover → open a title → streams list → Back returns to the title, then to Discover, then to the Board. The focused element is always visible with the focus ring.
- AC-N2: Settings → Stremio Enhanced → Themes, Plugins, Marketplace, Player, About and TV are each reachable and every control on them is focusable and activatable with OK.
- AC-N3: Back closes in order: Enhanced modal → Stremio popup/menu → leaves player → previous route → exit confirm on Board. Exit confirm Cancel keeps the app. Exit calls `window.close`.
- AC-N4: The marketplace search field takes typed text, filters results, and arrows leave the field.
- AC-N5: Color keys and media keys in the player do what §3.2 says.

**Mods**
- AC-M1: Marketplace loads the 33 plugins and 3 themes from the registry.
- AC-M2: Install the theme "Amoled Dark" (raw.githubusercontent) → consent → apply → `#activeTheme` contains its CSS → reload → still applied. Uninstall → Default.
- AC-M3: Install the plugin "Slash to Search" → consent → enable → its `<script id>` exists → reload → still enabled. Disable shows the reload notice.
- AC-M4: "Install plugin from URL" with an `http://` URL is rejected (`NOT_HTTPS`, nothing stored). Plugin settings: the tester writes a fixture plugin that calls `registerSettings` with input, toggle and select straight into the `enhancedtv` IndexedDB `mods` store with `page.evaluate` (no test hooks in product code), then reloads and enables it. Its settings button appears, the modal opens, values save and persist, and `onSettingsSaved` fires. An invalid schema is rejected.
- AC-M5: Installing a GitHub-release-hosted plugin on PC fails cleanly (`CORS_BLOCKED`/`SERVICE_UNAVAILABLE` toast, nothing stored).
- AC-M6: Installing and enabling "Stremio AniSkip" throws no CSP violation and no uncaught error, and sets `localStorage.aniskip_userid`.
- AC-M7: Update flow: a stored plugin with an older `@version` and an `@updateUrl` pointing at newer content shows Update. When the version isn't in the registry, the warning has Yes/No/View Source, and View Source shows the code.

**Service (Node 22 unit tests, stubbed `webos-service`)**
- AC-S1: `fetchText` downloads the Dual Subtitles GitHub release asset (follows the 302) and returns the sha256.
- AC-S2: `fetchText` rejects `http:` URLs, private/loopback targets, bodies over 2 MiB, and more than 5 redirects.

**Playback**
- AC-P1: An HTTP-served WebM (VP8/VP9; generated locally with MediaRecorder or a CC-licensed sample), served with Range support, played through `core.encodeStream({url})` → `#/player/<enc>`: `video.currentTime` passes 3 s and advances, with no Stremio error overlay. Volume persistence round-trips. Blue opens the stats overlay with a non-empty resolution. Red opens the panel, and the aspect ratio change alters the video box.
- AC-P2: webOS emulation (UA containing `Web0S`, plus an init script defining a fake `PalmServiceBridge` that records calls): `platform.name` is `webOS`, playback of the same WebM starts, and the bridge records at least one `luna://com.webos.` call from WebOsVideo.

**Security**
- AC-X1: The secret scan over the repo (patterns for tokens, keys and `.env`) is clean. `.gitignore` covers `.env`, `*.ipk`, `dist/`, `.work/`.
- AC-X2: The CSP meta is present and identical to §6. All §6 checks pass.

**Real-TV manual checklist** (user, webOS 24+)

| ID | Check |
|---|---|
| T1 | Install with `ares-setup-device` and `ares-install dist/ipk/*.ipk`. The icon and title appear and the app launches. |
| T2 | Log in with email and password through the VKB. The Board loads. |
| T3 | D-pad through Board, Discover, Library, Search and Settings. Back behaviour and the exit prompt work. |
| T4 | Magic Remote pointer hover and click work, and D-pad resumes when the pointer hides. |
| T5 | Install a GitHub-release plugin from the Marketplace (exercises the service) and a theme. They're still there after a TV power cycle. |
| T6 | A debrid/HTTP stream plays. Audio track and embedded subtitle switching work. Addon subtitles and secondary subtitles show. Stats (Blue) and aspect ratio (Red) work, and the aspect change visibly alters the picture. |
| T7 | Media keys, and color keys Green/Yellow. |
| T8 | Trailer plays (YouTube). |
| T9 | Set a LAN streaming server URL. A torrent stream plays. |
| T10 | No screensaver during more than 10 minutes of playback. |
| T11 | Relaunch from the launcher resumes. Launching with `ares-launch <id> -p '{"url":"stremio://…/manifest.json"}'` opens the addon install. |
| T12 | Note: developer mode sessions expire and must be extended in LG's Developer Mode app, or sideloaded apps are removed. |

---

## 6. Security requirements (for the final review)

1. **Plugins are arbitrary JS with full page access, including the Stremio session.** Consent and integrity:
   - First install of any plugin shows a consent modal with name, author, version, source URL, SHA-256, size, a registry/not-in-registry badge, and this exact sentence: "Plugins run with full access to Stremio Enhanced TV, including your Stremio account session. Only install code you trust." Buttons: Install / View Source / Cancel. Default focus is **Cancel**.
   - Themes show a lighter confirm (name, URL, SHA-256).
   - Install from URL always shows the not-in-registry warning.
   - The upstream update-not-in-registry warning is kept verbatim (M22).
   - The SHA-256 is stored at install. Updates show old → new hash.
2. **Transport**: mod downloads, update URLs and registry are `https:` only (client and service). The service has its SSRF limits (§4.4).
3. **Rendering**: all registry and metadata strings (name, description, author, version, labels and descriptions in plugin settings schemas, release notes) are inserted as text, never as HTML. The upstream templates that interpolated raw HTML are fixed in the port. No inline `on*=` attributes in Enhanced markup.
4. **authKey**:
   - It stays in Stremio Web's own `localStorage.profile`, managed by stremio-core.
   - enhanced-tv core and UI never read, log, store or transmit it.
   - Logs never dump localStorage, and diagnostics show no account data.
   - The consent text warns that plugins can access it, which is the inherent upstream behaviour.
5. **No new telemetry**:
   - No Sentry: `SENTRY_DSN` stays unset, so `@sentry/browser` is never initialized.
   - No analytics or crash reporting is added.
   - Stremio Web's existing core analytics to `api.strem.io` is unchanged (upstream behaviour).
   - Device info is only displayed locally.
6. **No secrets in the repo**: no tokens, keys or credentials. The IPK needs no signing secret. `.env`, `*.ipk`, `dist/`, `.work/` and test artifacts are git-ignored.
7. **CSP** (meta in `index.html`; exact value):
   ```
   default-src 'self' file:; script-src 'self' file: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval';
   worker-src 'self' file: blob:; style-src 'self' file: 'unsafe-inline' blob: https://fonts.googleapis.com;
   img-src * data: blob:; media-src * data: blob:; connect-src * data: blob:;
   font-src 'self' file: data: https://fonts.gstatic.com https://cdn.jsdelivr.net; frame-src https://www.youtube.com https://www.youtube-nocookie.com;
   object-src 'none'; base-uri 'none'; form-action 'none'
   ```
   - Why the script-src exceptions: `'unsafe-inline'` and `'unsafe-eval'` are required for plugin parity (upstream injects plugins as inline scripts, and AniSkip injects inline `<script>` text and uses eval-style execution). The CSP still blocks every remote script origin, plugins, objects and base hijacking.
   - `connect-src *` is required because addons and streaming servers are arbitrary user-chosen URLs.
   - `style-src` allows a remote host only for Google Fonts CSS (`fonts.googleapis.com`) and `font-src` only for `fonts.gstatic.com` and `cdn.jsdelivr.net` (SEC-4; jsdelivr is needed because the registry plugin AniSkip loads Noto Color Emoji from it, and a font cannot carry `@import`). A theme's `@import url(https://...)`, `<link rel=stylesheet>` or `@font-face` from any other host is refused. Verified on Chromium 79.0.3945.0 and 108.0.5359.29: all three produce "Refused to load the stylesheet/font ... violates the following Content Security Policy directive". Chromium 79 ignores the unknown `'wasm-unsafe-eval'` keyword with a console warning (harmless, `'unsafe-eval'` already allows WebAssembly there). Themes that load CSS or fonts from other CDNs no longer load them (by design). `img-src *` is unchanged, so `url()` image beacons are handled by the frontend's theme sanitizer.
8. **Service exposure**: the service only fetches public https text and has no file or system access beyond its process. No other luna methods are exposed.
9. The reviewer also confirms:
   - P6 and the other patches don't widen behaviour beyond §1.8.
   - `window.EnhancedTV.openExternal` always shows the confirm first.
   - No `eval` in enhanced-tv's own code.

---

## 7. Licensing

- `upstream/stremio-web` is **GPL-2.0**. The IPK contains a modified build of it, so the IPK is a GPL-2.0 derivative. This build is **personal, not for redistribution**. If anyone ever redistributes it, the complete corresponding source must accompany it: this repo, including `patches/` and `upstream/`.
- Stremio Enhanced is **MIT** (© REVENGE977). enhanced-tv is a re-implementation derived from it. The MIT notice is kept in `THIRD_PARTY_NOTICES.txt` and credited on the About page.
- `@stremio/stremio-core-web` and `@stremio/stremio-video` are MIT. Other npm licenses are listed in the generated notices.
- LG's webOSTV.js is **not** bundled (own shim).
- "Stremio" is a trademark of Smart Code OOD. The "(unofficial)" title and original icons avoid implying affiliation. Stremio Web's in-app assets stay as part of the GPL web app.

---

## 8. Verification log (what this spec is based on)

- WASM features: wabt 1.0.36 validation of `stremio_core_web_bg.wasm` (0.69.5) and its `target_features` section.
- CORS: curl with `Origin: null` against `api.strem.io` (OPTIONS and POST), `v3-cinemeta.strem.io`, `raw.githubusercontent.com` (registry, AniSkip, version), `api.github.com` (301 has ACAO), and `github.com/.../releases/download` (302 lacks ACAO).
- Live web.stremio.com: main.js contains `6.1.3`, and main.css contains the §1.1 class names.
- stremio-video 0.3.0: `selectVideoImplementation.js` (`platform === 'webOS'`) and `WebOsVideo.js` (only `window.webOS.service.request`).
- stremio-web 6.1.3: Bowser-based `device.ts`; `Player.js` passes `platform.name`; `App.js` requires `spatial-navigation-polyfill` (keyMode ARROW, `tabIndex >= 0` focusable); `shortcuts.json` (Backspace = history, Escape = close/exit, S/A/I/D menus); `index.html` remote scripts; `useServiceWorkerUpdater` env flag; `interfaceScale.ts` origin check.
- Registry (fetched 2026-12-05): 33 plugins and 3 themes. AniSkip and Dual Subtitles source inspected for the APIs and CSP they need.

---

## §B-WASM (backend addendum)

### B-WASM.1 Current decision: rebuilt core, minimum webOS TV 6 (Chromium 79)

The npm WASM cannot be lowered (B-WASM.0), but the **source can be rebuilt**: `stremio-core` tag `stremio-core-web-v0.69.5` (commit `feff147bc1be9585ecde5a902065704b8d7414d7`) compiles to a module that needs no reference-types and no multi-value (spike: `SPIKE_WEBOS6.md`). `tools/build-core.mjs` does this inside the build:

1. Clone the tag into `.work-core/src` (commit verified), run `cargo build --release --target wasm32-unknown-unknown --locked` in a `rust:1.95` Docker container (`tools/core/build-core.sh`) with `RUSTFLAGS="-C target-cpu=mvp -C target-feature=+mutable-globals,+sign-ext,+nontrapping-fptoint,+bulk-memory"`.
2. Strip the `target_features` custom section (the precompiled std objects still declare reference-types), then run `wasm-bindgen` (version taken from `Cargo.lock`, 0.2.121) without externref, so JS objects go through the old handle-heap scheme and `call_indirect` uses the MVP encoding.
3. Babel the glue with the core's own `.babelrc`; reuse `bridge.js`/`worker.js` (byte-identical to npm), then `wasm-opt -Os` with explicit feature flags.
4. Checks: `WebAssembly.validate` under wabt's restricted feature set (`reference_types` and `multi_value` off), no `externref`/`table.get/set/grow`, same public glue and wasm exports as the npm package (`diffAgainstNpm`).
5. The result is cached in `.work-core/core` keyed by tag, commit, image and recipe hash; later builds do not need Docker. `build-web` copies it over the npm package files before P6.

`tools/check-build.mjs` re-validates the wasm inlined in the final `main.js` (exactly one module, Chromium 79 feature set, no `externref`). Size: rebuilt 4.79 MB vs npm 5.20 MB. The IPK is a single legacy build (no dual IPK), and legacy renders pixel-identically to a modern build on Chromium 108.

| Feature the rebuilt module needs | First Chromium |
|---|---|
| sign-ext, mutable-globals | 74 |
| nontrapping-fptoint, bulk-memory | 75 |

### B-WASM.0 Original investigation (superseded)

**Question:** can the WASM requirement (webOS TV 24 / Chromium 108) be lowered so older TVs (webOS 22 = Chromium 87, webOS 23 = Chromium 94) work?

**Result at that time: no, with the shipped binary.** This conclusion is superseded by B-WASM.1: rebuilding the core from source without reference-types works.

Evidence (binaryen 132 `wasm-dis`/`wasm-opt` on `@stremio/stremio-core-web@0.69.5` `stremio_core_web_bg.wasm`, 5.2 MB):

1. **The module really uses reference types.** It does not just encode `call_indirect` in the table-index form.
   - 58 of its 72 imports take or return `externref`, and so do 137 type, local and signature positions in total.
   - It defines and exports an `externref` table (`__wbindgen_externrefs`, 1024 entries) and uses `table.get` 56×, `table.set` 48× and `table.grow` 1×. The glue (`stremio_core_web.js`) stores JS objects in that table (`wasm.__wbindgen_externrefs.set(idx, obj)`), and the wasm imports receive JS objects directly as `externref` arguments.
   - The 598 `call_indirect` instructions all use funcref table `$0` (index 0). That form alone would be MVP-encodable, but it is not what blocks old engines.
2. **Re-encoding cannot remove it.**
   - `wasm-opt --strip-target-features --mvp-features` and `--disable-reference-types` (plus the other required features enabled) produce a module that is still valid and still contains all 137 `externref` occurrences. A binaryen round trip changes encoding, not types.
   - binaryen has no pass that lowers `externref` to `i32` handles. Doing that would mean rewriting every import and export signature, the table, the locals, and all 58 externref imports in the JS glue (a handle heap like the old wasm-bindgen `getObject`/`addHeapObject` scheme).
   - That is a re-build of stremio-core-web from source with `wasm-bindgen --no-reference-types`, which this project rejected in §1.2. The source isn't vendored, and the result would diverge from the shipped binary.
3. **Real WASM minimum.**

   | Feature the module needs | First Chromium |
   |---|---|
   | sign-ext (declared; no instruction used) | 74 |
   | mutable-globals | 74 |
   | nontrapping-fptoint (13 `trunc_sat`) | 75 |
   | bulk-memory (7363 `memory.copy`/`fill`) | 75 |
   | multi-value (8 multi-result signatures) | 85 |
   | **reference-types (externref + table.get/set/grow)** | **96** |
   | BigInt integration | not needed (no i64 in imports or exports) |

   So the WASM floor is **Chromium 96**. LG ships no engine between 94 (webOS 23) and 108 (webOS 24), so the usable minimum is unchanged: **webOS TV 24 / Chromium 108**. The gate's capability check (`WebAssembly.validate` of an `externref` module) is already the right test and needs no change.
4. **Verification of the app on the target engine:** the IPK was extracted and run from `file://` in Playwright 1.28.1 Chromium 108.0.5359.29 at 1920×1080. The core initialized from the data-URL WASM in a Blob worker and the Board rendered with live catalogs, with 0 page errors.

Older TVs therefore still get the gate's "unsupported" screen. The only route to webOS 22/23 is a custom stremio-core-web build without reference-types plus a matching wasm-bindgen glue, and even then older engines lack CSS the UI needs (flex `gap` <84, `aspect-ratio` <88, `:has` <105, container queries <105/106).

---

## 9. Release 1.3.0-beta.2 addendum

Owner: PM. Date: 2026-12-06.

Scope:
- two player bugs reported on the user's webOS 6.0 TV (BUG-P1, BUG-P2);
- a new hard sandbox rule (NEW-SANDBOX);
- a full D-pad navigation audit, including runs with the user's real Stremio account.

Everything in §0–§8 still holds unless a line below says **Supersedes**.

### 9.0 Decisions at a glance

| Topic | Decision |
|---|---|
| Player D-pad | The UI's own focus engine (`spatnav.ts`) also drives the player, with an explicit state model (§9.1). Nothing relies on Stremio's spatial-navigation polyfill any more. |
| BUG-P2 root cause | Our luna shim (`src/core/platform.ts` `lunaRequest`) counts any response that *has* an `errorCode` field as a failure. uMediaServer (`luna://com.webos.media`) answers a successful call with `{"returnValue":true,"errorCode":0,"errorText":"No Error",...}`. So WebOsVideo never runs its `selectTrack` success callback. It runs the failure callback, which sends the **old** `selectedAudioTrackId` again. The TV has already switched the audio, so the green dot stays on the previous track. **The fix goes in the enhanced layer (backend, shim). No stremio-video patch is needed** (§9.2). |
| External links | **Supersedes §2 and §6.9 ("openExternal opens the LG browser after a confirm").** Nothing ever leaves the app. Every external target shows an in-app notice with the URL as text and a QR code (§9.3). |
| QR code | Yes. Vendor Nayuki's "QR Code generator library" (MIT, one TypeScript file, no dependencies) as `src/ui/vendor/qrcodegen.ts`. |
| Real account | The tester may log in with the user's account, **read-only**, under the safety rules in §9.5. This unblocks AC-R3b. |
| Version | `appinfo.json` `version` stays `1.3.0`. Reasons: webOS needs a numeric x.y.z, a developer-mode reinstall needs no bump, and the update check stays at parity. TV Diagnostics shows the build label `1.3.0-beta.2`. |

### 9.1 R-P1: the player works fully with D-pad, OK and Back (BUG-P1)

**Cause (from reading the code).**
- `keys.ts` passes arrow keys on `#/player` to Stremio's polyfill (the `!inPlayer()` gate).
- Every control-bar button is `tabIndex={-1}` (`upstream/.../Player/ControlBar/ControlBar.js`), so the polyfill skips them.
- The polyfill picks wrong targets under CSS zoom (BUG-2).
- Nothing moves focus into a menu when it opens.

**Supersedes the "In player" column of §3.2.**

**Player focus stops.**
- The top bar: back button and side-drawer button.
- The seek bar, as a single stop.
- Every visible control-bar button. `tabIndex=-1` is fine: stops are found by selector, and React-owned attributes are not rewritten.
- The buttons of the next-video and intro/outro popups.
- Every option or control inside an open player menu:
  - audio;
  - subtitles: all columns, the steppers, and the sheet and panel variants;
  - speed, options and statistics;
  - the side drawer: season picker and episodes;
  - the cast, live-sync and buttons menus when present.
- The volume slider is **not** a stop. The TV remote sets the volume, and the mute button stays reachable. This is recorded as a deviation.

**States.**
- **S0**: controls hidden (`overlayHidden`), no menu open.
- **S1**: controls visible, focus not on a player stop (for example, while paused).
- **S2**: focus on a player stop.
- **S3**: a Stremio player menu or popup is open.

Enhanced overlays (Red panel, Blue stats, modals) keep their current rules.

| Key | S0 | S1 | S2 | S3 |
|---|---|---|---|---|
| ←/→ | Seek (Stremio's shortcut, unchanged) | Seek | Move focus within the row. On the seek-bar stop: seek, as in S0 | Move focus inside the menu, including between columns. Never leaves the menu |
| ↑/↓ | Show controls and focus play/pause (unchanged). If a skip-intro popup is visible, focus its button instead | Focus play/pause | Move between rows (top bar, seek bar, buttons, popup) | Move inside the menu. Never leaves it |
| OK | Play/pause (unchanged) | Play/pause | Activate the focused stop, exactly once | Activate the focused option. The menu stays open unless Stremio closes it itself |
| Back | Leave the player (unchanged) | Leave the player | Leave the player | Close **only** the topmost menu or nested popup. Stay in the player with the controls visible. Focus returns to the button that opened the menu, or play/pause if there is none |
| Play/Pause/Stop | Unchanged (§3.2) | Unchanged | Unchanged | Play/Pause unchanged. Stop leaves the player |
| FF/RW | Seek (unchanged) | Seek | Seek | Ignored (Stremio turns seeking off while a menu is open) |
| Green/Yellow | Open the subtitles or audio menu and focus inside it | Same | Same | If that menu is open, close it. If another menu is open, switch to this one |
| Red/Blue | Unchanged | Unchanged | Unchanged | Unchanged |

**Rules.**
- When a menu opens (by OK, a color key or a Stremio shortcut), focus moves within 400 ms to its `selected` option, or to its first option if nothing is selected.
- When the next-video popup appears, focus moves to its primary button. ←/→ move between its buttons. Back dismisses it and stays in the player.
- Every key handled in S2 or S3 keeps the controls visible: a synthetic `mousemove` on the player container resets Stremio's immersion timer.
- If the controls hide on their own while focus is on a stop, focus is dropped and the player returns to S0. The next ←/→ seeks, and the next ↑/↓ focuses play/pause again.
- In D-pad mode the TV focus ring is visible on every player stop and menu option. Magic Remote behaviour is unchanged.
- Stremio's container `mousedown` does not close the subtitles **sheet** variant. Back must still close it.

**Acceptance (both engines, D-pad only, guest session, fixture stream from §9.4).**
- AC-P1a: From S0, ↑ then ←/→ reach every control-bar button. OK on each one opens or toggles its function: the options, speed, subtitles and audio menus, the side drawer, statistics, next video when present, mute, and play/pause.
- AC-P1b: In every menu, arrows reach every option. OK selects it, and the selection shows (the `selected` class or Stremio's state). Focus never leaves the menu.
- AC-P1c: With each menu open, Back closes only that menu. The route stays `#/player`, the video keeps playing, and focus is on the button that opened the menu. A second Back leaves the player.
- AC-P1d: The unchanged behaviours still pass:
  - ←/→ seek in S0 (the time changes by Stremio's step);
  - OK plays or pauses in S0;
  - ↑/↓ show the controls;
  - Back and Stop leave the player;
  - the AC-N5 color and media keys.
- AC-P1e: The controls stay visible while keys are pressed in S2 and S3. After they hide on their own, focus is not on a hidden element.
- AC-P1f: Next-video popup (fixture series): it takes focus when it appears, OK plays the next episode, and Back dismisses it without leaving the player.

### 9.2 R-P2: selected-track indicators follow the real selection (BUG-P2)

**Root cause (from reading the code).**
- WebOsVideo calls `luna({method:'selectTrack',...}, onSuccess, onFailure)` in `applyPendingAudioTrack` (`.work/stremio-web/node_modules/.pnpm/@stremio+stremio-video@0.3.0/.../src/WebOsVideo/WebOsVideo.js`).
- Only `onSuccess` sets `currentAudioTrack = selection.id` and emits `propChanged('selectedAudioTrackId')`.
- `onFailure` clears the pending selection and emits the old id again.
- `AudioMenu.tsx` draws the dot from `video.state.selectedAudioTrackId`.
- Our `lunaRequest` calls `onFailure` whenever `parsed.errorCode !== undefined`, and uMediaServer returns `errorCode: 0` on success.

The same misclassification breaks embedded subtitles:
- `setSubtitleEnable` and `selectTrack` are treated as failures;
- `failPendingSubtitlesTrack()` then turns subtitles off;
- the indicator falls back to Off.

Not affected, because they do not depend on luna callbacks: playback speed, subtitle style, and addon subtitles (`withHTMLSubtitles`).

**Fix (backend, `src/core/platform.ts`).**
- A response is a failure **only if** `returnValue === false`, or `errorCode` is truthy and not `"0"`. This is the rule LG's webOSTV.js and enact's LS2Request use.
- Every other response is a success.
- `onComplete` always runs.
- Subscriptions do not change.

**Diagnostics (should).**
- `core.platform.lunaTrace()` keeps the last 30 one-shot responses as `{t, uri, method, ok, returnValue, errorCode}`.
- It never stores parameters or payloads.
- The TV page shows the last 10, so the user can confirm `selectTrack ok=true` on the real TV.

**Note (upstream limitation, out of scope).**
- On the TV, embedded *text* tracks are listed only through `http://127.0.0.1:11470/tracks/…` (`tracksData.js`). That address does not exist without a local streaming server.
- Audio tracks come from the native `video.audioTracks`.

**Acceptance.**
- AC-P2a (unit): shim test vectors.
  - `{returnValue:true, errorCode:0, errorText:"No Error"}` calls onSuccess.
  - `{returnValue:true}` calls onSuccess.
  - `{}` calls onSuccess.
  - `{errorCode:"0"}` calls onSuccess.
  - `{returnValue:false, errorCode:-1}` calls onFailure.
  - `{errorCode:-1000, errorText:"x"}` calls onFailure.
  - onComplete runs once per one-shot call, and a subscription delivers several responses.
- AC-P2b (webOS emulation, both engines).
  - Setup:
    - a fake `PalmServiceBridge` that answers every `com.webos.media` call the way uMediaServer does (`returnValue:true, errorCode:0`);
    - a stubbed `HTMLMediaElement.prototype.mediaId`;
    - an intercepted route for `127.0.0.1:11470/tracks/*` that returns 2 audio and 2 text tracks.
  - Selecting audio track 2 with the D-pad moves the selected indicator to track 2. Selecting track 1 moves it back. The bridge recorded the matching `selectTrack {type:'audio', index}`.
  - The same works for embedded subtitles, and for choosing Off.
  - Addon subtitles, speed and the Enhanced aspect list also show the new selection after OK.
- AC-P2c (real TV, user): T13 in §9.6.

### 9.3 R-SB: the app never leaves itself (NEW-SANDBOX)

No code path may:
- navigate the app window away from the bundled `file://…/index.html`;
- open a window or tab;
- launch the browser or any other app.

**R-SB1: openExternal never launches anything.**
- `platform.openExternal(url)` always rejects with `EXTERNAL_BLOCKED`. It never calls luna or `window.open`. The `com.webos.applicationManager` launch code is deleted.
- The default `window.EnhancedTV.openExternal` that `core.boot()` installs only dispatches a `window` `CustomEvent('etv-external-blocked', {detail:{url}})`.
- The UI replaces it with `showExternalNotice(url, kind)` and also listens for that event.
- `openExternalWithConfirm` and its "Open in the TV browser?" dialog are removed. Every caller uses the notice instead: Open repository, Submit, Developed by, release notes and source-viewer links.
- P7 still routes stremio-web's `openExternal` to `EnhancedTV.openExternal`, but its fallback is now only `console.warn`, with no `window.open`. This amends the P7 row in §1.8.

**R-SB2: the notice.** It is an Enhanced top-layer dialog inside the shadow root.
- Title: "Web page not available on the TV".
- Body: "This link opens a web page. Stremio Enhanced TV never leaves the app. To open it, scan the code or type the address on your phone or computer:".
- The URL is plain text: textContent, monospace, wrapped, first 600 characters followed by "…".
- The QR code:
  - SVG, black on white, 4-module quiet zone, at least 280 px, error correction level M;
  - left out when the URL is over 1000 bytes, and the text then says so.
- Buttons: one, OK, with default focus. Back acts as OK, and focus returns to the element that opened the notice.
- Only one notice is shown at a time. New requests while it is open are ignored.
- If the URL is Stremio's wrapper `https://www.stremio.com/warning#<encoded>`, the notice shows and encodes the decoded target, and adds "Stremio marks this site as unverified."
- Variants:
  - **stream**: title "This source opens a web page", first line "This source opens a web page and can't play in the app."
  - **download** (a `download` attribute, `data:` or `blob:` targets, external-player playlists): "Downloads and external players are not available on the TV." URL and QR only for http(s).
  - **unsupported scheme** (`magnet:`, `mailto:`, `tel:`, `intent:`, other schemes, and `stremio://` targets with no app route): "This link can't be opened on the TV." with the link text.

**R-SB3: external-web streams.**
- A stream whose link is external opens the **stream** notice and nothing navigates. Such streams have `deepLinks.externalPlayer.web` and render as `<a target=_blank>` with the open-in-browser icon.
- Other streams from the same addon are unaffected.
- (should) A CSS-only hint on those stream rows: a dimmed play icon and a "Web page" label. React-owned DOM is not changed.

**R-SB4: global guards.** They live in a new `src/ui/sandbox.ts`, installed first in `installEarly`, before Stremio's scripts.
1. `window.open` is replaced by a non-writable, non-configurable property. The replacement opens the notice and returns `null`.
2. Capture-phase `click` and `auxclick` listeners on `window` find the anchor through `composedPath()`, which also covers the overlay shadow root.
   - An **in-app** link proceeds. In-app means a raw `#…` href, or an href that resolves to the document's own `file:` URL with only the hash different. Exceptions:
     - with a `target` other than `_self`: `preventDefault()`, then set `location.hash`;
     - with a `download` attribute: blocked as a download.
   - `stremio://…`: `preventDefault()`, then `handleDeepLink()` (`update.ts`) if it maps to an app route. Otherwise the unsupported notice.
   - Anything else (http, https, other `file:` paths, `javascript:`, `magnet:` and so on): `preventDefault()` and the matching notice.
   - The guard only calls `preventDefault()`, so React handlers still run. Pressing Enter on a focused `<a>` produces a click, so it is covered too.
3. `HTMLAnchorElement.prototype.click` runs the same check first. This covers detached anchors created by download helpers.
4. A capture-phase `submit` listener plus wrapped `HTMLFormElement.prototype.submit` and `requestSubmit` block any form whose action is not in-app or that sets a target. CSP `form-action 'none'` stays.
5. YouTube trailer iframes get `pointer-events: none` in the TV CSS. Their "watch on YouTube" links cannot be clicked, and D-pad focus never enters a cross-origin frame.

**R-SB5: still allowed.**
- Hash routes inside `index.html`, `history.back()`, and `location.reload()` (Reload app).
- `blob:`, `data:` and http(s) media in `<video>`, `<img>` and `<track>`.
- XHR, fetch and WebSocket to addons, APIs and streaming servers (CSP unchanged).
- The YouTube iframe inside the page.
- Luna calls to `com.webos.media`, `com.webos.service.config`, `systemproperty` and our service.
- The Exit confirm on Back from Home (`window.close()` or `platform.exit()`).

**R-SB6: static guarantees.** `check-build` fails when:
- `enhanced-tv.js` contains `com.webos.app.browser` or `applicationManager`;
- the built P7 block contains `window.open`.

**R-SB6a: Trailer (beta.13).** Stremio plays trailers through YouTube's iframe API, a remote script the CSP blocks on purpose, and YouTube does not play embedded from a `file:` page. The Trailer button (and a route to a YouTube trailer stream) shows the external-link notice for `https://www.youtube.com/watch?v=<id>`, where the id must match `^[A-Za-z0-9_-]{11}$`. Nothing navigates and no other app opens. (beta.12 opened LG's YouTube app; withdrawn because Back there went to YouTube's home.)

**R-SB7: residuals.** These cannot be enforced on Chromium 79. They are accepted, and the security lead records them.
- A trusted plugin that assigns `location.href`, calls `location.assign` or `replace`, or injects `<meta http-equiv=refresh>`. `Location` cannot be overridden, and the Navigation API arrived only in Chromium 102.
- `dispatchEvent(click)` on a detached anchor.
- `contentWindow.open` on a same-origin `about:blank` iframe created by a plugin.

Mitigations:
- The plugin consent already says plugins have full access (§6.1).
- stremio-web itself only assigns hash URLs: `ServicesToaster`, `useFormActions`, and `Downloads/Item` (to `#/player/…`). The static test AC-SB8 asserts this.
- A `beforeunload` trap is **rejected**: it is unreliable in WAM and would break Reload and Exit.
- If a plugin ever navigates the app away, the user finds out on the TV which recovery works (T16). It then goes into the README. It is not assumed here.

**Acceptance (both engines, guest session unless noted).**

The **sandbox invariant (INV-SB)** must hold throughout:
- no new page or target opens (Playwright `context.on('page')`, puppeteer `targetcreated`);
- the main-frame URL changes only in its hash;
- the fake luna bridge records no `applicationManager` call;
- the native `window.open` is never reached.

Criteria:
- AC-SB1: `EnhancedTV.openExternal('https://example.com/x')` and each stremio-web `platform.openExternal` path show the notice, with the exact URL text and a QR element, and INV-SB holds. The paths are: Addons "Configure", AddonDetails "Configure", Intro password reset, social login, and Settings Trakt, Cinemeta, Integrations and account export.
- AC-SB2: Fixture addon stream with `externalUrl: https://example.com/page`: the **stream** notice appears and nothing opens. The fixture's playable stream still opens `#/player`.
- AC-SB3: Each upstream `target=_blank` path that a guest session can reach shows the notice:
  - IMDb button;
  - Help & Feedback, in the nav menu and in the pill menu;
  - share buttons;
  - Settings link rows and external row buttons;
  - the terms and privacy checkbox links on Intro;
  - the streaming-server warning link;
  - the event modal (if shown);
  - the player error download;
  - the subtitle variant download;
  - the Options menu "download" and "subtitles download".
- AC-SB4: Injected test anchors, each tested with OK (Enter) and with a click.
  - Blocked, each with the right variant: `https://example.com` with and without `target=_blank`, `file:///C:/x.html`, `javascript:void(0)`, `magnet:?xt=urn:btih:0`, `mailto:a@b.c`, `<a download href="data:text/plain,x">`, `.click()` on a detached anchor, and a form that posts to https.
  - `stremio:///detail/movie/tt1254207` goes to `#/detail/movie/tt1254207`.
  - `stremio:///nowhere` shows the unsupported notice.
  - `#/discover`, with or without `target=_blank`, navigates inside the app.
- AC-SB5: `window.open('https://example.com')` from page script returns `null` and shows the notice. Assigning `window.open = x` does not replace it.
- AC-SB6: The Enhanced links (Open repository, Submit, Developed by, the update dialog's "View release notes") show the notice. No "Open in the TV browser?" dialog exists anywhere.
- AC-SB7: The notice works with the D-pad.
  - OK and Back close it, and focus returns to the opener.
  - A URL over 1000 bytes shows as text without a QR.
  - A wrapper URL shows the decoded target.
  - Decoding the QR is optional (INFO), only if the tester has a pure-JS decoder.
- AC-SB8 (static): the R-SB6 checks pass. In the built `main.js`, `location.href`, `assign` and `replace` are assigned only at the three known hash call sites.
- AC-SB9 (real account): Addon Latam streams.
  - Use one title for which Addon Latam lists streams.
  - Every Addon Latam stream whose link is external shows the stream notice, and INV-SB holds.
  - Playable Latam streams are only focused, **never activated** (SR-6).

### 9.4 R-NAV: full D-pad navigation audit

Every route and every interactive control must be reachable and work with arrows, OK and Back only:
- no focus traps;
- no dead ends;
- Back always lands somewhere sensible;
- INV-SB holds everywhere.

It runs on both engines, Chromium 108 (Playwright 1.28.1) and Chromium 79 (puppeteer 2.0.0), one browser at a time.

**Fixture addon (guest only).** The test static server serves it. It is installed only in a guest session, never on the real account. It provides:
- a movie catalog and a series catalog;
- a series meta with 2 seasons of 3 episodes;
- streams: a playable local WebM, an `externalUrl` https page, a `stremio:///detail/…` link, and a `stremio://` link with no route;
- 2 addon subtitles.

**Invariants (checked on every route in the matrix).**
- AC-NAV-INV1: After every key, `activeEl()` is a visible element with the focus ring. The only exception is the player in S0.
- AC-NAV-INV2 (no trap, everything reachable):
  - From the route's initial focus, run a breadth-first exploration of arrow presses: at most 400 per route, scrolling allowed.
  - It must reach every visible actionable element of the route:
    - `a[href]`, `button`, `input`, `select`, `textarea`;
    - `[tabindex]`, including `-1` in the player control bar;
    - `[role=button|link|tab|switch|checkbox|option]`;
    - Stremio's `[class*="button-container"]`.
  - Excluded: hidden elements, `opacity:0`, `disabled`, and file inputs.
  - For virtualized rows and grids it is enough to reach the first 3 rows, the first 10 items of each, and the last item (reached by holding →).
  - The report lists every element that was not reached.
- AC-NAV-INV3 (no dead end): On every stop that was reached, Back changes something. It closes an overlay, blurs an input, changes the route, or opens the exit confirm on Home. Back never leaves the app, and each step takes one press (no BUG-6-style repeats).
- AC-NAV-INV4: No page errors, no CSP violations, and INV-SB holds.

**Matrix.**
- **G** = guest session: controls may be fully operated.
- **R** = real-account session: read-only, under §9.5.

| Area | Must be reachable and work | Back from it | Session |
|---|---|---|---|
| Board | Nav bar, every catalog row and its "see all", cards, streaming-server warning (G) | Exit confirm | G, R |
| Board: Continue Watching | Every item. Its context and menu actions are only focused in R | Exit confirm | R |
| Discover | Type, catalog and genre filters (open them, choose in G, Back closes only the dropdown), grid, load more | Previous route | G (choose), R (open and close only) |
| Library | Type and sort filters (open and close only in R), grid, empty state (G) | Previous route, in 1 press | G, R |
| Calendar | Month navigation, days, items | Previous route | G, R |
| Search | Field opened with OK, typing (PC keyboard; the VKB on the TV), result rows, history chips | First Back blurs the field, the next goes to the previous route | G. In R, only the query "big buck bunny" |
| Details | Play, trailer and library buttons (library is **not** activated in R), IMDb (notice), share (notice), season picker, every episode, stream list, stream context menu | Previous route, with focus back on the opener (should) | G, R |
| Stream list | Every stream, including the fixture's external, stremio and playable ones (G), and Addon Latam (R, AC-SB9) | Details | G, R |
| Player | All of §9.1 | As in §9.1 | G |
| Addons | Tabs and filters, search, every addon card, details modal, Configure (notice), Install and Uninstall (**G, fixture addon only**), share | Previous route. An open modal closes first | G (operate), R (open and close details only) |
| Settings (Stremio) | Every section in the menu (Account, Appearance, Interface, Content, Player, Streaming, Shortcuts, Integrations, Device, Help, Manage profiles) and the settings search. Every toggle, select and stepper. Link rows (notice) | Previous route | G: operate everything. R: focus only, and dropdowns open and close without choosing |
| Enhanced settings | Themes, Plugins, Marketplace (search, cards, install consent, Cancel), Player, About, TV (scale list, performance mode, diagnostics) | Previous route | G: the consent may go ahead only for the registry items already used in AC-M2/M3. R: focus only |
| Modals and menus | Profile (pill) menu, nav menu, exit confirm, consent, alerts, prompts, option lists, source viewer, external notice. Stremio modals: event, addon details, password reset (G) | Each closes with Back, and focus returns | G, R (profile menu: open and close only) |
| Intro / login | Email, password, login button, terms links (notice), social buttons (notice) | Exit confirm, or the previous route | G (links). R: login only |

- AC-R3b (real account, now unblocked): after login, the authKey value never appears anywhere except in requests to `api.strem.io`. That excludes console output, Enhanced diagnostics and artifacts. The tester reads it in memory from `localStorage.profile` and never writes it.
- AC-NAV-REAL: each real-account run ends with SR-9's before and after snapshots equal, and with a logout.

### 9.5 Real-account safety rules (binding on the tester)

- **SR-1 Credentials.**
  - Read them at runtime from a local secrets file outside the repo (opt-in `ETV_SECRETS_FILE`, or env vars) (`STREMIO_EMAIL`, `STREMIO_PASSWORD`), with a parser that keeps them in memory only.
  - Never put them in output, logs, argv, environment dumps, screenshots, traces, reports or the repo.
  - Type them into the Intro form with keyboard input.
  - Keep Playwright tracing and puppeteer `dumpio` off.
- **SR-2 The account is read-only.** Never:
  - install, uninstall or reorder addons;
  - change synced settings (language, subtitles, audio, streaming server URL, content and catalog rows, interface scale, player, or any other toggle, select or stepper);
  - add or remove library items;
  - mark items watched or unwatched, or dismiss notifications;
  - use Trakt or other integrations, export data, or change the password or account.

  Dropdowns may be opened, then closed with Back without choosing anything.
- **SR-3 Profiles.** Use only the main/default profile. If the profile picker appears, choose the account owner's main profile. Never switch to another profile, and never open the create, edit or delete profile forms.
- **SR-4 Fresh state.** Every real run uses a fresh, empty browser profile, so no guest data gets merged. Never install the fixture addon in a real session.
- **SR-5 Playback.** Beta.2 does not need it: the guest fixture covers the player. It is allowed only to reproduce a bug that happens only with the real account, and then:
  - use a title that is **not** in the library or Continue Watching: the first free one of Big Buck Bunny `tt1254207`, Sintel `tt1727587` and Tears of Steel `tt2285752`;
  - use only a direct-HTTP stream, never a torrent or debrid stream (those would touch the user's debrid account);
  - afterwards, remove only that title from Continue Watching.
- **SR-6 Addon Latam.** Activate only streams whose link is external, to show the notice. Playable streams are focused, never activated.
- **SR-7 Artifacts.**
  - Store real-account artifacts only under `tests/reports/real/` (git-ignored).
  - Request logs keep the **host only**, with no path or query, because addon URLs can carry debrid keys.
  - Take screenshots only on failure. Before each one, inject a mask over:
    - the profile (pill) menu;
    - the Settings account section;
    - inputs;
    - any text that looks like an email or like a URL with a path.
  - Never screenshot the addon details modal, an external notice in R, or Settings → Account.
  - At the end, scan every text artifact for the email, the password and the authKey (held in memory). Any hit deletes the file and fails the run.
- **SR-8 Logout** at the end of every real run (Settings → Account → Log out), also after a failure (in a `finally` block).
- **SR-9 Snapshot.**
  - Take it right after login and again right before logout, through the API with the in-memory authKey. Never print tokens.
  - It contains:
    - the addon collection (transport URLs, in order);
    - the library items with `removed=false` (id and `_mtime`);
    - the Continue Watching ids;
    - the synced settings (`getUser`) and `localStorage.profile.settings`.
  - The exact call names are in the stremio-core source in `.work-core/src`.
  - The two snapshots must be equal. A difference fails the run. Report it to the PM in ids and counts only. Nothing is repaired automatically, apart from SR-5's single test title.
- **SR-10 Resources.** One browser at a time (the machine has little RAM). Real runs are sequential: Chromium 108 first, then Chromium 79.

### 9.6 Real-TV manual checks added (user, webOS 6.0 TV)

| ID | Check |
|---|---|
| T13 | 4K HDR remux with several audio tracks: switching the audio moves the green dot, and TV Diagnostics shows `selectTrack ok=true`. HDR stays on. |
| T14 | Addon Latam: the stream that used to open the browser now shows "This source opens a web page" with the URL and QR code. Nothing opens. |
| T15 | Player: every menu (audio, subtitles, speed, options, episodes) works with arrows, OK and Back. Back closes the menu and stays in the player. |
| T16 | Diagnostics shows build `1.3.0-beta.2`. If the app ever shows a foreign page, note which recovery works (hold Back, or Home and relaunch) for the README (R-SB7). |

### 9.7 Work split (parallel, no shared files)

- Contract first: the backend commits B0 before anything else.
- The frontend codes against the types and does not wait for the implementation.
- `DEVIATIONS.md` keeps its per-role sections, and each role edits only its own.

**Backend** (`src/core/**`, `patches/**`, `tools/**`, `webos/**`):
- **B0.** In `src/core/types.ts`, `Platform` gets two members:
  - `lunaTrace(): ReadonlyArray<{t:number; uri:string; method:string; ok:boolean; returnValue:unknown; errorCode:unknown}>`;
  - `readonly buildLabel: string`.

  The `openExternal` doc comment changes to "always rejects `EXTERNAL_BLOCKED`". Commit with stubs.
- **B1.** R-P2: the shim's success/failure rule in `lunaRequest` (§9.2).
- **B2.** The `lunaTrace` ring buffer: 30 entries, no parameters or payloads.
- **B3.** R-SB1, core side:
  - `platform.openExternal` never launches anything (delete the luna launch and `window.open` code);
  - the default `EnhancedTV.openExternal` from `core.boot()` dispatches `etv-external-blocked`.
- **B4.** P7 patch: a fallback without `window.open`.
- **B5.** The R-SB6 assertions in `check-build`.
- **B6.** `buildLabel` `1.3.0-beta.2` through an esbuild define in `tools/build-tv.mjs`. `appinfo.json` stays `1.3.0`.
- **B7.** `tools/notices.mjs`: add the MIT notice for Nayuki's QR Code generator.
- **B8.** Build the IPK and record deviations.

**Frontend** (`src/ui/**`, `src/entry.ts`):
- **F1.** R-P1 player model, in a new `src/ui/playernav.ts` wired from `keys.ts`. It covers:
  - stops and states S0–S3;
  - moving focus into a menu when it opens;
  - Back closing a menu and returning focus to its opener;
  - keeping the controls visible, and dropping focus when they hide;
  - popups, and the focus ring in the player.
- **F2.** The R-SB4 guards, in a new `src/ui/sandbox.ts` installed first in `installEarly`. It also listens for `etv-external-blocked`.
- **F3.** The R-SB2 notice (`showExternalNotice`):
  - all variants, and decoding of the Stremio warning URL;
  - replace every `openExternalWithConfirm` use and delete the old dialog;
  - add `src/ui/vendor/qrcodegen.ts`, with a header that keeps the MIT notice and the upstream commit hash.
- **F4.** The R-SB3 CSS hint (should), and `pointer-events: none` on YouTube iframes.
- **F5.** TV page Diagnostics: the build label and the last 10 `lunaTrace` lines.
- **F6.** Fix every reach, trap and dead-end failure the audit reports (loop with the tester).
- **F7.** `DEVIATIONS.md`, frontend section:
  - drop the F16 confirm deviation;
  - add the volume-slider and player-model deviations.

**Tester** (`tests/**`):
- **T1.** Unit tests for AC-P2a: shim vectors with a stubbed bridge.
- **T2.** The fixture addon and its local server (guest only).
- **T3.** The webOS-emulation player suite, AC-P2b.
- **T4.** The player D-pad suite, AC-P1a–f.
- **T5.** The sandbox suite, AC-SB1–SB8. The INV-SB monitor is active in every e2e suite.
- **T6.** The guest navigation audit on both engines:
  - the breadth-first reach tool;
  - AC-NAV-INV1–4;
  - the matrix rows marked G.
- **T7.** The real-account runs, on both engines in sequence:
  - the matrix rows marked R;
  - AC-SB9, AC-R3b and AC-NAV-REAL;
  - every SR rule.
- **T8.** `TEST_REPORT.md` section "1.3.0-beta.2" with per-AC results on both engines. Then loop with the devs until everything passes or the PM accepts it.

**Order.**
1. B0.
2. B1–B7 in parallel with F1–F5.
3. T1–T6 start on the first IPK.
4. T7 runs once F2 and F3 are in.
5. F6 loops until done.
6. The security lead re-checks §6.9 (now "openExternal never opens anything") and records R-SB7.

---

## 10. Release 1.3.0-beta.3 addendum: faster startup

Owner: PM. Date: 2026-12-07.

**Product goal (the user's words):** a very fast app, "you log in and start watching", like Netflix on a TV. Configuration happens on the web, not on the TV.

**Scope:** exactly three items, all approved by the user:
- **B3-1** compile the core early, in parallel with `main.js` (§10.2);
- **B3-2** Exit minimizes the app instead of closing it (§10.3);
- **B3-3** autofocus on the profile picker (§10.4).

**Out of scope:**
- No other features.
- **No settings are hidden, trimmed or reordered.** "Lean settings" is on hold, by the user's decision.
- No new settings.

Everything in §0–§9 still holds unless a line below says **Supersedes**.

### 10.0 Decisions at a glance

| Topic | Decision |
|---|---|
| Early compile | A tiny ES5 script, `enhanced-tv/early-core.js`, runs right after `gate.js`, before any heavy script. It starts a Blob worker that reads `enhanced-tv/core.wasm` by XHR, compiles it, and posts the `WebAssembly.Module` back. The core transport (P12) hands that module to the core worker (P13), so the core is **instantiated, not compiled**, in the normal path. Prototype on the TV: profile picker at 21.0 s instead of 25.1 s, core ready at 19.9 s instead of 23.8 s. |
| Inline base64 WASM | **beta.25: dropped from main.js (P16).** The rescue is now `enhanced-tv/core-wasm.js`, loaded only when the XHR of `core.wasm` fails, and the PC suites run with `--allow-file-access-from-files` like webOS. Measured on the TV: DOMContentLoaded 9.5 → 7.8 s, app memory on the Board 226 → 162 MB. Before beta.25: **Kept, as the fallback**, for three reasons. (1) The PC suites load the app from `file://` with no flags (§5), and a worker there may be refused XHR access to `file:` URLs, so the inline copy is what keeps both engines booting. (2) Robustness on TVs we cannot test (webOS 22–25): an early-path failure always has a path that works today. (3) The −4 s was measured *with* the inline copy in `main.js`. Dropping it (−6.4 MB of `main.js`, maybe less contention) is **deferred**: it is not assumed to help, and beta.3 does not measure it. Cost: the IPK grows by the 4.8 MB `core.wasm` file. |
| Exit | **Supersedes §3.1 step 7 and AC-N3's "Exit calls `window.close`".** On the Board, Back → "Leave Stremio Enhanced TV?" → **Leave** calls `webOSSystem.deactivate()` synchronously inside the key or click event. If the page is still visible about 1 s later, it falls back to today's `window.close()`. With no `deactivate` function (PC), Leave closes as today. |
| Close completely | No new setting. The existing Settings → Enhanced → TV **"Exit app"** button becomes **"Close app completely"**: same place, same function as today (a full close), with its own confirm. This is a label change, not a hidden or trimmed setting. |
| Resume | Relaunching the app (`webOSRelaunch` with no deep link) keeps the route and the focus. After at least 30 s in the background, it refreshes account data with the **same five core actions** stremio-web already sends on window focus (`App.js`). At most once per 60 s, and skipped if Stremio's own focus handler already ran. |
| Profile picker | On boot and whenever the picker appears, focus goes to the current profile's tile (Stremio marks it `selected`), or else the first unlocked tile. The PIN screen gets focus on its first empty digit. The boot focus watcher is no longer limited to 20 s. |
| Version | `appinfo.json` `version` stays **`1.3.0`**, for the same reasons as §9.0. The build label is **`1.3.0-beta.3`**. |
| CSP | **Unchanged.** `worker-src blob:` covers the early worker. `connect-src *` (CSP3: `*` also matches the page's own scheme, `file:`) and `default-src 'self' file:` cover the XHR of the local file. `'unsafe-eval'` already allows `WebAssembly.compile` on Chromium 79. The prototype ran on the TV under the exact §6.7 CSP. |

### 10.1 Measured facts this section is based on

Real TV: a 2021 LG (webOS 6), Chromium 79, 4 cores.

- **Cold start today** (median of 3, the account has profiles, so stremio-web 6.1.3 shows `user-profiles-container` on launch):
  - DOMContentLoaded at about 4.1–4.5 s. `main.js` is 17.6 MB, of which 6.4 MB is the core WASM inlined as base64.
  - Core ready at 23.8 s.
  - Profile picker shown at 25.1 s.
- **The bottleneck:** `WebAssembly.compile` of the 4.8 MB core takes about 14.5 s on every boot, because nothing is cached.
- **Tested and rejected:**
  - An HTTP code cache through `compileStreaming`: the TV never reuses compiled code, and doesn't keep the HTTP cache across relaunches either.
  - `wasm-opt -Oz`: −1.8 % size, about −0.1 s.
  - Cargo already uses opt-level `s` with LTO.
- **Not the bottleneck** (cost nothing measurable): plugins, themes, update checks and the player-nav poll.
- **Early-compile prototype** (`dist-exp/app`, git-untracked; read it, don't ship it):
  - Profile picker at 21.0 s and core ready at 19.9 s (−4 s).
  - Under contention the compile takes about 18.7 s and DCL moves to about 8.7 s. The net is still −4 s.
  - The fallback was never needed (3 of 3 runs). The worker's XHR of the app file took 29–190 ms.
  - **Key finding:** the overlap only works if the compile worker starts **before `main.js` parsing begins**. A worker created right before heavy main-thread work starts late, and then compile and parse run one after the other.
- **Exit → minimize, on the TV:**
  - `webOSSystem.deactivate()` called synchronously inside a `keydown` handler sends the app to the background, and `visibilityState` becomes `hidden`.
  - Called from CDP without a key event, it does nothing. `webOSSystem.hide()` does nothing. Launching `com.webos.app.home` does not hide the app.
  - Relaunching from the launcher resumes the same page instance in about 1.5 s (mostly ares CLI overhead). The instance survived another app (YouTube) running in between.
- **Profile picker:** at launch nothing is focused (`document.activeElement` = BODY), so the first D-pad press does nothing. Cause (from the code): `keys.ts` `bootSettle` retries every 500 ms for 40 tries, starting at 800 ms, so it gives up at about 20.8 s. The picker appears at 21–25 s, after it has stopped. The tiles are plain `<div class="profile-… [selected-…] [locked-…]">` with an `onClick` (`upstream/stremio-web/src/routes/UserProfiles/Profile/Profile.tsx`). A tile with a PIN opens `PinCodeModal` (`code-modal-…`, `PinCode` digit inputs).

### 10.2 B3-1: early core compile

#### 10.2.1 Runtime behaviour

**`early-core.js`** (new, built from `src/core/early-core.ts`, ES5 output):
1. It does nothing, and leaves `window.__etvCoreModule` undefined, when any of these is true:
   - `window.__ETV_UNSUPPORTED__` is set;
   - `WebAssembly`, `Worker`, `Blob` or `URL.createObjectURL` is missing;
   - (perf build only) `etv.perf.flags` has `noEarlyCore: true` (§10.5).
2. It computes one URL: the document URL with the query and hash stripped, the file name replaced by `enhanced-tv/core.wasm`. Nothing from launch params, the hash or storage can change it.
3. It starts **one** Blob worker. The worker source is a fixed string. The only value it embeds is that URL, written with `JSON.stringify`. The worker:
   - reads the URL with XHR (`responseType = 'arraybuffer'`);
   - checks `byteLength` against the build-time constant `__ETV_CORE_WASM_BYTES__`. A mismatch is the error `size`, and nothing is compiled;
   - calls `WebAssembly.compile(bytes)`;
   - posts `{module, readMs, compileMs}`, or `{error: <code>}` with a code from the fixed set `xhr | size | compile`;
   - never calls `importScripts`, `fetch`, `eval`, or any network URL.
4. It exposes:
   - `window.__etvCoreModule`: a Promise that resolves to the `WebAssembly.Module` or rejects. A `.catch(() => {})` is attached, so a rejection is never unhandled.
   - `window.__etvCoreAbort()`: terminates the worker and rejects the promise with `timeout`. It is idempotent.
   - `window.__etvEarly`: a plain object of timings and status (§10.2.3).
5. The worker is terminated as soon as it has answered.
6. Every step is inside `try/catch`. `early-core.js` never throws, never blocks, and never touches the DOM.

**P12, transport** (`src/core/createTransport.ts`, applied after P5). `init(args)`:
1. If `window.__etvCoreModule` is not a thenable: reason `unavailable`, and use the fallback.
2. Otherwise it waits for the promise, for **at most 45 000 ms counted from the `init` call**:
   - Resolved with a `WebAssembly.Module`: call `bridge.call(['init'], [{...args, wasmModule: module}])`. Path `early`.
   - Rejected, or resolved with something else: reason = the early error code (or `compile`). Fallback.
   - Timeout: call `window.__etvCoreAbort()` **first**, so the early compile stops competing for the CPU, then fall back. Reason `timeout`. A module that arrives after the timeout is ignored.
3. Fallback = `bridge.call(['init'], [args])`, exactly as today.
4. It records `path`, `reason`, `initWaitMs` and `coreReadyMs` (when `init` resolves) on `window.__etvEarly`.
5. The decision is made once. Nothing in P12 throws: a thrown error in the wait logic means fallback.

**P13, core worker** (`node_modules/@stremio/stremio-core-web/worker.js`, JSON search/replace, `expectMatches: 1`, same "already applied" detection and unlink-first rule as P6):
- search: `return initialize_api(require('./stremio_core_web_bg.wasm'));`
- replace: `return initialize_api(_ref.wasmModule instanceof WebAssembly.Module ? { module_or_path: _ref.wasmModule } : require('./stremio_core_web_bg.wasm'));`
- `_ref` is `init`'s parameter in the compiled `worker.js`. The object form avoids wasm-bindgen's "deprecated parameters" warning. With a `Module`, wasm-bindgen calls `WebAssembly.instantiate(module, imports)`, which does **not** compile.

**Never compile twice:**
- Normal path: one compile (early worker), then one instantiate from the Module (core worker).
- Fallback after an early error: the early worker has already stopped, and the core worker compiles once from the inline copy.
- Timeout: the early worker is terminated before the fallback compile starts.

#### 10.2.2 Build and assemble

- **`tools/build-tv.mjs`:**
  - A second esbuild entry, `src/core/early-core.ts` → `.work/enhanced-tv[-perf]/early-core.js`: `format: 'iife'`, **`target: 'es5'`** (so the wrapper is not an arrow function), minified, no source map.
  - The define `__ETV_CORE_WASM_BYTES__` is the byte size of `.work-core/core/stremio_core_web_bg.wasm`. The build fails if that file is missing.
  - `__ETV_PERF__` gates the `noEarlyCore` flag read, so the release build never reads `etv.perf.flags`.
  - The source is written in ES5 style (`var`, `function`), so es5 output needs no lowering.
  - `BUILD_LABEL = '1.3.0-beta.3'`.
- **`tools/build-web.mjs`:**
  - `.patch` files are applied in **numeric P order** (parse `/^p(\d+)/`; a plain string sort puts `p12` before `p5`). The expected count becomes **8**.
  - JSON patches (`p6-…json`, `p13-…json`) go through one generic routine in numeric order. Each asserts `expectMatches` and unlinks before writing (pnpm hardlinks).
  - The post-build assertion also requires `__etvCoreModule` in `main.js`.
- **`patches/stremio-web/p9-index-html.patch`** (amended): `<script src="enhanced-tv/early-core.js"></script>` goes right after the `gate.js` tag and before `enhanced-tv.js`. Nothing else in `<head>` changes, and the CSP meta stays byte-identical.
- **`patches/stremio-web/p12-early-core-transport.patch`** (new) and **`patches/stremio-web/p13-core-worker-module.json`** (new), as in §10.2.1.
- **`tools/assemble.mjs`:**
  - Copies `.work-core/core/stremio_core_web_bg.wasm` to `dist[-perf]/app/enhanced-tv/core.wasm` and fails unless its sha256 equals the one in `tools/core/expected-wasm.sha256`.
  - Copies `early-core.js` next to `gate.js`.
- **§4.2 head order, superseded:**
  1. `<meta charset>`
  2. CSP meta
  3. `gate.js`
  4. `early-core.js`
  5. `enhanced-tv.js`
  6. Stremio's CSS and scripts
- **`tools/check-build.mjs`** fails the build unless:
  1. `enhanced-tv/core.wasm` exists. Its sha256 equals both `tools/core/expected-wasm.sha256` and the sha256 of the single WASM inlined in `main.js` (byte-identical on both paths). It passes `assertChromium79Wasm`.
  2. `enhanced-tv/early-core.js` exists:
     - it passes `es-check es5` and is under 8 KiB;
     - it contains `enhanced-tv/core.wasm` and the exact byte size of `core.wasm`;
     - it contains none of `http:`, `https:`, `fetch(`, `importScripts`, `eval(`, `new Function`.
  3. `index.html`: the order is meta charset, CSP, `gate.js`, `early-core.js`, `enhanced-tv.js`, `main.css`. There is exactly one `early-core.js` tag, and the CSP is identical to §6.7 (the existing check).
  4. `main.js`:
     - P12 is present (`__etvCoreModule`, `__etvCoreAbort` and `45e3` or `45000`);
     - the embedded worker source contains the P13 replacement (`module_or_path` together with `wasmModule`) exactly once;
     - the inline WASM is still present exactly once (the existing B-WASM check).
  5. The facade check below (static part): `src/core/facade.ts` does not mention `minimize` or `startupInfo`.

#### 10.2.3 Diagnostics

`Platform.startupInfo()` (§10.6, B3-0) returns a **frozen, whitelisted copy** of `window.__etvEarly`:
- numbers are coerced to finite integers or `null`;
- `path` is one of `'early' | 'fallback' | null`;
- `reason` is one of `'unavailable' | 'xhr' | 'size' | 'compile' | 'timeout' | null`;
- any other field or value is dropped, so a plugin that writes junk cannot inject text.

Fields:

| Field | Meaning (all times are `performance.now()` ms) |
|---|---|
| `earlyStartMs` | `early-core.js` started |
| `workerReadyMs` | the early worker's first message (proves it started before `main.js` parsing) |
| `readMs`, `compileMs` | XHR duration, compile duration (worker clock) |
| `moduleAtMs` | the Module reached the page |
| `wasmBytes` | bytes read |
| `initWaitMs` | how long P12 waited |
| `coreReadyMs` | the transport `init` resolved |
| `domContentLoadedMs` | from the Navigation Timing entry |
| `path`, `reason` | as above |

**TV page → Diagnostics** gets one new line, text only:
- `Startup: early compile (read 0.1 s, compile 18.7 s) · core ready 19.9 s · page ready 8.7 s`, or
- `Startup: inline fallback (reason: xhr) · core ready 23.8 s · page ready 4.4 s`.

Values are shown in seconds with one decimal, or `—` when missing.

#### 10.2.4 Acceptance B3-1

- **AC-EC1 (both engines, default §5 flags):**
  - The app boots to the Board (guest) with no uncaught errors and no CSP violations.
  - `startupInfo().path` is `'early'` or `'fallback'`. The tester records which one (PC Chromium may refuse the worker XHR of `file:`; both outcomes are valid here).
  - If it is `fallback`, `reason` is set.
  - The whole existing suite (`tests/run-all.mjs`, and `ENGINE=79`) stays green.
- **AC-EC2 (early path on PC):** a dedicated suite launches with `--allow-file-access-from-files`. This flag is **only** for this suite and is recorded in `TEST_REPORT.md` as a scoped exception to §5. It asserts:
  - `path === 'early'`, `reason === null`, and `workerReadyMs < domContentLoadedMs`;
  - **exactly one compile:** the early worker calls `WebAssembly.compile` once; the core worker calls no compile and one `WebAssembly.instantiate` whose first argument is a `WebAssembly.Module`. Method: CDP `Target.setAutoAttach {autoAttach:true, waitForDebuggerOnStart:true, flatten:true}`, inject counters into each worker, then `Runtime.runIfWaitingForDebugger`. An equivalent CDP method is fine. This is a test-side hook only: no test hooks in product code.
  - Chromium 108 is required. Chromium 79 (puppeteer 2.0) only if its CDP allows it; otherwise record `BLOCKED (tooling)` for 79.
- **AC-EC3 (fallback robustness, with the AC-EC2 flag, Chromium 108):** each case boots to the Board with no uncaught error, and `startupInfo()` shows `path:'fallback'` with the right reason:
  - (a) `enhanced-tv/core.wasm` deleted from a **copy** of the extracted app: `xhr`;
  - (b) `core.wasm` truncated by 1 byte: `size`;
  - (c) `core.wasm` replaced by the same number of random bytes: `compile`;
  - (d) an init script makes the first `Worker` created (the early one) a stub that never posts: `timeout`. The core still initializes once, about 45 s after the transport `init` call, and the app does not hang.
- **AC-EC4 (network):** the network capture shows the early worker made exactly one request, a `file:` URL ending in `/enhanced-tv/core.wasm`. No new hosts compared with beta.2. AC-R3 still holds.
- **AC-EC5 (static):** every `check-build` assertion in §10.2.2 passes, and `tests/static` re-checks items 1–4 on the **extracted IPK**. AC-B2 is extended: the IPK contains `enhanced-tv/early-core.js` and `enhanced-tv/core.wasm`.
- **AC-EC6 (diagnostics, both engines):** the TV page shows the Startup line. Its values match `startupInfo()`. Writing junk into `window.__etvEarly` (for example `path:'<img>'`, `compileMs:'x'`) shows `—`, never the junk.
- **AC-EC7 (real TV, §10.5):** in the final source perf build, the median `profiles-shown` with early compile is **at least 3.0 s earlier** than `noEarlyCore` (prototype: −4.1 s), and at most 22.0 s. The median `core-ready` is also at least 3.0 s earlier. `path === 'early'` in every early run (fallback 0 of 5).
  - If the gain is under 3.0 s, check first that `workerReadyMs` comes before the `main.js` parse, which is the key finding in §10.1.
  - If it still fails, the developer and tester report to the PM with numbers. Nothing ships on assumptions.

### 10.3 B3-2: Exit minimizes instead of closing

**Behaviour (supersedes §3.1 step 7).** Back on the Board with nothing open opens this dialog:
- Title: **"Leave Stremio Enhanced TV?"**
- Body: **"The app stays ready in the background, so next time it opens right where you left off."**
- Buttons: **Leave** | **Cancel**. Cancel is primary and has default focus (unchanged safety default). Back = Cancel.

**Leave** (`src/ui/lifecycle.ts`, `leaveApp()`):
1. `core.platform.minimize()` is called **synchronously in the same call stack as the trusted `keydown` or `click` that chose Leave**.
   - Do not call it from the dialog's promise `.then`.
   - `dialog()` gets an optional `onChoose(value)` callback, which `finish()` calls synchronously before it resolves.
   - The developer also measures on the TV whether a call from the `.then` (a few microtasks later) would have worked, and records the answer in `DEVIATIONS.md` as information. The synchronous call is required either way.
2. If `minimize()` returns `false` (no `deactivate` function, for example on PC): close as today. That is `window.close()`, then `platform.exit()` after 500 ms.
3. If it returns `true`: set a 1000 ms timer. When it fires, fall back to step 2 only if **both** are true:
   - `document.visibilityState === 'visible'`;
   - no `visibilitychange` to `hidden` was seen since Leave.

   If it falls back, log `lifecycle: minimize did not hide the app; closing` (no data).

**`platform.minimize()`** (backend):
- Calls `(webOSSystem || PalmSystem).deactivate()` if it is a function, and returns `true`. Otherwise it returns `false`.
- It never throws.
- It is **not** on the read-only facade (`window.EnhancedTV.core.platform` stays `{isWebOS, chromiumMajor}`).

**Close completely:**
- §3.6 "Exit app" is renamed **"Close app completely"** and stays where it is.
- It shows a confirm:
  - Title: **"Close Stremio Enhanced TV completely?"**
  - Body: **"The next start takes longer. To leave and come back instantly, press Back on the Board instead."**
  - Buttons: **Close** | **Cancel** (Cancel is the default; Back = Cancel).
- Close does today's full close: `window.close()`, then `platform.exit()`. It never calls `minimize()`.
- No setting is added, hidden or moved.

**Relaunch (`webOSRelaunch`):**
- **With a deep link:** unchanged (`handleDeepLink`, T11).
- **Without one:**
  - The route is not changed.
  - If focus is on `body` or on something not navigable, focus returns to the element that had it before the app was hidden, if it is still connected and navigable. Otherwise the existing `settleFocus()` runs.
  - The gate splash is not shown again.
- The developer checks on the TV that relaunch brings the app to the foreground without `webOSSystem.activate()`, as measured in §10.1. Add `activate()` to the relaunch handler only if a TV run shows the page still hidden after relaunch. Record either way.

**Resume refresh** (`src/ui/lifecycle.ts`):
- **Trigger:** `visibilitychange` from `hidden` to `visible`, after the page was hidden for **at least 30 s**.
- **Wait:** 1500 ms. If a `window` `focus` event fired in that time, stremio-web's own handler (`App.js` `onWindowFocus`) already refreshed, so do nothing.
- **Otherwise:** dispatch, through `core.stremio.dispatch`, exactly the five actions `App.js` sends on focus, copied verbatim:
  - `{action:'Ctx', args:{action:'PullAddonsFromAPI'}}`
  - `{action:'Ctx', args:{action:'PullUserFromAPI', args:{}}}`
  - `{action:'Ctx', args:{action:'SyncLibraryWithAPI'}}`
  - `{action:'Ctx', args:{action:'PullNotifications'}}`
  - `{action:'Ctx', args:{action:'RemoteConfig', args:{action:'Pull'}}}`
- **Rate limit:** at most once per 60 s.
- **What it does not do:** no catalog reload, no route change, no new setting.
- **Why:** configuration happens on the web. Addons, settings and library changes made there show up when the user comes back to the TV.
- Profile lock after a long background (`useProfileLock`, the user's synced lock timeout) stays Stremio's behaviour. If the picker comes back, B3-3 applies.
- The tester records on the TV whether WAM fires `window` `focus` on resume. Both outcomes are covered by the rule above.

**Acceptance B3-2.**
- **AC-EX1 (both engines, PC, no `webOSSystem`):**
  - Back on the Board shows the new title, body and buttons, with Cancel focused.
  - Cancel and Back keep the app.
  - Leave calls `window.close` (recorded by an init-script stub).
  - AC-N3 is updated to these words.
- **AC-EX2 (both engines, webOS emulation):** UA `Web0S`, plus an init-script `webOSSystem` whose `deactivate` stub records its calls and `window.event?.type`.
  - (a) The stub sets `visibilityState` to `hidden` (getter override) and dispatches `visibilitychange`. Leave with OK: `deactivate` is called once, with event type `keydown`; `window.close` is not called within 3 s. The same holds with the Magic Remote path (click): event type `click`.
  - (b) The stub does nothing. `window.close` is called 900–1500 ms after Leave.
  - (c) There is no `deactivate` function. `window.close` is called at once.
- **AC-EX3:** Settings → TV → "Close app completely" → the confirm → Close calls `window.close`, and `deactivate` is never called. Cancel keeps the app. All other TV page controls are still present and unchanged (no setting hidden).
- **AC-EX4 (relaunch, emulation):**
  - Note the route and the focused element, then fire `webOSRelaunch` with no detail: both are unchanged.
  - With `{url:'stremio:///detail/movie/tt1254207'}` it goes to that route (unchanged behaviour).
- **AC-EX5 (resume refresh, emulation):**
  - Wrap `window.core.transport.dispatch` and shift `Date.now` in the page (test-side only).
  - Hidden 31 s, then visible: the five actions are dispatched exactly once, after about 1.5 s.
  - Again within 60 s: nothing is dispatched.
  - Hidden 10 s: nothing is dispatched.
  - Visible, followed by a synthetic `window` `focus` within 1.5 s: nothing from us. Stremio's own five dispatches are allowed.
- **AC-EX6 (static/unit):** the facade exposes no `minimize`, `startupInfo` or `deactivate` (unit test on `makeReadOnlyFacade` keys). `enhanced-tv.js` contains `deactivate` only inside the platform module (static grep with context).
- **AC-EX7 (real TV, §10.5 TV-2):**
  - Back → Leave hides the app (`visibilityState` `hidden`, the app is still listed by `ares-launch --running`).
  - `ares-launch` brings back **the same page instance**: a random marker set before Leave is still there, and `performance.timeOrigin` is unchanged.
  - The route and focused element are the same, and the page is visible at most 3.0 s after the `ares-launch` command starts.
  - The fallback close did not happen.

### 10.4 B3-3: autofocus on the profile picker

**Selectors.** The backend reads the hashed class names from the built `main.css` and adds them to the AC-B4 list in `check-build` (so a change fails the build):
- `user-profiles-container-…`
- the `Profile.less` classes `profile-…`, `selected-…`, `locked-…`
- `code-modal-…`

The frontend matches with `[class*="…"]` prefixes scoped inside the picker container, as elsewhere in `src/ui`. Note that `Profile.less`'s `selected-…` hash differs from the `selected-S7SeK` in §1.1.

**Behaviour (frontend):**
1. **Tiles are focus stops:**
   - The tile selector is added to `FOCUSABLE` in `src/ui/dom.ts`. It is selector-based, like the other `tabindex=-1` Stremio controls, and React-owned attributes are not rewritten.
   - OK activates a tile through the existing late `click()`, exactly once.
   - Arrows move between tiles and to the Log out and Downloads buttons.
2. **Picker focus:** when `[class*="user-profiles-container"]` becomes present and visible (on boot, and again any time it reappears, for example after a profile lock on resume), focus moves within **300 ms of its first visible frame**, but only if focus is not already inside it and no modal is open. The target is:
   - the tile with a `selected-…` class and no `locked-…` class;
   - else the first tile without `locked-…`;
   - else the first tile.
3. **No fighting the user:** once focus is inside the picker, the watcher never moves it again.
4. **PIN screen:**
   - When `PinCodeModal` (`[class*="code-modal"]`) opens and focus is not in one of its inputs within 300 ms (Stremio's own `autoFocus` may already have done it), focus goes to its first empty digit input.
   - The remote's digit keys type into it (`keys.ts` already suppresses the 0–9 shortcuts while typing).
   - Back closes the PIN screen (§3.1 step 3), and focus returns to the tile that opened it.
5. **Picker closes** (unlocked, profile chosen): focus settles on the Board as after a route change (`settleFocus`, Board → first nav item). Focus is never left on `body`.
6. **Boot settle without the 20 s limit:**
   - `bootSettle` keeps trying until something navigable holds focus, with a 90 s cap.
   - It is driven by the same observer as the picker watcher, not by a fixed 40 tries.
   - This also covers the Board appearing after 20.8 s.
7. The ring shows on the focused tile in D-pad mode. Magic Remote behaviour is unchanged.

**Acceptance B3-3.**
- **AC-PF1 (both engines, synthetic picker):** inject, outside `#app`, a picker DOM that uses the real hashed class names: a container, 3 tiles (the second has `selected-…`), Log out, plus a click recorder.
  - Focus is on the second tile within 300 ms, with the ring.
  - Without `selected-…` and with the first tile `locked-…`: focus is on the second tile.
  - ←/→ move between tiles, ↓ reaches Log out, and OK on a tile fires its click exactly once.
  - Moving focus, then letting 2 s pass: the watcher does not move it back.
- **AC-PF2:** inject a `code-modal` with 4 inputs: the first input is focused within 300 ms. Typing digits fills it, and Back closes it with focus back on the opener tile.
- **AC-PF3:** remove the picker: focus lands on a visible Board nav item, never on `body`.
- **AC-PF4 (boot):** with the boot delayed (for example, the core init held back by the AC-EC3(d) stub for 45 s), the Board still gets focus when it appears, after more than 20.8 s.
- **AC-PF5 (real account on PC, opt-in, both engines, SR rules):** after login, if the picker appears, the expected tile is focused without any key press (record which rule picked it, by index only). Then continue under SR-3 / SR-11.
- **AC-PF6 (real TV, §10.5):**
  - At `profiles-shown`, `document.activeElement` is a profile tile within 300 ms, and the first → press moves focus.
  - With the configured profile (SR-11): the PIN screen has a focused digit input before any digit is sent. If it doesn't, that is an AC failure for B3-3 rule 4, and the PIN is **not** typed (SR-11).

### 10.5 Performance and real-TV verification

**Perf tooling (backend, `tools/perf/**`, `src/perf.ts`):**
- **New marks:**
  - `profiles-shown` (first visible frame of the picker);
  - `profile-autofocus` (the first time focus is inside the picker);
  - `pin-shown`;
  - `early-core:worker-ready` and `early-core:module` (copied from `startupInfo()`);
  - `resume:visible` and `resume:refresh`.
  - `metricsOf` reports `profiles-shown`, `core-ready`, `board-interactive`, and, when a PIN was entered, `board-after-unlock` (`board-interactive` minus the moment the PIN was accepted), so automation time is not counted as startup.
- **New variant:** `noEarlyCore: { noEarlyCore: true }`. It is read only by the perf build of `early-core.js`.
- **`run-tv.mjs --scenario`:**
  - `startup`: no keys at all. Waits for `profiles-shown` or `board-interactive` (180 s). Reads `perf()` and `startupInfo()`.
  - `full`: `startup`, then, if the picker is shown and the configured profile is available, the SR-11 PIN flow, then Board → Details → streams with the existing read-only `boardToDetails`. Without the configured profile it stops at the picker with a clear "skipped: no configured profile" note. It never fails because of that.
  - `resume`: TV-2 below.
- **Logging:** the runner never logs CDP payloads. Results contain no URLs, titles, profile names or account data.
- **Build:** the perf build goes to `dist-perf/` only (`node tools/perf/build.mjs`). **`dist/ipk` is never overwritten** by perf work.

**Real-TV runs (tester; device `lgtv` via `node_modules/.bin/ares-*` or the `@webos-tools/cli` bins as `run-tv.mjs` does):**
- **TV-1, startup A/B (AC-EC7):** final source perf build. `--scenario startup --variants baseline,noEarlyCore --runs 5 --warmup 1`. Report the medians and p90 of `profiles-shown`, `core-ready` and `domContentLoaded`, plus `path` per run. Then `--scenario full --variants baseline --runs 3` (configured profile, if present) for `board-after-unlock` and Details → streams.
- **TV-2, exit → relaunch (AC-EX7):**
  - Release-equivalent behaviour in the perf build.
  - Keys are trusted CDP `Input.dispatchKeyEvent`: Back (461), then arrows to Leave, then Enter.
  - Check hidden, wait 35 s, then `ares-launch` the app.
  - Measure, check the same instance, route and focus, and that `resume:refresh` happened once.
  - Repeat with Cancel (the app stays).
  - **If CDP key events do not trigger `deactivate()`** (it may require a physical key): record it, then ask the user for the manual check T18. Do not work around it in product code.
- **TV-3, picker autofocus (AC-PF6):** taken from the TV-1 runs (no extra keys), plus one `full` run with the configured profile.
- **TV-4, release:**
  - Build the release IPK (`npm run build`), install `dist/ipk/*.ipk`, and launch.
  - Diagnostics shows `1.3.0-beta.3` and "Startup: early compile". Read this through CDP from the TV page text, or ask the user.
  - **The TV ends on the release `dist/ipk` build in every case**, also after a failure.
- **TV rules:**
  - **If the app hangs** (no progress for 60 s, or the inspector stops answering), close it with `ares-launch --close` and report.
  - **Never open, launch or close any other app on the TV**, including Home or YouTube.
  - The TV's own Stremio session is the user's: **never log in or out on the TV** (SR-8 applies to PC browser runs only).

**Manual checks (user, webOS 6 TV)**, added to §9.6:

| ID | Check |
|---|---|
| T17 | Cold start: the profile picker appears noticeably sooner than with beta.2 (target about 21 s), and a profile is already highlighted. One OK enters it, and with a PIN the digit field is ready. |
| T18 | On the Board, Back → "Leave Stremio Enhanced TV?" → Leave goes to the TV Home. Opening the app from the launcher shows the same screen within about 2 s. Do the same after opening another app and coming back. |
| T19 | Settings → Enhanced → TV → "Close app completely" → Close. The next open is a full start. |
| T20 | Diagnostics shows build `1.3.0-beta.3` and a "Startup: early compile" line. |

### 10.6 Contract changes (B3-0, backend, committed first with stubs)

In `src/core/types.ts`:

```ts
export interface StartupInfo {
  path: 'early' | 'fallback' | null;
  reason: 'unavailable' | 'xhr' | 'size' | 'compile' | 'timeout' | null;
  earlyStartMs: number | null; workerReadyMs: number | null; readMs: number | null; compileMs: number | null;
  moduleAtMs: number | null; wasmBytes: number | null; initWaitMs: number | null; coreReadyMs: number | null;
  domContentLoadedMs: number | null;
}
// added to Platform:
/** Calls webOSSystem/PalmSystem.deactivate() if present (must run inside a trusted key/click handler). true = called. Never throws. */
minimize(): boolean;
/** Frozen, whitelisted snapshot of the early-compile status and startup timings (SPEC 10.2.3). */
startupInfo(): Readonly<StartupInfo>;
```

`exit()` keeps its meaning (full close). The facade does not change (SEC-3).

### 10.7 Security points (security lead → `SECURITY_REVIEW.md` "Beta.3 review")

1. **The early worker reads only a local app file.**
   - The URL is derived from the document URL, with the query and hash stripped. Launch params, storage and plugins cannot steer it.
   - The worker source is a fixed string with the URL embedded through `JSON.stringify`.
   - No `importScripts`, `fetch`, `eval` or network.
   - The `check-build` assertions back this up.
2. **Integrity:** `core.wasm` is byte-identical to the inline copy and pinned by sha256 at build time. At runtime only its size is checked, because it lives in the app's own install directory with the same trust as `main.js`. Confirm that this is acceptable.
3. **Module transfer:** the `WebAssembly.Module` goes worker → page → core worker by structured clone, and only P12 consumes it.
   - A plugin cannot run before `early-core.js`; plugins load on `window load`.
   - A plugin that replaces `window.__etvCoreModule` later cannot affect a decision already made.
   - Confirm that nothing else reads `__etvCoreModule`, and that a non-Module value falls back (P13 checks `instanceof WebAssembly.Module`).
4. **No new network.** AC-EC4 shows it. The CSP is unchanged (§10.0, with the justification there). Confirm that `blob:` workers inherit the page CSP on Chromium 79 and 108.
5. **`deactivate()` cannot be abused:**
   - `minimize` is not on the facade.
   - It is only called from the Leave choice.
   - Its worst case is that the app goes to the background, with no data exposure.
   - Plugins could already call `webOSSystem.deactivate()` directly (full page access, §6.1). This is not a new capability.
6. **Diagnostics:**
   - `startupInfo()` whitelists and coerces values, and the TV page renders them as text.
   - No URLs or account data are shown.
7. **Resume refresh:** it sends only the five upstream actions that stremio-web already sends on every window focus. It reads and syncs; it does not create new writes. Confirm that it adds no new endpoint.
8. **Test secrets:** SR-11 handling of the profile name and PIN (no logging, no artifacts, one attempt).

### 10.8 Real-account rules for beta.3 (amend §9.5)

- **SR-3, amended:** if the configured profile (SR-11) is available, the tester may select it. Otherwise SR-3 applies unchanged (the main profile only).
- **SR-8, clarified:** applies to PC browser runs. On the TV, never log in or out (§10.5).
- **SR-11 Configured profile (opt-in):**
  - **Where the values come from:** `STREMIO_PROFILE_NAME` and `STREMIO_PROFILE_PIN`, read **only** through the existing opt-in `ETV_SECRETS_FILE` mechanism (the user keeps them in the same local secrets file as the account). They are held in memory only.
  - **Never** print, log, commit or store them: not in argv, environment dumps, reports, results JSON, screenshots, traces or CDP logs. Reports call it **"the configured profile"**.
  - **Missing values:** if either value is missing, skip the real-profile part with the clear message `skipped: no configured profile (ETV_SECRETS_FILE)`. That is not a failure.
  - **Selecting the profile:**
    - Read the tile texts into Node memory through CDP. Find the configured profile's index by exact match, then move to it with D-pad arrows only.
    - Before pressing OK, confirm in memory that the focused tile's text matches.
    - If no tile matches, stop the real-profile part and report "configured profile not found". No name goes in the report.
  - **Entering the PIN:**
    - Only after a PIN digit input is confirmed focused (B3-3 rule 4) within 2 s of `pin-shown`. Otherwise stop: never type digits while focus is on the picker, because digits there are Stremio shortcuts.
    - Send the digits as trusted CDP key events (`Input.dispatchKeyEvent`, keyCode 48–57 with the matching `text`).
  - **Wrong-PIN safety:**
    - **At most one PIN attempt per run.**
    - Accepted = the picker is gone and the Board renders within 15 s. Rejected = the PIN screen or picker is still there after 5 s, or an error shows.
    - On a rejection, **stop the real-profile part for the rest of the invocation** (no further runs enter a PIN) and report "PIN rejected once; stopped". The profile must never be locked out.
  - **Still read-only:**
    - SR-2, SR-5 and SR-6 apply: no addon, settings or library changes, and no playback. Details → streams is focus-only, as in `boardToDetails`.
    - Before and after each TV session, take a **digest snapshot computed in the page**: sha256 plus counts over the addon transport URLs in order, library ids with `_mtime`, and synced settings excluding Stremio's own bookkeeping field `profileLockLastActivity`, all read through `window.core.transport.getState('ctx')`. Only the digest and the counts leave the page. A difference is reported by field name and counts only.

### 10.9 Work items and ownership

Ownership follows §4.1. Backend and frontend never share a file. `DEVIATIONS.md` keeps its per-role sections.

| ID | Role | What | Files owned |
|---|---|---|---|
| **B3-0** | Backend | §10.6 contract plus stubs, committed first | `src/core/types.ts`, `src/core/platform.ts` (stubs) |
| **B3-1a** | Backend | `early-core.ts`, its build entry, the size define, label `1.3.0-beta.3` | `src/core/early-core.ts` (new), `tools/build-tv.mjs` |
| **B3-1b** | Backend | P9 amendment, P12, P13, numeric patch order, generic JSON patches, count 8 | `patches/stremio-web/p9-index-html.patch`, `patches/stremio-web/p12-early-core-transport.patch` (new), `patches/stremio-web/p13-core-worker-module.json` (new), `tools/build-web.mjs` |
| **B3-1c** | Backend | Ship `core.wasm` with its sha asserted, copy `early-core.js`, all §10.2.2 `check-build` assertions, the B3-3 class names in the AC-B4 list | `tools/assemble.mjs`, `tools/check-build.mjs`, `tools/core-check.mjs` (only if a helper is needed) |
| **B3-1d** | Backend | `platform.startupInfo()` (whitelist/coerce) and `platform.minimize()` | `src/core/platform.ts` |
| **B3-1e** | Frontend | Diagnostics "Startup" line | `src/ui/settings.ts` |
| **B3-2** | Frontend | Leave dialog, synchronous minimize with the 1 s fallback, `onChoose` in `dialog()`, "Close app completely" with its confirm, relaunch focus restore, resume refresh | `src/ui/lifecycle.ts` (new), `src/ui/keys.ts` (`confirmExit`/`exitApp` move to lifecycle), `src/ui/overlays.ts` (`onChoose`), `src/ui/settings.ts` (button label and confirm), `src/ui/index.ts` (install lifecycle) |
| **B3-3** | Frontend | Tile focus stops, picker and PIN watcher, picker-close settle, boot settle without the 20 s limit | `src/ui/dom.ts` (`FOCUSABLE`), `src/ui/keys.ts` (`bootSettle`/`settleFocus`), `src/ui/profiles.ts` (new, the watcher) |
| **B3-4** | Backend | Perf marks, `noEarlyCore`, `run-tv --scenario startup/full/resume`, the SR-11 flow inside the runner, digest snapshot | `src/perf.ts`, `tools/perf/lib.mjs`, `tools/perf/run-tv.mjs`, `tools/perf/run-local.mjs` (only the new marks in its summary) |
| **B3-5** | Backend + Frontend | `DEVIATIONS.md` entries, each in its own section. Backend: IPK +4.8 MB `core.wasm` (inline fallback kept), the AC-EC2 test flag, the microtask finding. Frontend: Leave = minimize, the "Close app completely" label, the boot settle cap | `DEVIATIONS.md` (own section only) |
| **B3-6** | Tester | AC-EC1–EC6, AC-EX1–EX6, AC-PF1–PF5 on both engines (`node tests/run-all.mjs`, then `ENGINE=79`), new suites added to `SUITES` | `tests/e2e/beta3-early-core.mjs`, `tests/e2e/beta3-lifecycle.mjs`, `tests/e2e/beta3-profiles.mjs`, `tests/static/beta3.mjs`, `tests/unit/` (facade keys), `tests/run-all.mjs`, `TEST_REPORT.md` section "1.3.0-beta.3" |
| **B3-7** | Tester | Real TV TV-1–TV-4, AC-EC7, AC-EX7, AC-PF6, SR-11. Restore `dist/ipk` at the end | results in `tools/perf/results/` (no account data), `TEST_REPORT.md` |
| **B3-8** | Security lead | §10.7 | `SECURITY_REVIEW.md` "Beta.3 review" |

**Order.**
1. B3-0.
2. B3-1a–d and B3-4 (backend) in parallel with B3-1e, B3-2 and B3-3 (frontend).
3. First release build plus perf build. B3-6 starts.
4. B3-7 once B3-6 is green on both engines.
5. Loop until every AC passes or the PM accepts a documented exception.
6. B3-8 reviews the final diff.
7. The tester's final action on the TV is installing the release `dist/ipk`.

### 10.10 Standing constraints (binding on everyone)

- **Low-RAM machine: one heavy process at a time.** That means one of: webpack build, browser test, `wasm-opt`, Docker core build. If a process is killed for memory, **stop and report; don't restart it.**
- **Never print secret values.** The real-account test is opt-in through `ETV_SECRETS_FILE`, read-only, under SR-1..SR-11.
- **Never touch `Documents/stremio-enhanced-webos-public`, and never publish anything** (no push, no release, no upload).
- **Commits go to this private repo only.** End every commit message with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- **The TV** (`lgtv`): if the app hangs, close it. Never open other apps. Always leave the release `dist/ipk` installed.
- `dist-exp/` is the prototype, for reference only. Never ship from it, and never commit it.
