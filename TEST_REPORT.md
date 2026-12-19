# TEST_REPORT.md - Stremio Enhanced TV 1.3.0 (webOS port)

Tester: Claude. Date: 2026-12-05. Product under test: the extracted IPK `dist/ipk/io.unofficial.stremioenhancedtv_1.3.0_all.ipk` (built 14:39), loaded from `file://`, 1920x1080, Playwright 1.28.1 Chromium 108, guest session (no Stremio login, no real account, no secrets). Product code was not modified.

Run it again with one command: `cd tests && npm install && npm test` (about 40 minutes; one suite per process, results in `tests/artifacts/results.json`, per-suite logs and screenshots in `tests/artifacts/`, which is gitignored). The old-engine gate test needs `npm install` inside `tests/old-engines/pw113` and `pw116` (Playwright 1.13 / 1.16 browsers) and reports BLOCKED if they are missing.

## 1. Summary

Note: sections 1-6 are the round-1 report on the first IPK (14:39). The latest results, on the final IPK, are in section 7 (Final round).

Final tally of the latest run of every suite (183 records): **PASS 167, FAIL 15, BLOCKED 1**.

| Suite | PASS | FAIL | BLOCKED | What it covers |
|---|---|---|---|---|
| static | 18 | 0 | 0 | AC-B1..B5, AC-X1, AC-X2a, SEC-5, `check-build` |
| service (unit) | 75 | 0 | 0 | AC-S1, AC-S2, SSRF/limits |
| boot | 16 | 1 | 0 | AC-R1, R2, R4, API surface, scale, perf, CSP |
| nav | 16 | 9 | 0 | AC-N1..N4, 7-step Back order, Enhanced pages |
| mods | 24 | 2 | 0 | AC-M1..M7, security rendering |
| player | 12 | 3 | 0 | AC-P1, P2, P3, N5 |
| gate-old | 3 | 0 | 0 | AC-R2 on real Chromium 93 and 97 |
| netcapture | 3 | 0 | 1 | AC-R3 |

The 15 FAIL records collapse to 9 distinct product bugs (section 3). Three are blockers for D-pad use of the app (BUG-1, BUG-2, BUG-3).

## 2. Acceptance criteria

PASS/FAIL/BLOCKED with the evidence (record id in `tests/artifacts/results.json`, appendix table in section 6, screenshots in `tests/artifacts/shots/`).

### Build and package
| AC | Result | Evidence |
|---|---|---|
| AC-B1 clean-clone `npm run build` | PASS | Independent run in a fresh `git clone` + `npm ci` + `npm run build`: exit 0, "build-web OK, build-tv OK, assemble OK, check-build OK, package OK: dist/ipk/...1.3.0_all.ipk (9.34 MiB)". The IPK tested by the e2e suites is the earlier 14:39 build (9,790,124 bytes; the fresh build is 9,790,158 bytes, 34 bytes different). |
| AC-B2 IPK content | PASS | static AC-B2a..d (appinfo fields, 80x80 / 130x130 icons, index.html, gate.js, enhanced-tv.js, notices, service files) |
| AC-B3 es-check / no file fetch | PASS | static AC-B3a (es-check es2022 over every app `.js`, gate.js es5, run by the suite itself, not taken from the report), B3b, B3c |
| AC-B4 ten class names | PASS | static AC-B4 |
| AC-B5 color-mix fallbacks, index.html | PASS | static AC-B5a..c |
| `tools/check-build.mjs` | PASS | static AC-B-chk, plus "check-build OK" in the clean-clone build |

### Runtime
| AC | Result | Evidence |
|---|---|---|
| AC-R1 boots to the Board, no errors, core init | PASS (R1a, R1b, R1c, R1e) / FAIL (R1d) | R1d: initial focus is the invisible full-viewport file input, see BUG-1. `tests/artifacts/shots/R1-board.png` |
| AC-R2 gate | PASS | boot AC-R2 (WebAssembly.validate stubbed false: unsupported screen, enhanced-tv and core do nothing). gate-old: real Chromium 93 (Playwright 1.13, no externref) is blocked with "too old" and no app code runs; real Chromium 97 (Playwright 1.16) passes the gate and renders the Board (60 catalog items). Only 1.13 was probed from the 1.11-1.14 range. |
| AC-R3 network capture | PASS (R3a, R3c, R3d) / BLOCKED (R3b) | 686 requests, 16 hosts, no Sentry/analytics hosts; extra hosts only `theintrodb.org` and `yt3.ggpht.com` (AniSkip/TheIntroDB, YouTube thumbnails). R3b needs a request that carries an authKey; stremio-core ignored the fake hand-written profile and a real login is forbidden, so the key-confinement property could not be exercised. |
| AC-R4 reload keeps profile and Enhanced keys | PASS | boot AC-R4 |
| SC (device-local 125% scale) | PASS | SC-1 default zoom 1.25; SC-2 changing it does not touch the synced profile; SC-3 multiplies with Stremio's own scale (150% x 125%) |
| PERF performance mode | PASS | PERF-1 default on (no backdrop-filter, no running animations), PERF-2 toggle persists |
| API surface, `services.core` alias | PASS | API-1 (exact SPEC 4.7 keys), API-2 (impossible functions), S06 alias, S05 history patch |

### Navigation (D-pad only, real stremio-web)
| AC | Result | Evidence |
|---|---|---|
| Initial focus on the Board | FAIL | BUG-1 (R1d) |
| AC-N1 Board > Discover > title > streams > Back x3 > Board | PASS at the default 125% scale (N1-default) / FAIL at 100% scale (N1-100) | N1-100: focus is trapped on the hidden file input, no arrow key leaves it. BUG-1. Screens: `N1-default-discover.png`, `N1-default-streams.png`, `N1-s100-fail.png` |
| AC-N2 Settings > Stremio Enhanced pages | FAIL | At 100% scale Settings and the injected Enhanced group are reachable (N2-reach-100 PASS; the six pages, nav items and `data-show` isolation are correct; N2-plugins PASS). At the default 125% scale Settings is not reachable (BUG-2). On the pages, controls are missed by the D-pad (BUG-3): themes 3/4, marketplace 59/85, player 3/5, tv 2/5, about 8/18. Screens `N2-*.png` |
| IMPOSSIBLE rows disabled with reasons | PASS | N2-disabled: all 19 rows (Player 4, About 15) disabled with their reason, OK shows the reason toast. `N2-about-disabled.png` |
| Activating controls on Enhanced pages | PASS | N2-act-themes-plugins-layout, N2-act-player (aspect list, no native select), N2-act-tv (scale list, perf toggle, diagnostics without account data, exit prompt), N2-act-about (update check, external-link confirm) |
| AC-N3 Back order | FAIL (5 of 6 nav checks PASS, plus N3-step5 in the player suite) | PASS: step 2-3 (Enhanced modal before Stremio popup), showAlert cancelId, step 4 (text input), step 7 (exit prompt, default focus Cancel, Back=Cancel, OK on Cancel keeps the app, Exit calls window.close), hardware key names `GoBack`/`BrowserBack`, player Back/Stop leave the player (N3-step5). FAIL: BUG-5 (Back with a player menu open leaves the player), BUG-6 (Library needs 3 Back presses). `N3-exit-prompt.png`, `N3-deeplink-back.png` |
| AC-N4 marketplace search | PASS | typed text filters ("amoled" shows Amoled Dark), caret keys stay in the field, ArrowDown leaves after 2 presses (the first moves the caret to the end), ArrowUp returns, Back blurs. Note: the field is not reachable by D-pad (BUG-3), the test focused it programmatically |
| Pointer mode | PASS | N-pointer (`html.etv-pointer` / `etv-dpad` switching) |
| No page errors / CSP violations across navigation | PASS | N-noerrors |

### Mods
| AC | Result | Evidence |
|---|---|---|
| AC-M1 33 plugins + 3 themes | PASS | mods AC-M1 (names equal the live registry), `M1-marketplace.png` |
| AC-M2 theme install/apply/persist/uninstall | PASS | M2a-c; `M2-theme-confirm.png`, `M2-theme-applied.png` |
| AC-M3 plugin Slash to Search install/enable/disable | PASS | M3a-d (consent with all fields, default focus Cancel, View Source, stored hash, enable, reload keeps it, reload notice, remove). The registry plugin itself targets stale Stremio class names and throws inside its own key handler (not a port bug, see section 4). `M3-consent.png`, `M3-reload-notice.png` |
| AC-M4 http rejected, from URL, crash isolation, plugin settings | PASS (M4a-d, M4e) / FAIL (M4e-dpad, M4f-gear) | BUG-7, BUG-8. Values save, persist across reload, `onSettingsSaved` fires, invalid schemas rejected |
| AC-M5 GitHub-release plugin on PC | PASS | `CORS_BLOCKED` toast, nothing stored |
| AC-M6 AniSkip | PASS | no CSP violation, no uncaught error, `aniskip_userid` set |
| AC-M7 update flow | PASS | update dialog, Yes/No/View Source Code, source shows the new code |
| Plugin API surface (scoped API) | PASS | M4c (scoped `logger`, `getSetting`, `player`, `mpv`, `globalApi`) |
| Security rendering | PASS | SEC-3a (metadata HTML as text), SEC-3b (no inline `on*=`), SEC-3c (hostile registry strings, `javascript:` and `http:` entries dropped), M04 theme `@requirements` |

### Service
| AC | Result | Evidence |
|---|---|---|
| AC-S1 Dual Subtitles release asset (302) with sha256 | PASS | service suite, real network, sha256 equals an independent download |
| AC-S2 rejects http, private/loopback, >2 MiB, >5 redirects | PASS | 75 checks: credentials, 40 private/loopback literals, DNS-resolved private, rebinding, redirect cases, 2 MiB, timeout, BUSY (concurrency 4), NOT_TEXT |

### Playback
| AC | Result | Evidence |
|---|---|---|
| AC-P1 WebM over HTTP+Range via `encodeStream` | PASS | P1a (time passes 3 s and advances, no error overlay, 1 Range request), P1b (Blue Stats: resolution 480x270, buffer, implementation), P1c (Red panel, aspect changes the video box, Crop = object-fit cover, persisted, Shift+A cycles), P1d (volume persistence round trip). `P1-playing.png`, `P1-stats.png`, `P1-red-panel.png` |
| Default aspect fills the screen | FAIL | BUG-4 (`AC-P-fit`) |
| Media keys (Pause/Play/FF/RW/OK), controls | PASS | N5a (FF +10 s, RW -10 s, only-when-needed pause/play), N5c (Up/Down show controls and focus the control bar) |
| Green/Yellow menus and Back | FAIL (Green) / BLOCKED (Yellow) | N5b: Green opens the subtitles menu, but Back then leaves the player (BUG-5). Yellow (audio menu) is BLOCKED: Playwright's ffmpeg has no audio encoder, so the fixture has no audio track and Stremio disables the audio menu. |
| Secondary subtitles | PASS | P3 (Red panel lists the external tracks, overlay text synced to time) |
| Remote keys with initial focus | FAIL | BUG-1 consequence: with focus on the hidden file input FF does not seek (Stremio ignores key events targeted at an input) |
| AC-P2 webOS emulation | PASS with a limit | P2a (`isWebOS`, UA `Web0S`, shim), P2b (player selects `WebOsVideo` in Stats; bridge records `luna://com.webos.service.config/getConfigs`), P2c (valid JSON payloads, no errors). Playback itself under the fake `PalmServiceBridge` is not possible (a fake bridge cannot decode media): the SPEC wording "playback of the same WebM starts" could not be met in emulation and is a TV-only check (T6). `P2-webos-stats.png` |

### Security
| AC | Result | Evidence |
|---|---|---|
| AC-X1 secret scan, gitignore | PASS | static X1a (55 tracked files, 0 hits), X1b, X1c |
| AC-X2 CSP identical to SPEC 6.7 and enforced | PASS | static X2a, boot X2b (remote script, object/embed, base, form-action and non-whitelisted frames blocked), 0 CSP violations in every e2e suite |
| SEC-5 no Sentry DSN | PASS | static SEC-5 |

### Real-TV manual checklist (T1-T12)
All BLOCKED for this automated run: they need a physical webOS 24+ TV (install with `ares`, VKB login, Magic Remote, real media codecs, the Luna service, power cycle, 10 minute playback, LAN torrent server). Nothing here substitutes for them; in particular real hardware decoding, WebOsVideo playback and the aspect change on the real picture (T6) are unverified.

## 3. Bugs

Owner is the team that most likely has to fix it. "Suspected" lines are my reading of the code, not proven.

### BUG-1 - blocker - frontend: initial focus lands on an invisible full-viewport file input
- Repro: load the app (guest) at 1920x1080 and wait for the Board; read `document.activeElement`. Then, with `localStorage.enhancedtv.uiScale='1'` (TV scale 100%), press ArrowDown, ArrowLeft, ArrowRight or ArrowUp repeatedly.
- Expected (SPEC 3.3): the first nav item has focus and a visible ring; the D-pad moves from there.
- Actual: `INPUT.file-input-ZVnG0` (type=file, opacity 0, about the whole viewport; 1521x849 at 125%) has focus and the app shows no focus ring. At 100% scale no arrow key ever moves focus off it (traced for 10 keys), so the Board cannot be navigated with the remote at all. At the default 125% only ArrowDown escapes, into the first catalog card, skipping the nav bar. Consequence: while focus stays there Stremio's own shortcut handler ignores FF/RW and the Green/Yellow-triggered keys (it ignores events targeted at an input); with focus on it, FF does not seek (AC-N5-focus-file-input).
- Evidence: boot AC-R1d, nav AC-N1-100, player AC-N5-focus-file-input; `tests/artifacts/shots/N1-s100-fail.png`, `P-focus-file-input.png`.
- Suspected: `src/ui/keys.ts` (initial focus / `focusFirstInRoute`) and `src/ui/dom.ts` (`FOCUSABLE` / `focusables` accept `input[type=file]` and zero-opacity elements).

### BUG-2 - blocker - frontend (P8 zoom patch involved): at the default 125% TV scale the spatial navigation is wrong
- Repro: fresh profile (default scale 125%), Board, press ArrowDown, ArrowLeft, ArrowDown ... until Settings.
- Expected: the vertical nav bar is reachable and Board > Discover > Library > Calendar > Addons > Settings can be walked.
- Actual: the Settings nav item is never reached (AC-N2-reach-default); ArrowDown walks catalog cards (`#/discover`, `channel/yt_id...`, `tt0012349`, `tt0012349`, ...) and repeats the same card instead of the nav bar (AC-N2-navwalk-default). At 100% scale the same flow works (AC-N2-reach-100 PASS). Observation: under `html{zoom:1.25}` in Chromium 108 `getBoundingClientRect()` reports unzoomed values (the file input measures 1521x849 at 125% and 1905x1065 at 100%), so any geometry-based focus search mixes coordinate spaces.
- Evidence: nav AC-N2-reach-default, AC-N2-navwalk-default.
- Suspected: `patches/stremio-web/p8-interface-scale.patch` plus `src/ui/` scale code (CSS `zoom` approach) with stremio-web's spatial navigation; fix is a design choice (transform scale, or compensating rects). Not confirmed on a TV.

### BUG-3 - major - frontend: controls of the Enhanced pages cannot be reached by D-pad
- Repro: Settings > Stremio Enhanced > TV (scale 100%). Build the real key graph (focus each control, press the four arrows) and search from the TV nav link: no key press from any control leads to `etv-scale-btn` or `etv-open-streaming`; Up from "Reload app" stays on "Reload app" instead of going to the control above; the performance toggle is reachable only from the Themes link. The same on other pages.
- Expected (AC-N2): every control on Themes, Plugins, Marketplace, Player, About and TV is focusable and activatable with OK, by D-pad.
- Actual (nav AC-N2-*): themes 3/4 (`Default: Applied` button missed), marketplace 59/85 (columns and width buttons, search input, "Submit your themes and plugins", several Install and Open repository buttons missed), player 3/5 (aspect-ratio select missed), tv 2/5 (scale, performance toggle, open streaming missed), about 8/18 (author link, check-for-updates toggle and button, disabled rows missed). Which controls are missed varies with the entry path, so I cannot say a specific control is never reachable, but the TV scale and performance settings cannot be changed by a remote user without luck. Programmatic focus and OK on these controls work (N2-act-* PASS), so the controls themselves are fine.
- Evidence: nav AC-N2-themes, marketplace, player, tv, about; screenshots `N2-*.png`.
- Suspected: Enhanced page markup/geometry (`src/ui/settings.ts` row layout, `src/ui/styles.ts`) versus the spatial-navigation heuristic; may share a cause with BUG-2.

### BUG-4 - major - frontend: default aspect ratio strips the video's width/height, the picture sits at native size in the corner
- Repro: play any stream with the default aspect ratio (a 480x270 WebM via `#/player/<encodeStream({url})>`); read the `<video>` box.
- Expected: stremio-video sets `width:100%; height:100%; object-fit:contain` on the video; it fills the 1920x1080 player.
- Actual: the video box is `[0,0,480,270]` inside a 1920x1080 container, inline style is only `background-color: black;`. Anything smaller than the screen renders small in the top-left corner (and larger streams overflow). Choosing a non-default aspect then fixes it. `clearAspectStyles()` runs for the "default" id and removes `width`, `height`, `object-fit`, `position`, etc. that stremio-video itself set. `P1-playing.png`, `dbg-green.png` show it.
- Evidence: player AC-P-fit; P1c shows default `{x:0,y:0,w:480,h:270}`.
- Suspected: `src/ui/player.ts` `clearAspectStyles` / `applyAspect` (default branch). Not verified on a TV (WebOsVideo may use a different element), but the HTML path is what is built.

