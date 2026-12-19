# Stremio Enhanced TV (unofficial)

**[Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) ported to LG webOS TVs.** It has the same plugins, themes and settings, plus TV remote navigation, and it uses the TV's own video player (hardware decoding, HDR).

> **Credit:** all of this is built on **[Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) by [REVENGE977](https://github.com/REVENGE977)** (MIT). This TV port is published with his OK. Please star and support the original project.
>
> This is a community project. It is **NOT** affiliated with, endorsed by or supported by Stremio / Smart Code, or by the Stremio Enhanced author. Don't report bugs from this port to either of them; open an issue here.

**Status: beta (1.3.31-beta.35).** It works well on a webOS 6 TV: it played a 44 GB 4K HDR remux smoothly with HDR active. See [Known issues](#known-issues).

> **beta.35 (the saga, and more like this):**
> - **"La saga" / "Más como esta" on every movie and series page.** A button under "See more" opens a page with the saga in release order (prequels and sequels, the title you are on marked) and titles like this one. Choose a poster to open it. Sagas come from Wikidata ("part of the series") and similar titles from Stremio's catalog of the same genres; only the title's IMDb id is sent.
> - **Your own server (optional).** A small server of your own on Cloudflare's free plan ([docs/CLOUD.md](docs/CLOUD.md)) makes sagas and recommendations better (TMDB collections and recommendations) and keeps the AI subtitle translations for all your TVs. Off until you enter its address and key in Settings, Enhanced, Player.
> - **Dubbed films:** if the audio moves away from Spanish after the app picked the forced subtitle, it switches to the full Spanish subtitle.
>
> **beta.34 (more subtitle options):**
> - **Hearing-impaired notes hidden.** Sound descriptions such as [door creaks] or (SIGHS) and speaker names are removed from external subtitles. You can turn this off in Settings, Enhanced, Player.
> - **Dubbed films.** When the audio is Spanish, the app picks the forced subtitle (only the lines spoken in another language) if the file or an addon has one. A subtitle you pick by hand is never changed.
> - **"No sincronizado" in the menu** next to a Spanish subtitle that does not fit the release you are watching.
> - **AI translation (optional, with your own free key).** When a title has no Spanish subtitle, or only Spanish that could be neither checked nor re-timed for your release, the English one is translated with Google Gemini, re-timed to your release and added to the menu as "Español (IA)". You enter your own Gemini API key in Settings, Enhanced, Player; it stays on the TV and is sent only to Google. With a free key a film takes about 4 minutes; the last 10 translations are kept on the TV, so watching again does not wait or use your quota.
>
> **beta.33 (synced subtitles):**
> - **Spanish subtitles synced by themselves.** When the Spanish subtitles were made for another release of the film (another Amazon cut, iTunes 4K at 24 fps, etc.), the app re-times them to the release you are watching and lists them first in the menu, marked "Sincronizado". It compares the timing of each line with a subtitle made for that very release and works out the delay and the speed difference. It all happens on the TV: it does not listen to the audio, uses no server, and is not Stremio's paid sync. A subtitle you picked by hand is left alone.
> - **Subtitles inside the file now show in the menu** (for example, an MKV that carries Latin American Spanish). The TV did not list them before. If the file has Spanish, a notice says so.
> - **When no subtitle was made for your release,** the file's own subtitle timings are used as the clock; they are always in sync.
> - **Releases with different scenes** (an extra scene, another intro) are re-timed stretch by stretch.
> - **If nothing could be synced, a notice says so** (only for people who watch with Spanish subtitles), so you can try another source.
>
> **beta.32 (newer LG TVs):**
> - **Tested on the web engines of webOS 25 and webOS 26,** plus one close to webOS 23, on a PC: startup, player, moving in time, subtitles, Resume, profiles and plugins work. On a real TV it has only been tried on webOS 6. If you have a newer LG, please open an issue and tell us how it goes.
> - **The remote no longer loses its place** when one of Stremio's seasonal pop-ups closes.
>
> **beta.31 (moving in time):**
> - **Left and right move in time right away,** with the controls hidden or after pressing up or down. Before, up and down went to play/pause, where left and right only changed buttons.
> - **Each press adds one step** (10 seconds by default, your choice in Settings → Player) and the video jumps once, when you stop pressing. Holding the key goes faster and faster: about 10 minutes in 6 seconds in a film.
> - **A large label over the bar** shows the time you are going to and how far it is, such as "00:33:07 −1:00". OK jumps at once and Back gives up and leaves you where you were.
> - **New back and forward buttons** next to play, for the remote and the pointer.
> - **The pointer lands where you click on the bar.** With the TV's interface scale, a click in the middle of the bar went to 70%. The bar is also thicker and easier to hit.
>
> **beta.30 (Resume remembers the subtitles):**
> - **"Resume" brings back the subtitle you used,** or none if you had them off, along with its delay and the audio track. Stremio keeps these per video link, and debrid addons give a new link each time, so they got lost. Now they are kept per title, on this TV only. The next episode of a series keeps the language.
> - **Latin American Spanish is its own language,** "Español (Latino)", however the addon marks it. Before, Stremio did not recognize names such as "Spanish (LA)".
> - **New option to list only Spanish and English subtitles:** Settings → Enhanced → Player → Subtitle languages. It puts Latin American Spanish first, then Spanish from Spain, then English. It is off by default: every language is listed.
> - **The subtitles menu opens sooner** when an addon sends a lot of subtitles: it shows with the first ones and adds the rest right after.
>
> **beta.29 (Resume with torrent sources):**
> - **"Resume" no longer fails with "streaming server not available".** The TV has no streaming server, so torrent sources (the ones marked as torrents by P2P addons) cannot play on it. When the last source you used was a torrent, "Resume" now plays the best direct or debrid source instead, from where you left off. The "last used" tag stays on the torrent, because that is the source you used.
> - **"TV recommended" only lists what the TV can play:** while there is no streaming server it leaves out torrent sources and links that need the server to add headers. Links marked "not web ready" stay, because the TV's own player plays them.
> - **A clear message on a torrent source:** it says the source needs a streaming server and what to do: pick a direct or debrid source, or set the address of a Stremio server on your network in Settings → Streaming. With such a server set, torrents play and nothing above changes.
>
> **beta.28 (title page buttons):**
> - **Button names show right over their button.** With the TV's interface scale, the name of "Add to library", "Watched", "Like" and the other round buttons appeared far above, in the middle of the description. The same fix puts other pop-up menus in their place.
> - **Bigger buttons, like the leading streaming apps on a TV:** one row, all the same height, with bigger icons and text, and more space after "Resume" so its halo does not run into "Add to library".
> - **No more green "Resume" with the Magic Remote:** after the pointer leaves it, it goes back to the gold outline.
>
> **beta.27 (Resume button focus):**
> - **A title page opens on "Resume"** when the title has saved progress, as Netflix, Prime Video and Disney+ do on a TV: press OK and it plays from where you left off. Coming back from the player also lands on it. It never moves the focus after you press a key, use the pointer or open a menu.
> - **Filled gold now always means "you are here".** "Resume" is a gold outline while the focus is elsewhere; with the focus it is filled gold with a halo.
>
> **beta.26 (Resume button):**
> - **"Resume" now shows whenever a title has saved progress.** Before, it showed only now and then, for two reasons:
>   - Stremio 6.1.3 shows it for a movie only when the metadata addon lists the movie as a video, and most do not.
>   - Debrid addons give a new link each time, so the source played last no longer matched today's list.
> - **How it finds the source now:** it looks for the same one again (same torrent file, the same file name, or the same name from the same addon), and the "last used" tag comes back with it.
> - **When it is not there:** it resumes with the link Stremio saved. With nothing saved on this TV (watched on another device), it uses the source "TV recommended" ranks first.
> - **In every case** playback starts at the saved time.
>
> **beta.25 (performance):**
> - **Faster start, less memory:** the app no longer carries a second copy of the 4.6 MB core inside its main script (6.4 MB of text read at every launch). Measured on a webOS 6 TV: the interface is up in 7.8 s instead of 9.5 s, and the profile screen appears in 19.6 s instead of 21.2 s. The app uses 162 MB on the Board instead of 226 MB (LG recommends under 250 MB), so the TV closes it less often and coming back stays a ~2 s resume. A separate copy of the core (`core-wasm.js`) is loaded only if a TV refuses to read the core file, so no TV is left without a working start.
> - **Title pages open sooner:** the source list draws the first 20 sources at once and the rest right after, so the page's buttons appear in about 2.3 s instead of 3.7-4.3 s with 240 sources.
> - **Smaller backgrounds:** webOS draws apps at 1920x1080 at most, so TMDB images sent at their original size (up to 3840x2160) are asked at 1280 px wide, about a tenth of the memory. If the smaller one fails, the original loads.
> - Trailers keep opening as a QR code (in-app YouTube trailers were tried and dropped: YouTube shows ads and its embedded player failed mid-trailer on the TV).

> **beta.24:**
> - **Focus comes back where you were:** after opening a movie or series from Home, Search, Discover or Library and pressing Back, the focus returns to the same poster in the same row, instead of jumping to the Home icon in the menu. This works with the remote's Back key and with the on-screen Back button, and the menu no longer flashes gold on the way back. It does not move the focus if you already started moving with the remote.
> - **Spanish: "Panel" is now "Inicio"** (the Home item of the menu).
> - **New app icon:** an original "E" made of three slanted bars (gold, amber, coral) on a graphite glass square. The loading screen now uses the larger icon, so it is sharp.

> **beta.23:**
> - **Clearer update notice:** the notice about a new Stremio Enhanced release now says it is the desktop version (its installers do not work on the TV), that what applies to the TV comes in a release of this app through Homebrew Channel, and offers "Don't show for this version". It follows the app language.
> - **Reviewed Stremio Enhanced 1.3.1:** its changes are for the desktop app (Discord, external players, tray, mpv, windows, Flatpak). Its security fix (an allowlist of player commands for plugins) was already how the TV app works.

> **beta.22:**
> - **"TV recommended" in the source selector:** a new choice next to "All" lists only the sources your TV can play, built from what the TV itself reports it decodes (video: HEVC, AV1, VP9, Dolby Vision; audio: DD+, AC-3, TrueHD, DTS). It puts Dolby Atmos in DD+ first (the Atmos a TV passes to a sound bar over HDMI ARC/eARC), then DD+ 7.1/5.1, DD 5.1 and other surround, then stereo; inside each level, 4K and HDR first. Formats the TV does not decode (for example TrueHD or DTS on many LG models) are left out, and a note at the top says what the TV reported. The choice is remembered.

> **beta.21:**
> - **No gold lines:** a selected item is now filled solid gold with dark text, like See more and the side menu, everywhere (buttons, the source list, the search bar, the player and its "Up next" popup). Posters light up with a gold glow; profiles get a gold disc behind the avatar.
> - **No scrollbar on an episode page:** with the episode still, the description could push the buttons off the screen and a scrollbar showed. The description now keeps up to 6 lines and drops lines (down to 3) until everything fits; See more still shows the full text.

> **beta.20:**
> - **Same intense gold everywhere:** the < back button and the settings side menu lit up dimmed, because Stremio draws them at 60% and 40% opacity. With focus they are now fully opaque, as intense as See more.
> - A new automatic check focuses every selectable item on each screen and makes sure it lights up in solid gold.

> **beta.19:**
> - **Movie page:** the description now stops at 6 lines, with See more under it, in a bigger font.
> - **The card is more compact:** year, runtime, age rating, IMDb rating and genres sit beside the title. The overview starts higher, takes all the free height and uses a bigger font.

> **beta.18:**
> - **See more** is now on every movie and series page, even when the description is short, so the card with cast and credits is always one click away.
> - **Age rating:** some addons send the age rating (PG-13, TV-MA, 16+) mixed with the genres. It now leaves the genre pills and shows as its own badge next to the year, runtime and IMDb rating, on the movie page, in the side panel and in the card.

> **beta.17:**
> - **Movie page:** the description is cut at 8 lines. When it does not fit, a **See more** button, or a click on the text, opens the new **card**. It shows the poster, logo, year, runtime, IMDb rating, genres, the full overview in a box that the arrows scroll, the cast, the directors and the writers. For IMDb titles it also shows country and awards, from Stremio's public Cinemeta service, which receives only the IMDb id. The card uses the same gold style, and Back closes it.
> - The side info panel keeps the full description with its scrollbar.

> **beta.16:**
> - **No Addons section on the TV.** Install and manage addons from Stremio on the web or desktop with the same account, and the TV picks them up. The side-menu entry and the "Install addons" button are hidden.
> - **Compatibility order:** within each provider, sources the TV handles worse go to the end, and the addon's order is kept otherwise. That means 4K sources on a Full HD TV, which the app reads from the TV, AV1 on TVs older than 2020, and DTS-only sources when you show them. A note says so.

> **beta.15:**
> - **Source pre-filter by TV model:** LG TVs from 2020, 2021, 2022 and 2025 cannot decode DTS audio. On those TVs, sources whose only audio is DTS are hidden, and a note with a **Show** button lets you see them anyway. Sources with DTS plus another audio track stay. If every source is DTS, nothing is hidden and you get a warning. On 2023 and 2024 TVs, and older ones, everything shows.
> - **Scrollbars:** vertical lists (sources, side panel, pages) always show their scrollbar, in the accent purple.

> **beta.14:** the side info panel (Discover, Library) keeps its width, but its text is bigger and the description shows in full, flowing down. The IMDb rating and the genres there are information only.

> **beta.13:**
> - **Back on a movie page:** from the source list (with its info card open), Back takes you to the movie's buttons and no longer to Home. A second Back leaves the page.
> - **Trailer:** shows a QR code to watch it on your phone. In beta.12, Back in the YouTube app went to YouTube's home, and YouTube does not play inside an installed TV app.
> - **Like and Love are back.** They are your Stremio account ratings and work as on desktop. Share stays hidden.

> **beta.12:**
> - **Detail page:** the description shows in full (up to 9 lines) in bigger text. Year, runtime, IMDb rating and genres are bigger too. The IMDb rating and the genres are information only, so the remote no longer stops on them.
> - **Buttons:** no Like, Love or Share on the TV. Trailer, Add to library and Mark as watched stay.
> - **Trailer:** opens the trailer in the TV's YouTube app, and Back returns here. Stremio's built-in trailer player needs a YouTube script that this app blocks for security, so it showed an error.

> **beta.11:**
> - **Posters** work as in Stremio Enhanced: OK opens the title, and the ⋮ menu is for the Magic Remote. The hold-OK menu from beta.9/beta.10 is gone.
> - **Player:** the "more" button (copy link, download, VLC) is hidden. The seek bar shows a gold ring on the current-time handle instead of a box, and the player buttons are gold circles.
> - **Full screen:** no full-screen button on the TV.
> - **Source list:** bigger text in a wider panel. The focused source gets a card that explains its tags: quality, video and audio formats, size, bitrate, age, cache and library, score, and languages.

> **beta.10:** the poster menu, fixed. Hold OK for 1.5 s to open it. Only one opens at a time, with every option shown and the gold focus on **Play**. Up and Down move through it, and Back closes it. When Stremio has no saved stream, Play opens the title at the episode you were on, so you can pick a source.

> **beta.9:** posters: a short OK opens the title, and **holding OK** opens its menu (Play, Details, Remove from Continue Watching...), which before could only be reached with the pointer. A focused poster with a menu says so ("Hold OK: more options"), and the X and the menu button are bigger. The last green bits (play circles, buttons, progress, the text cursor) are gold. The profile picker has no top bar, and a poster no longer keeps the ring after you leave it.

> **beta.8:** one focus colour everywhere: every highlight in the app (menus, posters, buttons, Settings, title details, dialogs, PIN pad, search bar) uses the gold of the profile ring; the old teal outline is gone, and the app icon follows. Install it over your current version: your login and settings stay. Homebrew Channel offers it as an update.
>
> **beta.7:** a cleaner look. The profile picker shows only "Who's watching?", the profiles and the remote hint (Log out stays in Settings). The PIN screen is a card with the profile name, four dots and a round number pad. The side menu, posters and search bar get their own focus styles.
>
> **beta.6:** a TV-style profile picker: big round avatars, a gold ring around the profile you are on, and a hint for the remote and the Magic Remote at the bottom. Install it over your current version: your login and settings stay. Homebrew Channel offers it as an update.
>
> **beta.5:** PIN screens show an on-screen number pad (0-9, Delete, Clear) instead of the TV's full keyboard; the remote's number keys work too. Install it over your current version: your login and settings stay.
>
> **Installed beta.4?** beta.4 (online for a few hours) used a different app ID, so it was installed as a second app next to the original one. beta.5 goes back to the original ID: uninstall the beta.4 app and install beta.5, which updates your original app.

> **Bring your own everything.** This app contains **no addons, no streams, no content, no accounts and no API keys**. You sign in with your own Stremio account and use your own addons and services. What you watch, and whether it is legal where you live, is your responsibility.

[Leer en español](README.es.md)

---

## Screenshots

Taken from the app itself (guest mode with the public catalog; the profile names are examples).

| Profiles | PIN |
|---|---|
| ![Who's watching?](docs/screenshots/01-profiles.jpg) | ![PIN screen](docs/screenshots/02-pin.jpg) |
| **Board: side menu focused** | **Board: poster focused** |
| ![Side menu](docs/screenshots/03-home-menu.jpg) | ![Poster](docs/screenshots/04-home-poster.jpg) |
| **Search bar focused** | **Title details** |
| ![Search bar](docs/screenshots/05-search.jpg) | ![Details](docs/screenshots/06-details.jpg) |
| **Settings** | |
| ![Settings](docs/screenshots/07-settings.jpg) | |

Posters and artwork come from the public catalog and belong to their owners.

## What you get

- **Stremio Web 6.1.3** (the same version web.stremio.com runs), built locally and bundled in the app, so community plugins and themes that rely on its class names keep working.
- **Everything from Enhanced 1.3.0 that can exist on a TV:**
  - the plugin and theme system, with the community registry and per-plugin settings;
  - the Enhanced settings pages;
  - the `StremioEnhancedAPI` surface for plugins;
  - volume persistence, the update check, and more.
- **TV-specific additions:**
  - spatial navigation for the D-pad and the Magic Remote;
  - Back-key handling;
  - a 125% interface scale suited to a TV (adjustable per device);
  - playback on the native webOS media pipeline (WebOsVideo), with audio and subtitle track switching;
  - the player's bar and menus (audio, subtitles, speed, options, episodes) work with the D-pad, OK and Back.
- **Faster start, instant return:**
  - the Stremio core starts compiling in the very first moment, in parallel with the rest of the app: about 4 s faster from a cold start on webOS 6 (profile screen at ~21 s instead of ~25 s, measured on a 2021 LG NANO85);
  - **Leave keeps the app ready.** Back on the home screen → *Leave* sends the app to the background instead of closing it. Opening it again is instant and you land exactly where you were. Changes you make on the web (addons, library) show up when you come back. *Settings → TV → Close app completely* still does a full close;
  - the profile picker and the PIN screen get remote focus right away;
  - **TV-style profile picker:** big round avatars; the profile you are on gets a gold ring (arrows move it, the Magic Remote shows it on the profile you point at), and a line at the bottom explains the arrows, OK and the Magic Remote, in Spanish or English following Stremio's language;
  - **PIN number pad:** profile PINs (the PIN screen and Settings → profile security) are typed on an on-screen 0-9 pad, never with the full keyboard. The remote's number keys and Backspace work as well.
- **The app never leaves itself.** No link, button or source opens the TV browser, another app or a web page. A source that is only a web page shows "This source opens a web page and can't play in the app"; other links show their address and a QR code so you can open them on your phone.
- **One IPK for webOS 6 and newer** (webOS 6, 22, 23, 24, 25, 26). The Stremio core (Rust → WASM) is rebuilt from source without `externref`, so it runs on webOS 6's Chromium 79. Plugins are transpiled on the fly there.

### What can't exist on a TV

These are desktop-only parts of Enhanced: libmpv, external players, Discord Rich Presence and the tray icon.

**There is no built-in streaming server.** Debrid and HTTP streams play directly. For torrents, run Stremio Service on a PC or NAS on your network and set its URL in Stremio's streaming-server settings.

---

## Install

You need an **LG TV with webOS 6.0 or newer** (2021 models onward) and an LG developer account (free). Older TVs show "Requires webOS TV 6+".

1. **Enable Developer Mode on the TV.**
   1. Create a free account at [webostv.developer.lge.com](https://webostv.developer.lge.com/).
   2. Install the **Developer Mode** app from the LG Content Store and sign in.
   3. Turn on **Dev Mode Status** (the TV restarts).
   4. Turn on **Key Server**.
   5. Write down the TV's **IP** and the **passphrase** the app shows.
2. **Download the IPK** from [Releases](../../releases/latest).
3. **Install it** with one of these:
   - **[webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop)** (easiest, a GUI for Windows, macOS and Linux). Add the TV with its IP and passphrase, then drag the IPK in.
   - **ares CLI** (from the [webOS TV CLI](https://webostv.developer.lge.com/develop/tools/cli-installation)):
     ```sh
     ares-setup-device -a lgtv -i "username=prisoner" -i "host=TV_IP" -i "port=9922"
     ares-novacom --device lgtv --getkey          # asks for the passphrase
     ares-install --device lgtv io.unofficial.stremioenhancedtv_1.3.20_all.ipk
     ```
   - **Windows, from a clone of this repo:** after `npm install`, run `install-on-tv.cmd` (English) or `instalar-en-tv.cmd` (Spanish). It asks for the IP and the passphrase, then installs and opens the app.
   - **[Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)** (no PC needed after setup, and it installs updates): in Homebrew Channel open **Settings**, go to *Repositories* → **Add repository** and enter
     `https://raw.githubusercontent.com/jonathanmercutio2013/stremio-enhanced-webos/main/homebrew/apps.json`
     then find *Stremio Enhanced TV* in the app list and install it. This is the app's own repository; it is not listed in the official webOS Homebrew repository.

> **Developer Mode expires.** The Developer Mode app shows the remaining session time. Extend it from that app before it runs out, or the TV removes sideloaded apps. The webOS Dev Manager can also extend it.

### First run

Sign in with your Stremio account (or use it without one). Your addons, library and Continue Watching sync as usual. Enhanced's settings are in **Settings**, in its own sections.

To leave, press Back on the home screen and choose **Leave**, or press the remote's Home button: the app waits in the background and reopens instantly. The TV may still close it when it needs memory or after a full power-off; the next start is then a cold start.

---

## Known issues

- The app version shows as `1.3.20` in the TV's app list (webOS needs a numeric version). Settings → Enhanced → TV → Diagnostics shows the exact build, `1.3.3-beta.7`, and a *Startup* line with the start-up timings.
- A cold start on webOS 6 still takes about 20 seconds. Most of it (~14.5 s) is the TV compiling the Stremio core, which it does on every cold start: webOS 6 doesn't cache compiled WebAssembly. Leaving with *Leave* or Home avoids it on the next open.
- A few screens need a streaming server or a special server message (download links, some event popups) and could not be tested end to end.
- The update check only tells you about a new Enhanced release. The app can't update itself: install a new IPK from this repo.

Found something else? [Open an issue](../../issues) with your TV model, webOS version and steps to reproduce it.

---

## Security notes

- **Plugins are code.** Installing one runs its JavaScript inside the app, just like on desktop Enhanced. Before anything new runs, the port asks for your consent and shows the file's hash; an updated plugin needs consent again. Only install plugins you trust.
- **Sandboxed navigation:** `window.open`, link clicks, forms and downloads are intercepted, so nothing can take the app to a web page or launch the browser. A plugin you install is trusted code and could still navigate on its own; this is documented as an accepted residual.
- Themes are sanitized: remote `@import` and `url()` are neutralized, and only Google Fonts and jsDelivr fonts are allowed.
- A tiny on-TV service fetches plugin and theme files only when CORS blocks a direct download (GitHub release assets). It is HTTPS-only, blocks private, loopback and link-local addresses, and caps size and time.
- The full review is in [SECURITY_REVIEW.md](SECURITY_REVIEW.md). It found no open high or medium issues. Three low residuals are accepted and documented.

---

## Build from source

Requirements:
- Node.js 20+;
- Docker, only the first time, to rebuild the Stremio core WASM (the result is cached, and its sha256 is pinned in `tools/core/expected-wasm.sha256`);
- Python 3, only for `npm run icons`.

```sh
npm ci
npm run build      # stremio-web + enhanced-tv layer, assemble, checks, then dist/ipk/*.ipk
cd tests && npm ci && node run-all.mjs    # unit, static and e2e on Chromium 108 (ENGINE=79 for Chromium 79)
```

Repository layout:

| Path | What it holds |
|---|---|
| `upstream/` | Unmodified sources: `stremio-web` 6.1.3 and `stremio-enhanced` 1.3.0 |
| `patches/stremio-web/` | The small build patch set applied to a copy of stremio-web |
| `src/` | The enhanced-tv layer (TypeScript): mod system, plugin runtime, settings, spatial navigation, player |
| `webos/` | `appinfo.json`, icons and the fetcher service |
| `tools/` | Build, assemble, check and package scripts; `tools/core/` holds the WASM rebuild recipe |
| `tests/` | Unit, static and end-to-end tests |

Design documents:
- [SPEC.md](SPEC.md): architecture and the feature-by-feature parity matrix with Enhanced;
- [DEVIATIONS.md](DEVIATIONS.md): every place the port differs from desktop Enhanced, and why;
- [SPIKE_WEBOS6.md](SPIKE_WEBOS6.md): how webOS 6 support was made possible;
- [TEST_REPORT.md](TEST_REPORT.md): the full test results.

---

## License

- **The app package (IPK) is GPL-2.0.** It bundles a build of [Stremio Web](https://github.com/Stremio/stremio-web), which is GPL-2.0 (© Smart Code OOD). The complete corresponding source is this repository: `upstream/`, `patches/` and the build tools. `THIRD_PARTY_NOTICES.txt` inside the IPK lists every bundled package and its license.
- **This port's own code** (`src/`, `tools/`, `webos/`, `tests/`) is released under GPL-2.0 as well. See [LICENSE](LICENSE).
- **Stremio Enhanced** is MIT © REVENGE977. Its license is in `upstream/stremio-enhanced/LICENSE.md`.
- **Stremio Core** (`stremio-core-web`) and **Stremio Video** are MIT © Smart Code OOD.
- **QR Code generator** by Project Nayuki is MIT (vendored in `src/ui/vendor/qrcodegen.ts`).
- **Fonts** shipped by Stremio Web: Plus Jakarta Sans (SIL OFL 1.1, text in `tools/licenses/`) and Twemoji flag glyphs (CC-BY 4.0, © Twitter, Inc. and contributors).
- **Online services the app asks (nothing of theirs is bundled):** Stremio's Cinemeta and metahub images (movie card, "more like this", posters), Wikidata (sagas; its data is CC0) and, only with your own key or server, Google Gemini (subtitle translation) and TMDB through your own server. Each one's terms apply to what you ask it; TMDB's notice: "This product uses the TMDB API but is not endorsed or certified by TMDB" (see [docs/CLOUD.md](docs/CLOUD.md)).
- **Open question:** Stremio Web depends on `@stremio/themes`, which is published as GPL-3.0-only, while Stremio Web itself is GPL-2.0. This port inherits that situation from upstream unchanged, and doesn't resolve it.

"Stremio" is a trademark of Smart Code OOD. This project uses the name only to describe what the app works with. LG and webOS are trademarks of LG Electronics.

**No warranty.** This software is provided "as is", without warranty of any kind (see sections 11 and 12 of the GPL-2.0). It does not include, host or link to any content.