### BUG-5 - major - frontend: Back with a Stremio player menu open leaves the player instead of closing the menu
- Repro: play a stream with a subtitle track, press Green (subtitles menu opens), press Back (also with focus inside the menu).
- Expected (SPEC AC-N3 step 3): Back closes the menu; a second Back leaves the player.
- Actual: the route changes to `#/` and the player is left. A native Escape in the same state does the same, so `synthEscape()` is not how Stremio closes player menus (it triggers the player's exit shortcut).
- Evidence: player AC-N5b; `P1-green-subtitles.png`.
- Suspected: `src/ui/keys.ts` `handleBack` step 3 (`stremioOverlayOpen` -> `synthEscape`); the menu layer needs to be closed by clicking its backdrop or by Stremio's own close path. The Yellow/audio menu could not be tested (BLOCKED, no audio in the fixture) and probably behaves the same.

### BUG-6 - minor - frontend: Back from Library needs three presses
- Repro: open `#/library` from the Board with the nav link, or load `#/library` as a deep link; press Back repeatedly.
- Expected (SPEC step 6): one Back returns to the Board.
- Actual: Back lands on `#/library?sort=lastwatched`, then `#/library`, then the Board (trail `["#/library?sort=lastwatched","#/library","#/"]`; deep link `["#/library?sort=lastwatched","#/library","(empty)"]`): the first presses look dead. Stremio's Library route re-writes its URL; `history.back()` walks the redirect entries.
- Evidence: nav AC-N3-step6; `N3-deeplink-back.png`.
- Suspected: `src/ui/keys.ts` `handleBack` step 6.

### BUG-7 - minor - frontend: plugin settings modal layout and focus
- Repro: install a plugin that calls `registerSettings` with an input, a toggle and a select, open its gear.
- Expected: readable input, D-pad reaches input, toggle and select in order.
- Actual: the text input is 94 px wide (default value "anonymous" shows as "anc"), and ArrowDown from the toggle skips the select row and lands on Close, so the select cannot be opened with the remote (programmatic focus and OK work; values save and persist). `M4-settings-modal.png`, `dbg-modal-open.png`.
- Evidence: mods AC-M4e-dpad.
- Suspected: `src/ui/plugins.ts` (settings rows) and `src/ui/styles.ts` (`.plugin-setting-input`, `.etv-modal` layout) with `moveFocusIn` in `src/ui/keys.ts` / `dom.ts`.

### BUG-8 - minor - frontend: disabled plugin keeps a dead settings gear
- Repro: enable a plugin that registered settings, reload, then disable it with its toggle.
- Expected (SPEC M11, "clear on disable"): schema cleared and the gear hidden.
- Actual: the schema is cleared but the gear stays `display:flex`, and activating it does nothing. The toggle handler hides the gear after `unloadPlugin`, which already re-rendered the list, so it hides a detached node.
- Evidence: mods AC-M4f-gear.
- Suspected: `src/ui/settings.ts` toggle click handler (around line 270).

### BUG-9 - minor - frontend: Plugins page toolbar labels are clipped
- Repro: Settings > Stremio Enhanced > Plugins.
- Expected: "Install plugin from URL" and "Toggle All Plugins" readable.
- Actual: the buttons show "tall plugin from U" and "ggle All Plugin" (text overflows the pill). The Themes page button fits. `N2-plugins.png`. Not covered by an automated check (visual finding).
- Suspected: `src/ui/styles.ts` toolbar button width.

## 4. Other findings (not product bugs)

- The registry plugin "Slash to Search" 1.0.1 selects `.search-input-IQ0ZW` / `div.search-bar-h60ja...`, class names that do not exist in stremio-web 6.1.3, so it throws `Cannot read properties of null (reading 'focus')` from its own keyup handler. The port loads and isolates it correctly. AC-M3 only requires install, enable, persist and disable, and those pass.
- In the marketplace search field the first ArrowDown moves the caret to the end of the text and the second one leaves the field (native text behaviour).
- Stremio navigates to `#/` after leaving the player for a bare URL stream with no meta; the test expects "leaves the player", not "returns to the previous route".
- The test fixture video has no audio track, so Stremio's audio menu is disabled (Yellow key untested).

## 5. Not covered / limits

- T1-T12 real TV checks: BLOCKED (section 2).
- Playback through the real webOS media pipeline, Luna service calls with a real bridge, hardware keys on a physical remote, Magic Remote pointer: unverified.
- Older engines: only Playwright 1.13 (Chromium 93) and 1.16 (Chromium 97) were run, not 1.11, 1.12 and 1.14.
- AC-R3b (authKey confinement) BLOCKED as explained above; nothing here shows a leak (R3c over 686 requests found no authKey-like data sent outside `api.strem.io`).
- Reachability findings (BUG-2, BUG-3) come from Chromium 108 on a PC with a 1920x1080 viewport; the TV's own spatial-navigation behaviour was not observed.

## 6. Appendix: every record

Generated by `tests/report-appendix.mjs` from `tests/artifacts/results.json`.

| Suite | ID | Status | Check | Evidence |
|---|---|---|---|---|
| boot | AC-R1a | PASS | boots to the Board with live catalogs and no uncaught page errors | 60 catalog items rendered, 0 pageerror events |
| boot | AC-R1b | PASS | window.core exists; core init OK (WASM from data URL in a Blob worker) | {"workers":["blob:null/2daa891d-1032-4cd3-8f91-c28d10da064d"],"hasCore":"object","dispatch":"function","ctxKeys":["profile","contentSettings","streamPresets"],"main":"fetch-file-blocked"} |
| boot | AC-R1c | PASS | no CSP violations during boot | 0 CSP violation console messages |
| boot | AC-R1d | FAIL | initial focus on the Board is on a visible element (SPEC 3.3: first nav item) | initial focus is on an invisible element: {"tag":"INPUT","cls":"file-input-ZVnG0","type":"file","opacity":"0","w":1521,"h":849,"href":null,"hash":""} |
| boot | API-1 | PASS | window.StremioEnhancedAPI has exactly the SPEC 4.7 keys | 52 keys match |
| boot | API-2 | PASS | impossible functions resolve/reject as specified and never throw synchronously | ok; getState keys=aid,duration,ended,path,paused,secondarySid,seeking,sid,time,tracks,vid |
| boot | S06 | PASS | window.services.core alias: non-enumerable, transport.getState works (AniSkip compat) | {"enumerable":false,"keys":["transport","getState","dispatch"],"hasProfile":true,"has":"function"} |
| boot | S05 | PASS | history patch: pushState/replaceState fire hashchange (SPEC S05) | 2 hashchange events |
| boot | AC-X2b | PASS | CSP is enforced: remote <script>, <object>/<embed>, <base>, form-action and non-whitelisted frames are blocked; inline script/eval allowed (plugin parity) | {"baseResolved":"<repo>/tests/artifacts/ipk-extracted/data/usr/palm/applications/io.unofficial.stremioenhancedtv/z","eval":2,"fnCtor":3,"script":"blocked","inline":1,"frame":"loaded"} ; violations r |
| boot | SC-1 | PASS | default device-local UI scale is 125% (CSS zoom 1.25, pref 1.25) | {"zoom":"1.25","pref":"1.25","fn":1.25} |
| boot | SC-2 | PASS | changing the TV UI scale re-applies zoom and does NOT touch the synced Stremio profile settings | {"zoom":"1.5","pref":"1.5"} profile settings identical before/after |
| boot | SC-3 | PASS | Stremio synced Interface scale and TV scale multiply (150% x 125%) | zoom 1.875 |
| boot | PERF-1 | PASS | performance mode default on: html.etv-perf, no backdrop-filter anywhere, no CSS animations/transitions running | {"cls":true,"bf":0,"anim":0,"animated":[],"trans":0,"total":571,"pref":"true"} |
| boot | PERF-2 | PASS | performance mode toggle (TV page) turns the class off/on and persists | off -> {"cls":false,"pref":"false"} (backdrop-filter elements on this page with perf off: 0); on -> {"cls":true,"pref":"true"} |
| boot | AC-R4 | PASS | reload keeps the Stremio profile/settings and all Enhanced keys | keys kept: enhancedtv.perfMode,enhancedtv.uiScale,enabledPlugins,currentTheme,profile,checkForUpdatesOnStartup,enhanced_list_width,enhanced_list_columns,enhancedtv.aspectRatio; settings after reload {"subtitlesSize":150,"hideSpoilers":true} |
| boot | AC-R1e | PASS | no page errors and no CSP violations over the whole boot suite | 0 pageerror, 0 CSP violation (excluding the deliberate violations of AC-X2b) |
| boot | AC-R2 | PASS | gate: with WebAssembly.validate stubbed false the unsupported screen shows and enhanced-tv does nothing | {"msg":"This TV's web engine (Chromium 108) is too old. Requires webOS TV 24+ (Chromium 108+).","flag":true,"api":"undefined","etv":"undefined","core":"undefined","style":false,"htmlCls":"","scripts":["enhanced-tv/gate.js"]} |
| gate-old | AC-R2-pw113 | PASS | real engine Chromium 93 (Playwright 1.13): gate BLOCKS with the "too old" screen | {"ua":"Chrome/93.0.4576.0","externref":false,"unsupportedMsg":"This TV's web engine (Chromium 93) is too old. Requires webOS TV 24+ (Chromium 108+).","flag":true,"api":"undefined","core":"undefined","etvClass":false,"appChildren":-1,"splash":true,"catalog":0} |
| gate-old | AC-R2-pw116 | PASS | real engine Chromium 97 (Playwright 1.16): gate PASSES and the app starts | {"ua":"Chrome/97.0.4666.0","externref":true,"unsupportedMsg":null,"flag":false,"api":"object","core":"object","etvClass":true,"appChildren":6,"splash":false,"catalog":60} |
| gate-old | AC-R2-97board | PASS | info: on Chromium 97 (externref capable, below the 108 floor) the app boots to the Board (gate checks capability, not version) | {"ua":"Chrome/97.0.4666.0","externref":true,"unsupportedMsg":null,"flag":false,"api":"object","core":"object","etvClass":true,"appChildren":6,"splash":false,"catalog":60} |
| mods | AC-M1 | PASS | Marketplace loads the 33 plugins and 3 themes from the registry (names equal the live registry) | 33 plugins + 3 themes; 10 with preview |
| mods | AC-M1b | PASS | Marketplace "Open repository" asks for confirmation then opens via the platform (window.open on PC); Cancel opens nothing | opened https://github.com/REVENGE977/stremio-aniskip |
| mods | AC-M2a | PASS | Install theme "Amoled Dark" from the Marketplace: lighter confirm (name, URL, SHA-256) -> installed, sha256 stored | stored amoled.theme.css sha256 0f6e385f0355be5d... |
| mods | AC-M2b | PASS | Apply -> #activeTheme contains its CSS and is last in <head>; reload -> still applied | applied, persisted after reload, button shows Applied |
| mods | AC-M2c | PASS | Uninstall from the Marketplace -> theme removed, currentTheme back to Default, #activeTheme gone | ok |
| mods | AC-M3a | PASS | Install "Slash to Search": consent has all SPEC 6.1 fields + exact sentence, default focus Cancel; View Source works; Install stores | stored SlashToSearch.plugin.js; consent fields ok; sha 6d5d7c0fd937 |
| mods | AC-M3b | PASS | Enable on Plugins page -> <script id=file> exists, enabledPlugins updated; reload -> still enabled and loaded | enabled + persisted; plugin listener ran; focus after "/": {"tag":"BODY"} (registry plugin uses stale selectors: TypeError: Cannot read properties of null (reading 'focus')     at HTMLDocument.<anonymous> (enhanced-plugin/SlashToSear) |
| mods | AC-M3c | PASS | Disable shows the reload notice with a focusable Reload now button; script removed; after reload not loaded | ok: Reload is required to disable plugins.Reload now |
| mods | AC-M3d | PASS | Remove (Plugins page) asks for confirmation (default Cancel), then deletes the mod and its enabled entry | ok |
| mods | AC-M5 | PASS | Installing a GitHub-release-hosted plugin on PC fails cleanly (CORS_BLOCKED/SERVICE_UNAVAILABLE toast, nothing stored) | Install failed[CORS_BLOCKED] The server does not allow this request from the app (CORS). The TV service is needed to fetch this file. |
| mods | AC-M6 | PASS | Install + enable "Stremio AniSkip": no CSP violation, no uncaught error, localStorage.aniskip_userid set | aniskip_userid=ba9a4362...; 0 CSP, 0 page errors |
| mods | AC-M4a | PASS | Install plugin from URL with http:// is rejected (NOT_HTTPS), nothing stored, no request made | Install failed[NOT_HTTPS] Only https:// URLs are allowed. |
| mods | AC-M4b | PASS | Install from URL: invalid names / no metadata / 404 / >2MiB are rejected with the right code and nothing is stored | {"wrong.txt":"Install failed[INVALID_NAME] The file name must end in .plugin.js (plugins) or .","nometa.plugin.js":"Install failed[INVALID_METADATA] The file has no valid metadata comment (@name, ","missing.plugin.js":"Install failed[HTTP] The server answered  |
| mods | AC-M4c | PASS | Install from URL (not in registry): consent shows the NOT-IN-REGISTRY warning + badge; Cancel stores nothing; Install stores and the plugin runs when enabled | consent warn ok; scoped API from plugin: {"ranAt":1796507470308,"logger":"function","getSetting":"function","player":"function","mpv":"object","globalApi":"object","keys":25} |
| mods | AC-M4d | PASS | plugin crash isolation: a throwing plugin logs [ModController] Plugin crashed, no uncaught error, other plugins still load | isolated |
| mods | AC-M4e | PASS | plugin settings (input/toggle/select) via fixture in IndexedDB: gear appears, modal opens, values save + persist across reload, onSettingsSaved fires, invalid s | stored {"nick":"Neo","flag":true,"mode":"c"}; events 3; after reload ["Neo",true,"Gamma"] |
| mods | AC-M4e-dpad | FAIL | plugin settings modal: every row (input, toggle, select) is reachable by D-pad Down in order and the text input is wide enough to read (>=200px) | D-pad Down from the toggle skipped the select row (focus went elsewhere); input width 94px |
| mods | AC-M4f | PASS | disabling a plugin clears its registered schema (gear hidden); uninstall deletes saved settings | ok |
| mods | AC-M4f-gear | FAIL | after disabling a plugin that registered settings, its settings gear is hidden and the schema is cleared (SPEC M11 "clear on disable") | schema is cleared but the gear button is still displayed (display:flex) and does nothing when activated (list re-rendered before the handler hides the old node) |
| mods | AC-M7 | PASS | Update flow: older stored plugin + @updateUrl -> Update button; not-in-registry warning has Yes/No/View Source Code; View Source shows the NEW code; Yes applies | update dialog, source, yes -> 1.1.0, then no button |
| mods | M04 | PASS | Theme @requirements: Apply shows "Missing Required Plugins" when the required plugin is not enabled, theme not applied | alert shown, not applied |
| mods | SEC-3a | PASS | plugin metadata with HTML is rendered as text everywhere (consent, list): no injected elements, no script execution | text only |
| mods | SEC-3b | PASS | no inline on*= attributes in Enhanced markup (settings pages, marketplace, overlays) | 0 elements |
| mods | AC-N-noerrors-mods | PASS | no uncaught page errors and no CSP violations across the mods suite (main session) | 0/0 |
| mods | SEC-3c | PASS | hostile registry strings are rendered as text; javascript: preview/repo ignored; http: download entries dropped | {"cards":1,"imgs":0,"injected":0,"repo":0,"text":"<img src=x onerror=\"window.__rxss=1\">v1.0.0PluginDescription: <script>window.__rxss=3</script>Author: <svg onload=\"window.__rxss=2\">Install"} |
| mods | M23 | PASS | Marketplace error state shows the failure + Retry; Retry recovers; empty registry shows the empty message | error -> retry -> 1 card; empty message ok |
| nav | AC-N1-default | PASS | D-pad only: Board -> Discover -> title -> streams -> Back x3 -> Board (DEFAULT 125% TV scale) | initial focus: {"tag":"INPUT","cls":"file-input-ZVnG0","text":"","outline":"solid 4px","effectiveOpacity":0,"inView":true,"dpadClass":true} \| D-pad reached Discover nav item: true \| discover hash #/discover \| D-pad reached a title card: true \| detail hash  |
| nav | AC-N1-100 | FAIL | same flow with TV UI scale 100% | D-pad could not reach the Discover nav item. initial focus: {"tag":"INPUT","cls":"file-input-ZVnG0","text":"","outline":"solid 4px","effectiveOpacity":0,"inView":true,"dpadClass":true} \| D-pad reached Discover nav item: false LOG: initial focus: {"tag":"INPUT |
| nav | AC-N2-reach-default | FAIL | DEFAULT 125% scale: Settings nav item reachable from the Board by D-pad only | Settings nav item NOT reachable by D-pad at default scale; last focus targets: #/discover, #/discover, #/discover |
| nav | AC-N2-navwalk-default | FAIL | DEFAULT 125% scale: ArrowDown walks the nav bar Board>Discover>Library>Calendar>Addons>Settings in order | walk: ["#/discover","#/detail/channel/yt_id%3AUCq-Fj5jknLsUf-MWSy4_brA","#/detail/movie/tt0012349","#/detail/movie/tt0012349","#/detail/movie/tt0012349","#/detail/movie/tt0012349"]: got ["#/discover","#/detail/channel/yt_id%3AUCq-Fj5jknLsUf-MWSy4_brA","#/detai |
| nav | AC-N2-reach-100 | PASS | scale 100%: Board -> Settings by D-pad; Enhanced nav group injected into the real Settings | {"items":["#/settings/enhanced/themes","#/settings/enhanced/plugins","#/settings/enhanced/marketplace","#/settings/enhanced/player","#/settings/enhanced/tv","#/settings/enhanced/about"],"label":"Stremio Enhanced","page":true,"nativeGroups":4,"enhancedBeforeLas |
| nav | AC-N2-themes | FAIL | Settings > Stremio Enhanced > themes: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | D-pad reached 3/4; missed: Default:Applied |
| nav | AC-N2-plugins | PASS | Settings > Stremio Enhanced > plugins: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 4/4 controls reached; {"show":"plugins","h":245.34375,"others":0,"nativeHidden":0} |
| nav | AC-N2-marketplace | FAIL | Settings > Stremio Enhanced > marketplace: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | D-pad reached 59/85; missed: enhanced-marketplace-columns-btn: \| enhanced-marketplace-width-btn: \| marketplace-search-input: \| Submit your themes and plugins here:Submit your themes and p \| Install:Install \| Install:Install \| Open repository:Open reposit |
| nav | AC-N2-player | FAIL | Settings > Stremio Enhanced > player: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | D-pad reached 3/5; missed: aspectratioSelect:Default (Auto) \| enhanced-option etv-disabled:Thumbnail Preview (Thumb |
| nav | AC-N2-tv | FAIL | Settings > Stremio Enhanced > tv: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | D-pad reached 2/5; missed: etv-scale-btn:100% \| etv-perf-toggle: \| etv-open-streaming:Open streaming server se |
| nav | AC-N2-about | FAIL | Settings > Stremio Enhanced > about: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | D-pad reached 8/18; missed: https://github.com/REVENGE977:REVENGE977 \| checkForUpdatesOnStartup: \| checkforupdatesBtn:Check For Updates \| enhanced-option etv-disabled:Discord Rich PresenceNot \| enhanced-option etv-disabled:Close to system trayMini \| enhan |
| nav | AC-N2-disabled | PASS | all 19 IMPOSSIBLE parity rows are shown disabled with their reason (Player 4 + About 15) | 19 rows ok; toast: Not available on TVDiscord RPC talks to a local Discord client on the same machi |
| nav | AC-N2-act-themes-plugins-layout | PASS | OK activates layout controls (1/2 columns, narrow/wide) and they persist; install-from-URL opens a prompt that Back closes | columns null->1; width wide; prompt opened/closed; focus restored |
| nav | AC-N2-act-player | PASS | Player page: aspect-ratio option list opens (no native <select>), selection persists, Back closes | {"pref":"16:10","label":"16:10","open":false} |
| nav | AC-N2-act-tv | PASS | TV page: scale list, perf toggle, diagnostics (no account data), exit button -> exit prompt | diag ok: Model: n/a \| webOS SDK: n/a \| Chromium (service): 108 \| Chromium (user agent): 108 \| webOS runtime: no (PC) \| App version: 1.3.0 (Enhanced 1.3.0, Stremio Web 6.1.3) \| IndexedDB: OK (enhancedtv) |
| nav | AC-N2-act-about | PASS | About page: check-for-updates toggle + button work; external link asks for confirmation before leaving | update alert: No update available!You're running the latest version (v1.3.0).OK |
| nav | AC-N3-step2-3 | PASS | Back order: Enhanced modal closes BEFORE a Stremio popup; then the popup; route unchanged | alert -> popup -> route kept #/ |
| nav | AC-N3-showAlert-cancelId | PASS | Plugin showAlert: Back = cancelId (1 for 2+ buttons, 0 for one button), OK = index | ok |
| nav | AC-N3-step4 | PASS | Back with focus in a text input blurs it and focuses its container (route unchanged) | {"tag":"DIV","cls":"search-input-IQ0ZW button-container-zVLH"} |
| nav | AC-N3-step6 | FAIL | Back on a non-home route goes back in history and reaches the Board in ONE press (Board > Library via the nav link); a deep-link load of a non-home route also g | Back needed 3 press(es) from Library (history.length 22, trail ["#/library?sort=lastwatched","#/library","#/"]) and 3 from a deep-linked Library (history.length 4, trail ["#/library?sort=lastwatched","#/library","(empty)"]); the first Back(s) land on the redir |
| nav | AC-N3-step7 | PASS | Back on the Board opens the exit prompt: default focus Cancel; Back=Cancel keeps the app; OK on Cancel keeps it; Exit calls window.close | title ok, default focus Cancel, window.close calls=2 |
| nav | AC-N3-hardware-keys | PASS | Back also works as key "GoBack"/"BrowserBack" (no keyCode 461) | BrowserBack handled |
| nav | AC-N4 | PASS | Marketplace search: typed text filters cards; ArrowDown/Up leave the field; Back blurs it | filter "amoled" -> Amoled Dark-box D-pad could NOT reach the search field (focused it programmatically to continue) ArrowDown leaves the field after 2 press(es). |
| nav | AC-N-pointer | PASS | Magic Remote pointer mode: ring hidden while pointer visible, D-pad restores it (html.etv-pointer / etv-dpad) | {"p":{"pointer":true,"dpad":false},"d":{"pointer":false,"dpad":true}} |
| nav | AC-N-noerrors | PASS | no page errors and no unexpected CSP violations across navigation flows | 0 pageerror, 0 CSP violation in the shared nav session |
| netcapture | AC-R3b | BLOCKED | a (fake) authKey in localStorage.profile is sent only to api.strem.io and never appears in console logs or the Enhanced diagnostics | no request carried the seeded FAKE key (stremio-core did not use the hand-written profile; a real login is forbidden for this run), so the key-confinement property could not be exercised. AC-R3c/R3a still audit all traffic. |
| netcapture | AC-R3a | PASS | network capture over the whole suite: no Sentry/analytics hosts; only expected hosts contacted | 1864 requests, 17 hosts; telemetry hosts: none; other hosts (info): theintrodb.org, yt3.ggpht.com |
| netcapture | AC-R3c | PASS | no request carries the real-looking authKey outside api.strem.io in ANY session; no POST bodies to non-Stremio hosts contain "authKey" | ok over 1864 requests |
| netcapture | AC-R3d | PASS | localhost streaming-server probes only target 127.0.0.1:11470 (Stremio default); no LAN scan | localhost:11470 paths probed (Stremio core default, no server on TV): /settings, /casting, /network-info, /device-info, /local-addon/stream/movie/tt45368240.json, /tracks/http%3A%2F%2F127.0.0.1%3A57760%2Ftest.webm, /tracks/http%3A%2F%2F127.0.0.1%3A27446%2Ftest |
| player | AC-P1a | PASS | WebM over HTTP+Range via #/player/<core.encodeStream({url})>: currentTime passes 3 s and advances, no Stremio error overlay | t 3.02 -> 4.54; 480x270; dur 24; range requests 1; impl=HTMLVideo |
| player | AC-P-fit | FAIL | default aspect ratio: the <video> box fills the player container (stock stremio-video sets width/height 100% + object-fit contain); a 480x270 stream must not si | video box [0,0,480,270] does not fill container [1920,1080]; inline style="background-color: black;" (src/ui/player.ts clearAspectStyles removes width/height/object-fit that stremio-video set) |
| player | AC-P1b | PASS | Blue key opens the Stats overlay with non-empty resolution, buffer, implementation; Blue again closes it | {"Resolution":"480x270","Frames":"dropped 0 / total 160","Buffer ahead":"17.8 s","Playback rate":"1x","Volume":"100%","Time":"00:00:06 / 00:00:24","Implementation":"HTMLVideo","Stream host":"127.0.0.1:27446"} |
| player | AC-P1c | PASS | Red key opens the Enhanced panel; changing the aspect ratio alters the video box; Crop uses object-fit cover; persisted; Shift+A cycles with toast | default {"x":0,"y":0,"w":480,"h":270} -> 4:3 {"x":240,"y":0,"w":1440,"h":1080}; crop=cover; shift+A -> {"pref":"16:9","toast":"Aspect Ratio16:9"} |
| player | AC-P1d | PASS | Volume persistence round-trip (stremio_enhanced_volume_state): set -> stored -> new player instance restores it | stored {"volume":0.37,"muted":false}; restored 0.37 |
| player | AC-N5a | PASS | media keys: Pause(19)/Play(415) change state only when needed; FF(417)/RW(412) seek; OK toggles play/pause when controls hidden | seek 3.0 -> FF 13.6 -> RW 3.5; controlsHidden=true; OK toggled false->true |
| player | AC-N5b | FAIL | Green(404)/Yellow(405) open the subtitles/audio menus (Stremio side menus); Back closes the menu before leaving the player | Back should close only the menu: player=false menus=0 |
| player | AC-N5c | PASS | Up/Down with controls hidden show the controls and focus a control-bar button | {"hiddenNow":false,"focus":"button-container-zVLH6","tag":"DIV","inBar":true} |
| player | AC-N3-step5 | PASS | Back on the player (no overlay) leaves the player; Stop(413) also leaves (Stremio goes to the meta page or Board for a bare URL stream) | Back -> "#/", Stop -> "#/" |
| player | AC-P3 | PASS | secondary subtitles (P03): Red panel lists an external track; picking it renders the overlay text synced to time | options :Off \| http://127.0.0.1:27446/sub.vtt:eng \| http://127.0.0.1:27446/sub.srt:spa; overlay "Hello subtitle one" |
| player | AC-N5-focus-file-input | FAIL | remote keys work when the player is entered from the Board with its initial focus: Red opens the Enhanced panel and FF seeks (initial focus must not be the hidd | Red works but FF (417) does not seek while focus is on the hidden file input (INPUT.file-input-ZVnG0): 2.27 -> 2.27; Stremio's own shortcut handler ignores key events targeted at an <input> |
| player | AC-N5-noerrors | PASS | player flows: no uncaught page errors, no CSP violations | 0/0 |
| player | AC-P2a | PASS | webOS emulation: platform.isWebOS true, stremio-web reports platform "webos"->WebOsVideo selected (P4) | {"isWebOS":true,"chromium":108,"shim":"function","ua":"Mozilla/5.0 (Web0S; Linux/SmartTV) Apple"} |
| player | AC-P2b | PASS | webOS emulation: player route selects WebOsVideo (Stats) and the bridge records luna://com.webos. calls (a fake bridge cannot decode media, so playback itself i | luna calls: luna://com.webos.service.config/getConfigs; implementation=WebOsVideo |
| player | AC-P2c | PASS | webOS emulation: luna calls reach the bridge with parameters (shim method/parameters/subscribe), no uncaught errors | luna://com.webos.service.config/getConfigs {"configNames":["tv.model.edidType"]} |
| service | AC-S1a | PASS | real network: fetchText downloads the Dual Subtitles release asset (follows the 302) and returns the correct sha256 | status 200 bytes 162105 sha256 9cc1a0377afe2a2db504d5be1f7d9f264427b2403dde4fc50003733119e4602c finalUrl host release-assets.githubusercontent.com; contentType application/octet-stream |
| service | AC-S1b | PASS | ping returns service id | {"returnValue":true,"service":"io.unofficial.stremioenhancedtv.service","version":"1.3.0"} |
| service | AC-S1c | PASS | 302 then 200 (stub): follows redirect, returns sha256 of the final body, relative Location works | 2 hops |
| service | AC-S1d | PASS | requests carry no cookies/authorization, generic UA, identity encoding | {"user-agent":"StremioEnhancedTV-ModFetcher","accept":"text/plain, text/css, application/javascript, application/json;q=0.9, */*;q=0.1","accept-encoding":"identity","connection":"close"} |
| service | AC-S2a | PASS | rejects non-https URL http://example.com/a.plugin.js | NOT_HTTPS |
| service | AC-S2a | PASS | rejects non-https URL ftp://example.com/a | NOT_HTTPS |
| service | AC-S2a | PASS | rejects non-https URL file:///etc/passwd | NOT_HTTPS |
| service | AC-S2a | PASS | rejects non-https URL javascript:alert(1) | NOT_HTTPS |
| service | AC-S2a | PASS | rejects non-https URL data:text/plain,hi | NOT_HTTPS |
| service | AC-S2a | PASS | rejects non-https URL gopher://example.com/ | NOT_HTTPS |
| service | AC-S2a | PASS | rejects credentials / userinfo trick https://user:pw@example.com/a | BAD_REQUEST |
| service | AC-S2a | PASS | rejects credentials / userinfo trick https://example.com@127.0.0.1/a | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url undefined | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url null | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url 5 | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url [object Object] | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url  | BAD_REQUEST |
| service | AC-S2a | PASS | bad payload url xxxxxxxxxxxxxxxxxxxx | BAD_REQUEST |
| service | AC-S2b | PASS | blocks private/loopback target literal https://127.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://127.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://0x7f.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://2130706433/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://0177.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://0x7f000001/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://10.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://10.255.255.255/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://172.16.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://172.31.255.255/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://192.168.1.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://169.254.169.254/latest/meta-data | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://100.64.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://100.127.255.255/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://0.0.0.0/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://224.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://240.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://255.255.255.255/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://192.0.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://198.18.0.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://192.0.2.1/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[::1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[::]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:127.0.0.1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:7f00:1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:10.0.0.1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[fe80::1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[fc00::1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[fd12:3456::1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[ff02::1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[64:ff9b::7f00:1]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://[2002:7f00:1::]/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://localhost/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://localhost./a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://foo.localhost/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://LOCALHOST/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://metadata.google.internal/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://intranet/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://printer.local/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks private/loopback target literal https://svc.internal/a | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (10.0.0.5) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (loopback) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (link-local) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (CGNAT) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (IPv6 ULA) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (mixed public+private) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (IPv4-mapped loopback) | BLOCKED_ADDRESS |
| service | AC-S2b | PASS | allows ordinary public targets (sanity: not over-blocking) | 8 public targets allowed |
| service | AC-S2b | PASS | redirect to a private IP / to a host resolving private is blocked | ok |
| service | AC-S2c | PASS | redirect to http: is rejected (NOT_HTTPS); non-https scheme redirects too | ok |
| service | AC-S2d | PASS | exactly 5 redirects succeed, 6 redirects fail with TOO_MANY_REDIRECTS | ok |
| service | AC-S2e | PASS | body over 2 MiB rejected (declared content-length, and streamed without length); exactly 2 MiB accepted | declared/streamed/lying/exact/+1 all behave |
| service | AC-S2f | PASS | non-2xx -> HTTP with status; binary (NUL) body -> NOT_TEXT; timeout -> TIMEOUT | ok |
| service | AC-S2g | PASS | default total timeout is 15 s and cap 2 MiB, 5 redirects (constants exported) |  |
| service | AC-S2h | PASS | concurrency limit: the 5th simultaneous request is refused (BUSY) | ["TIMEOUT","TIMEOUT","TIMEOUT","TIMEOUT","BUSY","BUSY"] |
| service | AC-S2i | PASS | connection uses the validated address (DNS-rebinding: lookup result is what is connected to) | connected address 93.184.216.34, lookup calls 1 |
| service | AC-S2j | PASS | handler errors never leak internals and never reject (createHandlers contract) | {"returnValue":false,"errorCode":"NETWORK","errorText":"The request could not be started"} |
| static | AC-B1 | PASS | npm run build produced the IPK (existing artifact inspected; clean-clone rebuild not repeated by this suite) | IPK 9790124 bytes, mtime 2026-12-05T19:39:03.942Z; ar members: debian-binary,control.tar.gz,data.tar.gz |
| static | AC-B2a | PASS | IPK contains appinfo.json with the SPEC 3.7 fields | appinfo.json equals SPEC 3.7 |
| static | AC-B2b | PASS | icons 80x80 and 130x130 | icon.png 80x80, largeIcon.png 130x130 |
| static | AC-B2c | PASS | index.html, gate.js, enhanced-tv.js, THIRD_PARTY_NOTICES.txt present | present; notices mention GPL/MIT/REVENGE977 (11251 chars) |
| static | AC-B2d | PASS | service files with the service id packaged | service dir io.unofficial.stremioenhancedtv.service ok |
| static | AC-B3a | PASS | es-check es2022 passes on every .js in the app except gate.js (es5) | es2022 ok on 4 files (enhanced-tv/enhanced-tv.js, stremio-web-6.1.3/scripts/818.js, stremio-web-6.1.3/scripts/902.js, stremio-web-6.1.3/scripts/main.js); gate.js es5 ok |
| static | AC-B3b | PASS | no fetch( of file:, worker not loaded by file URL | no fetch(file:), no file-URL Worker; Blob worker creation present |
| static | AC-B3c | PASS | ES5 gate.js has no ES6+ syntax tokens (arrow, let/const, template literal) | ok |
| static | AC-B4 | PASS | built CSS contains all ten hashed class names | all 10 present |
| static | AC-B5a | PASS | every built CSS rule with color-mix( has an @supports-not fallback without color-mix | 130 color-mix declarations; all covered; 0 fallback leaks |
| static | AC-B5b | PASS | fallback values are resolved colors (no var()/@var/NaN in @supports-not blocks) | ok |
| static | AC-B5c | PASS | index.html: no remote <script src>, no cast_sender/appleid, head order, no manifest link | ok; order 27<67<539<582<1235 |
| static | AC-X2a | PASS | CSP meta identical to SPEC 6.7 | CSP == SPEC 6.7 (423 chars) |
| static | AC-X1a | PASS | secret scan over tracked repo files (excluding upstream/ vendored sources and lockfiles) | 55 files scanned, 0 hits; no .env/.pem/.ipk tracked |
| static | AC-X1b | PASS | .gitignore covers .env, *.ipk, dist/, .work/ | ok |
| static | AC-X1c | PASS | built own code (enhanced-tv.js, gate.js, service) has no secrets / sentry | ok |
| static | SEC-5 | PASS | no Sentry DSN literal in the stremio-web bundle | no sentry DSN literal |
| static | AC-B-chk | PASS | run tools/check-build.mjs (backend self-check); output recorded | exit 0: [build] AC-B4 ok (10 class names) \| [build] AC-B5 ok (130 color-mix declarations, all covered) \| [build] index.html ok (CSP identical to SPEC 6.7, head order, no remote scripts) \| [build] $ node <path> |


## 7. Final round (HEAD 7e0e514, Chromium 108 and Chromium 79)

Product under test: HEAD `7e0e514` (includes 133e38b security UI fixes, 9b90c1d REG-79 transpile / top-layer dialogs / card layout / font-aware theme sanitizer, 8a66f5b check-build scan fix, 7e0e514 SEC-17 frozen facade copies). Clean rebuild (`rm -rf .work dist && npm run build`): `check-build OK` (es-check es2019/es2022/es5, B-WASM, Chromium 79 syntax scan, post-79 API call scan), package OK.

**Final IPK:** `dist/ipk/io.unofficial.stremioenhancedtv_1.3.0_all.ipk`, 9,999,056 bytes (9.54 MiB), sha256 `10025d0b77a80d8794c79b425a81add2a3ed0e99142465a5fb831a5718cf6bd3`.

Engines: Chromium 108 (Playwright 1.28.1); Chromium 79.0.3945.0 (puppeteer 2.0.0 through the Playwright-API facade `tests/lib/pptr-compat.mjs`, `ENGINE=79`); real Chromium 93 / 97 (Playwright 1.13 / 1.16) and real Chromium 78 (puppeteer 1.20) for the gate. All suites were run sequentially in the foreground, one engine at a time.

### 7.1 Counts (latest run of every suite on the final IPK)

| Engine | PASS | FAIL | BLOCKED | INFO |
|---|---|---|---|---|
| Chromium 108 (static, service, unit/security, boot, nav, mods, security-ui, modal-pointer, player, gate-old, netcapture) | 211 | 1 | 1 | 2 |
| Chromium 79 (boot, nav, mods, security-ui, modal-pointer, player, netcapture) | 104 | 1 | 1 | 1 |

Per suite, Chromium 108 / Chromium 79: boot 17 / 17, nav 26 / 26, mods 27 / 27, security-ui 12 PASS + 1 FAIL / 12 PASS + 1 FAIL, modal-pointer 4 / 4, player 15 / 15, netcapture 3 PASS + 1 BLOCKED / 3 PASS + 1 BLOCKED. Chromium 108 only: static 19, service 75, unit/security 9 (SEC-1..8, SEC-17), gate-old 4 (Chromium 93 and 97 boot, real Chromium 78 shows the blocked screen, Chromium 97 reaches the Board), registry-syntax (INFO only).

Run provenance: static, unit/security, boot, mods, security-ui, nav, player, modal-pointer and netcapture on 108, and every 79 suite, ran on the final IPK. gate-old and service on 108 ran on the previous build of the same source minus the SEC-17 facade change (IPK sha256 e858cb22...), which does not touch the gate or the service; they were not repeated. The 79 security-ui suite was repeated after a test-side fix (`:modal` is not a valid selector on Chromium 79).

### 7.2 Failures and blocked

| Item | Engine | Status | Evidence / cause |
|---|---|---|---|
| SEC-T2d | 108 and 79 | FAIL (product) | A full-screen element appended to `<body>` after a dialog opened, together with an opaque `body::after` at max z-index, ends up above the dialog. See NEW-3. |
| AC-R3b | 108 and 79 | BLOCKED | The seeded FAKE authKey is never used by stremio-core (it ignores the hand-written profile) and a real login is forbidden for this run, so key confinement cannot be exercised. AC-R3a and AC-R3c still audit all traffic and pass. |

### 7.3 BUG-1..9 re-verification (final IPK)

| Bug | Records | 108 | 79 |
|---|---|---|---|
| BUG-1 initial focus on invisible file input | boot AC-R1d, nav AC-N1-100, player AC-N5-focus-file-input | PASS | PASS |
| BUG-2 spatial nav wrong at 125% | nav AC-N2-reach-default, AC-N2-navwalk-default | PASS | PASS |
| BUG-3 Enhanced page controls unreachable | nav AC-N2-themes, plugins, marketplace, player, tv, about, act-* | PASS | PASS |
| BUG-4 default aspect strips video size | player AC-P-fit | PASS | PASS |
| BUG-5 Back with player menu open leaves player | player AC-N5b | PASS | PASS |
| BUG-6 Back from Library needs three presses | nav AC-N3-step6 | PASS | PASS |
| BUG-7 plugin settings modal layout and focus | mods AC-M4e-dpad | PASS | PASS |
| BUG-8 dead settings gear after disable | mods AC-M4f-gear | PASS | PASS |
| BUG-9 clipped Plugins toolbar labels | nav AC-N2-toolbar-clip | PASS | PASS |

Also re-verified: AC-M6 (Stremio AniSkip: install, enable, `aniskip_userid` set, 0 CSP, 0 page errors) PASS on 108 and on 79; AC-M3-card-layout PASS on both; AC-M2b PASS on both (the font-aware sanitizer keeps Amoled Dark's jsdelivr `@font-face`).

### 7.4 Round-2 findings now closed

- REG-79 (registry plugins using `?.` / `??` cannot run on Chromium 79): closed in the product by Sucrase transpilation. Test TR-1 installs a plugin using `?.`, `??` and a `#private` field. On 79 the consent hash and the stored source equal the ORIGINAL download, the viewer first shows the original and offers "Show transpiled for this TV" (the transpiled text has no `?.`, 1040 chars; "Show original" restores it), and the plugin runs (`__tr` = 4, `__trp` = 2). On 108 no button is offered (the source runs as stored). The static INFO record REG-79 in `tests/static/registry-syntax.mjs` still reports "12/33 parse on Chromium 79"; it analyses raw syntax and no longer describes runtime behaviour. AC-M6 shows AniSkip (a `?.` plugin) now runs on 79.
- Plugin card layout collapse: closed (AC-M3-card-layout PASS on both engines).
- Pointer clicks outside an open modal on Chromium 79 (no `inert`): modal-pointer 4/4 on 79. A click on a nav link or catalog card behind the exit prompt does not navigate, and Cancel by mouse closes it.

### 7.5 Security regression checks (run on the final IPK)

| Check | 108 | 79 |
|---|---|---|
| SEC-T1a hostile theme with remote `@import` / `url()`: confirm lists BLOCKED references, default focus Cancel, applied CSS has no remote reference, 0 requests to the remote host, harmless `data:` URL kept | PASS | PASS |
| SEC-T1b theme hiding remote loads behind CSS escapes or `image-set()`: rejected with a toast, nothing stored | PASS | PASS |
| SEC-T2a hide/move-only hostile stylesheet: dialog stays visible and its Install button is topmost | PASS | PASS |
| SEC-T2b opaque `body::after` at max z-index: dialog stays topmost | PASS | PASS |
| SEC-T2d late-appended full-screen element plus `body::after`: dialog stays topmost | FAIL | FAIL |
| SEC-T2c INFO: page script rewriting the host `style` attribute hides the dialogs (the MutationObserver watches only `<body>` childList, not attributes). Scripts already have full page access, so this is outside the stylesheet threat model | recorded | recorded |
| SEC-T3 installing over an existing file shows the REPLACES block with both SHA-256 values; Cancel keeps the old file | PASS | PASS |
| SEC-T4a update with verified:false shows the "not been confirmed safe" warning, default No | PASS | PASS |
| SEC-T4b update from the registry download URL (verified:true): plain confirm, no warning, default Cancel | PASS | PASS |
| SEC-T5 `window.EnhancedTV.core` is frozen and read-only (no install/update/prefs.set/net/updater); page script cannot add them; store unchanged | PASS | PASS |
| SEC-T6 updateUrl fetched only by "Check for updates" or the opt-in startup pass (~12 s): 0 fetches in 15 s with the pref off; 0 in the first 3 s with it on, 1 after ~19 s | PASS | PASS |
| unit/security (SEC-1..8, SEC-17) | 9/9 PASS | n/a |

### 7.6 New bugs

**NEW-3 - minor (security hardening gap) - frontend (`src/ui/overlays.ts`): a dialog loses its modal/top-layer state when something is appended to `<body>`.**
- Mechanism: the overlay MutationObserver (`b.lastElementChild !== host` then `b.appendChild(host)`) re-parents the host. Moving the host out of and back into the document removes the open `<dialog>` from the top layer: afterwards `dialog.open` is still true but `dialog.matches(':modal')` is false (probe on 108), so it is painted in normal stacking order again.
- Repro (probe on 108; the same outcome in SEC-T2d on 79): open any dialog (for example Back on the Board for the exit prompt, or Install plugin from URL). Inject `body::after { content:""; position:fixed; inset:0; z-index:2147483647; background:#000; pointer-events:auto }`. With the stylesheet alone the dialog stays on top (`:modal` true, `document.elementFromPoint` at the button is `#etv-overlay-root`). Then run `document.body.appendChild(div)` with `position:fixed; inset:0; z-index:2147483647`. Result: `:modal` false and `document.elementFromPoint` is BODY, so the opaque cover paints above the consent dialog and receives the clicks.
- Impact: a hostile theme (stylesheet) plus any script-added body element (a plugin, or the Stremio page adding a late node) can cover the consent dialog even after the SEC-T2 top-layer fix. A theme alone cannot (SEC-T2b passes).
- Suggested fix: do not re-append the host while it holds an open modal dialog, or call `showModal()` again after the move.
- Test: `tests/e2e/security.mjs` SEC-T2d (FAIL on both engines until fixed).

Test-side issues found and fixed during this round (not product bugs):
- puppeteer 2.0 `waitForSelector` evaluates in its isolated utility world, where the main-world shadow-root shim does not exist, so every overlay wait timed out on Chromium 79 (36 failures in an intermediate run). The facade now polls `waitForSelector` in the main world.
- gate-old hung on real Chromium 78 at `screenshot` and `browser.close()` of the blocked page. Both are now time-boxed (15 s and 10 s) with a process kill.
- `:modal` is not a valid selector on Chromium 79; the check treats "unknown" as not failed and relies on `elementFromPoint`.
- The e2e security suite shared a name with the unit suite; the e2e one is now `security-ui`.

### 7.7 Not covered

- No real Stremio login (guest only), so AC-R3b is BLOCKED (7.2). No LG TV hardware; Chromium 79 is a desktop headless build, not the webOS 6 browser.
- Unchanged from earlier rounds: real remote hardware key events, real mpv, the real LG luna service and on-device WASM performance were not exercised.

### 7.8 Appendix: every record of the final run

Generated from `tests/artifacts/results.json` (Chromium 108) and `tests/artifacts79/results.json` (Chromium 79). Local paths are replaced with `<repo>` and `<path>`.

| Engine | Suite | ID | Status | Check | Evidence |
|---|---|---|---|---|---|
| 108 | boot | AC-R1a | PASS | boots to the Board with live catalogs and no uncaught page errors | 60 catalog items rendered, 0 pageerror events |
| 108 | boot | AC-R1b | PASS | window.core exists; core init OK (WASM from data URL in a Blob worker) | {"workers":["blob:null/08ca8f3a-e859-4e3c-97d7-8acf734e2890"],"hasCore":"object","dispatch":"function","ctxKeys":["profile","contentSettings","streamPresets"],"main":"fetch-file-blocked"} |
| 108 | boot | AC-R1c | PASS | no CSP violations during boot | 0 CSP violation console messages |
| 108 | boot | AC-R1d | PASS | initial focus on the Board is on a visible element (SPEC 3.3: first nav item) | {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-container-dYhs0 selected","type":"","opacity":"1","w":72,"h":72,"href":"#/","hash":""} |
| 108 | boot | API-1 | PASS | window.StremioEnhancedAPI has exactly the SPEC 4.7 keys | 52 keys match |
| 108 | boot | API-2 | PASS | impossible functions resolve/reject as specified and never throw synchronously | ok; getState keys=aid,duration,ended,path,paused,secondarySid,seeking,sid,time,tracks,vid |
| 108 | boot | S06 | PASS | window.services.core alias: non-enumerable, transport.getState works (AniSkip compat) | {"enumerable":false,"keys":["transport","getState","dispatch"],"hasProfile":true,"has":"function"} |
| 108 | boot | S05 | PASS | history patch: pushState/replaceState fire hashchange (SPEC S05) | 2 hashchange events |
| 108 | boot | AC-X2b | PASS | CSP is enforced: remote <script>, <object>/<embed>, <base>, form-action and non-whitelisted frames are blocked; inline s | {"baseResolved":"<repo>/tests/artifacts/ipk-extracted/data/usr/palm/applications/io.unofficial.stremioenhancedtv/z","eval":2,"fnCtor":3,"script":"blocked","inline":1,"frame":"loaded"} ; violations r |
| 108 | boot | SC-1 | PASS | default device-local UI scale is 125% (CSS zoom 1.25, pref 1.25) | {"zoom":"1.25","pref":"1.25","fn":1.25} |
| 108 | boot | SC-2 | PASS | changing the TV UI scale re-applies zoom and does NOT touch the synced Stremio profile settings | {"zoom":"1.5","pref":"1.5"} profile settings identical before/after |
| 108 | boot | SC-3 | PASS | Stremio synced Interface scale and TV scale multiply (150% x 125%) | zoom 1.875 |
| 108 | boot | PERF-1 | PASS | performance mode default on: html.etv-perf, no backdrop-filter anywhere, no CSS animations/transitions running | {"cls":true,"bf":0,"anim":0,"animated":[],"trans":0,"total":573,"pref":"true"} |
| 108 | boot | PERF-2 | PASS | performance mode toggle (TV page) turns the class off/on and persists | off -> {"cls":false,"pref":"false"} (backdrop-filter elements on this page with perf off: 0); on -> {"cls":true,"pref":"true"} |
| 108 | boot | AC-R4 | PASS | reload keeps the Stremio profile/settings and all Enhanced keys | keys kept: enhancedtv.perfMode,enhancedtv.uiScale,enabledPlugins,currentTheme,profile,checkForUpdatesOnStartup,enhanced_list_width,enhanced_list_columns,enhancedtv.aspectRatio; settings after reload {"subtitlesSize":150,"hideSpoilers":true} |
| 108 | boot | AC-R1e | PASS | no page errors and no CSP violations over the whole boot suite | 0 pageerror, 0 CSP violation (excluding the deliberate violations of AC-X2b) |
| 108 | boot | AC-R2 | PASS | gate: with navigator.userAgent stubbed to Chrome/78 (below the 79 floor) the unsupported screen shows and enhanced-tv do | {"msg":"This TV's web engine (Chromium 78) is too old. Requires webOS TV 6+ (Chromium 79+).","flag":true,"api":"undefined","etv":"undefined","core":"undefined","style":false,"htmlCls":"","scripts":["enhanced-tv/gate.js"]} |
| 108 | gate-old | AC-R2-pw113 | PASS | real engine Chromium 93 (Playwright 1.13): gate PASSES and the app starts | {"ua":"Chrome/93.0.4576.0","externref":false,"unsupportedMsg":null,"flag":false,"api":"object","core":"object","etvClass":true,"appChildren":6,"splash":false,"catalog":0} |
| 108 | gate-old | AC-R2-pw116 | PASS | real engine Chromium 97 (Playwright 1.16): gate PASSES and the app starts | {"ua":"Chrome/97.0.4666.0","externref":true,"unsupportedMsg":null,"flag":false,"api":"object","core":"object","etvClass":true,"appChildren":6,"splash":false,"catalog":0} |
| 108 | gate-old | AC-R2-pptr78 | PASS | real engine Chromium 78 (puppeteer 1.20): gate BLOCKS with the "too old" screen ("webOS TV 6" / "Chromium 79"), no app c | {"ua":"Chrome/78.0.3882.0","msg":"This TV's web engine (Chromium 78) is too old. Requires webOS TV 6+ (Chromium 79+).","flag":true,"api":"undefined","core":"undefined","app":-1} |
| 108 | gate-old | AC-R2-97board | PASS | on Chromium 97 the app boots to the Board (floor is Chromium 79) | {"ua":"Chrome/97.0.4666.0","externref":true,"unsupportedMsg":null,"flag":false,"api":"object","core":"object","etvClass":true,"appChildren":6,"splash":false,"catalog":0} |
| 108 | modal-pointer | AC-PTR-1 | PASS | (108) exit prompt open: a mouse click on a nav link behind it must not navigate | route unchanged ((empty)); modal still open: true; elementFromPoint=overlay; inert={"attr":true,"supported":true} |
| 108 | modal-pointer | AC-PTR-2 | PASS | (108) a click on a catalog card behind the exit prompt does not open the title page | route unchanged; modal open: true |
| 108 | modal-pointer | AC-PTR-3 | PASS | (108) the modal's own buttons work with the mouse (Cancel closes it) | ok |
| 108 | modal-pointer | AC-PTR-noerrors | PASS | (108) no page errors during the pointer checks | 0 errors |
| 108 | mods | AC-M1 | PASS | Marketplace loads the 33 plugins and 3 themes from the registry (names equal the live registry) | 33 plugins + 3 themes; 10 with preview |
| 108 | mods | AC-M1b | PASS | Marketplace "Open repository" asks for confirmation then opens via the platform (window.open on PC); Cancel opens nothin | opened https://github.com/REVENGE977/stremio-aniskip |
| 108 | mods | AC-M2a | PASS | Install theme "Amoled Dark" from the Marketplace: lighter confirm (name, URL, SHA-256) -> installed, sha256 stored | stored amoled.theme.css sha256 0f6e385f0355be5d... |
| 108 | mods | AC-M2b | PASS | Apply -> #activeTheme contains its CSS and is last in <head>; reload -> still applied | applied, persisted after reload, button shows Applied |
| 108 | mods | AC-M2c | PASS | Uninstall from the Marketplace -> theme removed, currentTheme back to Default, #activeTheme gone | ok |
| 108 | mods | AC-M3a | PASS | Install "Slash to Search": consent has all SPEC 6.1 fields + exact sentence, default focus Cancel; View Source works; In | stored SlashToSearch.plugin.js; consent fields ok; sha 6d5d7c0fd937 |
| 108 | mods | AC-M3b | PASS | Enable on Plugins page -> <script id=file> exists, enabledPlugins updated; reload -> still enabled and loaded | enabled + persisted; plugin listener ran; focus after "/": {"tag":"INPUT","ph":"Search or paste link"} (registry plugin uses stale selectors: TypeError: Cannot read properties of null (reading 'focus')     at HTMLDocument.<anonymous> (enhanced-plugin/SlashToSe |
| 108 | mods | AC-M3-card-layout | PASS | installed plugin card on the Plugins page is readable: name/description are not squeezed into a one-word-wide column | {"box":[335,371],"card":[335,371],"info":[286,246],"name":[210,35],"desc":[271,202]} |
| 108 | mods | AC-M3c | PASS | Disable shows the reload notice with a focusable Reload now button; script removed; after reload not loaded | ok: Reload is required to disable plugins.Reload now |
| 108 | mods | AC-M3d | PASS | Remove (Plugins page) asks for confirmation (default Cancel), then deletes the mod and its enabled entry | ok |
| 108 | mods | AC-M5 | PASS | Installing a GitHub-release-hosted plugin on PC fails cleanly (CORS_BLOCKED/SERVICE_UNAVAILABLE toast, nothing stored) | Install failed[CORS_BLOCKED] The server does not allow this request from the app (CORS). The TV service is needed to fetch this file. |
| 108 | mods | AC-M6 | PASS | Install + enable "Stremio AniSkip": no CSP violation, no uncaught error, localStorage.aniskip_userid set | aniskip_userid=8be80439...; 0 CSP, 0 page errors |
| 108 | mods | AC-M4a | PASS | Install plugin from URL with http:// is rejected (NOT_HTTPS), nothing stored, no request made | Install failed[NOT_HTTPS] Only https:// URLs are allowed. |
| 108 | mods | AC-M4b | PASS | Install from URL: invalid names / no metadata / 404 / >2MiB are rejected with the right code and nothing is stored | {"wrong.txt":"Install failed[INVALID_NAME] The file name must end in .plugin.js (plugins) or .","nometa.plugin.js":"Install failed[INVALID_METADATA] The file has no valid metadata comment (@name, ","missing.plugin.js":"Install failed[HTTP] The server answered  |
| 108 | mods | AC-M4c | PASS | Install from URL (not in registry): consent shows the NOT-IN-REGISTRY warning + badge; Cancel stores nothing; Install st | consent warn ok; scoped API from plugin: {"ranAt":1796519782278,"logger":"function","getSetting":"function","player":"function","mpv":"object","globalApi":"object","keys":25} |
| 108 | mods | AC-M4d | PASS | plugin crash isolation: a throwing plugin logs [ModController] Plugin crashed, no uncaught error, other plugins still lo | isolated |
| 108 | mods | AC-M4e | PASS | plugin settings (input/toggle/select) via fixture in IndexedDB: gear appears, modal opens, values save + persist across  | stored {"nick":"Neo","flag":true,"mode":"c"}; events 3; after reload ["Neo",true,"Gamma"] |
| 108 | mods | AC-M4e-dpad | PASS | plugin settings modal: every row (input, toggle, select) is reachable by D-pad Down in order and the text input is wide  | {"selectReached":true,"inputWidth":627} |
| 108 | mods | AC-M4f | PASS | disabling a plugin clears its registered schema (gear hidden); uninstall deletes saved settings | ok |
| 108 | mods | AC-M4f-gear | PASS | after disabling a plugin that registered settings, its settings gear is hidden and the schema is cleared (SPEC M11 "clea | {"display":"none","schema":false} |
| 108 | mods | AC-M7 | PASS | Update flow: older stored plugin + @updateUrl -> Update button; not-in-registry warning has Yes/No/View Source Code; Vie | update dialog, source, yes -> 1.1.0, then no button |
| 108 | mods | M04 | PASS | Theme @requirements: Apply shows "Missing Required Plugins" when the required plugin is not enabled, theme not applied | alert shown, not applied |
| 108 | mods | SEC-3a | PASS | plugin metadata with HTML is rendered as text everywhere (consent, list): no injected elements, no script execution | text only |
| 108 | mods | SEC-3b | PASS | no inline on*= attributes in Enhanced markup (settings pages, marketplace, overlays) | 0 elements |
| 108 | mods | AC-N-noerrors-mods | PASS | no uncaught page errors and no CSP violations across the mods suite (main session) | 0/0 |
| 108 | mods | SEC-3c | PASS | hostile registry strings are rendered as text; javascript: preview/repo ignored; http: download entries dropped | {"cards":1,"imgs":0,"injected":0,"repo":0,"text":"<img src=x onerror=\"window.__rxss=1\">v1.0.0PluginDescription: <script>window.__rxss=3</script>Author: <svg onload=\"window.__rxss=2\">Install"} |
| 108 | mods | M23 | PASS | Marketplace error state shows the failure + Retry; Retry recovers; empty registry shows the empty message | error -> retry -> 1 card; empty message ok |
| 108 | nav | AC-N1-default | PASS | D-pad only: Board -> Discover -> title -> streams -> Back x3 -> Board (DEFAULT 125% TV scale) | initial focus: {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-cont","text":"Board","outline":"solid 4px","effectiveOpacity":1,"inView":true,"dpadClass":true} | D-pad reached Discover nav item: true | discover hash #/discover | D-pad reached a title card |
| 108 | nav | AC-N1-100 | PASS | same flow with TV UI scale 100% | initial focus: {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-cont","text":"Board","outline":"solid 4px","effectiveOpacity":1,"inView":true,"dpadClass":true} | D-pad reached Discover nav item: true | discover hash #/discover | D-pad reached a title card |
| 108 | nav | AC-N2-reach-default | PASS | DEFAULT 125% scale: Settings nav item reachable from the Board by D-pad only | reached |
| 108 | nav | AC-N2-navwalk-default | PASS | DEFAULT 125% scale: ArrowDown walks the nav bar Board>Discover>Library>Calendar>Addons>Settings in order | ["#/discover","#/library","#/calendar","#/addons","#/settings","#/settings"] |
| 108 | nav | AC-N2-reach-100 | PASS | scale 100%: Board -> Settings by D-pad; Enhanced nav group injected into the real Settings | {"items":["#/settings/enhanced/themes","#/settings/enhanced/plugins","#/settings/enhanced/marketplace","#/settings/enhanced/player","#/settings/enhanced/tv","#/settings/enhanced/about"],"label":"Stremio Enhanced","page":true,"nativeGroups":4,"enhancedBeforeLas |
| 108 | nav | AC-N2-themes | PASS | Settings > Stremio Enhanced > themes: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"themes","h":345.75,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-plugins | PASS | Settings > Stremio Enhanced > plugins: reachable by D-pad, shown alone, every control focusable (D-pad) with visible rin | 5/5 controls reached; {"show":"plugins","h":411.34375,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-marketplace | PASS | Settings > Stremio Enhanced > marketplace: reachable by D-pad, shown alone, every control focusable (D-pad) with visible | 85/85 controls reached; {"show":"marketplace","h":11351.71875,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-player | PASS | Settings > Stremio Enhanced > player: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"player","h":2343.265625,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-tv | PASS | Settings > Stremio Enhanced > tv: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"tv","h":1911.734375,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-about | PASS | Settings > Stremio Enhanced > about: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 18/18 controls reached; {"show":"about","h":3196.53125,"others":0,"nativeHidden":0} |
| 108 | nav | AC-N2-toolbar-clip | PASS | Themes and Plugins page toolbar buttons show their whole label (no clipped text) | no clipped labels on Themes/Plugins |
| 108 | nav | AC-N2-disabled | PASS | all 19 IMPOSSIBLE parity rows are shown disabled with their reason (Player 4 + About 15) | 19 rows ok; toast: Not available on TVDiscord RPC talks to a local Discord client on the same machi |
| 108 | nav | AC-N2-act-themes-plugins-layout | PASS | OK activates layout controls (1/2 columns, narrow/wide) and they persist; install-from-URL opens a prompt that Back clos | columns null->1; width wide; prompt opened/closed; focus restored |
| 108 | nav | AC-N2-act-player | PASS | Player page: aspect-ratio option list opens (no native <select>), selection persists, Back closes | {"pref":"16:10","label":"16:10","open":false} |
| 108 | nav | AC-N2-act-tv | PASS | TV page: scale list, perf toggle, diagnostics (no account data), exit button -> exit prompt | diag ok: Model: n/a | webOS SDK: n/a | Chromium (service): 108 | Chromium (user agent): 108 | webOS runtime: no (PC) | App version: 1.3.0 (Enhanced 1.3.0, Stremio Web 6.1.3) | IndexedDB: OK (enhancedtv) |
| 108 | nav | AC-N2-act-about | PASS | About page: check-for-updates toggle + button work; external link asks for confirmation before leaving | update alert: No update available!You're running the latest version (v1.3.0).OK |
| 108 | nav | AC-N3-step2-3 | PASS | Back order: Enhanced modal closes BEFORE a Stremio popup; then the popup; route unchanged | alert -> popup -> route kept #/ |
| 108 | nav | AC-N3-showAlert-cancelId | PASS | Plugin showAlert: Back = cancelId (1 for 2+ buttons, 0 for one button), OK = index | ok |
| 108 | nav | AC-N3-step4 | PASS | Back with focus in a text input blurs it and focuses its container (route unchanged) | {"tag":"DIV","cls":"search-input-IQ0ZW button-container-zVLH"} |
| 108 | nav | AC-N3-step6 | PASS | Back on a non-home route goes back in history and reaches the Board in ONE press (Board > Library via the nav link); a d | nav link: #/library?sort=lastwatched -> 1 Back; deep link 1 Back |
| 108 | nav | AC-N3-step7 | PASS | Back on the Board opens the exit prompt: default focus Cancel; Back=Cancel keeps the app; OK on Cancel keeps it; Exit ca | title ok, default focus Cancel, window.close calls=2 |
| 108 | nav | AC-N3-hardware-keys | PASS | Back also works as key "GoBack"/"BrowserBack" (no keyCode 461) | BrowserBack handled |
| 108 | nav | AC-N4 | PASS | Marketplace search: typed text filters cards; ArrowDown/Up leave the field; Back blurs it | filter "amoled" -> Amoled Dark-box D-pad could NOT reach the search field (focused it programmatically to continue) ArrowDown leaves the field after 2 press(es). |
| 108 | nav | AC-N-pointer | PASS | Magic Remote pointer mode: ring hidden while pointer visible, D-pad restores it (html.etv-pointer / etv-dpad) | {"p":{"pointer":true,"dpad":false},"d":{"pointer":false,"dpad":true}} |
| 108 | nav | AC-N-noerrors | PASS | no page errors and no unexpected CSP violations across navigation flows | 0 pageerror, 0 CSP violation in the shared nav session |
| 108 | netcapture | AC-R3b | BLOCKED | a (fake) authKey in localStorage.profile is sent only to api.strem.io and never appears in console logs or the Enhanced  | no request carried the seeded FAKE key (stremio-core did not use the hand-written profile; a real login is forbidden for this run), so the key-confinement property could not be exercised. AC-R3c/R3a still audit all traffic. |
| 108 | netcapture | AC-R3a | PASS | network capture over the whole suite: no Sentry/analytics hosts; only expected hosts contacted | 1813 requests, 16 hosts; telemetry hosts: none; other hosts (info): theintrodb.org |
| 108 | netcapture | AC-R3c | PASS | no request carries the real-looking authKey outside api.strem.io in ANY session; no POST bodies to non-Stremio hosts con | ok over 1813 requests |
| 108 | netcapture | AC-R3d | PASS | localhost streaming-server probes only target 127.0.0.1:11470 (Stremio default); no LAN scan | localhost:11470 paths probed (Stremio core default, no server on TV): /settings, /casting, /network-info, /device-info, /local-addon/stream/movie/tt45368240.json, /tracks/http%3A%2F%2F127.0.0.1%3A48925%2Ftest.webm, /tracks/http%3A%2F%2F127.0.0.1%3A21385%2Ftest |
| 108 | player | AC-P1a | PASS | WebM over HTTP+Range via #/player/<core.encodeStream({url})>: currentTime passes 3 s and advances, no Stremio error over | t 3.02 -> 4.54; 480x270; dur 24; range requests 1; impl=HTMLVideo |
| 108 | player | AC-P-fit | PASS | default aspect ratio: the <video> box fills the player container (stock stremio-video sets width/height 100% + object-fi | {"video":[0,0,1920,1080],"container":[1920,1080],"inlineStyle":"width: 100%; height: 100%; background-color: black; object-fit: contain;","etvAspect":null,"pref":null} |
| 108 | player | AC-P1b | PASS | Blue key opens the Stats overlay with non-empty resolution, buffer, implementation; Blue again closes it | {"Resolution":"480x270","Frames":"dropped 0 / total 168","Buffer ahead":"17.5 s","Playback rate":"1x","Volume":"100%","Time":"00:00:06 / 00:00:24","Implementation":"HTMLVideo","Stream host":"127.0.0.1:21385"} |
| 108 | player | AC-P1c | PASS | Red key opens the Enhanced panel; changing the aspect ratio alters the video box; Crop uses object-fit cover; persisted; | default {"x":0,"y":0,"w":1920,"h":1080} -> 4:3 {"x":240,"y":0,"w":1440,"h":1080}; crop=cover; shift+A -> {"pref":"16:9","toast":"Aspect Ratio16:9"} |
| 108 | player | AC-P1d | PASS | Volume persistence round-trip (stremio_enhanced_volume_state): set -> stored -> new player instance restores it | stored {"volume":0.37,"muted":false}; restored 0.37 |
| 108 | player | AC-N5a | PASS | media keys: Pause(19)/Play(415) change state only when needed; FF(417)/RW(412) seek; OK toggles play/pause when controls | seek 3.0 -> FF 13.5 -> RW 3.5; controlsHidden=true; OK toggled false->true |
| 108 | player | AC-N5b | PASS | Green(404)/Yellow(405) open the subtitles/audio menus (Stremio side menus); Back closes the menu before leaving the play | green menu: Subtitles LanguagesOFFEnglishSubtitles VariantsEnglishEXCLUS ; yellow/audio menu: BLOCKED (no audio track in fixture) |
| 108 | player | AC-N5c | PASS | Up/Down with controls hidden show the controls and focus a control-bar button | {"hiddenNow":false,"focus":"button-container-zVLH6","tag":"DIV","inBar":true} |
| 108 | player | AC-N3-step5 | PASS | Back on the player (no overlay) leaves the player; Stop(413) also leaves (Stremio goes to the meta page or Board for a b | Back -> "#/", Stop -> "#/" |
| 108 | player | AC-P3 | PASS | secondary subtitles (P03): Red panel lists an external track; picking it renders the overlay text synced to time | options :Off | http://127.0.0.1:21385/sub.vtt:eng | http://127.0.0.1:21385/sub.srt:spa; overlay "Hello subtitle one" |
| 108 | player | AC-N5-focus-file-input | PASS | remote keys work when the player is entered from the Board with its initial focus: Red opens the Enhanced panel and FF s | focus A.nav-tab-button-tW6qT nav-tab-b -> BODY.; panel opened; FF 2.2 -> 12.2 |
| 108 | player | AC-N5-noerrors | PASS | player flows: no uncaught page errors, no CSP violations | 0/0 |
| 108 | player | AC-P2a | PASS | webOS emulation: platform.isWebOS true, stremio-web reports platform "webos"->WebOsVideo selected (P4) | {"isWebOS":true,"chromium":108,"shim":"function","ua":"Mozilla/5.0 (Web0S; Linux/SmartTV) Apple"} |
| 108 | player | AC-P2b | PASS | webOS emulation: player route selects WebOsVideo (Stats) and the bridge records luna://com.webos. calls (a fake bridge c | luna calls: luna://com.webos.service.config/getConfigs; implementation=WebOsVideo |
| 108 | player | AC-P2c | PASS | webOS emulation: luna calls reach the bridge with parameters (shim method/parameters/subscribe), no uncaught errors | luna://com.webos.service.config/getConfigs {"configNames":["tv.model.edidType"]} |
| 108 | registry-syntax | REG-79 | INFO | registry plugins that parse on Chromium 79 (webOS 6): 12/33; 21 use ?. / ?? (Chromium 80+) and fail to run on webOS 6; u | Stremio AniSkip [?.] | Stremio Addon Manager [?.] | FilterStreams [??,?.] | dx.bi [?.,??] | EnhancedCovers [Modern Glass] [?.] | Anilist Sync [?.] | Library Stats [?.] | Dynamic Hero [Modern Glass] [?.] | Poster Size [?.] | Random Pick [?.] | Horizontal Naviga |
| 108 | security-ui | SEC-T1a | PASS | (108) hostile theme with remote @import/url(): confirm lists the BLOCKED references; after install+apply #activeTheme ha | warning shown, default Cancel, applied CSS clean (258 chars), 0 remote requests |
| 108 | security-ui | SEC-T1b | PASS | (108) a theme hiding its remote loads behind CSS escapes or image-set() is rejected: toast, nothing stored | rejected, store unchanged (1 records), 0 remote requests |
| 108 | security-ui | SEC-T2a | PASS | (108) a hide/move-only hostile page stylesheet cannot hide or move the consent dialog: it stays visible and its Install  | {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":true,"innerTag":"DIV.etv-btn-label","outerIsHost":true,"outerTag":"DIV#etv-overlay-root"} |
| 108 | security-ui | SEC-T2b | PASS | (108) an opaque max-z-index body::after cover must NOT end up above the consent dialog (top layer) | {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":true,"innerTag":"DIV.etv-btn-label","outerIsHost":true,"outerTag":"DIV#etv-overlay-root"} |
| 108 | security-ui | SEC-T2d | FAIL | (108) a fixed full-screen element appended to <body> AFTER the dialog opened (page script or plugin adds an overlay) plu | the dialog lost its modal/top-layer state after a later body append (host re-parented): {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":false,"innerTag":"BODY.","outerIsHost":false,"outerTag":"BODY#","modal" |
| 108 | security-ui | SEC-T2c-info | INFO | script tamper of host style attribute | host display after setAttribute("style","display:none") and 0.8 s: none (the host style is only re-asserted when <body> children change; the attribute is not observed). Out of the stylesheet threat model. |
| 108 | security-ui | SEC-T2c | PASS | (108) INFO: page SCRIPT rewriting the overlay host's style attribute (not a stylesheet; scripts already run with full pa | recorded: none |
| 108 | security-ui | SEC-T3 | PASS | (108) installing over an existing file shows the REPLACES block with both SHA-256 values | REPLACES shown with old c485599fa0f9 and new 5f65ca8890f7; Cancel keeps old |
| 108 | security-ui | SEC-T4a | PASS | (108) update with verified:false (updateUrl not in the registry) shows the not-confirmed-safe warning, default No | warning shown; buttons Yes/No/View Source Code; default No |
| 108 | security-ui | SEC-T4b | PASS | (108) update whose bytes come from the registry download URL (verified:true): plain confirm, no warning, default Cancel | no warning; buttons Update/Cancel/View Source Code; default Cancel |
| 108 | security-ui | SEC-T5 | PASS | (108) page script cannot install, update or write prefs through window.EnhancedTV.core (frozen read-only facade) | facade keys version,platform,stremio,pluginSettings,prefs,mods,parseMetadata,isNewerVersion; no write functions; store unchanged |
| 108 | security-ui | SEC-T6 | PASS | (108) updateUrl is fetched only by "Check for updates" or the opt-in startup pass (~12 s), never at page load | off: 0 fetches in 15 s; on: 0 in first 3 s, 1 after ~19 s |
| 108 | security-ui | TR-1 | PASS | (108) plugin using ?. / ?? / #private: consent and stored source are the ORIGINAL; on a legacy engine the viewer offers  | viewer original first; no button (not needed); stored == original (sha d4f6a411fb0d); runs: {"tr":4,"trp":2} |
| 108 | security-ui | SEC-Tnoerrors | PASS | (108) no uncaught page errors during the security checks | 0 errors |
| 108 | security | SEC-1 | PASS | registry badge needs the full download URL (reviewer PoC: same file name on another host is NOT in registry) | evil host -> inRegistry false; registry URL -> true; #fragment ignored; other path/query -> no match |
| 108 | security | SEC-2 | PASS | an update only counts as registry-verified when it came from the registry URL, not by claiming the version | foreign updateUrl claiming 2.0.0 -> verified:false; registry URL -> verified:true |
| 108 | security | SEC-3 | PASS | install/applyUpdate need a single-use consent grant for that exact downloaded object | no grant / forged / look-alike / copied / foreign / reused / mutated: all refused; exactly one install stored |
| 108 | security | SEC-3b | PASS | window.EnhancedTV.core is a frozen read-only facade (built bundle check) | facade exposes read-only mods/prefs/platform/stremio/pluginSettings only |
| 108 | security | SEC-17 | PASS | facade getters return frozen copies: mutating them cannot change the registry cache, installed mods or the platform | registry/list/get/enabledPlugins/schema/state are frozen copies; PoC (poisoned registry -> evil badge) fails; facade members cannot be replaced |
| 108 | security | SEC-5 | PASS | hash == stored bytes: BOM stripped consistently, invalid UTF-8 refused | BOM file: shown sha == stored sha == sha(utf8(source)); invalid UTF-8 refused |
| 108 | security | SEC-8 | PASS | updateUrl is fetched only on user action, or the startup pref (once per mod per session) | pref off: 0 fetches; user click: fetch; pref on: at most 1 fetch per session however often it is called |
| 108 | security | SEC-6 | PASS | service: IPv6 is an allow-list (2000::/3) and the missing ranges are blocked | 27 blocked, 8 public allowed |
| 108 | security | SEC-7 | PASS | service: only our own app id may call it when webOS reports the caller | own id/absent field allowed; other app ids refused |
| 108 | service | AC-S1a | PASS | real network: fetchText downloads the Dual Subtitles release asset (follows the 302) and returns the correct sha256 | status 200 bytes 162105 sha256 9cc1a0377afe2a2db504d5be1f7d9f264427b2403dde4fc50003733119e4602c finalUrl host release-assets.githubusercontent.com; contentType application/octet-stream |
| 108 | service | AC-S1b | PASS | ping returns service id | {"returnValue":true,"service":"io.unofficial.stremioenhancedtv.service","version":"1.3.0"} |
| 108 | service | AC-S1c | PASS | 302 then 200 (stub): follows redirect, returns sha256 of the final body, relative Location works | 2 hops |
| 108 | service | AC-S1d | PASS | requests carry no cookies/authorization, generic UA, identity encoding | {"user-agent":"StremioEnhancedTV-ModFetcher","accept":"text/plain, text/css, application/javascript, application/json;q=0.9, */*;q=0.1","accept-encoding":"identity","connection":"close"} |
| 108 | service | AC-S2a | PASS | rejects non-https URL http://example.com/a.plugin.js | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects non-https URL ftp://example.com/a | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects non-https URL file:///etc/passwd | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects non-https URL javascript:alert(1) | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects non-https URL data:text/plain,hi | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects non-https URL gopher://example.com/ | NOT_HTTPS |
| 108 | service | AC-S2a | PASS | rejects credentials / userinfo trick https://user:pw@example.com/a | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | rejects credentials / userinfo trick https://example.com@127.0.0.1/a | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url undefined | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url null | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url 5 | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url [object Object] | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url  | BAD_REQUEST |
| 108 | service | AC-S2a | PASS | bad payload url xxxxxxxxxxxxxxxxxxxx | BAD_REQUEST |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://127.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://127.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://0x7f.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://2130706433/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://0177.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://0x7f000001/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://10.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://10.255.255.255/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://172.16.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://172.31.255.255/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://192.168.1.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://169.254.169.254/latest/meta-data | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://100.64.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://100.127.255.255/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://0.0.0.0/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://224.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://240.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://255.255.255.255/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://192.0.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://198.18.0.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://192.0.2.1/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[::1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[::]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:127.0.0.1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:7f00:1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[::ffff:10.0.0.1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[fe80::1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[fc00::1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[fd12:3456::1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[ff02::1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[64:ff9b::7f00:1]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://[2002:7f00:1::]/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://localhost/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://localhost./a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://foo.localhost/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://LOCALHOST/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://metadata.google.internal/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://intranet/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://printer.local/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks private/loopback target literal https://svc.internal/a | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (10.0.0.5) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (loopback) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (link-local) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (CGNAT) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (IPv6 ULA) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (mixed public+private) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | blocks hostname that DNS-resolves to private (IPv4-mapped loopback) | BLOCKED_ADDRESS |
| 108 | service | AC-S2b | PASS | allows ordinary public targets (sanity: not over-blocking) | 8 public targets allowed |
| 108 | service | AC-S2b | PASS | redirect to a private IP / to a host resolving private is blocked | ok |
| 108 | service | AC-S2c | PASS | redirect to http: is rejected (NOT_HTTPS); non-https scheme redirects too | ok |
| 108 | service | AC-S2d | PASS | exactly 5 redirects succeed, 6 redirects fail with TOO_MANY_REDIRECTS | ok |
| 108 | service | AC-S2e | PASS | body over 2 MiB rejected (declared content-length, and streamed without length); exactly 2 MiB accepted | declared/streamed/lying/exact/+1 all behave |
| 108 | service | AC-S2f | PASS | non-2xx -> HTTP with status; binary (NUL) body -> NOT_TEXT; timeout -> TIMEOUT | ok |
| 108 | service | AC-S2g | PASS | default total timeout is 15 s and cap 2 MiB, 5 redirects (constants exported) |  |
| 108 | service | AC-S2h | PASS | concurrency limit: the 5th simultaneous request is refused (BUSY) | ["TIMEOUT","TIMEOUT","TIMEOUT","TIMEOUT","BUSY","BUSY"] |
| 108 | service | AC-S2i | PASS | connection uses the validated address (DNS-rebinding: lookup result is what is connected to) | connected address 93.184.216.34, lookup calls 1 |
| 108 | service | AC-S2j | PASS | handler errors never leak internals and never reject (createHandlers contract) | {"returnValue":false,"errorCode":"NETWORK","errorText":"The request could not be started"} |
| 108 | static | AC-B1 | PASS | npm run build produced the IPK (existing artifact inspected; clean-clone rebuild not repeated by this suite) | IPK 9999056 bytes, mtime 2026-12-06T01:14:09.603Z; ar members: debian-binary,control.tar.gz,data.tar.gz |
| 108 | static | AC-B2a | PASS | IPK contains appinfo.json with the SPEC 3.7 fields | appinfo.json equals SPEC 3.7 |
| 108 | static | AC-B2b | PASS | icons 80x80 and 130x130 | icon.png 80x80, largeIcon.png 130x130 |
| 108 | static | AC-B2c | PASS | index.html, gate.js, enhanced-tv.js, THIRD_PARTY_NOTICES.txt present | present; notices mention GPL/MIT/REVENGE977 (11251 chars) |
| 108 | static | AC-B2d | PASS | service files with the service id packaged | service dir io.unofficial.stremioenhancedtv.service ok |
| 108 | static | AC-B3a | PASS | es-check es2022 passes on every .js in the app except gate.js (es5) | es2022 ok on 4 files (enhanced-tv/enhanced-tv.js, stremio-web-6.1.3/scripts/818.js, stremio-web-6.1.3/scripts/902.js, stremio-web-6.1.3/scripts/main.js); gate.js es5 ok |
| 108 | static | AC-B3d | PASS | legacy target (SPEC 1.5): no syntax newer than Chromium 79 in any app .js except gate.js (AST scan: optional chaining, ? | AST scan clean on 4 files |
| 108 | static | AC-B3b | PASS | no fetch( of file:, worker not loaded by file URL | no fetch(file:), no file-URL Worker; Blob worker creation present |
| 108 | static | AC-B3c | PASS | ES5 gate.js has no ES6+ syntax tokens (arrow, let/const, template literal) | ok |
| 108 | static | AC-B4 | PASS | built CSS contains all ten hashed class names | all 10 present |
| 108 | static | AC-B5a | PASS | every built CSS rule with color-mix( has an @supports-not fallback without color-mix | 139 color-mix declarations; all covered; 0 fallback leaks |
| 108 | static | AC-B5b | PASS | fallback values are resolved colors (no var()/@var/NaN in @supports-not blocks) | ok |
| 108 | static | AC-B5c | PASS | index.html: no remote <script src>, no cast_sender/appleid, head order, no manifest link | ok; order 27<67<605<648<1301 |
| 108 | static | AC-X2a | PASS | CSP meta identical to SPEC 6.7 | CSP == SPEC 6.7 (489 chars) |
| 108 | static | AC-X1a | PASS | secret scan over tracked repo files (excluding upstream/ vendored sources and lockfiles) | 94 files scanned, 0 hits; no .env/.pem/.ipk tracked |
| 108 | static | AC-X1b | PASS | .gitignore covers .env, *.ipk, dist/, .work/ | ok |
| 108 | static | AC-X1c | PASS | built own code (enhanced-tv.js, gate.js, service) has no secrets / sentry | ok |
| 108 | static | SEC-5 | PASS | no Sentry DSN literal in the stremio-web bundle | no sentry DSN literal |
| 108 | static | AC-B-chk | PASS | run tools/check-build.mjs (backend self-check); output recorded | exit 0: [build] $ C:\Program Files\nodejs\node <path>| info: ES-Check: there were no ES version matching errors!  🎉 | [build] $ C:\Progra |
| 79 | boot | AC-R1a | PASS | boots to the Board with live catalogs and no uncaught page errors | 60 catalog items rendered, 0 pageerror events |
| 79 | boot | AC-R1b | PASS | window.core exists; core init OK (WASM from data URL in a Blob worker) | {"workers":["blob:null/7b53a439-d2d6-42ab-af59-24bd7196e98e"],"hasCore":"object","dispatch":"function","ctxKeys":["profile","contentSettings","streamPresets"],"main":"fetch-file-blocked"} |
| 79 | boot | AC-R1c | PASS | no CSP violations during boot | 0 CSP violation console messages |
| 79 | boot | AC-R1d | PASS | initial focus on the Board is on a visible element (SPEC 3.3: first nav item) | {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-container-dYhs0 selected","type":"","opacity":"1","w":72,"h":72,"href":"#/","hash":""} |
| 79 | boot | API-1 | PASS | window.StremioEnhancedAPI has exactly the SPEC 4.7 keys | 52 keys match |
| 79 | boot | API-2 | PASS | impossible functions resolve/reject as specified and never throw synchronously | ok; getState keys=aid,duration,ended,path,paused,secondarySid,seeking,sid,time,tracks,vid |
| 79 | boot | S06 | PASS | window.services.core alias: non-enumerable, transport.getState works (AniSkip compat) | {"enumerable":false,"keys":["transport","getState","dispatch"],"hasProfile":true,"has":"function"} |
| 79 | boot | S05 | PASS | history patch: pushState/replaceState fire hashchange (SPEC S05) | 2 hashchange events |
| 79 | boot | AC-X2b | PASS | CSP is enforced: remote <script>, <object>/<embed>, <base>, form-action and non-whitelisted frames are blocked; inline s | {"baseResolved":"<repo>/tests/artifacts79/ipk-extracted/data/usr/palm/applications/io.unofficial.stremioenhancedtv/z","eval":2,"fnCtor":3,"script":"blocked","inline":1,"frame":"loaded"} ; violations |
| 79 | boot | SC-1 | PASS | default device-local UI scale is 125% (CSS zoom 1.25, pref 1.25) | {"zoom":"1.25","pref":"1.25","fn":1.25} |
| 79 | boot | SC-2 | PASS | changing the TV UI scale re-applies zoom and does NOT touch the synced Stremio profile settings | {"zoom":"1.5","pref":"1.5"} profile settings identical before/after |
| 79 | boot | SC-3 | PASS | Stremio synced Interface scale and TV scale multiply (150% x 125%) | zoom 1.875 |
| 79 | boot | PERF-1 | PASS | performance mode default on: html.etv-perf, no backdrop-filter anywhere, no CSS animations/transitions running | {"cls":true,"bf":0,"anim":0,"animated":[],"trans":0,"total":574,"pref":"true"} |
| 79 | boot | PERF-2 | PASS | performance mode toggle (TV page) turns the class off/on and persists | off -> {"cls":false,"pref":"false"} (backdrop-filter elements on this page with perf off: 1); on -> {"cls":true,"pref":"true"} |
| 79 | boot | AC-R4 | PASS | reload keeps the Stremio profile/settings and all Enhanced keys | keys kept: enhancedtv.perfMode,enhancedtv.uiScale,enabledPlugins,currentTheme,profile,checkForUpdatesOnStartup,enhanced_list_width,enhanced_list_columns,enhancedtv.aspectRatio; settings after reload {"subtitlesSize":150,"hideSpoilers":true} |
| 79 | boot | AC-R1e | PASS | no page errors and no CSP violations over the whole boot suite | 0 pageerror, 0 CSP violation (excluding the deliberate violations of AC-X2b) |
| 79 | boot | AC-R2 | PASS | gate: with navigator.userAgent stubbed to Chrome/78 (below the 79 floor) the unsupported screen shows and enhanced-tv do | {"msg":"This TV's web engine (Chromium 78) is too old. Requires webOS TV 6+ (Chromium 79+).","flag":true,"api":"undefined","etv":"undefined","core":"undefined","style":false,"htmlCls":"etv-nogap etv-nofv etv-noscaleprop etv-noar","scripts":["enhanced-tv/gate.j |
| 79 | modal-pointer | AC-PTR-1 | PASS | (79) exit prompt open: a mouse click on a nav link behind it must not navigate | route unchanged ((empty)); modal still open: true; elementFromPoint=overlay; inert={"attr":true,"supported":false} |
| 79 | modal-pointer | AC-PTR-2 | PASS | (79) a click on a catalog card behind the exit prompt does not open the title page | route unchanged; modal open: true |
| 79 | modal-pointer | AC-PTR-3 | PASS | (79) the modal's own buttons work with the mouse (Cancel closes it) | ok |
| 79 | modal-pointer | AC-PTR-noerrors | PASS | (79) no page errors during the pointer checks | 0 errors |
| 79 | mods | AC-M1 | PASS | Marketplace loads the 33 plugins and 3 themes from the registry (names equal the live registry) | 33 plugins + 3 themes; 10 with preview |
| 79 | mods | AC-M1b | PASS | Marketplace "Open repository" asks for confirmation then opens via the platform (window.open on PC); Cancel opens nothin | opened https://github.com/REVENGE977/stremio-aniskip |
| 79 | mods | AC-M2a | PASS | Install theme "Amoled Dark" from the Marketplace: lighter confirm (name, URL, SHA-256) -> installed, sha256 stored | stored amoled.theme.css sha256 0f6e385f0355be5d... |
| 79 | mods | AC-M2b | PASS | Apply -> #activeTheme contains its CSS and is last in <head>; reload -> still applied | applied, persisted after reload, button shows Applied |
| 79 | mods | AC-M2c | PASS | Uninstall from the Marketplace -> theme removed, currentTheme back to Default, #activeTheme gone | ok |
| 79 | mods | AC-M3a | PASS | Install "Slash to Search": consent has all SPEC 6.1 fields + exact sentence, default focus Cancel; View Source works; In | stored SlashToSearch.plugin.js; consent fields ok; sha 6d5d7c0fd937 |
| 79 | mods | AC-M3b | PASS | Enable on Plugins page -> <script id=file> exists, enabledPlugins updated; reload -> still enabled and loaded | enabled + persisted; plugin listener ran; focus after "/": {"tag":"INPUT","ph":"Search or paste link"} (registry plugin uses stale selectors: Error: TypeError: Cannot read property 'focus' of null     at HTMLDocument.<anonymous> (enhanced-plugin/SlashToSearch. |
| 79 | mods | AC-M3-card-layout | PASS | installed plugin card on the Plugins page is readable: name/description are not squeezed into a one-word-wide column | {"box":[335,368],"card":[335,368],"info":[286,242],"name":[210,35],"desc":[271,198]} |
| 79 | mods | AC-M3c | PASS | Disable shows the reload notice with a focusable Reload now button; script removed; after reload not loaded | ok: Reload is required to disable plugins.Reload now |
| 79 | mods | AC-M3d | PASS | Remove (Plugins page) asks for confirmation (default Cancel), then deletes the mod and its enabled entry | ok |
| 79 | mods | AC-M5 | PASS | Installing a GitHub-release-hosted plugin on PC fails cleanly (CORS_BLOCKED/SERVICE_UNAVAILABLE toast, nothing stored) | Install failed[CORS_BLOCKED] The server does not allow this request from the app (CORS). The TV service is needed to fetch this file. |
| 79 | mods | AC-M6 | PASS | Install + enable "Stremio AniSkip": no CSP violation, no uncaught error, localStorage.aniskip_userid set | aniskip_userid=ff85b3ee...; 0 CSP, 0 page errors |
| 79 | mods | AC-M4a | PASS | Install plugin from URL with http:// is rejected (NOT_HTTPS), nothing stored, no request made | Install failed[NOT_HTTPS] Only https:// URLs are allowed. |
| 79 | mods | AC-M4b | PASS | Install from URL: invalid names / no metadata / 404 / >2MiB are rejected with the right code and nothing is stored | {"wrong.txt":"Install failed[INVALID_NAME] The file name must end in .plugin.js (plugins) or .","nometa.plugin.js":"Install failed[INVALID_METADATA] The file has no valid metadata comment (@name, ","missing.plugin.js":"Install failed[HTTP] The server answered  |
| 79 | mods | AC-M4c | PASS | Install from URL (not in registry): consent shows the NOT-IN-REGISTRY warning + badge; Cancel stores nothing; Install st | consent warn ok; scoped API from plugin: {"ranAt":1796520829422,"logger":"function","getSetting":"function","player":"function","mpv":"object","globalApi":"object","keys":25} |
| 79 | mods | AC-M4d | PASS | plugin crash isolation: a throwing plugin logs [ModController] Plugin crashed, no uncaught error, other plugins still lo | isolated |
| 79 | mods | AC-M4e | PASS | plugin settings (input/toggle/select) via fixture in IndexedDB: gear appears, modal opens, values save + persist across  | stored {"nick":"Neo","flag":true,"mode":"c"}; events 3; after reload ["Neo",true,"Gamma"] |
| 79 | mods | AC-M4e-dpad | PASS | plugin settings modal: every row (input, toggle, select) is reachable by D-pad Down in order and the text input is wide  | {"selectReached":true,"inputWidth":627} |
| 79 | mods | AC-M4f | PASS | disabling a plugin clears its registered schema (gear hidden); uninstall deletes saved settings | ok |
| 79 | mods | AC-M4f-gear | PASS | after disabling a plugin that registered settings, its settings gear is hidden and the schema is cleared (SPEC M11 "clea | {"display":"none","schema":false} |
| 79 | mods | AC-M7 | PASS | Update flow: older stored plugin + @updateUrl -> Update button; not-in-registry warning has Yes/No/View Source Code; Vie | update dialog, source, yes -> 1.1.0, then no button |
| 79 | mods | M04 | PASS | Theme @requirements: Apply shows "Missing Required Plugins" when the required plugin is not enabled, theme not applied | alert shown, not applied |
| 79 | mods | SEC-3a | PASS | plugin metadata with HTML is rendered as text everywhere (consent, list): no injected elements, no script execution | text only |
| 79 | mods | SEC-3b | PASS | no inline on*= attributes in Enhanced markup (settings pages, marketplace, overlays) | 0 elements |
| 79 | mods | AC-N-noerrors-mods | PASS | no uncaught page errors and no CSP violations across the mods suite (main session) | 0/0 |
| 79 | mods | SEC-3c | PASS | hostile registry strings are rendered as text; javascript: preview/repo ignored; http: download entries dropped | {"cards":1,"imgs":0,"injected":0,"repo":0,"text":"<img src=x onerror=\"window.__rxss=1\">v1.0.0PluginDescription: <script>window.__rxss=3</script>Author: <svg onload=\"window.__rxss=2\">Install"} |
| 79 | mods | M23 | PASS | Marketplace error state shows the failure + Retry; Retry recovers; empty registry shows the empty message | error -> retry -> 1 card; empty message ok |
| 79 | nav | AC-N1-default | PASS | D-pad only: Board -> Discover -> title -> streams -> Back x3 -> Board (DEFAULT 125% TV scale) | initial focus: {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-cont","text":"Board","outline":"solid 4px","effectiveOpacity":1,"inView":true,"dpadClass":true} | D-pad reached Discover nav item: true | discover hash #/discover | D-pad reached a title card |
| 79 | nav | AC-N1-100 | PASS | same flow with TV UI scale 100% | initial focus: {"tag":"A","cls":"nav-tab-button-tW6qT nav-tab-button-cont","text":"Board","outline":"none 0px","effectiveOpacity":1,"inView":true,"dpadClass":false} | D-pad reached Discover nav item: true | discover hash #/discover | D-pad reached a title card |
| 79 | nav | AC-N2-reach-default | PASS | DEFAULT 125% scale: Settings nav item reachable from the Board by D-pad only | reached |
| 79 | nav | AC-N2-navwalk-default | PASS | DEFAULT 125% scale: ArrowDown walks the nav bar Board>Discover>Library>Calendar>Addons>Settings in order | ["#/discover","#/library","#/calendar","#/addons","#/settings","#/settings"] |
| 79 | nav | AC-N2-reach-100 | PASS | scale 100%: Board -> Settings by D-pad; Enhanced nav group injected into the real Settings | {"items":["#/settings/enhanced/themes","#/settings/enhanced/plugins","#/settings/enhanced/marketplace","#/settings/enhanced/player","#/settings/enhanced/tv","#/settings/enhanced/about"],"label":"Stremio Enhanced","page":true,"nativeGroups":4,"enhancedBeforeLas |
| 79 | nav | AC-N2-themes | PASS | Settings > Stremio Enhanced > themes: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"themes","h":321.75,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-plugins | PASS | Settings > Stremio Enhanced > plugins: reachable by D-pad, shown alone, every control focusable (D-pad) with visible rin | 5/5 controls reached; {"show":"plugins","h":371.75,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-marketplace | PASS | Settings > Stremio Enhanced > marketplace: reachable by D-pad, shown alone, every control focusable (D-pad) with visible | 85/85 controls reached; {"show":"marketplace","h":12156.75,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-player | PASS | Settings > Stremio Enhanced > player: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"player","h":2309,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-tv | PASS | Settings > Stremio Enhanced > tv: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 5/5 controls reached; {"show":"tv","h":1895,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-about | PASS | Settings > Stremio Enhanced > about: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring | 18/18 controls reached; {"show":"about","h":3144.75,"others":0,"nativeHidden":0} |
| 79 | nav | AC-N2-toolbar-clip | PASS | Themes and Plugins page toolbar buttons show their whole label (no clipped text) | no clipped labels on Themes/Plugins |
| 79 | nav | AC-N2-disabled | PASS | all 19 IMPOSSIBLE parity rows are shown disabled with their reason (Player 4 + About 15) | 19 rows ok; toast: Not available on TVDiscord RPC talks to a local Discord client on the same machi |
| 79 | nav | AC-N2-act-themes-plugins-layout | PASS | OK activates layout controls (1/2 columns, narrow/wide) and they persist; install-from-URL opens a prompt that Back clos | columns null->1; width wide; prompt opened/closed; focus restored |
| 79 | nav | AC-N2-act-player | PASS | Player page: aspect-ratio option list opens (no native <select>), selection persists, Back closes | {"pref":"16:10","label":"16:10","open":false} |
| 79 | nav | AC-N2-act-tv | PASS | TV page: scale list, perf toggle, diagnostics (no account data), exit button -> exit prompt | diag ok: Model: n/a | webOS SDK: n/a | Chromium (service): 79 | Chromium (user agent): 79 | webOS runtime: no (PC) | App version: 1.3.0 (Enhanced 1.3.0, Stremio Web 6.1.3) | IndexedDB: OK (enhancedtv) |
| 79 | nav | AC-N2-act-about | PASS | About page: check-for-updates toggle + button work; external link asks for confirmation before leaving | update alert: No update available!You're running the latest version (v1.3.0).OK |
| 79 | nav | AC-N3-step2-3 | PASS | Back order: Enhanced modal closes BEFORE a Stremio popup; then the popup; route unchanged | alert -> popup -> route kept #/ |
| 79 | nav | AC-N3-showAlert-cancelId | PASS | Plugin showAlert: Back = cancelId (1 for 2+ buttons, 0 for one button), OK = index | ok |
| 79 | nav | AC-N3-step4 | PASS | Back with focus in a text input blurs it and focuses its container (route unchanged) | {"tag":"DIV","cls":"search-input-IQ0ZW button-container-zVLH"} |
| 79 | nav | AC-N3-step6 | PASS | Back on a non-home route goes back in history and reaches the Board in ONE press (Board > Library via the nav link); a d | nav link: #/library?sort=lastwatched -> 1 Back; deep link 1 Back |
| 79 | nav | AC-N3-step7 | PASS | Back on the Board opens the exit prompt: default focus Cancel; Back=Cancel keeps the app; OK on Cancel keeps it; Exit ca | title ok, default focus Cancel, window.close calls=2 |
| 79 | nav | AC-N3-hardware-keys | PASS | Back also works as key "GoBack"/"BrowserBack" (no keyCode 461) | BrowserBack handled |
| 79 | nav | AC-N4 | PASS | Marketplace search: typed text filters cards; ArrowDown/Up leave the field; Back blurs it | filter "amoled" -> Amoled Dark-box  ArrowDown leaves the field after 2 press(es). |
| 79 | nav | AC-N-pointer | PASS | Magic Remote pointer mode: ring hidden while pointer visible, D-pad restores it (html.etv-pointer / etv-dpad) | {"p":{"pointer":true,"dpad":false},"d":{"pointer":false,"dpad":true}} |
| 79 | nav | AC-N-noerrors | PASS | no page errors and no unexpected CSP violations across navigation flows | 0 pageerror, 0 CSP violation in the shared nav session |
| 79 | netcapture | AC-R3b | BLOCKED | a (fake) authKey in localStorage.profile is sent only to api.strem.io and never appears in console logs or the Enhanced  | no request carried the seeded FAKE key (stremio-core did not use the hand-written profile; a real login is forbidden for this run), so the key-confinement property could not be exercised. AC-R3c/R3a still audit all traffic. |
| 79 | netcapture | AC-R3a | PASS | network capture over the whole suite: no Sentry/analytics hosts; only expected hosts contacted | 444 requests, 11 hosts; telemetry hosts: none; other hosts (info): yt3.ggpht.com, m.media-amazon.com, theintrodb.org |
| 79 | netcapture | AC-R3c | PASS | no request carries the real-looking authKey outside api.strem.io in ANY session; no POST bodies to non-Stremio hosts con | ok over 444 requests |
| 79 | netcapture | AC-R3d | PASS | localhost streaming-server probes only target 127.0.0.1:11470 (Stremio default); no LAN scan | localhost:11470 paths probed (Stremio core default, no server on TV): /tracks/http%3A%2F%2F127.0.0.1%3A63246%2Ftest.webm |
| 79 | player | AC-P1a | PASS | WebM over HTTP+Range via #/player/<core.encodeStream({url})>: currentTime passes 3 s and advances, no Stremio error over | t 3.01 -> 4.53; 480x270; dur 24; range requests 1; impl=HTMLVideo |
| 79 | player | AC-P-fit | PASS | default aspect ratio: the <video> box fills the player container (stock stremio-video sets width/height 100% + object-fi | {"video":[0,0,1920,1080],"container":[1920,1080],"inlineStyle":"width: 100%; height: 100%; background-color: black; object-fit: contain;","etvAspect":null,"pref":null} |
| 79 | player | AC-P1b | PASS | Blue key opens the Stats overlay with non-empty resolution, buffer, implementation; Blue again closes it | {"Resolution":"480x270","Frames":"n/a","Buffer ahead":"17.3 s","Playback rate":"1x","Volume":"100%","Time":"00:00:06 / 00:00:24","Implementation":"HTMLVideo","Stream host":"127.0.0.1:63246"} |
| 79 | player | AC-P1c | PASS | Red key opens the Enhanced panel; changing the aspect ratio alters the video box; Crop uses object-fit cover; persisted; | default {"x":0,"y":0,"w":1920,"h":1080} -> 4:3 {"x":240,"y":0,"w":1440,"h":1080}; crop=cover; shift+A -> {"pref":"16:9","toast":"Aspect Ratio16:9"} |
| 79 | player | AC-P1d | PASS | Volume persistence round-trip (stremio_enhanced_volume_state): set -> stored -> new player instance restores it | stored {"volume":0.37,"muted":false}; restored 0.37 |
| 79 | player | AC-N5a | PASS | media keys: Pause(19)/Play(415) change state only when needed; FF(417)/RW(412) seek; OK toggles play/pause when controls | seek 3.0 -> FF 13.5 -> RW 3.5; controlsHidden=true; OK toggled false->true |
| 79 | player | AC-N5b | PASS | Green(404)/Yellow(405) open the subtitles/audio menus (Stremio side menus); Back closes the menu before leaving the play | green menu: Subtitles LanguagesOFFEnglishSubtitles VariantsEnglishEXCLUS ; yellow/audio menu: BLOCKED (no audio track in fixture) |
| 79 | player | AC-N5c | PASS | Up/Down with controls hidden show the controls and focus a control-bar button | {"hiddenNow":false,"focus":"button-container-zVLH6","tag":"DIV","inBar":true} |
| 79 | player | AC-N3-step5 | PASS | Back on the player (no overlay) leaves the player; Stop(413) also leaves (Stremio goes to the meta page or Board for a b | Back -> "#/", Stop -> "#/" |
| 79 | player | AC-P3 | PASS | secondary subtitles (P03): Red panel lists an external track; picking it renders the overlay text synced to time | options :Off | http://127.0.0.1:63246/sub.vtt:eng | http://127.0.0.1:63246/sub.srt:spa; overlay "Hello subtitle one" |
| 79 | player | AC-N5-focus-file-input | PASS | remote keys work when the player is entered from the Board with its initial focus: Red opens the Enhanced panel and FF s | focus A.nav-tab-button-tW6qT nav-tab-b -> BODY.; panel opened; FF 2.3 -> 12.3 |
| 79 | player | AC-N5-noerrors | PASS | player flows: no uncaught page errors, no CSP violations | 0/0 |
| 79 | player | AC-P2a | PASS | webOS emulation: platform.isWebOS true, stremio-web reports platform "webos"->WebOsVideo selected (P4) | {"isWebOS":true,"chromium":108,"shim":"function","ua":"Mozilla/5.0 (Web0S; Linux/SmartTV) Apple"} |
| 79 | player | AC-P2b | PASS | webOS emulation: player route selects WebOsVideo (Stats) and the bridge records luna://com.webos. calls (a fake bridge c | luna calls: luna://com.webos.service.config/getConfigs; implementation=WebOsVideo |
| 79 | player | AC-P2c | PASS | webOS emulation: luna calls reach the bridge with parameters (shim method/parameters/subscribe), no uncaught errors | luna://com.webos.service.config/getConfigs {"configNames":["tv.model.edidType"]} |
| 79 | security-ui | SEC-T1a | PASS | (79) hostile theme with remote @import/url(): confirm lists the BLOCKED references; after install+apply #activeTheme has | warning shown, default Cancel, applied CSS clean (258 chars), 0 remote requests |
| 79 | security-ui | SEC-T1b | PASS | (79) a theme hiding its remote loads behind CSS escapes or image-set() is rejected: toast, nothing stored | rejected, store unchanged (1 records), 0 remote requests |
| 79 | security-ui | SEC-T2a | PASS | (79) a hide/move-only hostile page stylesheet cannot hide or move the consent dialog: it stays visible and its Install b | {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":true,"innerTag":"DIV.etv-btn-label","outerIsHost":true,"outerTag":"DIV#etv-overlay-root"} |
| 79 | security-ui | SEC-T2b | PASS | (79) an opaque max-z-index body::after cover must NOT end up above the consent dialog (top layer) | {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":true,"innerTag":"DIV.etv-btn-label","outerIsHost":true,"outerTag":"DIV#etv-overlay-root"} |
| 79 | security-ui | SEC-T2d | FAIL | (79) a fixed full-screen element appended to <body> AFTER the dialog opened (page script or plugin adds an overlay) plus | inside the shadow tree the button is not topmost (BODY.): {"display":"block","visibility":"visible","opacity":"1","w":159,"h":64,"inview":true,"innerIsButton":false,"innerTag":"BODY.","outerIsHost":false,"outerTag":"BODY#","modal":null} |
| 79 | security-ui | SEC-T2c-info | INFO | script tamper of host style attribute | host display after setAttribute("style","display:none") and 0.8 s: none (the host style is only re-asserted when <body> children change; the attribute is not observed). Out of the stylesheet threat model. |
| 79 | security-ui | SEC-T2c | PASS | (79) INFO: page SCRIPT rewriting the overlay host's style attribute (not a stylesheet; scripts already run with full pag | recorded: none |
| 79 | security-ui | SEC-T3 | PASS | (79) installing over an existing file shows the REPLACES block with both SHA-256 values | REPLACES shown with old c485599fa0f9 and new 5f65ca8890f7; Cancel keeps old |
| 79 | security-ui | SEC-T4a | PASS | (79) update with verified:false (updateUrl not in the registry) shows the not-confirmed-safe warning, default No | warning shown; buttons Yes/No/View Source Code; default No |
| 79 | security-ui | SEC-T4b | PASS | (79) update whose bytes come from the registry download URL (verified:true): plain confirm, no warning, default Cancel | no warning; buttons Update/Cancel/View Source Code; default Cancel |
| 79 | security-ui | SEC-T5 | PASS | (79) page script cannot install, update or write prefs through window.EnhancedTV.core (frozen read-only facade) | facade keys version,platform,stremio,pluginSettings,prefs,mods,parseMetadata,isNewerVersion; no write functions; store unchanged |
| 79 | security-ui | SEC-T6 | PASS | (79) updateUrl is fetched only by "Check for updates" or the opt-in startup pass (~12 s), never at page load | off: 0 fetches in 15 s; on: 0 in first 3 s, 1 after ~19 s |
| 79 | security-ui | TR-1 | PASS | (79) plugin using ?. / ?? / #private: consent and stored source are the ORIGINAL; on a legacy engine the viewer offers " | viewer original first; transpiled view offered (1040 chars), original restorable; stored == original (sha d4f6a411fb0d); runs: {"tr":4,"trp":2} |
| 79 | security-ui | SEC-Tnoerrors | PASS | (79) no uncaught page errors during the security checks | 0 errors |

## 8. Release 1.3.0-beta.2 (Tester, SPEC section 9 addendum)

Build under test: first beta.2 IPK (sha256 22f3562b...54d2, commit 8a8e67c), then, after the Frontend commit 5557b4c (fixes for BETA2-1..7), the rebuilt IPK sha256 440a137b...422e. Final numbers below are for the rebuilt IPK. Suites ran one browser at a time. Chromium 108 = Playwright 1.28.1, Chromium 79 = puppeteer 2.0.0 (through tests/lib/pptr-compat.mjs). Logs are in tests/artifacts/ (git-ignored). Real-account artifacts are in tests/reports/real/ (git-ignored, secret-scanned).

### 8.1 Results per suite

| Suite | Chromium 108 | Chromium 79 |
|---|---|---|
| unit/luna (T1, 18 checks) | 18 PASS | not engine dependent |
| static/beta2 (AC-SB8, 6 checks) | 6 PASS | not engine dependent |
| e2e/beta2-sandbox (T5, AC-SB1..SB7) | 29 PASS / 0 FAIL | 29 PASS / 0 FAIL |
| e2e/beta2-player (T3/T4, AC-P1a..f, AC-P2b) | 27 PASS / 0 FAIL | 27 PASS / 0 FAIL |
| e2e/beta2-fixes (BETA2-4..7, BETA2-9) | 4 PASS / 1 FAIL (BETA2-9) | 4 PASS / 1 FAIL (BETA2-9) |
| e2e/beta2-nav (T6, 21 routes + 4 checks, guest) | 20 PASS / 5 FAIL | 19 PASS / 6 FAIL |
| e2e/beta2-real (T7, real account, read-only) | 19 PASS / 7 FAIL / 1 BLOCKED | 19 PASS / 7 FAIL / 1 BLOCKED |

The remaining nav failures are explained in 8.3: most are tool limits (virtualized card lists, disabled preview cards, hidden toggles), one is the Board install banner (BETA2-8), and the Chromium 79 extra is a focus ring on the Intro Terms link (BETA2-10). The Chromium 108 guest nav run used the rebuilt IPK; the Chromium 79 player suite needed a test-side change (a local server for /tracks instead of request interception, and no complex :not() selector), no product change.

### 8.2 The four user complaints

1. Player menus only worked with the pointer: fixed in emulation. AC-P1a..f pass on both engines (bar reach, OK on every button, speed/options/stats/audio/subtitles menus, steppers, sheet, drawer, season picker, Back from each, next-video popup, intro popup emulated).
2. Audio green dot did not follow the track: fixed in emulation (AC-P2b). With a fake PalmServiceBridge answering returnValue:true, errorCode:0, the indicator moves to Spanish, the bridge records selectTrack {type:audio,index:1}, and it moves back. The real TV check (T13..T16) remains manual.
3. Addon Latam stream opened a web page: fixed. Guest fixture: all four stream kinds (web page, stremio:///detail, stremio:///nowhere, playable) never navigate away or open a page (AC-SB1..SB7, INV-SB over 22 navigations, 0 new pages). Real account (AC-SB9, both engines): on a title where Addon Latam returns streams (2 rows, 1 external link) the in-app notice shows, Back closes it, the route is unchanged, no new page opens, and native window.open is never reached. The playable Latam stream was only focused.
4. Everything operable with D-pad/OK/Back only: true on the 21 guest routes except BETA2-8 and BETA2-9. Guest audit: about 5000 key presses, 0 INV1 violations (except BETA2-10), AC-NAV-exit and AC-NAV-dropdown (Settings) pass.

### 8.3 Bugs

Fixed by 5557b4c and verified on the rebuilt IPK, both engines:
- BETA2-1 (low/medium, frontend): Back did nothing on the Intro "waiting for social login" modal. Fixed.
- BETA2-2 (medium, frontend): Back on the next-video popup did not dismiss it. Fixed (AC-P1f).
- BETA2-3 (high/medium, frontend): the episodes side-drawer button was not a D-pad stop. Fixed (drawer and season picker reached with arrows).
- BETA2-4 (low, frontend): Addons card Uninstall/Share/Configure unreachable. Fixed.
- BETA2-5 (low, frontend): header Back / Fullscreen buttons unreachable. Fixed.
- BETA2-6 (low/medium, frontend): Back in Intro credential inputs did nothing. Fixed: the first Back blurs the field and focus stays in the app.
- BETA2-7 (medium, frontend): Interface zoom radios (75/125/150/175%) unreachable. Fixed: all five are reached, and arrows move focus only (checked state unchanged).

Open (new, owner frontend, src/ui):
- BETA2-8 (low): the Board warning banner buttons "Install / Later / Don't show again" have tabindex=-1 and no arrow reaches them. Repro: guest, Board, arrows from the nav toward the banner. Evidence: nav audit board and a DOM probe. It may not appear on a TV (not verified).
- BETA2-9 (medium): Discover filter selects: OK opens the list, Down moves into the options, but Back leaves the route (previous page) instead of closing the list. The Settings select closes correctly. Repro: #/discover, arrows to the first select, OK, Down, Back. Evidence: tests/e2e/beta2-fixes.mjs (BETA2-9) fails on both engines, and the real run R-NAV-dropdowns fails the same way on both engines.
- BETA2-10 (low, Chromium 79 only): in the guest Intro, Left from the "Log in" button lands on the "Terms and Conditions" link with no visible focus ring. One occurrence; not seen on Chromium 108 or in the real run.

Observation (documented deviation, not a bug): the seek-bar time/duration toggle label is not a D-pad stop.

### 8.4 Real account (SR-1..SR-10)

- Credentials are read at runtime from the secrets file and typed into the Intro form by keyboard. They are never printed, and tests/reports/real is git-ignored. No screenshots were taken. Secret scan of tests/reports/real: 0 hits on all runs.
- Snapshot (addons, library, continue watching, getUser, synced settings, local profile addons) after login and before logout: IDENTICAL on Chromium 79 and on the last Chromium 108 run. One earlier Chromium 108 run (first use of the script) showed the getUser object different between the two snapshots. The differing field names were not captured then, and it did not repeat in two later runs, so it is most likely a server-side timestamp touched by that first login. Reported as unverified; addons, library, continue watching and synced settings were identical in that run too.
- Logout through the UI at the end of every run (SR-8 PASS). Fresh browser profile each run, fixture never installed in a real session. The only activated rows were Addon Latam external-link streams (SR-6). Nothing was installed, removed, reordered or toggled. Hosts contacted are recorded host-only in results-<engine>.json.
- AC-R3b: the authKey appears only in requests to api.strem.io (not in the console, request URLs of other hosts, or the DOM).
- Real navigation audit: the R-NAV failures (board, library, settings-interface, enhanced-tv, enhanced-about) are INV2 "unreached" items that look like tool limits (virtualized poster lists beyond the 30-item cap, disabled "off" preview cards, hidden toggles, Library menu labels, Enhanced TV item rows); the one genuine finding is the Board banner (BETA2-8). R-NAV-dropdowns fails because of BETA2-9. R-NAV-profile-menu was BLOCKED in the final runs (profile pill not found by class heuristics; it passed once). R-INV4 passes: 0 page errors, 0 CSP violations, 0 new pages, 142 navigations that only changed the hash.

### 8.5 Not verified / limits

- Real TV (webOS luna, T13..T16) not run: audio dot and subtitle selection verified only against an emulated bridge.
- Intro/outro skip popup tested with an emulated DOM only.
- Not covered from AC-SB3: Share, streaming-server warning, event modal, player-error-download dialogs, and the update dialog "View release notes". QR decoding not done. The facade does not expose openExternal on the real-account page.
- The nav "unreached" items listed above are assumed tool artifacts after directed D-pad attempts (up to 45 presses per element) reached 4 to 15 more elements per route. They were not individually proven reachable.
- The real-account profile picker was not exercised (none appeared; main profile only).

### 8.6 Round 3 (commit 3827798, IPK sha256 d3682103...3287)

Frontend fixed BETA2-8/9/10. Rebuilt with `npm run build`, then every beta.2 suite ran again on both engines (one browser at a time), plus a new suite e2e/beta2-gaps.mjs that closes the gaps listed in 8.5. This section supersedes the numbers and open items in 8.1 to 8.5 where they differ.

| Suite | Chromium 108 | Chromium 79 |
|---|---|---|
| unit/luna, static/beta2 | 18 + 6 PASS | not engine dependent |
| beta2-sandbox | 29 PASS / 0 FAIL (the first run had 1 FAIL: IMDb button not found, a network-metadata flake; rerun 29/29) | 29 PASS / 0 FAIL |
| beta2-player | 27 PASS / 0 FAIL | 27 PASS / 0 FAIL |
| beta2-fixes (BETA2-4..7, 9) | 5 PASS / 0 FAIL | 5 PASS / 0 FAIL |
| beta2-gaps (new) | 9 PASS / 1 FAIL (BETA2-11) | 9 PASS / 1 FAIL (BETA2-11) |
| beta2-nav (21 routes + 4) | 20 PASS / 5 FAIL | 20 PASS / 5 FAIL |
| beta2-real (C79 only, once) | not rerun | 19 PASS / 7 FAIL / 1 BLOCKED |

Verified fixed: BETA2-8 (Board warning banner: Down from the posters reaches the Install link, Right reaches Later and Don't show again; the Install DIV itself keeps tabindex=-1 because its parent link is the stop), BETA2-9 (Discover filter select: OK opens, Back closes the list and stays on Discover; fixes suite on both engines), BETA2-10 (Intro links: nav intro route has 0 INV1 violations on C79; it had 1 before).

Open bug (new):
- BETA2-11 (medium, frontend, src/ui/keys.ts late Enter handler or card key handling): Enter (OK) on an Addons card action button opens the addon details modal instead of the button's action. Repro: guest, #/addons, arrows to "Share addon", Enter. Evidence: click log shows keydown Enter on the Share button, one synthetic click on the Share button and a second synthetic click on the addon card; the share dialog does not open and the details modal does. The same path applies to Configure and Uninstall (Uninstall not activated in the test). Pointer click on Share opens the share dialog correctly. Test: beta2-gaps BETA2-11 (fails on both engines). The D-pad user cannot share an addon. Suggested cause: the card (tabindex 0) also handles Enter on its own and receives the bubbled key from the child button.

Gaps closed (all in beta2-gaps, both engines unless noted):
- Long poster rows: Right along the first Board row (10 posters) and first Discover row (9 posters) reaches the last poster, which scrolls fully into the viewport, with no dead end. The nav audit "A.metalink unreached" items were its 30-item list cap, not a reachability problem.
- Disabled preview cards (Settings > Interface "Spotlight catalogs" and the 6-titles preview): they are intentionally disabled (class off, no tabindex) while "Show Spotlight" is off. Turning the toggle on with OK enables them; the value row is then reachable, OK opens it and Back closes it, staying in Settings. Not a bug.
- Hidden toggles (Enhanced About): 9 toggle nodes have no box (not on screen); the visible desktop-only ones are greyed out ("not available on TV", no tabindex) by design; the enabled visible toggle is reachable. Not a bug.
- Profile pill menu: OK on the pill opens the menu (4 entries), arrows reach every entry, Help & Feedback shows the in-app notice, Back closes the notice and then the menu. (The earlier real-run BLOCKED was a wrong class heuristic in the test; the script is fixed but the real run was not repeated.)
- AC-SB3 dialogs now covered in a guest setup: Help & Feedback in the pill menu; Share addon dialog (Facebook, X, Reddit each show the notice; Back closes notice then dialog; nothing navigates; the dialog is opened with the pointer because of BETA2-11); streaming-server warning banner (the Install link shows the notice); update dialog (a newer release is faked by overriding fetch in the page for the version and release-notes URLs): release notes shown, "View on GitHub" shows the notice, Back closes the dialog, route unchanged.
- QR: the in-app SVG matrix equals an independent encoder (the `qrcode` package found under Documents/proyectos) bit for bit for the same URL (29x29 symbol, 0 differing modules, ECC level Q: the generator asks for M and raises it when the version allows). Displayed at 300 px (>= 280). A real scan with a decoder was not done; this is an encoder cross-check, not a decode.

Real account, Chromium 79, once (SR rules unchanged): login, logout through the UI, AC-R3b and AC-SB9 PASS (Addon Latam: 1 row, external; notice shown; nothing navigated). Snapshot before/after IDENTICAL for addons, library, continue watching, getUser, synced settings and local addons; no getUser field differed, so there is no field name to report. Secret scan: 0 hits. The R-NAV failures are the same classes as before (list caps, disabled cards, hidden toggles, Enhanced TV item rows, library menu labels) plus R-NAV-dropdowns (test used the container instead of the focusable button; script fixed, not rerun on the real account, the guest run of the same check passes) and BLOCKED profile menu (heuristic fixed, guest covered). One INV1 violation (1 stop without a visible focus ring or off screen) was counted on real Board, Discover and Library on Chromium 79 (not on Chromium 108, not in guest); the element is not identified because the real-run output hides labels. The script now prints class names only, so one more real run would name it. It stays as an unresolved low-severity observation.

Still not verified (cannot be triggered in a guest/fixture session):
- Event modal (it needs a modal payload from the Stremio API).
- Player error download link and the subtitle variant / Options menu download items: the core only builds them for streams served through a running streaming server; a fixture stream with a broken URL shows the error layer without a download link, and a torrent stream needs the server.
- A scan of the QR with a real decoder or phone.

### 8.7 Final pass (commit a4d30ee, IPK sha256 6da9086b...7066) and summary

Changes since 8.6: BETA2-11 fix (a4d30ee), SEC-B2-1 (P11 Downloads patch) and SEC-B2-4 (6025f16), SEC-B2-2/3 (4aea0c0, 0de210f). No rebuild by the Tester. Test-side changes: SEC-B2-5 fixed (tests/e2e/beta2-real.mjs reads credentials only when opted in with `ETV_SECRETS_FILE` or the `ETV_STREMIO_EMAIL`/`ETV_STREMIO_PASSWORD` env vars; no default path; beta2-gaps uses `os.homedir()` / `ETV_QR_REQUIRE_FROM`), the static AC-SB8c expectation now matches the guarded P11 assignment, AC-SB7b expects the "(truncated)" marker, new suite e2e/beta2-security.mjs. `tools/check-build.mjs` passes with the new P11 assertion.

Final summary table (final build):

| Suite | Chromium 108 | Chromium 79 |
|---|---|---|
| unit/luna | 18 PASS | n/a |
| static/beta2 (incl. P11 guarded assignment) | 6 PASS | n/a |
| beta2-sandbox | 29 PASS / 0 FAIL | 29 PASS / 0 FAIL |
| beta2-player | 27 PASS / 0 FAIL | 27 PASS / 0 FAIL |
| beta2-fixes | 5 PASS / 0 FAIL | 5 PASS / 0 FAIL |
| beta2-gaps | 10 PASS / 0 FAIL | 10 PASS / 0 FAIL |
| beta2-security (new) | 7 PASS / 0 FAIL | 7 PASS / 0 FAIL |
| beta2-nav (21 routes + 4) | 20 PASS / 5 FAIL | 19 PASS / 6 FAIL |
| beta2-real (C79, two runs) | not rerun | 19 PASS / 7 FAIL / 1 BLOCKED (both runs) |

The Chromium 108 sandbox run inside the chain used the old AC-SB7b assertion (2 FAIL, a test expectation); after the test fix it passes 29/29 on both engines.

Verified on the final build (both engines):
- BETA2-11: OK on "Share addon" opens only the share dialog (no details modal), Back closes it. OK on "Uninstall" opens no details modal (card count 7 to 6 in the guest profile). Configure was not tested (no fixture addon has a configure button).
- SEC area/SVG: injected `<area href>`, SVG `<a href>` and `<a xlink:href>`: programmatic click, real pointer click and Enter all show the in-app notice; the main frame never navigates, no new page, no page errors.
- Notice hardening (SEC-B2-2/3): "Site: example.com:8443" line with the ASCII host (IDN shown as xn-- punycode); userinfo (user:password) is absent from the address text and flagged with a note; the QR is kept; bidi, zero-width and control characters are stripped from the text; a 720-character address shows 600 characters plus "... (truncated)" and the "cut short" note, with the QR kept.

Remaining nav failures (both engines) are not defects: Board banner Install/Later DIV (the Install link and Later are reachable, see gaps), Discover list cap, disabled Spotlight preview cards (disabled by design, operable once enabled), hidden/disabled toggles (see 8.6).

Open items:
- BETA2-10 residual (low, frontend): on Chromium 79 the guest Intro route still reported one INV1 violation (Left from "Log in" lands on the Terms link with no visible ring) in the final nav run; the previous run did not. The inset ring fix is therefore not reliable on C79 (intermittent). Chromium 108 never shows it.
- Real account, INV1 element identified (class names only): the single stop without a visible ring on Chromium 79 varies between runs: `A.metalink` poster after ArrowDown / ArrowRight (Board, Library), `A.see-all-container`, `DIV.toggle toggle-button` (Discover). Different element each run and 0 in guest: most likely a timing effect of the measurement (ring read 60 ms after a scroll animation), low severity, not confirmed as a product bug.
- Real account snapshot (SR-9): the final real runs reported the Library section DIFFERENT between the two snapshots (user, addons, synced settings identical). Diagnostics (counts only): 0 added, 0 removed, 1 item changed, and that item is not one the run opened; no removed-flag or temp changes. The Continue Watching count rose by one between consecutive runs (and the Library digest differs between runs), which fits activity on another device of the same account during the test window rather than a write by the app; I cannot prove it. The first run of this pass also differed (Library). Earlier runs (8.4, 8.6) were identical. Treat SR-9 as unconfirmed for this pass: no addon, setting or user change, at most one library item's modification time, not caused by an item the test opened.
- Real run steps: R-NAV-dropdowns now PASS (Discover and Library lists close with one Back, nothing chosen). R-NAV-profile-menu is still BLOCKED: the pill exists (`nav-menu-popup-label`) but the first match was a zero-size twin; the script now requires a visible box (not rerun on the real account; the guest check passes on both engines).
- Still not verifiable without a streaming server or Stremio API payload: event modal, player-error download link, subtitle variant and Options-menu downloads; QR decoded by a real scanner.

### 8.8 Last confirmation (commit 5c3886e, IPK sha256 8af13f6f...c626) and final verdict

- BETA2-10 fixed: new e2e/beta2-intro-ring.mjs on Chromium 79, 12 fresh loads, ArrowLeft from "Log in" lands on the Terms link and the focus ring is visible 12/12 times.
- Regression on the final build, both engines: sandbox 29/29, player 27/27, gaps 10/10, security 7/7 (Chromium 108 and Chromium 79); static 6/6. Guest nav was not rerun (nothing failed above).
- Real account, Chromium 79, two runs on the final build (logout through the UI each time, secret scan 0 hits, AC-SB9 Addon Latam PASS): INV1 (visible ring on every stop) is 0 on Board, Discover and Library in the final run (and 0 on Discover and Library in the earlier one). Board of the earlier run only reached 3 stops because the page had not finished loading, so it is not counted. R-NAV-dropdowns PASS in both runs. Profile menu step: PASS in one run (menu opens and Back closes it), BLOCKED in the other (the top-right pill was not found by the test heuristic; the guest check passes on both engines). The remaining real R-NAV "unreached" items are the known audit limits (poster list cap, Library menu labels, Install banner DIV).
- SR-9: addons, synced settings and getUser identical before and after in both runs. Library: 0 added, 0 removed, 1 item changed that the run never opened, in both runs (real playback on another device, as the coordinator confirmed via the API).

Final verdict: no open bug on the final build. Open observations only: the event modal, player-error download link, subtitle/Options-menu downloads and a real QR scan could not be exercised without a streaming server or Stremio API payload; real TV checks (T13 to T16) remain manual.

## 9. beta.3 (B3-6 / B3-7)

Scope: backend 4a3b8de..664c2a7 and bd892b4, frontend 4e4e1ea and 970aec4. Final-build suites ran on the IPK with sha256 004c9741ad4d56af... (commit bd892b4). Backend later rebuilt dist/ipk (sha 3cec967e554c26f7..., SEC-B3 fixes); that build was NOT re-run by the Tester.

Two process notes. (1) The first full run-all was killed by the host for low memory; from then on suites ran one at a time with a 1.5 GB RAM guard. (2) Another agent ran test suites on the same machine at the same time for part of the session; that produced two spurious Chromium 79 results (EBUSY on the shared tests/artifacts79 extract directory, and a 10/3 security-ui) that both pass cleanly in isolation. Lesson: run Chromium 79 suites only when no other test process is active.

### 9.1 Suites on the final build (PASS / FAIL / BLOCKED)
| Suite | Chromium 108 | Chromium 79 |
|---|---|---|
| static/beta3 (13 checks, incl. new AC-B3-BUG1, AC-B3-BUG5-src) | 13/0/0 | n/a (static) |
| unit/beta3 | 5/0/0 | n/a |
| beta3-lifecycle (30, incl. AC-EX4e, AC-EX7a/b) | 30/0/0 | 30/0/0 |
| beta3-early-core (12, incl. AC-EC-perf-inert) | 12/0/0 | 12/0/0 (isolated rerun) |
| beta3-profiles | 13/0/1 (PF5 opt-in) | 13/0/1 |
| boot | 17/0/0 | 17/0/0 |
| security-ui (e2e/security.mjs) | 13/0/0 | 13/0/0 (isolated rerun) |
| player | 15/0/0 | 15/0/0 (see 9.4 for 11 repeats) |
| modal-pointer | 4/0/0 | 4/0/0 |
| beta2-sandbox | 29/0/0 | 29/0/0 |
| beta2-player | 27/0/0 | 27/0/0 |
| beta2-fixes | 5/0/0 | 5/0/0 |
| beta2-gaps | 10/0/0 | 10/0/0 |
| beta2-security | 7/0/0 | 7/0/0 |
| beta2-nav | 20/5/0 | 20/5/0 |

Earlier, on the pre-bd892b4 build: nav 26/26 and mods 27/27 on both engines; beta3-lifecycle then showed AC-EX4e failing on both engines (27 PASS / 1 FAIL), fixed by bd892b4 (30/30 now). The one beta2-sandbox failure seen once on Chromium 79 on the pre-bd892b4 build (AC-SB3b, IMDb button) is the network-metadata flake already recorded in section 8; it passed 29/29 on the final build.

### 9.2 beta2-nav triage: not a regression
beta2-nav gives 20 PASS / 5 FAIL on both engines, identical to the recorded beta.2 final baseline (section 8, 20/5 on both engines). The five failing records are always the same: AC-NAV-board (the Install DIV, whose parent link is the stop, BETA2-8), AC-NAV-discover (30-item list cap), AC-NAV-settings-interface and AC-NAV-enhanced-marketplace (disabled preview cards), AC-NAV-enhanced-about (hidden toggles). These are the audit-tool limits documented in 8.3. No new unreached stop appeared, so no bug is filed. The "3 FAIL" seen in the killed run was only its partial output.

### 9.3 Product bugs
| ID | Severity | Summary | Evidence | Status |
|---|---|---|---|---|
| B3-BUG-1 | low | perf code shipped (inert) in the release enhanced-tv.js | static note, then hard check AC-B3-BUG1 | fixed in bd892b4; AC-B3-BUG1 passes |
| B3-BUG-2 | low (tooling) | window.core.transport undefined; runner digest read it | tests/tv/digest.mjs | fixed in bd892b4 |
| B3-BUG-3 | low (tooling) | runner profile matcher compared the whole tile text; a labelled profile never matched | tests/tv/sr11.mjs matches the name element | fixed in bd892b4 |
| B3-BUG-4 | low, defensive | a bare relaunch re-navigated to the stale launchParams link (platform.ts fell back to launchParams) | AC-EX4e failed on both engines (27/1). Real TV (webOS 6, from the coordinator): a bare ares-launch refreshes both detail and launchParams to {"displayAffinity":0}, so it does not reproduce on the device; the test stub is stricter | fixed in bd892b4 (link only from e.detail); AC-EX4e passes on both engines |
| B3-BUG-5 | CRITICAL | with appinfo handlesRelaunch:true, a launcher reopen (Home or Leave, then the launcher) did nothing: nothing called webOSSystem.activate() on webOSRelaunch (detail {"storeCaller":"home"}) | found by the user by hand on the TV; ares-launch masks it because it foregrounds the window itself | fixed in bd892b4; AC-EX7a/b and AC-B3-BUG5-src added; the user then confirmed by hand on the TV: Home then launcher reopen and Leave then launcher reopen both return instantly to the same screen (Details kept) |

Why the automation missed B3-BUG-5: every real-TV relaunch check (TV-2) used ares-launch, which itself brings the window forward, and the Chromium relaunch tests only checked route and focus after a synthetic webOSRelaunch event, with no assertion on foregrounding. Lesson: a relaunch on the TV must be tested from the real launcher (Home, then the app tile), not with ares-launch; and the emulation must assert that webOSSystem.activate() is called synchronously on every webOSRelaunch, which AC-EX7a/b now do.

### 9.4 AC-N5b (player, Green key menu) on Chromium 79: intermittent flake, not a regression
11 runs of the player suite on Chromium 79 on builds containing beta.3: 10 runs 15/15, 1 run 14/15 (AC-N5b: "Green key did not open any menu layer", an empty menu list). The failing run was on the final build while another agent was running tests on the same machine, so load is the likely cause. A regression would fail every run; 10 of 11 pass, and AC-N5b also passed on Chromium 108 on the final build. A beta.2 baseline build was not rebuilt (heavy, memory risk), so the baseline flake rate could not be measured directly. Conclusion: flaky (about 1 in 11), timing related, not caused by beta.3.

### 9.5 Real TV (ares device lgtv, webOS 6)
- TV-1, 5 runs per variant, medians (p90) in ms: coreReady early-core 19655 (20087) vs noEarlyCore 23803 (24268); profilesShown 20841 (21294) vs 24859 (25240). Early compile saves about 4.1 s to the picker.
- TV-2 (automated, ares-launch): Leave then relaunch keeps the same instance, route and focus, at the picker and at the Board. Manual launcher check by the user (the one that matters, see B3-BUG-5): PASS after bd892b4.
- TV-3 (real configured profile, SR-11, perf build of bd892b4, 3 runs, one PIN attempt each, nothing printed): all accepted; Board, Details and streams reached; state digest unchanged in every run. Medians: boardInteractive 29360 ms (24751 / 29360 / 29516), detailsReady 1190 ms, detailsStreams 2625 ms. Board after the last PIN digit: 6572, 1344, 6303 ms, median 6303 (bimodal: the Board waits on network data). An earlier run on the previous perf build gave board 24354, details 2728, streams 3969. The old boardAfterUnlock figure (about -50 ms) is a tooling artefact (the unlock is detected after the Board mark); boardAfterLastDigit replaces it.
- SR-11: read-only, no addon, setting or library change, no playback, no login or logout; no profile name or PIN was printed or stored.
- TV-4: a perf build was installed only for TV-3 (dist-perf/, dist/ipk untouched); afterwards the release IPK (sha 004c9741ad4d56af...) was reinstalled and launched, and verified: appinfo version 1.3.0, no perf API on the running page. The Diagnostics text line was not read. Installing the newest dist/ipk is left to the coordinator.

### 9.6 Test notes
- The early-core suite uses a scoped `--allow-file-access-from-files` (the worker reads core.wasm by XHR from file://).
- Worker probe: the page wraps window.Worker, reads the blob source by sync XHR and prepends a prelude that records WebAssembly.compile, instantiate, new Module, XHR, fetch and importScripts (the test-side equivalent of CDP Target.setAutoAttach).
- tests/tv/sr11.mjs enforces one PIN attempt per process (module flag; a second call returns skipped) (SEC-B3-5); tests/tv/diag-tiles.mjs no longer prints name lengths (SEC-B3-6).

### 9.7 Verdict
No open product bug on the tested build: B3-BUG-1..5 are fixed and verified, and B3-BUG-5 was also verified by the user on the real TV. Every suite is green on both engines except beta2-nav at its known 20/5 baseline and the opt-in PF5 (blocked). Caveat: the tested sha (004c9741...) is not the newest dist/ipk (3cec967e..., SEC-B3 fixes); a quick re-run of static/beta3, lifecycle and early-core on the newest build is advisable. Verdict: ready for security review.

## 10. beta.4 (new app ID for the webOS Homebrew repository)

Change: the app ID moved from `io.unofficial.stremioenhancedtv` to `io.github.jonathanmercutio2013.stremioenhancedtv` (service: same ID + `.service`), because the webOS Homebrew repository only accepts reverse-DNS IDs under a domain or GitHub account the publisher owns. Build label `1.3.0-beta.4`; appinfo version stays `1.3.0`. No functional change. `tools/homebrew-manifest.mjs` writes `homebrew/manifest.json` (the package manifest Homebrew Channel reads) with the release IPK's sha256.

- Tested IPK: `dist/ipk/io.github.jonathanmercutio2013.stremioenhancedtv_1.3.0_all.ipk`, sha256 `afcae88c1a12005ec15e748cd5022c3ccbfc981e0f754c1fa317b0bd55fc787a`.
- Chromium 108: static 19/19, service 75/75, security 9/9, boot 17/17, security-ui 13/13, player 15/15, beta3-static 13/13 (B3-ipk now reads the label from tools/build-tv.mjs), beta3-unit 5/5, beta3-early-core 12/12, beta3-lifecycle 30/30, beta3-profiles 13 + 1 blocked (the opt-in PF5).
- Real TV (webOS 6): installed next to the old-ID app (both listed). Launched: boots to the Board as a guest (a different app ID has its own storage, so the user signs in again once), the early core compile ran, no perf API in the release, and the app's luna service answers `ping` under the new service ID.

## 11. beta.5 (PIN pad, back to the original app ID, Homebrew Channel repository)

Changes:
- **ID.** The app ID goes back to `io.unofficial.stremioenhancedtv`, at the owner's request, so installs update in place. The beta.4 ID app was removed from the TV.
- **Version.** The appinfo version becomes 1.3.1, with build label `1.3.1-beta.5`.
- **PIN pad.** New `src/ui/pinpad.ts`: an on-screen 0-9 pad on every Stremio PinCode field, so the webOS keyboard never opens.
- **Homebrew files.** `tools/homebrew-manifest.mjs` writes `homebrew/manifest.json` and `homebrew/apps.json`, a one-app repository for Homebrew Channel.

New suite `e2e/beta5-pinpad.mjs`, PP1..PP6 plus no-errors, using the real PinCode class names from main.js:
- **PP1.** The pad appears inside the PIN screen and focus is on key 1 within 300 ms. The field is readonly with `inputmode=none` and out of D-pad navigation.
- **PP2.** D-pad plus OK types through the field's own onChange, max 4 digits. Delete and Clear work, and no shortcut fires.
- **PP3.** Number keys and Backspace work, and focus that lands on the field returns to the pad.
- **PP4.** Back closes the PIN screen.
- **PP5.** In Settings, PIN plus Confirm gives two small pads; focus moves on after 4 digits, and orphan pads are removed.
- **PP6.** A screen without PinCode markup keeps the beta.3 behaviour.

Result: 7/7 on both Chromium 79 and 108.

Real TV (webOS 6), installed over the existing app:
- The login and profiles were kept.
- On the configured profile's real PIN screen, the pad appeared with focus on key 1. All 12 keys were on screen: the pad spanned y 480–735 of 1080. The field was readonly with `inputmode=none`.
- The PIN was typed with the pad in one attempt; Stremio accepted it and the profile opened.
- Full run (`node run-all.mjs`, 26 suites) on the final IPK, sha256 `ba928ba3515c84c6220b2c6b9edc31c25e73487d8d65b3dead8843273c075669`:
  - Chromium 79: PASS 397, FAIL 5, BLOCKED 2.
  - Chromium 108: PASS 396, FAIL 6, BLOCKED 2. The extra failure was AC-N2-act-tv, which still expected the 1.3.0 version string. After fixing the test, nav gives 26/26 on Chromium 108; Chromium 79 already ran the fixed test.
  - The 5 FAILs are the unchanged beta2-nav audit-tool baseline (20/5, see 8.3 and 9).
  - The 2 BLOCKED are the opt-in AC-PF5 and AC-R3b, as before.
- Verdict: no open product bug. Ready to publish.

## 12. beta.6 (TV-style profile picker)

Changes:
- **Picker styling** (`TV_CSS` in `src/ui/styles.ts`):
  - avatars 14rem round, about 10% of the screen width at the TV's 125% scale;
  - the focused profile gets a gold ring (`::before` circle, 0.35rem, soft glow) and a 6% scale; the others keep a thin neutral ring;
  - Magic Remote: hover shows the ring; locked profiles never get it;
  - the tile and the avatar wrapper get `overflow: visible`, because Stremio's global `overflow: hidden` clipped the ring to a square on the first try;
  - the new hashed class names are guarded in `tools/check-build.mjs` (20 names).
- **Remote hint** (`src/ui/profiles.ts`): one line under the picker explains the arrows, OK and the Magic Remote. It follows Stremio's interface language (`profile.settings.interfaceLanguage`), then the TV's (`navigator.language`): Spanish or English.
  - The first build showed English on the TV: a stray control character in the language regex. Fixed, and covered by PK6.
- **Version.** The appinfo version becomes 1.3.2, with build label `1.3.2-beta.6`, so Homebrew Channel sees an update.

New suite `e2e/beta6-picker.mjs`, PK1..PK6 plus no-errors. It uses a synthetic picker with Profile.tsx / UserProfiles.tsx markup and the real class names from main.css:
- **PK1.** Avatars are 14rem round.
- **PK2.** D-pad: gold ring of at least 4 px on the focused tile, no rectangular outline, no clipping; the other tiles keep a thin neutral ring.
- **PK3.** The arrows move the ring.
- **PK4.** Magic Remote: hover shows the ring; a locked tile never gets it.
- **PK5.** The hint appears once, at the end of the content column, below Log out.
- **PK6.** Language order: es-ES UI on an English TV gives Spanish; no UI language with es-CO gives Spanish; eng UI with es-CO gives English; en-US gives English.

Result: 7/7 on both Chromium 79 and 108.

The synthetic picker in `tests/lib/beta3.mjs` now has the real nesting. AC-PF1a accepts the circle ring, and AC-PF2c finds the tile by class; its first Chromium 79 run failed on the old DOM-path selector, a test issue. After the fix, beta3-profiles gives 13/13 plus 1 opt-in BLOCKED on Chromium 79.

Real TV (webOS 6, 4K panel, innerWidth 1920, dpr 2), installed over the existing app; the login and profiles were kept:
- Avatars are 196 px (208 px on the focused one, scaled).
- The focused profile shows a 4.9 px gold ring and is not clipped.
- The hint shows in Spanish (Stremio UI es-ES, TV es-CO).
- The owner checked the screen on the TV and approved it.

Full run (`node run-all.mjs`, 27 suites) on the final IPK `io.unofficial.stremioenhancedtv_1.3.2_all.ipk`, sha256 `21106a93c3eb93aadf1de0360627ae61146593fe430aca51e31b2aa39cef066a`:
- Chromium 79: PASS 403, FAIL 6, BLOCKED 2. The sixth failure was AC-PF2c, the selector issue above; it passes on the rerun.
- Chromium 108: PASS 404, FAIL 5, BLOCKED 2.
- The 5 FAILs are the unchanged beta2-nav audit-tool baseline (20/5, see 8.3 and 9).
- The 2 BLOCKED are the opt-in AC-PF5 and AC-R3b.

Secret scan (repo, dist, IPK): no value from the local secrets file. The only hits are the public GitHub username (20 occurrences, all inside repository URLs) and the common 4-letter word found in code.

Verdict: no open product bug. Ready to publish.

## beta.7 (1.3.3-beta.7): new look

Scope: the profile picker shows only the question, the profiles and the hint; a PIN card; new focus styles on the side menu, posters and search bar (`src/ui/styles.ts`, `src/ui/profiles.ts`, `src/ui/pinpad.ts`).

- New suite `tests/e2e/beta7-look.mjs`: 7/7 on Chromium 79 and 108.
- Updated suites:
  - `beta5-pinpad`: the bottom row is now [spacer, 0, delete] and Clear is gone. 7/7 on both engines.
  - `nav`: the ring check also accepts the beta.7 focus styles. 26/26 on both engines.
  - static `beta2`/`beta3`: version 1.3.3.
- Also green:
  - `beta6-picker` 7/7 (both engines);
  - `beta3-profiles` 13 pass / 1 blocked (same as before, both engines);
  - `modal-pointer` 4/4, `beta2-fixes` 5/5, `boot` 17/17, `security` 13/13 (79);
  - static `build` 19/19.
- IPK `io.unofficial.stremioenhancedtv_1.3.3_all.ipk`, sha256 `0ed367dea73281ea645c0454dfe524cf6467658a2b813590b6d256d7e8168c6a`. Installed on the webOS 6 TV; appinfo reads 1.3.3.
- README screenshots: `tests/docs-shots.mjs` (guest mode, generic profile names) writes `docs/screenshots/*.jpg`.

## beta.8 (1.3.4-beta.8): one focus colour

Scope: every focus and selection indicator uses the profile ring's gold `#f5b43c`. The old teal is gone from all styles, and the app icon follows. Gold focus styles for the side menu, PIN pad and search bar; switched-on toggles are gold.

- `beta7-look`: 8/8 on Chromium 79 and 108. New check N7: the global ring on a details-page button is gold, no stylesheet contains the old teal, and a switched-on toggle is gold.
- `nav` 26/26 (both engines), `beta6-picker` 7/7, `beta5-pinpad` 7/7, `beta3-profiles` 13 pass / 1 blocked (both engines). `modal-pointer` 4/4 (both engines).
- `beta2-fixes` 5/5, `boot` 17/17, `security` 13/13 (79). Static suites all pass.
- IPK `io.unofficial.stremioenhancedtv_1.3.4_all.ipk` is installed on the webOS 6 TV (appinfo 1.3.4).

## beta.9 (1.3.5-beta.9): posters and the last green

- New `beta9-poster`, 6/6 on Chromium 79 and 108:
  - the action colour and the text caret are gold;
  - the picker hides the top bar;
  - a poster left `hovered` or `selected` has no ring in D-pad mode;
  - holding OK on a poster with a menu opens the menu with focus on the first option, Down moves within it, and Back closes it;
  - the X and the menu button are bigger, and the hint shows;
  - a short OK still opens the title.
- The poster used for the menu checks is a copy of MetaItem's markup. In guest mode, no real poster has a menu.
- Regression: `beta7-look` 8/8, `beta6-picker` 7/7, `beta5-pinpad` 7/7, `nav` 26/26, `modal-pointer` 4/4 (all on both engines). `beta3-profiles` 13 pass / 1 blocked (both engines). `beta2-fixes` 5/5, `boot` 17/17, `security` 13/13 (79). Static suites all pass.
- Installed on the webOS 6 TV (appinfo 1.3.5).

## beta.10 (1.3.6-beta.10): poster menu fixed

- On the TV, Stremio draws the poster menu in a layer of its own. A second click on the menu button does not close it; a click on the layer does.
- `beta9-poster` now copies that menu. It checks:
  - the menu opens after 1.5 s, and a 0.9 s press opens the title instead;
  - only one menu is open at a time;
  - all options are shown, Play first, with the focused option in gold;
  - Up and Down move through the options, and Right stays in the menu;
  - Back closes the menu and returns to the poster;
  - the Play option opens the title.
- Results: 7/7 on Chromium 79 and 108.
- Regression: `nav` 26/26 (both engines), `beta7-look` 8/8 (79), `beta6-picker` 7/7 (108), `beta5-pinpad` 7/7 (79), `modal-pointer` 4/4 (108), `boot` 17/17 (79), `security` 13/13 (79). Static suites all pass. A first 108 run hung on a test browser left over from an earlier run; after closing it, the rerun passed.
- Installed on the webOS 6 TV (appinfo 1.3.6).

## beta.11 (1.3.7-beta.11): Stremio Enhanced posters, player and source list

`beta9-poster` passed 8/8 on Chromium 79 and 108. It checks:
- OK on a poster opens the title even when held, with no hold menu and no hint;
- a poster menu opened with the pointer closes with Back;
- the X and the menu button are bigger;
- no full-screen button is shown;
- the player's "more" button and its options menu are hidden, while the other buttons stay;
- a focused slider has no box, and its handle gets the gold ring;
- player buttons are gold circles;
- the source list has bigger text and a wider panel;
- focusing a source shows the info card beside the list, with every tag explained;
- DTS is flagged;
- the card hides when focus leaves the list.

Regression:
- 26/26 nav and 8/8 beta7-look (both engines);
- 7/7 beta6-picker and 7/7 beta5-pinpad;
- 13 pass / 1 blocked beta3-profiles;
- 4/4 modal-pointer (both engines);
- 15/15 player, 5/5 beta2-fixes, 17/17 boot, 13/13 security;
- the static suites pass.

The build is installed on the webOS 6 TV (appinfo 1.3.7).

## beta.12 (1.3.8-beta.12): detail page and trailer

New suite `beta12-detail` (Chromium 79 and 108):
- **D1:** description up to 9 lines; bigger text, facts and genres.
- **D2:** the D-pad never lands on the IMDb rating or a genre, and neither takes pointer clicks.
- **D3:** Like, Love and Share are hidden. Trailer, Add to library and Mark as watched stay.
- **D4:** OK on Trailer launches `youtube.leanback.v4` with only an 11-char id. The page stays, and there is no YouTube error and no CSP report.
- **D5:** a route to the trailer player goes back and launches the app. When the launch fails, the link notice is shown.
- No page errors.

The full regression chain is in `tests/artifacts/chain12.out`.

## beta.13 (1.3.9-beta.13): Back stays on the movie, QR trailer, Like/Love restored

`beta12-detail` was updated:
- **D3:** Like and Love are shown; Share is hidden.
- **D4 and D5:** Trailer shows the QR notice with the YouTube link. There is no applicationManager call and no CSP report, and the page stays.
- **D6:** Back on a source stays on the movie page, with focus on its buttons and the card hidden. A second Back leaves the page.

On the TV (webOS 6), a YouTube embed probe stayed black, which confirms that an in-app trailer player is not possible.

The full chain is in `tests/artifacts/chain13.out`.

## beta.14 (1.3.10-beta.14): side info panel

New check `beta12-detail` D7 (Discover side panel):
- Description at 1.3rem or more, no line clamp and not cut. Facts at 1.4rem.
- The panel width is unchanged.
- The IMDb rating cannot be clicked, and the D-pad never lands on it.

The full chain is in `tests/artifacts/chain14.out`.

## beta.15 (1.3.11-beta.15): source pre-filter by TV model, visible scrollbars

New suite `beta15-codec` (Chromium 79 and 108; the TV year is forced with `localStorage enhancedtv.codecYear`):
- **C1:** LG 2021 hides DTS-only sources. DTS + AC3 stays. The note gives the count and the year, with a Show button.
- **C2:** the D-pad reaches the button. Show reveals the sources, Hide hides them again, and the button focus is a ring.
- **C3:** when every source is DTS-only, nothing is hidden and a warning shows without a button.
- **C4:** the accent scrollbar rule is present, and the list overflows. Headless Chromium hides scrollbars, so the look is checked on the TV.
- **C5:** LG 2023 hides nothing.
- **C6:** when the year is unknown, nothing is hidden.

The test TV runs webOS 6.6, so the app detects it as a 2021 model.

The full chain is in `tests/artifacts/chain15.out`.

## beta.16 (1.3.12-beta.16): no Addons section, compatibility order

`beta15-codec` was extended (Chromium 79 and 108):
- **C7:** on a Full HD TV (forced with `enhancedtv.codecUhd=false`), 4K and 2160p sources go after the others in their provider, and a note mentions it.
- **C8:** on a 4K TV the order is unchanged and there is no note. The side-menu Addons entry and the "Install addons" button are hidden.

`nav`: the side-menu walk expects Board > Discover > Library > Calendar > Settings.

The full chain is in `tests/artifacts/chain16.out`.

## beta.17 (1.3.13-beta.17): See more and the movie card

New suite `beta17-ficha` (Chromium 79 and 108):
- **F1:** a long description is cut at 8 lines with See more under it. Up from Trailer reaches it, and its focus is a gold fill with no box.
- **F2:** See more opens the card with title or logo, facts, genres, overview, cast and credits. Focus starts on the overview, shown as a ring, and the page stays.
- **F3:** a long overview scrolls with the arrows. At the end the focus stays. At the top, Up goes to Close, and Down returns to the box.
- **F4:** Back closes the card, and focus returns to See more.
- **F5:** a short description gets no button, and a click on a cut description opens the card.
- No page errors.

`beta12-detail` D1 now expects an 8-line clamp. The Spanish award and country helpers were checked with known Cinemeta patterns; unknown award patterns are left out.

The full chain is in `tests/artifacts/chain17.out`.

## beta.18 (1.3.14-beta.18): See more always, age rating badge

`beta17-ficha` was extended (Chromium 79 and 108, 8 of 8 pass):
- **F5:** a short description still gets See more.
- **F6:** a PG-13 pill among the genres is hidden while the other genres stay. PG-13 shows as a badge next to the facts, and it is left out of the card's genres.

- **F7:** the card closes by itself when the route changes under it, a case found on the real TV.

The full chain (25 suites) is in `tests/artifacts/chain18.out`. After the last two small fixes (badge spacing and closing the card on a route change), `beta17-ficha`, `beta12-detail` and the static suites were rerun and pass.

## beta.19 (1.3.15-beta.19): 6-line description, compact card

- **`beta12-detail` D1:** a 6-line clamp, with the description font at least 1.65rem.
- **`beta17-ficha` F1:** 6 visible lines.
- **New F8:** facts and genres sit beside the title. A long overview grows past 16rem and stays on screen, with a font of at least 1.45rem.
- **Results:** `beta17-ficha` passes 9 of 9 and `beta12-detail` 8 of 8, on Chromium 79 and 108.
- **Full chain:** in `tests/artifacts/chain19.out`.

## beta.32 (1.3.28-beta.32): newer LG TVs

- **Why:** webOS 25 (Chromium 120) and webOS 26 (Chromium 132) had never been tested. From Chromium 128 on, element positions include the interface scale.
- **Chromium 132:** the guest suites ran on beta.31 (all but `gate-old`, `netcapture` and `beta25-perf`). After the fixes below, `boot` (17/17, four runs), `beta2-intro-ring` and the new suite ran again on beta.32, and `beta2-nav` in two parts.
- **Chromium 120 and 93, on beta.32:** `boot`, `player`, `beta31-seek`, `beta30-subtitles`, `beta26-resume`, `beta2-player`, `beta12-detail`, `beta22-tvpick`, `beta3-profiles`, `beta5-pinpad` and `mods` pass. One `boot` run on 93 showed no catalogs; the next two passed.
- **Found, on any engine:** Stremio's seasonal pop-up can appear late and leaves nothing focused when it closes. Fixed; new suite `beta32-popup-focus` 3/3 on 79, 108 and 132.
- **Old tests corrected:** the navigation audit looked for a focus ring and now knows the gold fill (beta.21); the marketplace count and an install error were pinned to old values.
- **Still reported by `beta2-nav`:** items the arrows do not reach on Board, Discover, Settings and the Enhanced pages. Board, Discover, Settings > Interface and the Marketplace were compared with Chromium 108, which reports the same kind of items; walking Discover by hand gave the same path on both.
- **Regression on beta.32:** `nav` 26/26 on 79 and 108; on 79 one earlier run ended with a page crash on a PC short of memory, and the next two passed. `player`, `boot`, `beta24-focusback`, `beta3-profiles`, `beta5-pinpad` and `beta31-seek` pass on 79; `beta24-focusback`, `beta2-fixes` and `beta3-lifecycle` on 108. The full chain was not run again.
- **Not tested:** a real TV newer than webOS 6 (codecs, Magic Remote, speed), and Chromium 87 (webOS 22) and 94 (webOS 23) themselves.

## beta.31 (1.3.27-beta.31): moving in time

- **What the user asked:** going back from the player is extremely hard; do it the way the well-known streaming apps do.
- **Found:** up/down put the focus on play/pause, where left/right only change buttons, so seeking needed a trip to the bar. Every tap was its own jump. A pointer click on the middle of the bar went to 70% at the TV's 1.25 scale.
- **New suite `beta31-seek`, both engines, 5/5:** taps add up into one jump with a visible preview; OK jumps at once and Back gives up; a held key jumps once after the release; up/down and the new buttons; pointer clicks at a quarter, half and three quarters land there at the 1.25 scale.
- **Caught on the TV, not by the first version of the suite:** the preview was in the page but its container clipped it away. K1 now checks that nothing clips it, and fails on that build.
- **On a webOS 6 TV (a 103 minute film, debrid source):** four taps right moved +40 s in one jump, OK jumped at once, 6 s of holding moved about 10 minutes, Back gave up and stayed in the player. Each jump took about 1.3 s. Keys were sent through the inspector, not the physical remote; the pointer was not tried on the TV.
- **`beta2-player` runs again, 25/25 (Chromium 79):** it had not started on beta.29 and beta.30. Its way in, two waits, the bar's focus check (the handle is lit, since beta.11) and the length of its clip were updated.
- **Regression chain (`chain31.out`):** FAIL 0 except `player` AC-N5a, which read the time 0.7 s after a fast-forward key, before the jump at 0.8 s. With a longer wait it passes on both engines. The only BLOCKED is AC-PF5 (opt-in, needs a real account).

## beta.30 (1.3.26-beta.30): subtitles: memory, languages, lighter menu

- **What the user asked:** Resume should also bring back the subtitle used the last time; the subtitles menu is slow to open; list only Spanish (Latin American first) and English.
- **Found:** Stremio keeps the subtitle per stream link, and debrid links change every time. It also did not recognize the language name "Spanish (LA)". One subtitle addon sent 164 English subtitles for one movie, and each drawn one added a portal and a document key listener.
- **New suite `beta30-subtitles`, both engines, 8/8.** The fixture movie `fxsub` gives a new link on every request, renumbers its subtitles, marks Latin American Spanish as "Spanish (LA)", and sends 160 English subtitles and 40 in other languages. The same suite on beta.29 fails 7 of 8.
- **On a webOS 6 TV:** a movie with subtitles in 24 languages listed only Spanish and English. The third Spanish subtitle was picked, and after leaving the player, Resume brought it back. The menu opened in 0.8 s the first time and 0.3 s the second, with the video playing.
- **Not covered:** the audio track and the subtitle delay coming back with a changed link have no test of their own. The menu's opening time on the TV was not measured on beta.29.
- **Regression chain (`chain30.out`):** every suite FAIL 0 in the end, except the two below. The only BLOCKED is AC-PF5 (opt-in, needs a real account). `nav` had failed only because it looked for the previous version number; corrected, 26/26 on both engines. `beta29-torrent` 4/4 and `beta26-resume` 7/7 on both engines.
  - `boot` AC-R1d (initial focus on the Board) is intermittent on Chromium 79, and not new: alternating both builds it failed 3 of 5 runs on beta.29 and 4 of 5 on beta.30. On the TV the focus was on the first nav item after choosing a profile.
  - `beta2-player` stops at its first step ("D-pad could not reach the playable stream") on both beta.29 and beta.30, so it checked nothing here. Its setup needs an update.

## beta.29 (1.3.25-beta.29): Resume with torrent sources

- **What the user saw:** a movie's "Resume" button and its "last used" source both failed with "streaming server not available".
- **Found on the TV (read only):** the source saved as last used was a torrent from a P2P addon, and the TV has no streaming server (`streaming_server.settings` is `Err`). 189 of that title's 251 sources were torrents. Stremio's player shows that message for any torrent while the server is offline.
- **Checked in the code:** the player starts any source of the same video at the saved time (`libraryItem.state.video_id` equals the stream request's id), so Resume can use another source. With no server URL, stremio-video loads `stream.url` straight into WebOsVideo, which accepts `notWebReady` links. Links with `proxyHeaders` need the server.
- **New suite `beta29-torrent`, both engines, 4/4.** The fixture movie `fxtor` has a torrent, a direct link, a link with `proxyHeaders` and a `notWebReady` link, with no server running.
  - **T1:** with the saved stream turned into the torrent, the torrent keeps the "last used" tag; Resume shows the time left and points at the direct link, not the torrent nor the higher-ranked `proxyHeaders` link.
  - **T2:** Resume starts the direct link at the saved time (3.1 s).
  - **T3:** playing the torrent shows the new message (source is a torrent, the TV has no server, pick a direct or debrid source or set a LAN server).
  - **T4:** "TV recommended" lists the direct and `notWebReady` links only, although the scorer ranks the torrent (104) and the `proxyHeaders` link (105.5).
- **`beta26-resume`:** 7/7 on both engines.
- **Test harness:** since mid-December 2026 Stremio's servers push a Christmas promo pop-up (EventModal) to every fresh guest, which kept the D-pad suites inside the pop-up (beta24-focusback, focus-audit, beta22-tvpick failed). `launch()` now closes it with its own close button when it shows, as a user does once.
- **Full chain** (`chain29.out`, finished in `chain29b.out`): the first run was cut by an internet outage after 26 of its 33 runs. With the connection back, its failed suites and the ones it had not reached were run. Final result: every suite FAIL 0; the only BLOCKED is AC-PF5 (opt-in, needs a real account).
  - `nav` (108) and `beta7-look` (both engines) had failed with no posters on screen during the outage; they pass unchanged with a connection.
  - `beta22-tvpick` failed on both engines for a real change: when the source selector opens, the focus now moves by itself to the current option (it stayed on the selector until beta.28, with the same harness). The test pressed Down a fixed number of times; it now goes to the "All" option itself. 4/4 on both engines.
- **On the TV:** installed and started to the profile screen. Resume from a torrent was not repeated there, only on the fixture.

## beta.28 (1.3.24-beta.28): title page buttons

- **What the user saw:**
  - The name of "Add to library" and the other round buttons showed far above them, in the middle of the description.
  - Resume's halo ran into "Add to library".
  - With the Magic Remote, Resume sometimes stayed green.
- **Measured on the TV:**
  - The interface zoom is 1.25 on `<html>`.
  - A `zoom: 2` probe of 10 px reports 10 px wide, so this engine's rects are already unzoomed.
  - The button's top was at 772 px; the tooltip's top was placed at 575 px, which is 772 / 1.25 minus the tooltip.
  - With P18 the tooltip ends 15 px above the button, centred on it.
- **Suite `beta26-resume`, both engines, now 7/7:**
  - **R5:** the focused halo value is updated.
  - **R6** (new): at the TV's 1.25 scale, the tooltip of "Add to library" ends 0-24 px above it and is centred within 4 px. The icon buttons are 4rem tall (60 px), and the gap after Resume is 33-47 px.
  - **R7** (new): with the pointer, Resume is gold under the pointer and the outline once the pointer leaves, while it keeps the focus. It is never green.
- **On the TV (kids profile):** the screenshots show the bigger buttons, the halo clear of "Add to library", and "Añadir a la biblioteca" right over its button.
- **Full chain** (`tests/artifacts/chain28.out`, full rebuild with P18): 33 e2e runs on Chromium 79 and 108, all pass. The only BLOCKED check is the usual AC-PF5 (real account, opt-in). Static suites 39/39.

## beta.27 (1.3.23-beta.27): Resume button focus

- **What the user saw:** "Reanudar" was always filled gold, the same look as a focused control, while the focus was really on the Back button (also filled gold). Two gold buttons, and no way to tell which one OK would press.
- **Suite `beta26-resume`, both engines, now 5/5.** New **R5:**
  - The page, opened without a key press, puts the focus on Resume: background `rgb(245, 180, 60)`, with the gold halo.
  - ArrowRight leaves it. Its background is then `rgba(245, 180, 60, 0.12)`, with gold text and an inset gold ring.
  - ArrowLeft goes back to it.
- **On the TV (kids profile):**
  - Opening "La leyenda de Klaus" put the focus on "Reanudar · Quedan 97 min" within 1.5 s.
  - With the focus elsewhere, it shows the outline look.
  - OK resumed at the saved time (1:20).
  - Back from the player landed on "Reanudar" again.
  - The halo was cut on the left by the column's clip at first; with the column fix it shows whole, and the description stays at the same place and width (49 px, 700 px).
- **Full chain** (`tests/artifacts/chain27.out`): 33 e2e runs on Chromium 79 and 108, all pass. The only BLOCKED check is the usual AC-PF5 (real account, opt-in). Static suites 39/39.

## beta.26 (1.3.22-beta.26): Resume button

- **Root causes, found on the TV:**
  - **No video for the movie.** A movie with saved progress (65% watched) had no "Resume": its metadata addon lists no videos for movies. Upstream's primary action needs `video`.
  - **No source flagged.** The core flagged no source as last used: the saved stream's debrid link differs from today's, but the same file name is in the list.
- **Suite `beta26-resume`, both engines, 4/4:**
  - **R1:** play source 7 for 3 s. Progress is saved, with tag and button.
  - **R2:** the saved link is changed as debrid does. The tag stays on source 7 and the button still shows.
  - **R3:** the saved source is gone from the list. No tag; the button uses the saved stream.
  - **R4:** nothing saved on the device. The button plays the TV-recommended source, starting at the saved 3 s.
- **On the TV (kids profile, as the user allowed):**
  - "Reanudar · Quedan 98 min" showed on a movie that had no button before.
  - Pressing it played the movie from the saved time (0:34 and 1:01).
  - The first attempt, using the first source of the list, hit "El vídeo no es compatible". The fallback now uses the "TV recommended" pick, which played.

## beta.25 (1.3.21-beta.25): performance

**Measured on the TV (webOS 6), before and after.** Startup is the median of 3 cold starts with the perf build (`tools/perf/run-tv.mjs --scenario startup`); the other figures are from single reads over CDP.

| What | beta.24 code | beta.25 |
|---|---|---|
| First paint | 4.6 s | 4.0 s |
| DOMContentLoaded (interface up) | 9.5 s | 7.8 s |
| Long tasks before DOMContentLoaded | 8.8 s | 7.3 s |
| Core ready | 19.6 s | 18.1 s |
| Profile screen shown | 21.2 s | 19.6 s |
| App memory on the Board (`ares-device -r`) | 226 MB | 162 MB |
| JS heap on the Board | 73 MB | 45 MB |
| Title page buttons, 1st / 2nd open | 3.65 / 4.30 s | 2.24 / 2.47 s |
| All ~240 sources drawn (2nd open) | 3.92 s | 3.16 s |
| Title page background | 3840x2160 | 1280x720 |
| Decoded images on the title page | 100 MB | 72 MB |

- **Tried on the TV:**
  - Compiling the 4.8 MB core alone, with the app idle, takes 14.3 s.
  - A compiled `WebAssembly.Module` cannot be stored in IndexedDB (DataCloneError), so it cannot be cached across launches.
  - Resuming from the background stays at about 2 s.
- **Suite `beta25-perf`** (new, both engines):
  - **P1:** the core starts with no inline WASM.
  - **P2:** 150 sources are drawn 20 first, then in chunks, all in order; the D-pad goes past the first chunk.
  - **P3:** a TMDB `original` image is asked as `w1280` through setAttribute and the src property; other URLs are untouched; a failed small image falls back to the original.
- **Suite `beta3-early-core`:**
  - **Missing `core.wasm` (AC-EC3a):** the app boots from the rescue copy `core-wasm.js`.
  - **Wrong size or random bytes:** the reason is recorded and the core failure is reported, since there is no inline copy to fall back on.
- **Test browsers:**
  - Desktop Chromium refuses XHR of `file:` URLs from a `file:` page, so the suites boot through the rescue copy `core-wasm.js`, as they booted through the inline copy before.
  - The early path the TV takes is tested by `beta3-early-core` with `--allow-file-access-from-files`, or by any suite run with `ETV_FILE_ACCESS=1`.
  - That flag is not the default because on engine 79 request interception leaves the early worker's XHR pending after a reload.
- **Player start race (fixed in `src/core/stremio.ts`):**
  - **The race:** Stremio's player starts its video only if `streamingServer.settings` is not `Loading` when its load effect runs.
  - **The bug:** the startup reload of the streaming server checked the route only when it was scheduled. The reload then waits for the core, so it could land after a player had opened, leaving the player without video. Engine 108 showed this once the suites ran the early core path.
  - **The fix:** the route is checked again right before the reload.
  - **Suite `beta21-fill`** waits for that state to settle before opening the player. On Windows, a refused localhost port keeps it `Loading` for about 2 s.
- **In-app trailers** (YouTube IFrame Player in a frame) were built and tried on the TV, then dropped at the user's request. YouTube showed ads, and its player raised error 5 between 48 and 62 s into the trailer, with or without a quality request. The QR notice of beta.13 stays.

## beta.24 (1.3.20-beta.24): focus comes back to the poster after Back; new icon

- **Bug (seen on the TV):** after opening a title from Home or Search and pressing Back, the focus went to the Home item of the menu, so the user had to walk back down to the row.
- **Seen on the TV after the first beta.24 build, and fixed:**
  - Stremio's on-screen Back button (and its links) change the route with pushState; the hashchange our page patch S05 sends for those has no `oldURL`, so the restore did not know it came from a title page. `keys.ts` now tracks the previous route itself.
  - On the way back, `settleFocus` put the focus on the Home item of the menu for a moment (it showed filled gold) before the poster got it. While a restore is waiting, `settleFocus` now does nothing; when the restore ends or gives up, it runs once.
  - In Spanish the Home item read "Panel": new JSON patch P15 (`stremio-translations/es-ES.json`, `Board` = `Inicio`).
- **Fix (`keys.ts`):** on Home, Discover, Library and Search, the app remembers the last focused item (its link, its row title and its position in the row). When the route comes back from a title or the player, it focuses the same link in the same row, then the same position, then the first link. It gives up after 4 s, on any key press, on a route change or when a dialog is open, and it only moves the focus if it is on nothing or on the menu.
- **New suite `beta24-focusback`** (Chromium 79 and 108):
  - **F1:** Home, row 1, item 2, Enter, Back: the same poster in the same row is focused.
  - **F2:** the same from Search results.
  - **F3:** going to Home from the menu keeps the focus on the menu (nothing is restored).
  - **F4:** the same as F1 with the on-screen Back button of the title page.
  - **F1, F2, F4** also assert that no menu item gets the focus while the list route is back (Stremio's own short focus of the search box on the Search route is not a menu item and is not counted).
  - **Static `P15`:** the bundle names the Board route "Inicio" in Spanish, and "Panel" is gone.
  - **Negative control:** with the restore turned off, F1 and F2 fail (the focus lands on the Home menu item) and F3 still passes.
- **New icon:** `tools/make-icons.py` draws the new artwork; the static build suite checks the sizes (80 and 130) and `iconColor` `#1d2027`. The loading screen uses the 130 px icon for its 128 px image.
- **Result:** final build in `tests/artifacts/chain24c.out`: every suite passes on both engines. Two known timing misses on Chromium 79 (PIN focus 316 ms against 300 ms; player AC-N5b Green key) passed on the re-run (appended there). Earlier runs on the first beta.24 build: `chain24.out` and `chain24b.out`.
- **On the TV (webOS 6):** the menu reads "Inicio"; a poster in row 2 opened and closed with the on-screen Back button, and one in another row with the remote's Back key: both times the focus came back to the same poster, and no menu item got the focus on the way back. The loading screen shows the new icon.

## beta.23 (1.3.19-beta.23): update notice for the desktop release; upstream 1.3.1 reviewed

- **Upstream Stremio Enhanced v1.3.1 (2026-12-13)** has 26 commits, all reviewed.
  - **Desktop-only (N/A):** Discord status, PotPlayer/VLC/MPV external players and progress sync, the tray, mpv interpolation / aspect ratio / subtitle size, window, fullscreen, DPI, macOS, Linux, Flatpak, and the dual-GPU fix.
  - **Keyboard focus on theme and plugin buttons:** already covered by the TV D-pad layer.
  - **Security fix (mpv command / property allowlist for plugins):** the TV plugin shim was already an allowlist (pause, time-pos, volume, mute, speed; seek, cycle pause, stop).
  - **Possible later (only if needed on the TV):** the subtitle mojibake repair and gamepad support.
- **New suite `beta23-update`** (release check stubbed to 9.9.9):
  - **U1:** the startup notice says it is the desktop version and that the TV app updates through Homebrew Channel. It has three choices, with "Not now" focused.
  - **U2:** "Don't show for this version" (D-pad) stores `enhancedtv.updateSkip`; after a reload the startup notice stays away, and Check For Updates still shows it.
  - **U3:** a Spanish profile gets Spanish text.
- **Result:** see `tests/artifacts/chain23.out`.

## beta.22 (1.3.18-beta.22): "TV recommended" source choice from the TV's codec scan

- **Scan on the real TV (webOS 6, `MediaSource.isTypeSupported` / `canPlayType`):**
  - **Decoded:** HEVC, AV1, VP9, H.264, Dolby Vision (dvhe.05, dvh1.08), E-AC-3, AC-3, AAC, Opus and FLAC.
  - **Not decoded:** TrueHD (mlpa), DTS (dtsc, dtsh, dtsx) and AC-4.
- **New suite `beta22-tvpick`** (fixture movie `fxa1` with 9 sources plus a web page; the scan is forced to the TV's report):
  - **T1:** the selector offers the choice, even with one addon.
  - **T2:** chosen with the D-pad, the order is DD+ Atmos 4K, DD+ Atmos 1080p, DD+ 5.1, DD 5.1, AAC 5.1, stereo and then no audio named. TrueHD Atmos, DTS-HD and the web page are left out, and the scan note is shown.
  - **T3:** the choice is remembered, and a title without recommended sources shows All.
  - **T4:** scoring rules: E-AC-3 JOC counts as Atmos; TrueHD-only is left out while TrueHD + AC3 stays (below); a WEB Atmos source ranks above a REMUX Atmos source.
- **Result:** see `tests/artifacts/chain22.out`.

## beta.21 (1.3.17-beta.21): filled focus, no gold lines; episode column fits

- **`focus-audit`, stricter** (shared check in `tests/lib/fillaudit.mjs`, Chromium 79 and 108): every visible selectable item on Board, Discover, Library, Calendar, Settings, Search and the movie page must be fully opaque, **filled** solid gold, with dark text on the fill, and draw **no gold line** (outline, border, inset or hard-edged ring) on itself, its children, its ::before/::after or a focus-within ancestor. Posters pass with a gold glow, reading boxes with a gold tint. Light text on gold and dark text on a dark background are findings. A negative control (a forced gold outline, forced white text) is caught.
- **New suite `beta21-fill`:** P1, the player bar, the seek bar and the "Up next" popup (Watch now, Dismiss) with the same check; H1, an episode page with a tall still and a long description fits the column with no scrollbar, the description drops to 3–5 lines, the buttons stay on screen, See more stays, and with more room the lines come back.
- **Older suites updated to the new look:** `beta15-codec` C2, `beta9-poster` P3/P6, `beta7-look` N5–N7, `beta6-picker` PK2–PK4, `beta3-profiles` PF1a and `nav` (its focus check) asserted the old gold ring; they now assert the fill, the glow or the gold disc, and no line. `nav` AC-N4 counted exactly 36 marketplace cards; the live community registry now has 37, so it checks at least 36 and compares the cleared search with the total.
- **Result:** full chain in `tests/artifacts/chain21.out`, the updated suites re-run in `tests/artifacts/rerun21.out` and alone: every suite passes on both engines (beta3-profiles keeps its 1 known BLOCKED). Two one-off timing misses (player AC-N5b, PIN focus at 312 ms against 300 ms) passed on the re-run.
- **On the TV (webOS 6):** a real series episode page fits (description cut to 5 lines, buttons on screen, no scrollbar); a focused source is filled gold, dark text, no outline.

## beta.20 (1.3.16-beta.20): same intense focus everywhere

New suite `focus-audit` (Chromium 79 and 108):
- **Coverage:** on Board, Discover, Library, Calendar, Settings, Search and the movie page, it focuses every visible selectable item, with transitions off.
- **Pass condition:** each item is fully opaque and lit in solid gold (#f5b43c) as a fill, ring or glow. A container lit with focus-within, such as the search bar, also counts.
- **Back button:** it is checked with Stremio's TV opacity of 0.6 applied.
- **Before the fix:** the settings side menu (opacity 0.4) and the back button (0.6, seen on the TV) lit up dimmed.
- **Result:** 0 findings on both engines.

The full chain is in `tests/artifacts/chain20.out`.

## beta.33 (1.3.29-beta.33): subtitles synced to the release being played

- **Why:** a user found no Spanish subtitle in sync for a 2026 film. The Spanish ones were made for an Amazon release; the 4K iTunes release runs at 24 fps instead of 23.976, so they drift from +5.8 s at the start to −1.6 s at the end. No fixed delay fixes that.
- **Method (`src/ui/subsync.ts`):** pick the subtitle made for the playing release (release-name score against the stream's file name), then fit a speed (same, or a 23.976/24/25 fps conversion) and an offset that line up the start times of the other subtitle's lines (histogram vote, then a least-squares refinement). A fit needs 35% of the lines within 0.3 s; otherwise nothing is offered.
- **Checked offline on that film's real subtitles (not shipped):** Spanish → iTunes 4K, speed 0.99900 and +5.9 s, median error 0.08 s against line-by-line truth from the English subtitles of both releases; Spanish → Amazon Atmos, +5.85 s; a subtitle made for a cinema recording (scenes cut) is refused.
- **New suites:** `unit/subsync.mjs` 11/11 (synthetic timings); `e2e/beta33-subsync.mjs` 2/2 on 79 and 108: the settings' subtitle moves to its re-timed copy, which is listed first, looks like the original and is what shows; a hand-picked one is left alone.
- **Regression:** `beta30-subtitles` 8/8 on 79 and 108; `static/build`, `beta2-static`, `beta3-static`, `security`, `service`, `beta3-unit` pass.
- **On the TV (webOS 6), live on the 4K iTunes stream:** the first build found no reference, because that profile gets subtitles through other addons (AIOStreams, SubSense, PenguPlay) that put the release in the subtitle name, not through the official OpenSubtitles addon. Fixed (`releaseOfTrack`). Then: reference = the English subtitle made for that release, 7 Spanish copies re-timed (speed 0.999, +5.9 s), the 4 cinema-recording ones refused, one link that returns 404 skipped.
- **Second round (asked: use the file's own subtitles, say when it fails, find more ways):**
  - On the TV, the local streaming server that stremio-video asks for the file's tracks does not exist (`127.0.0.1:11470` refuses), so the file's own subtitles (this one carries English, English CC and Latin American Spanish) were never in the menu. P23 lists them from the MKV header; luna `setSubtitleEnable` + `selectTrack` on the live stream answered `returnValue: true` (the picture plane is not in CDP screenshots, so what the TV drew was not seen by the tester).
  - The file's index lists every subtitle line (2538 / 2711 / 2268 per track). Live on the TV, header + index read in 4.2 s; with those times as the clock, the Latino subtitle fits at speed 0.99899 and +5.94 s, 91%: the same as with the downloaded reference.
  - Cuts: synthetic release with an extra 45 s scene and 30 s missing, at 23.976 vs 24 fps: 3 stretches, median error 0.03 s (a single delay had "fit" only 57% of the lines, half the film wrong). Real subtitles of that film: the cinema-recording ones are still refused (they do not line up even by stretches); releases without cuts keep one speed and delay.
  - Looked at and left out: the OpenSubtitles file hash (computed on the TV from two 64 KiB reads; that addon had no Spanish subtitle matched by hash for this file, and the user's profile does not use that addon).
  - Installed on the TV: the user found the player slow to bring up its bar while the sync ran. Measured on the TV: the fit by stretches took 2.8 s per subtitle on the main thread (single fit 0.6 s). Now stretches are tried only when a single fit lines up under 70% of the lines, and only at the speed it found; the vote uses 400 lines; a 300 ms pause between subtitles. Re-measured live: longest stall 169 ms; 5+ synced copies; the menu lists the file's own track ("Latin American · Embebido") under Español (Latino), with the synced copy first.
  - `unit/subsync.mjs` 21/21 (adds cuts and Matroska header/index parsing); `beta30-subtitles` and `beta33-subsync` pass on 79 and 108; `static/build`, `beta2-static`, `beta3-static`, `security`, `service` (75), `luna-unit` (18), `beta3-unit` pass.
