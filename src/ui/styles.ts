// TV styles (SPEC 3.3, 3.4). Sizes are for 10 feet: body text >= 24px, headings >= 32px, rows >= 64px
// at 100% scale (Stremio applies the device-local UI scale through `zoom`, so px values scale with it).
// Every feature used here is available in Chromium 108.

// Flex `gap` arrived in Chromium 84. On Chromium 79 (webOS 6) the gate sets html.etv-nogap and these margins
// stand in for the flex gaps used by the rules in TV_CSS and SETTINGS_CSS below (grid gaps are fine in 79).
const row = (sel: string, px: string): string => `html.etv-nogap ${sel} > * + * { margin-left: ${px}; }\n`;
const col = (sel: string, px: string): string => `html.etv-nogap ${sel} > * + * { margin-top: ${px}; }\n`;
const wrap = (sel: string, px: string): string => `html.etv-nogap ${sel} > * { margin-right: ${px}; margin-bottom: ${px}; }\n`
  + `html.etv-nogap ${sel} > *:last-child { margin-right: 0; }\n`;
export const NOGAP_CSS = [
  wrap('.etv-modal-buttons', '24px'), col('.etv-option-list', '10px'), row('.etv-option-row', '20px'),
  col('.etv-toasts', '12px'), row('.etv-panel-row', '24px'), col('.enhanced-audio-menu .eam-list', '0.5rem'),
  row('.enhanced-audio-menu .eam-option', '1rem'), row('.enhanced-option-content', '14px'),
  wrap('#enhanced .addon-container-lC5KN .action-buttons-container-xMVmz', '12px'), wrap('.enhanced-layout-controls', '14px'),
  wrap('#plugin-reload-warning', '20px'), col('.marketplace-item-card', '16px'), row('.marketplace-card-body', '20px'),
  wrap('.etv-wrap12', '12px'), wrap('.marketplace-buttons-container', '14px'),
].join('');

export const TV_STYLE_ID = 'etv-style';
export const SETTINGS_STYLE_ID = 'enhanced-settings-style';

export const TV_CSS = `
html, body { background: #000; }

/* ---- focus: beta.21, no gold lines anywhere. The focused control is FILLED solid gold (#f5b43c) with dark text and a soft
   glow, like See more and the side menu; only in D-pad mode. Reading boxes ([data-etv-scroll], code, images) get a light
   gold tint instead of a solid fill. ---- */
html.etv-dpad :focus:not(body):not(html) {
  outline: none !important;
  background-color: #f5b43c !important;
  background-image: none !important;
  box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.55) !important;
  opacity: 1 !important;
  /* lit on the first frame: no transition on the focused element */
  transition: none !important;
}
html.etv-dpad :focus:not(body):not(html):not([class*="meta-item"]):not([class*="slider-container"]):not([data-etv-scroll]):not(.etv-image-holder):not([class*="profile-"]):not([class*="nav-tab-button"]):not([class*="search-input"]), html.etv-dpad :focus:not(body):not(html):not([class*="meta-item"]):not([class*="slider-container"]):not([data-etv-scroll]):not(.etv-image-holder):not([class*="profile-"]):not([class*="nav-tab-button"]):not([class*="search-input"]) *:not(img):not(video) { color: #1a1408 !important; }
/* the ones above that keep their own look: posters glow, the seek bar lights its thumb, profiles light a disc behind the avatar */
html.etv-dpad .meta-item-container-Tj0Ib :focus, html.etv-dpad .slider-container-nJz5F:focus, html.etv-dpad .user-profiles-container-llpXq .profile-CVQEQ:focus { background-color: transparent !important; box-shadow: none !important; }
html.etv-dpad [data-etv-scroll]:focus, html.etv-dpad .etv-image-holder:focus {
  background-color: rgba(245, 180, 60, 0.16) !important; color: inherit !important; box-shadow: 0 0 1.4rem rgba(245, 180, 60, 0.3) !important;
}
html.etv-dpad [data-etv-scroll]:focus *, html.etv-dpad .etv-image-holder:focus * { color: inherit !important; }
html.etv-dpad .marketplace-item-card:focus-within,
html.etv-dpad .addon-container-lC5KN:focus-within,
html.etv-dpad .etv-card:focus-within {
  transform: scale(1.04);
  position: relative;
  z-index: 2;
}
html.etv-dpad .etv-input:focus { outline-offset: 0 !important; }
html.etv-pointer :focus { outline: none !important; box-shadow: none; }
/* Intro terms/privacy links sit at the clip edge of overflow:hidden parents (Chromium 79 cut the ring off): draw it inside */
html.etv-dpad [class*="intro-container"] a[href]:focus { border-radius: 4px; box-shadow: none !important; }

/* ---- sandbox (SPEC 9.3): YouTube trailer iframes are display-only (their links cannot be clicked, D-pad never enters them) ---- */
html.etv-tv iframe[src*="youtube"], html.etv-tv iframe[src*="youtu.be"] { pointer-events: none !important; }
/* Streams that open a web page (deepLinks.externalPlayer.web): dimmed play icon and a "Web page" label, CSS only */
html.etv-tv a[target="_blank"][class*="stream-"] [class*="play-"] { opacity: 0.45; position: relative; }
html.etv-tv a[target="_blank"][class*="stream-"] [class*="play-"]::after { content: "Web page"; position: absolute; right: 0; bottom: -1.6em; font-size: 0.7em; line-height: 1; white-space: nowrap; color: rgba(255, 255, 255, 0.85); }

/* ---- beta.7/beta.8 focus on the main screens, all in the profile ring's gold ----
   Side menu: the focused entry's icon sits in a gold rounded square (a box-shadow spread around the icon, so nothing moves) and its
   label turns gold. Posters: the ring goes around the poster only. Search bar: a gold border and a warm tint while it holds focus. */
html.etv-dpad .nav-tab-button-container-dYhs0:focus { outline: none !important; box-shadow: none !important; background-color: transparent !important; }
html:not(.etv-pointer) .nav-tab-button-container-dYhs0:focus .icon-TzPrK { opacity: 1; color: #1a1408 !important; background-color: #f5b43c; border-radius: 50%; box-shadow: 0 0 0 0.6rem #f5b43c, 0 0 1.4rem 0.6rem rgba(245, 180, 60, 0.35); }
html:not(.etv-pointer) .nav-tab-button-container-dYhs0:focus .label-BCz2f { opacity: 1 !important; color: #f5b43c !important; font-weight: 700; transform: translateY(0.45rem); }
html.etv-tv .nav-tab-button-container-dYhs0.selected .icon-TzPrK, html.etv-tv .nav-tab-button-container-dYhs0.selected .label-BCz2f { color: #f5b43c; }
html.etv-dpad .meta-item-container-Tj0Ib .meta-item-link-veMqr:focus, html.etv-dpad .meta-item-container-Tj0Ib :focus { outline: none !important; box-shadow: none !important; }
html.etv-tv .meta-item-container-Tj0Ib:focus-within .poster-container-qkw48, html.etv-tv .meta-item-container-Tj0Ib.active .poster-container-qkw48, html.etv-tv .meta-item-container-Tj0Ib.hovered .poster-container-qkw48, html.etv-tv .meta-item-container-Tj0Ib.selected .poster-container-qkw48 { box-shadow: 0 0 1.6rem 0.6rem rgba(245, 180, 60, 0.85) !important; }
html.etv-dpad .search-bar-container-asfq1 :focus { outline: none !important; box-shadow: none !important; }
html.etv-tv .search-bar-container-asfq1:focus-within { box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.55) !important; background-color: #f5b43c !important; background-image: none !important; }
html.etv-tv .search-bar-container-asfq1:focus-within, html.etv-tv .search-bar-container-asfq1:focus-within * { color: #1a1408 !important; }
html.etv-tv .search-bar-container-asfq1:focus-within ::-webkit-input-placeholder { color: rgba(26, 20, 8, 0.7) !important; }
html.etv-tv .search-bar-container-asfq1 :focus { background-color: transparent !important; box-shadow: none !important; }

/* beta.8: switched-on toggles use the same gold (the theme's green action colour is not used for them on the TV). */
html.etv-tv .toggle-container-lZfHP.checked .toggle-toOWM { background-color: #f5b43c !important; }
html.etv-tv .toggle-container-lZfHP.checked .toggle-toOWM:before { background-color: #1a1408 !important; }

/* beta.9: the theme's green action colour (play circles, primary buttons, progress, sliders) is the same gold; so is the text caret. */
html.etv-tv, html.etv-tv body { --action-background-color: #f5b43c !important; --action-foreground-color: #1a1408 !important; --action-color: #f5b43c !important; }
html.etv-tv input, html.etv-tv textarea { caret-color: #f5b43c; }
/* beta.9: the profile picker shows no top bar (logo, avatar). profiles.ts sets html.etv-picker while it is on screen. */
html.etv-tv.etv-picker .horizontal-nav-bar-container-Y_zvK { visibility: hidden !important; }
/* beta.9: only the poster you are on has the ring. With the remote that is the focused one; with the pointer, the one under
   it. Stremio's "hovered" (a pointer that went to sleep over a poster) and "selected" (Discover's side panel) no longer look focused. */
html:not(.etv-pointer) .meta-item-container-Tj0Ib.hovered:not(:focus-within):not(.active) .poster-container-qkw48,
html.etv-tv .meta-item-container-Tj0Ib.selected:not(:focus-within):not(.active):not(.hovered) .poster-container-qkw48,
html.etv-pointer .meta-item-container-Tj0Ib:not(:hover):not(.hovered):not(.active) .poster-container-qkw48 { box-shadow: none !important; }
html:not(.etv-pointer) .meta-item-container-Tj0Ib.hovered:not(:focus-within):not(.active) .poster-image-layer-KimPZ,
html.etv-tv .meta-item-container-Tj0Ib.selected:not(:focus-within):not(.active):not(.hovered) .poster-image-layer-KimPZ { transform: none !important; }
/* beta.9: the poster's X (remove from Continue Watching) and its menu button are bigger and easier to see. */
html.etv-tv .meta-item-container-Tj0Ib .poster-container-qkw48 .dismiss-icon-layer-BWztF { width: 2.6rem; height: 2.6rem; left: 0.6rem; top: 0.6rem; }
html.etv-tv .meta-item-container-Tj0Ib .poster-container-qkw48 .dismiss-icon-layer-BWztF .dismiss-icon-db3fv { width: 1.4rem; height: 1.4rem; opacity: 1; color: #fff; }
html.etv-tv .meta-item-container-Tj0Ib .poster-container-qkw48 .dismiss-icon-layer-BWztF .dismiss-icon-backdrop-MkuLQ { border-radius: 50%; background-color: rgba(0, 0, 0, 0.72); opacity: 1; box-shadow: 0 0 0 0.12rem rgba(255, 255, 255, 0.45); }
html.etv-tv .meta-item-container-Tj0Ib .poster-container-qkw48 .dismiss-icon-layer-BWztF:hover .dismiss-icon-backdrop-MkuLQ { background-color: #f5b43c; box-shadow: 0 0 1rem rgba(245, 180, 60, 0.5); }
html.etv-tv .meta-item-container-Tj0Ib .poster-container-qkw48 .dismiss-icon-layer-BWztF:hover .dismiss-icon-db3fv { color: #1a1408; }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 { width: 2.4rem; height: 2.4rem; padding: 0.45rem; border-radius: 50%; background-color: rgba(0, 0, 0, 0.6); box-shadow: 0 0 0 0.12rem rgba(255, 255, 255, 0.35); }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 .icon-gh1t9 { opacity: 1; }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8:hover, html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8.active { background-color: #f5b43c; box-shadow: 0 0 1rem rgba(245, 180, 60, 0.5); }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8:hover > .icon-gh1t9, html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8.active > .icon-gh1t9 { color: #1a1408; }
/* beta.9: the poster menu (Play, Details, Remove from Continue Watching...) is easier to read from the couch; the option you are on is gold. */
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 .menu-container-B6cqK .menu-container-qiz0X { min-width: 13rem; max-width: 18rem; }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 .menu-container-B6cqK .menu-container-qiz0X .option-container-mO9yW .label-AR_l8 { font-size: 1.15rem; opacity: 1; }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 .menu-container-B6cqK .menu-container-qiz0X .option-container-mO9yW:focus { background-color: #f5b43c; outline: none !important; }
html.etv-tv .meta-item-container-Tj0Ib .menu-label-container-ChuX8 .menu-container-B6cqK .menu-container-qiz0X .option-container-mO9yW:focus .label-AR_l8 { color: #1a1408; }
/* beta.9: the same for the menu Stremio draws in a layer of its own (role="menu"): all options shown, gold on the one you are on. */
html.etv-tv .menu-container-EUaqA { min-width: 13rem; max-width: 18rem; max-height: none !important; }
html.etv-tv .menu-container-EUaqA .option-container-iHl6R .label-SN0nf { font-size: 1.15rem; opacity: 1; }
html.etv-tv .menu-container-EUaqA .option-container-iHl6R:focus { background-color: #f5b43c; outline: none !important; box-shadow: none !important; }
html.etv-tv .menu-container-EUaqA .option-container-iHl6R:focus .label-SN0nf { color: #1a1408; }

/* beta.11: no full-screen button on the TV (the app is always full screen): top bar and title actions. */
html.etv-tv .horizontal-nav-bar-container-Y_zvK .buttons-container-Oc5z1 > .button-container-xT9_L:not(.menu-button-container-DtW4v),
html.etv-tv .fullscreen-button-HEfwP { display: none !important; }
/* beta.11: the player's "more" button (copy link, download, play in VLC) is hidden on the TV, and so is its menu. */
html.etv-tv .control-bar-container-xsWA7 .control-bar-buttons-menu-container-M6L0_ > .control-bar-button-FQUsj:last-child,
html.etv-tv .options-menu-container-qlzLt { display: none !important; }
/* beta.11: sliders (seek bar, volume): no box around the bar; the handle (current time) gets the gold ring and grows. */
html.etv-dpad .slider-container-nJz5F:focus { outline: none !important; box-shadow: none !important; }
html.etv-tv .slider-container-nJz5F:focus .thumb-PiTF5 { opacity: 1 !important; visibility: visible !important; background-color: #f5b43c !important; box-shadow: 0 0 1.3rem 0.35rem rgba(245, 180, 60, 0.6) !important; transform: translateX(-50%) scale(1.45) !important; }
html.etv-tv .slider-container-nJz5F:focus .track-after-pUXC0 { background-color: #f5b43c; }
/* beta.31: a thicker seek bar with a taller area to click, for the Magic Remote and to read it from the sofa. */
html.etv-tv .control-bar-container-xsWA7 [class*="seek-bar-"] { --track-size: 0.55rem; --thumb-size: 1.5rem; }
html.etv-tv .control-bar-container-xsWA7 [class*="seek-bar-container"] { height: 3.5rem; overflow: visible !important; }
html.etv-tv .control-bar-container-xsWA7 .thumb-PiTF5:after { box-shadow: 0 0 0 0.25rem #fff inset !important; filter: none !important; }
html.etv-tv .etv-seek-preview span { color: #f5b43c !important; }
html.etv-tv .etv-seek-button svg { width: 2.7rem !important; height: 2.7rem !important; }
html.etv-tv .etv-seek-button svg text { font-size: 18px; font-weight: 800; }
/* beta.11: player buttons: a gold circle instead of a box. */
html.etv-dpad .control-bar-container-xsWA7 .control-bar-button-FQUsj:focus { outline: none !important; box-shadow: none !important; }
html.etv-tv .control-bar-container-xsWA7 .control-bar-button-FQUsj { border-radius: 50%; }
html:not(.etv-pointer) .control-bar-container-xsWA7 .control-bar-button-FQUsj:focus { background-color: #f5b43c !important; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.5) !important; }
html:not(.etv-pointer) .control-bar-container-xsWA7 .control-bar-button-FQUsj:focus .icon-qy6I6 { color: #1a1408 !important; }
/* beta.11: back buttons are round. */
html.etv-dpad .back-button-container-lDB1N:focus { outline: none !important; }
html.etv-tv .back-button-container-lDB1N { border-radius: 50%; }
html:not(.etv-pointer) .back-button-container-lDB1N:focus { background-color: #f5b43c !important; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.5) !important; }
html:not(.etv-pointer) .back-button-container-lDB1N:focus svg { color: #1a1408 !important; }
/* beta.11: the source list reads from the couch: a wider panel, bigger text, a rounded gold frame on the source you are on,
   and an "i" on each source; the card with what its tags mean is #etv-stream-info (streaminfo.ts). */
html.etv-tv .streams-SXFDX.panel-Jlsyf { width: 40rem !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed { position: relative; padding: 1rem 3.4rem 1rem 1.1rem !important; border-radius: 1rem !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed .name-U5NNK { font-size: 1.45rem !important; font-weight: 700; line-height: 1.3; max-height: none !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed .description-sgfNX { font-size: 1.2rem !important; line-height: 1.5; max-height: none !important; opacity: 0.95; }
html.etv-dpad .streams-SXFDX a.stream-gtKed:focus { outline: none !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed:focus, html.etv-pointer .streams-SXFDX a.stream-gtKed:hover { box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.5) !important; background-color: #f5b43c !important; background-image: none !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed:focus *, html.etv-pointer .streams-SXFDX a.stream-gtKed:hover * { color: #1a1408 !important; opacity: 1 !important; }
html.etv-tv .streams-SXFDX a.stream-gtKed:focus::after, html.etv-pointer .streams-SXFDX a.stream-gtKed:hover::after { color: #1a1408; box-shadow: none; background-color: rgba(26, 20, 8, 0.14); }
html.etv-tv .streams-SXFDX a.stream-gtKed[href*="#/player"]::after { content: 'i'; position: absolute; top: 0.9rem; right: 0.9rem; width: 1.7rem; height: 1.7rem; line-height: 1.7rem; text-align: center; border-radius: 50%; font: italic 700 1.1rem Georgia, serif; color: #f5b43c; box-shadow: 0 0 0 0.12rem rgba(245, 180, 60, 0.7); }
html.etv-tv .streams-SXFDX a.stream-gtKed[href*="#/player"]:focus::after { background-color: #f5b43c; color: #1a1408; }
#etv-stream-info { display: none; position: fixed; z-index: 50; width: 30rem; max-width: 40vw; padding: 1.2rem 1.4rem 1.3rem; border-radius: 1.2rem; background-color: rgba(18, 17, 26, 0.96); border: 1px solid rgba(255, 255, 255, 0.1); border-top: 0.25rem solid #f5b43c; box-shadow: 0 1rem 3rem rgba(0, 0, 0, 0.6); color: #fff; pointer-events: none; }
#etv-stream-info .etv-si-title { font-size: 1.25rem; font-weight: 700; color: #f5b43c; margin-bottom: 0.7rem; }
#etv-stream-info .etv-si-row { display: flex; gap: 0.8rem; align-items: baseline; font-size: 1.05rem; line-height: 1.4; margin-top: 0.45rem; }
#etv-stream-info .etv-si-tag { flex: none; min-width: 5.2rem; padding: 0.1rem 0.5rem; border-radius: 0.5rem; background-color: rgba(255, 255, 255, 0.1); font-weight: 700; text-align: center; font-size: 0.95rem; }
#etv-stream-info .etv-si-text { flex: 1; opacity: 0.92; }
#etv-stream-info .etv-si-warn .etv-si-tag { background-color: rgba(255, 140, 60, 0.3); color: #ffb07a; }

/* ---- beta.12: detail page. Full, readable description; bigger facts and genres; no Share on the TV (Like/Love stay: Stremio account ratings);
   IMDb rating and genre pills are information, not buttons (no focus, no pointer). */
html.etv-tv .hero-xD2Bo .description-hxlWz { -webkit-line-clamp: 6 !important; max-width: 56rem !important; font-size: 1.7rem !important; line-height: 1.55 !important; color: rgba(255, 255, 255, 0.86) !important; margin-top: 1.6rem !important; }
html.etv-tv .hero-xD2Bo .more-bY6bx { display: none !important; }
/* beta.21: the detail column (logo, episode still, facts, description, buttons) never shows a scrollbar; ficha.ts trims the
   description (6 lines down to 3) until the column fits, so the buttons are not cut at the bottom */
html.etv-tv .hero-ZcW1c::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }
html.etv-tv .hero-xD2Bo .facts-BdLyr { font-size: 1.55rem !important; line-height: 2rem !important; --imdb-height: 2.6rem; --imdb-size: 4.2rem; }
html.etv-tv .hero-xD2Bo .facts-BdLyr .fact-d6mEo, html.etv-tv .hero-xD2Bo .facts-BdLyr .rating-WUaV1 { font-size: 1.55rem !important; }
html.etv-tv .hero-xD2Bo .links-r016z .label-OYVH9 { font-size: 1.05rem !important; line-height: 1.5rem !important; }
html.etv-tv .hero-xD2Bo .links-r016z .pill-dDgpt { font-size: 1.2rem !important; padding: 0.35rem 0.9rem !important; }
html.etv-tv .hero-xD2Bo .facts-BdLyr .imdb-RkdxN, html.etv-tv .hero-xD2Bo .links-r016z .pill-dDgpt { pointer-events: none !important; cursor: default !important; }
html.etv-tv .hero-xD2Bo .facts-BdLyr .imdb-RkdxN:focus, html.etv-tv .hero-xD2Bo .links-r016z .pill-dDgpt:focus { outline: none !important; box-shadow: none !important; background-color: transparent !important; }
html.etv-tv .actions-vSzfT .button-obORB.round-zEvda { display: none !important; }
/* beta.27: the Resume button (title page) looks like See more until it has the focus: a gold outline, gold text and a light
   gold tint, so "filled gold" always means "this is where you are". Focused it is filled gold with a halo and grows a little;
   keys.ts gives it the focus when the page opens (Netflix, Prime Video and Disney+ open a title on Resume).
   beta.28: the outline is the look in every state but "D-pad focus" and "pointer over it": with the Magic Remote the focus stays
   on the button after the pointer leaves it, and Stremio's own :focus colour (green) showed then. */
html.etv-tv .actions-vSzfT .play-button-UgPyE { background-color: rgba(245, 180, 60, 0.12) !important; color: #f5b43c !important; box-shadow: inset 0 0 0 0.16rem rgba(245, 180, 60, 0.75) !important; backdrop-filter: blur(5px); transition: none !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE * { color: #f5b43c !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE .separator-HJ8eC { background-color: rgba(245, 180, 60, 0.5) !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE .sublabel-l3dKZ { opacity: 0.9; }
/* the detail column clips at its padding box, 0.5rem left of the buttons: it starts 1.5rem further left with 1.5rem more padding
   (and 1.5rem more max width), so the halo is not cut and nothing in the column moves */
html.etv-tv .hero-ZcW1c { margin-left: -1.5rem !important; padding-left: 2rem !important; max-width: calc(50rem + 0.5rem + 3.5rem + 1.5rem) !important; }
html.etv-dpad .actions-vSzfT .play-button-UgPyE:focus, html.etv-pointer .actions-vSzfT .play-button-UgPyE:hover { background-color: #f5b43c !important; color: #1a1408 !important; box-shadow: 0 0 0 0.25rem rgba(245, 180, 60, 0.35), 0 0 1.6rem 0.35rem rgba(245, 180, 60, 0.6) !important; transform: scale(1.04); transform-origin: left center; }
html.etv-dpad .actions-vSzfT .play-button-UgPyE:focus *, html.etv-pointer .actions-vSzfT .play-button-UgPyE:hover * { color: #1a1408 !important; }
html.etv-dpad .actions-vSzfT .play-button-UgPyE:focus .separator-HJ8eC, html.etv-pointer .actions-vSzfT .play-button-UgPyE:hover .separator-HJ8eC { background-color: rgba(26, 20, 8, 0.4) !important; opacity: 1; }
html.etv-dpad .actions-vSzfT .play-button-UgPyE:focus .sublabel-l3dKZ, html.etv-pointer .actions-vSzfT .play-button-UgPyE:hover .sublabel-l3dKZ { opacity: 0.85; }
/* beta.28: the title page's buttons read from the couch, like the leading streaming apps on a TV (one row, every button the same
   height, round icon buttons with their name over the one you are on): 4rem tall instead of 3.5rem, bigger icons and text,
   brighter icons, and a wider gap after Resume so its halo does not run into Add to library. */
html.etv-tv .actions-vSzfT .play-button-UgPyE { height: 4rem !important; padding: 0 2rem !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE .icon-dC7F4 { width: 1.6rem !important; height: 1.6rem !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE .label-mgEau, html.etv-tv .actions-vSzfT .play-button-UgPyE .sublabel-l3dKZ { font-size: 1.15rem !important; }
html.etv-tv .actions-vSzfT .play-button-UgPyE .sublabel-l3dKZ { max-width: 16rem !important; }
html.etv-tv .actions-vSzfT .primary-M9z8y { margin-right: 2.25rem !important; }
html.etv-tv .actions-vSzfT .button-obORB, html.etv-tv .actions-vSzfT .group-HhJHU { height: 4rem !important; }
html.etv-tv .actions-vSzfT .button-obORB .icon-S_5aa { width: 1.6rem !important; height: 1.6rem !important; opacity: 1; }
html.etv-tv .actions-vSzfT .button-obORB .label-OHDbz { font-size: 1.1rem !important; }
html.etv-tv .actions-vSzfT .toggle-button-DCx8o { --glyph: 1.75rem !important; --icon-opacity: 0.95; width: 4rem !important; height: 4rem !important; }
html.etv-tv .actions-vSzfT .rate-button-CqORj { width: 4rem !important; height: 4rem !important; }
html.etv-tv .actions-vSzfT .rate-button-CqORj .glyph-ENjdo { width: 1.75rem !important; height: 1.75rem !important; }
html.etv-tv .actions-vSzfT .rate-button-CqORj .icon-ylGkT { opacity: 0.95; }
/* beta.28: tooltips (the name of an icon button) in a size you can read from the couch; P18 puts them right over their button */
html.etv-tv .tooltip-container-Qpse8 { height: auto !important; min-height: 2.6rem; padding: 0.35rem 1.1rem !important; font-size: 1.1rem !important; font-weight: 600; white-space: nowrap; pointer-events: none; }

/* ---- beta.14: side info panel (Discover, Library). Same width; bigger text and the full description, scrolling down
   inside the panel; IMDb rating and genres are information only. */
html.etv-tv .meta-preview-cxfDT .description-ttBdo { font-size: 1.3rem !important; line-height: 1.6 !important; -webkit-line-clamp: unset !important; display: block !important; overflow: visible !important; max-height: none !important; color: rgba(255, 255, 255, 0.88) !important; }
html.etv-tv .meta-preview-cxfDT .facts-eEF3U { font-size: 1.4rem !important; }
html.etv-tv .meta-preview-cxfDT .facts-eEF3U .fact-d6mEo, html.etv-tv .meta-preview-cxfDT .facts-eEF3U .rating-WUaV1 { font-size: 1.4rem !important; }
html.etv-tv .meta-preview-cxfDT .links-CeqYr .label-YcLVg { font-size: 1.05rem !important; }
html.etv-tv .meta-preview-cxfDT .links-CeqYr .pill-NOEIy { font-size: 1.15rem !important; }
html.etv-tv .facts-ScZPy .imdb-RkdxN, html.etv-tv .links-CeqYr .pill-NOEIy { pointer-events: none !important; cursor: default !important; }
html.etv-tv .facts-ScZPy .imdb-RkdxN:focus, html.etv-tv .links-CeqYr .pill-NOEIy:focus, html.etv-tv .facts-ScZPy .imdb-RkdxN:hover, html.etv-tv .links-CeqYr .pill-NOEIy:hover { outline: none !important; box-shadow: none !important; background-color: transparent !important; }

/* ---- beta.15: visible scrollbars (vertical scroll areas: source list, side panel, pages) in the accent purple, and
   the codec pre-filter (sources hidden by data-etv-hide, the note and its Show button). */
html.etv-tv ::-webkit-scrollbar { width: 0.55rem; }
html.etv-tv ::-webkit-scrollbar-track { background-color: rgba(255, 255, 255, 0.06); border-radius: 0.55rem; }
html.etv-tv ::-webkit-scrollbar-thumb { background-color: var(--accent-background-color) !important; border-radius: 0.55rem; min-height: 3rem; }
html.etv-tv .streams-SXFDX .body-uc6EM { padding-right: 0.4rem; }
html.etv-tv .streams-SXFDX [data-etv-hide] { display: none !important; }
#etv-codec-note { margin: 1rem 0.4rem 1.2rem; padding: 1rem 1.1rem; border-radius: 1rem; background-color: rgba(255, 255, 255, 0.06); display: flex; align-items: center; gap: 1rem; }
#etv-codec-note .etv-codec-text { flex: 1; font-size: 1.15rem; line-height: 1.45; opacity: 0.9; }
/* beta.22: "Recomendado TV" note (what this TV reports it decodes), at the top of the list */
#etv-tvpick-note { margin: 0.4rem 0.4rem 1rem; padding: 0.9rem 1.1rem; border-radius: 1rem; background-color: rgba(245, 180, 60, 0.1); font-size: 1.1rem; line-height: 1.45; color: rgba(255, 255, 255, 0.88); }
#etv-codec-note .etv-codec-btn { flex: none; font: inherit; font-size: 1.15rem; font-weight: 700; color: #1a1408; background-color: rgba(245, 180, 60, 0.85); border: 0; border-radius: 2rem; padding: 0.5rem 1.2rem; cursor: pointer; }
html:not(.etv-pointer) #etv-codec-note .etv-codec-btn:focus, #etv-codec-note .etv-codec-btn:hover { background-color: #f5b43c; outline: none !important; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.6) !important; }

/* ---- beta.16: no Addons section on the TV. Installing addons is left to the web or desktop app (same account). The
   side-menu entry and the "Install addons" button of the source list are hidden; the route itself still works. */
html.etv-tv .vertical-nav-bar-container-UPAkA a[href="#/addons"], html.etv-tv .vertical-nav-bar-container-UPAkA a[href^="#/addons?"] { display: none !important; }
html.etv-tv .streams-SXFDX .install-button-yBclC { display: none !important; }

/* ---- beta.17: "See more" under a cut description, and the movie/series card (#etv-ficha, in the overlay shadow root).
   No flex gap (Chromium 79): margins. Focus is a ring or a gold fill, never a box. */
#etv-more-btn { flex: none; align-self: flex-start; margin-top: 0.8rem; font: inherit; font-size: 1.15rem; font-weight: 700; color: #f5b43c; background-color: rgba(245, 180, 60, 0.12); border: 0.12rem solid rgba(245, 180, 60, 0.55); border-radius: 2rem; padding: 0.4rem 1.3rem; cursor: pointer; }
#etv-related-btn { flex: none; align-self: flex-start; margin-top: 0.6rem; font: inherit; font-size: 1.15rem; font-weight: 700; color: #fff; background-color: rgba(255, 255, 255, 0.1); border: 0.12rem solid rgba(255, 255, 255, 0.35); border-radius: 2rem; padding: 0.4rem 1.3rem; cursor: pointer; }
#etv-related-btn:focus, #etv-related-btn:hover { outline: none !important; background-color: #f5b43c; color: #1a1408; border-color: #f5b43c; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.55) !important; }
#etv-related { position: fixed; top: 0; left: 0; right: 0; bottom: 0; color: #fff; overflow: hidden; background-color: #0c0b14; font-family: 'PlusJakartaSans', Arial, Helvetica, sans-serif; }
#etv-related .etv-rel-body { box-sizing: border-box; height: 100%; padding: 3.2rem 0 2rem 5rem; overflow-y: auto; }
#etv-related .etv-rel-body::-webkit-scrollbar { width: 0; height: 0; display: none; }
#etv-related .etv-rel-sec { margin-bottom: 2.2rem; }
#etv-related .etv-rel-h { color: #f5b43c; font-size: 1.5rem; font-weight: 700; margin-bottom: 1rem; }
#etv-related .etv-rel-row { display: flex; overflow-x: auto; padding: 0.8rem 5rem 1rem 0.8rem; margin-left: -0.8rem; }
#etv-related .etv-rel-row::-webkit-scrollbar { width: 0; height: 0; display: none; }
#etv-related .etv-rel-card { flex: none; width: 12.5rem; margin-right: 1.4rem; padding: 0; border: 0; background: transparent; color: #fff; font: inherit; text-align: left; cursor: pointer; border-radius: 1rem; }
#etv-related .etv-rel-poster { display: block; width: 12.5rem; height: 18.75rem; border-radius: 1rem; overflow: hidden; background-color: rgba(255, 255, 255, 0.08); box-shadow: 0 0.8rem 1.6rem rgba(0, 0, 0, 0.5); }
#etv-related .etv-rel-poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
#etv-related .etv-rel-name { display: block; margin-top: 0.6rem; font-size: 1.15rem; font-weight: 700; line-height: 1.3; max-height: 3rem; overflow: hidden; }
#etv-related .etv-rel-year { display: block; font-size: 1rem; opacity: 0.7; margin-top: 0.15rem; }
#etv-related .etv-rel-current .etv-rel-year { color: #f5b43c; opacity: 1; font-weight: 700; }
#etv-related .etv-rel-current .etv-rel-poster { box-shadow: 0 0 0 0.25rem rgba(245, 180, 60, 0.6), 0 0.8rem 1.6rem rgba(0, 0, 0, 0.5); }
#etv-related .etv-rel-card { display: flex; flex-direction: column; justify-content: flex-start; align-self: flex-start; }
#etv-related .etv-rel-card:focus, #etv-related .etv-rel-card:hover { outline: none !important; background: transparent !important; background-color: transparent !important; box-shadow: none !important; color: #fff !important; }
#etv-related .etv-rel-card:focus .etv-rel-name { color: #f5b43c !important; }
#etv-related .etv-rel-card:focus .etv-rel-year { color: rgba(255, 255, 255, 0.85) !important; }
#etv-related .etv-rel-card .etv-rel-poster img { color: transparent !important; }
#etv-related .etv-rel-card:focus .etv-rel-poster { box-shadow: 0 0 0 0.35rem #f5b43c, 0 0 1.6rem rgba(245, 180, 60, 0.6) !important; transform: scale(1.04); }
#etv-related .etv-ficha-close { position: absolute; top: 2.2rem; right: 2.6rem; z-index: 2; width: 3.6rem; height: 3.6rem; border-radius: 50%; border: 0; background-color: rgba(255, 255, 255, 0.12); color: #fff; font: inherit; font-size: 1.5rem; line-height: 3.6rem; text-align: center; cursor: pointer; padding: 0; }
#etv-related .etv-ficha-close:focus { outline: none !important; background-color: #f5b43c; color: #1a1408; }
#etv-more-btn:focus, #etv-more-btn:hover { outline: none !important; background-color: #f5b43c; color: #1a1408; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.55) !important; }
html.etv-tv .hero-xD2Bo .description-hxlWz { cursor: pointer; }
#etv-ficha { position: fixed; top: 0; left: 0; right: 0; bottom: 0; color: #fff; overflow: hidden; background-color: #0c0b14; font-family: 'PlusJakartaSans', Arial, Helvetica, sans-serif; }
#etv-ficha .etv-ficha-bg { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background-size: cover; background-position: center top; opacity: 0.55; }
#etv-ficha .etv-ficha-shade { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: linear-gradient(90deg, rgba(12, 11, 20, 0.98) 0%, rgba(12, 11, 20, 0.92) 50%, rgba(12, 11, 20, 0.6) 100%), linear-gradient(0deg, rgba(12, 11, 20, 0.95) 0%, rgba(12, 11, 20, 0) 45%); }
#etv-ficha .etv-ficha-close { position: absolute; top: 2.2rem; right: 2.6rem; z-index: 2; width: 3.6rem; height: 3.6rem; border-radius: 50%; border: 0; background-color: rgba(255, 255, 255, 0.12); color: #fff; font: inherit; font-size: 1.5rem; line-height: 3.6rem; text-align: center; cursor: pointer; padding: 0; }
#etv-ficha .etv-ficha-close:focus, #etv-ficha .etv-ficha-close:hover { outline: none !important; background-color: #f5b43c; color: #1a1408; box-shadow: 0 0 1.3rem rgba(245, 180, 60, 0.6) !important; }
#etv-ficha .etv-ficha-body { position: relative; z-index: 1; display: flex; align-items: flex-start; box-sizing: border-box; height: 100%; padding: 4rem 6rem 2.5rem 5rem; }
#etv-ficha .etv-ficha-poster { flex: none; width: 17rem; height: 25.5rem; object-fit: cover; border-radius: 1.2rem; margin-right: 3.2rem; box-shadow: 0 1.5rem 3rem rgba(0, 0, 0, 0.6); }
#etv-ficha .etv-ficha-main { flex: 1; min-width: 0; max-width: 68rem; display: flex; flex-direction: column; max-height: 100%; }
#etv-ficha .etv-ficha-head { flex: none; display: flex; align-items: center; }
#etv-ficha .etv-ficha-meta { flex: 1; min-width: 0; margin-left: 2.6rem; }
#etv-ficha .etv-ficha-logo { flex: none; max-width: 22rem; max-height: 7.5rem; object-fit: contain; object-position: left center; }
#etv-ficha .etv-ficha-title { flex: none; max-width: 26rem; font-size: 2.4rem; font-weight: 700; line-height: 1.15; }
#etv-ficha .etv-ficha-facts { display: flex; align-items: center; flex-wrap: wrap; font-size: 1.5rem; font-weight: 600; }
#etv-ficha .etv-ficha-fact { margin-right: 2rem; }
#etv-ficha .etv-ficha-imdb i { font-style: normal; font-weight: 800; font-size: 0.95rem; color: #000; background-color: #f5c518; border-radius: 0.3rem; padding: 0.1rem 0.4rem; margin-left: 0.55rem; vertical-align: middle; }
#etv-ficha .etv-ficha-genres { display: flex; flex-wrap: wrap; margin-top: 0.8rem; margin-bottom: -0.6rem; }
#etv-ficha .etv-ficha-pill { font-size: 1.1rem; padding: 0.3rem 0.95rem; border-radius: 2rem; background-color: rgba(255, 255, 255, 0.1); margin: 0 0.6rem 0.6rem 0; }
#etv-ficha .etv-ficha-h { color: #f5b43c; font-size: 1.05rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 0.55rem; }
#etv-ficha .etv-ficha-h-top { flex: none; margin-top: 1.8rem; }
#etv-ficha .etv-ficha-desc { flex: 0 1 auto; min-height: 3.4rem; overflow-y: auto; padding: 0.5rem 1.2rem 0.5rem 0.9rem; margin-left: -0.9rem; font-size: 1.5rem; line-height: 1.6; color: rgba(255, 255, 255, 0.9); border-radius: 0.9rem; outline: none; }
#etv-ficha .etv-ficha-desc p { margin: 0; }
#etv-ficha .etv-ficha-desc:focus { outline: none !important; background-color: rgba(245, 180, 60, 0.16) !important; color: rgba(255, 255, 255, 0.95) !important; box-shadow: 0 0 1.4rem rgba(245, 180, 60, 0.3) !important; }
#etv-ficha .etv-ficha-desc:focus * { color: inherit !important; }
#etv-ficha .etv-ficha-desc::-webkit-scrollbar { width: 0.55rem; }
#etv-ficha .etv-ficha-desc::-webkit-scrollbar-track { background-color: rgba(255, 255, 255, 0.06); border-radius: 0.55rem; }
#etv-ficha .etv-ficha-desc::-webkit-scrollbar-thumb { background-color: var(--accent-background-color, #7b5bf5); border-radius: 0.55rem; }
#etv-ficha .etv-ficha-hint { flex: none; font-size: 1rem; opacity: 0.6; margin-top: 0.5rem; }
#etv-ficha .etv-ficha-section { flex: none; margin-top: 1.5rem; }
#etv-ficha .etv-ficha-cast { display: flex; flex-wrap: wrap; }
#etv-ficha .etv-ficha-person { display: flex; align-items: center; margin: 0 2rem 1rem 0; }
#etv-ficha .etv-ficha-avatar { flex: none; width: 3rem; height: 3rem; line-height: 2.76rem; text-align: center; border-radius: 50%; box-sizing: border-box; border: 0.12rem solid rgba(245, 180, 60, 0.6); background-color: rgba(245, 180, 60, 0.15); color: #f5b43c; font-weight: 700; font-size: 1.05rem; margin-right: 0.75rem; }
#etv-ficha .etv-ficha-pname { font-size: 1.2rem; }
#etv-ficha .etv-ficha-credits { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-column-gap: 2.5rem; grid-row-gap: 1.2rem; margin-top: 1.2rem; }
#etv-ficha .etv-ficha-v { font-size: 1.2rem; line-height: 1.45; color: rgba(255, 255, 255, 0.9); }

/* beta.17b: age rating out of the genres, as a badge next to year/runtime/IMDb */
html.etv-tv [data-etv-age], html.etv-tv [data-etv-age-row] { display: none !important; }
.etv-age { display: inline-block; font-weight: 700; font-size: 0.8em; line-height: 1.3; padding: 0.1em 0.5em; border: 0.12rem solid rgba(255, 255, 255, 0.75); border-radius: 0.35rem; color: #fff; vertical-align: middle; }
html.etv-tv .facts-BdLyr .etv-age-badge, html.etv-tv .facts-eEF3U .etv-age-badge { flex: none; margin-left: 0; }
#etv-ficha .etv-ficha-fact.etv-age { font-size: 1.1rem; padding: 0.15rem 0.6rem; }

/* beta.20: everything the remote selects lights up as intensely as See more. Stremio dims some buttons (the < back button to 60%,
   the settings side menu to 40%); with focus they go fully opaque, so the gold is the same solid #f5b43c everywhere. */
html:not(.etv-pointer) .back-button-container-lDB1N:focus, html:not(.etv-pointer) .item-KTrRf:focus { opacity: 1 !important; }
html:not(.etv-pointer) .back-button-container-lDB1N:focus { box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.6) !important; }

/* ---- performance mode: no backdrop blur, no non-essential transitions or animations ---- */
html.etv-perf *, html.etv-perf *::before, html.etv-perf *::after {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  /* 1ms, not none: stremio-web's <Transition> unmounts on transitionend, which never fires for transition none */
  transition-duration: 0.001s !important;
  transition-delay: 0s !important;
  animation-duration: 0.001s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  scroll-behavior: auto !important;
}

/* ---- overlay root, dialogs, option lists ---- */
#etv-overlay-root { position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 2147483000; pointer-events: none; }
#etv-overlay-root > * { pointer-events: auto; }
.etv-modal-backdrop {
  position: fixed; left: 0; top: 0; right: 0; bottom: 0;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.78); color: #fff;
  font-family: 'PlusJakartaSans', Arial, Helvetica, sans-serif; font-size: 26px; user-select: none;
}
.etv-modal {
  display: flex; flex-direction: column; box-sizing: border-box;
  width: 90%; max-width: 1000px; max-height: 90%;
  background: #1b1b26; border-radius: 22px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.7); overflow: hidden;
}
.etv-modal-wide { max-width: 1500px; }
.etv-modal-tall { height: 90%; }
.etv-modal-content { display: flex; flex-direction: column; flex: 1; min-height: 0; padding: 36px 44px 32px; box-sizing: border-box; }
.etv-modal-title { font-size: 36px; font-weight: 700; line-height: 1.25; margin-bottom: 20px; word-break: break-word; }
.etv-modal-body { flex: 1; min-height: 0; overflow-y: auto; }
.etv-modal-body-fill { display: flex; flex-direction: column; }
.etv-modal-body-scroll { max-height: 62vh; overflow-y: auto; }
.etv-modal-text { font-size: 26px; line-height: 1.5; margin: 0 0 16px; color: rgba(255, 255, 255, 0.88); word-break: break-word; }
.etv-pre { white-space: pre-wrap; }
.etv-modal-buttons { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 24px; margin-top: 28px; }
.etv-btn {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-height: 64px; padding: 0 44px; border-radius: 32px; cursor: pointer; white-space: nowrap;
  background: rgba(255, 255, 255, 0.14); color: #fff; font-size: 26px; font-weight: 700;
}
.etv-btn > div { font: inherit; color: inherit; }
.etv-btn-primary { background: var(--accent-color, var(--primary-accent-color, #5b45d6)); }
.etv-btn-danger { background: rgba(220, 38, 38, 0.8); }
.etv-btn.disabled, .etv-btn[aria-disabled="true"] { opacity: 0.5; }
.etv-input {
  display: block; width: 100%; box-sizing: border-box; height: 72px; padding: 0 24px; font-size: 28px; color: #fff;
  background: rgba(255, 255, 255, 0.1); border: 2px solid rgba(255, 255, 255, 0.2); border-radius: 36px; outline: none;
}
.etv-input-label { display: block; width: 100%; margin: 0; padding: 0; }
.etv-option-list { display: flex; flex-direction: column; gap: 10px; max-height: 58vh; overflow-y: auto; padding: 6px; }
.etv-option-row {
  display: flex; align-items: center; justify-content: space-between; gap: 20px; box-sizing: border-box;
  min-height: 72px; padding: 12px 28px; border-radius: 16px; background: rgba(255, 255, 255, 0.07); cursor: pointer;
}
.etv-option-row.etv-selected { background: rgba(245, 180, 60, 0.2); }
.etv-option-label { font-size: 28px; }
.etv-option-desc { font-size: 22px; opacity: 0.65; }
.etv-option-dot { width: 18px; height: 18px; border-radius: 50%; background: #f5b43c; flex: none; }
.etv-source {
  flex: 1; min-height: 0; margin: 0; padding: 20px; overflow: auto; box-sizing: border-box;
  background: #000; border-radius: 12px; color: #d8dee9; font: 22px/1.4 Consolas, 'Courier New', monospace;
  white-space: pre; user-select: text; tab-size: 4;
}
.etv-image-viewer { background: rgba(0, 0, 0, 0.92); }
.etv-image-holder { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; cursor: pointer; }
.etv-image-full { max-width: 94%; max-height: 94%; object-fit: contain; border-radius: 8px; }
.etv-kv { display: grid; grid-template-columns: 240px 1fr; gap: 10px 28px; font-size: 24px; margin-bottom: 18px; }
.etv-kv-k { opacity: 0.6; }
.etv-kv-v { word-break: break-all; user-select: text; white-space: pre-wrap; }
.etv-warn { padding: 18px 24px; border-radius: 14px; background: rgba(245, 158, 11, 0.16); border: 2px solid rgba(245, 158, 11, 0.6); color: #ffe3a3; font-size: 26px; line-height: 1.45; margin-bottom: 18px; }
.etv-danger { background: rgba(220, 38, 38, 0.18); border-color: rgba(220, 38, 38, 0.7); color: #ffc9c9; }
.etv-badge { display: inline-block; padding: 4px 16px; border-radius: 999px; font-size: 22px; font-weight: 700; }
.etv-badge-ok { background: rgba(81, 207, 102, 0.2); color: #8ce99a; }
.etv-badge-bad { background: rgba(245, 158, 11, 0.25); color: #ffd27a; }
.etv-select-btn { display: inline-flex; align-items: center; min-width: 260px; min-height: 64px; padding: 0 28px; box-sizing: border-box; border-radius: 32px; background: rgba(255, 255, 255, 0.1); cursor: pointer; font-size: 26px; }
.etv-mini-icon { width: 30px; height: 30px; }

/* ---- toasts (fallback container; Stremio's own container is used when present) ---- */
.etv-toasts { position: fixed; right: 40px; bottom: 40px; z-index: 2147483100; display: flex; flex-direction: column; gap: 12px; }
.etv-toast { font-size: 24px; }

/* ---- player panel, stats, secondary subtitles ---- */
.etv-panel { max-width: 1000px; }
.etv-panel-row { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 76px; padding: 10px 30px; margin-bottom: 12px; border-radius: 16px; background: rgba(255, 255, 255, 0.08); cursor: pointer; box-sizing: border-box; }
.etv-panel-label { font-size: 28px; }
.etv-panel-val { font-size: 26px; opacity: 0.75; text-align: right; }
.etv-stats-hud {
  position: fixed; top: 6%; left: 3%; z-index: 2147483100; width: 760px; max-width: 70%; box-sizing: border-box;
  padding: 22px 28px; border-radius: 18px; background: rgba(8, 8, 14, 0.9); border: 2px solid rgba(255, 255, 255, 0.16);
  color: #f4f4f5; font-family: 'PlusJakartaSans', Arial, sans-serif; user-select: none;
}
.etv-stats-title { font-size: 30px; font-weight: 700; margin-bottom: 14px; }
.etv-stats-grid { display: grid; grid-template-columns: 240px 1fr; gap: 8px 22px; font-size: 24px; line-height: 1.35; font-variant-numeric: tabular-nums; }
.etv-stats-k { opacity: 0.55; }
.etv-stats-v { word-break: break-all; }
.etv-secondary-subs {
  position: absolute; top: 5%; left: 10%; right: 10%; z-index: 5; text-align: center; pointer-events: none;
  font-size: 40px; line-height: 1.25; font-weight: 600; color: #fff; white-space: pre-wrap;
  text-shadow: 0 0 6px #000, 0 0 6px #000, 2px 2px 4px #000;
}
.enhanced-audio-menu-layer { position: absolute; right: 4rem; bottom: 8rem; max-height: calc(100% - 13.5rem); max-width: calc(100% - 4rem); border-radius: var(--border-radius, 1rem); background-color: var(--modal-background-color, #1b1b26); box-shadow: 0 1.35rem 2.7rem rgba(0,0,0,0.4); overflow: auto; z-index: 1; }
.enhanced-audio-menu .eam-container { display: flex; flex-direction: column; max-height: 25rem; width: 20rem; }
.enhanced-audio-menu .eam-header { padding: 1.5rem 2rem; font-weight: 700; font-size: 1.4rem; }
.enhanced-audio-menu .eam-list { display: flex; flex-direction: column; gap: 0.5rem; overflow-y: auto; padding: 0 1rem 1rem; }
.enhanced-audio-menu .eam-option { display: flex; align-items: center; gap: 1rem; min-height: 4rem; padding: 0 1.5rem; border-radius: var(--border-radius, 1rem); cursor: pointer; box-sizing: border-box; }
.enhanced-audio-menu .eam-option:hover, .enhanced-audio-menu .eam-option.selected { background-color: var(--surface-background-color, rgba(255,255,255,0.08)); }
.enhanced-audio-menu .eam-info { flex: 1; display: flex; flex-direction: column; }
.enhanced-audio-menu .eam-lang { font-size: 1.3rem; }
.enhanced-audio-menu .eam-label { font-size: 1rem; opacity: 0.55; }
.enhanced-audio-menu .eam-icon { width: 0.7rem; height: 0.7rem; border-radius: 100%; background-color: var(--action-color, #f5b43c); }
/* ---- PIN pad (pinpad.ts): 3x4 keypad under every Stremio PIN field. Grid gap works natively on Chromium 79.
   beta.7/beta.8: round keys, [empty, 0, delete] bottom row, the focused key is filled gold (no outline ring). ---- */
.etv-pinpad { display: grid; grid-template-columns: repeat(3, 4.6rem); grid-gap: 1.1rem; gap: 1.1rem; justify-content: center; margin: 1.8rem auto 0; }
.etv-pinpad .etv-pinkey, .etv-pinpad .etv-pinkey-spacer { width: 4.6rem; height: 4.6rem; }
.etv-pinpad .etv-pinkey { display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 50%; background-color: rgba(255, 255, 255, 0.08); color: #fff; font-size: 1.9rem; font-weight: 500; line-height: 1; cursor: pointer; font-family: inherit; }
.etv-pinpad .etv-pinkey-fn { font-size: 2.1rem; }
.etv-pinpad .etv-pinkey svg { display: block; width: 2rem; height: 2rem; }
.etv-pinpad.etv-pinpad-small .etv-pinkey svg { width: 1.4rem; height: 1.4rem; }
.etv-pinpad .etv-pinkey:focus, .etv-pinpad .etv-pinkey:hover { background-color: #f5b43c; color: #1a1408; opacity: 1; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.4) !important; }
html.etv-dpad .etv-pinpad .etv-pinkey:focus { outline: none !important; box-shadow: 0 0 1.2rem rgba(245, 180, 60, 0.4) !important; }
.etv-pinpad.etv-pinpad-small { grid-template-columns: repeat(3, 3.4rem); grid-gap: 0.6rem; gap: 0.6rem; margin-top: 1rem; }
.etv-pinpad.etv-pinpad-small .etv-pinkey, .etv-pinpad.etv-pinpad-small .etv-pinkey-spacer { width: 3.4rem; height: 3.4rem; font-size: 1.3rem; }
.etv-pinpad.etv-pinpad-small .etv-pinkey-fn { font-size: 1.15rem; }
/* The profile PIN dialog (profiles.ts marks it data-etv-pin): a rounded dark card with "Enter PIN", the profile name, four dots
   and the pad. No avatar, no close button (Back closes it), no scrollbar. The code-modal children are reordered with flex order. */
html.etv-tv [data-etv-pin] { background-color: #1c1c1e !important; border: 1px solid rgba(255, 255, 255, 0.1); border-top: 0.25rem solid #f5b43c; border-radius: 1.4rem !important; padding: 2.4rem 5.5rem 2.8rem !important; box-shadow: 0 2rem 5rem rgba(0, 0, 0, 0.6) !important; max-height: none !important; }
html.etv-tv [data-etv-pin] [class*="modal-dialog-background-"], html.etv-tv [data-etv-pin] [class*="close-button-container-"] { display: none !important; }
html.etv-tv [data-etv-pin] [class*="modal-dialog-content-"], html.etv-tv [data-etv-pin] [class*="body-container-"] { overflow: visible !important; padding: 0 !important; }
html.etv-tv .code-modal-j_wR5 > * { order: 3; }
html.etv-tv .code-modal-j_wR5 .avatar-QL9Dk { display: none; }
html.etv-tv .code-modal-j_wR5 .title-U9YEP { order: 1; margin: 0; font-size: 2.2rem; font-weight: 700; line-height: 1.2; }
html.etv-tv .code-modal-j_wR5 .name-TrMxT { order: 2; margin: 0.5rem 0 0; font-size: 1.15rem; opacity: 0.55; }
html.etv-tv .code-modal-j_wR5 > .etv-pinpad { order: 4; }
html.etv-tv .code-modal-j_wR5 .pin-code-cHc1y { padding-top: 1.6rem; }
html.etv-tv .code-modal-j_wR5 .pin-code-cHc1y .field-UwpOs { box-sizing: border-box; width: 1.1rem; height: 1.1rem; margin: 0 0.55rem; border-radius: 50%; border: 0.14rem solid rgba(255, 255, 255, 0.35); background: transparent; font-size: 0; }
html.etv-tv .code-modal-j_wR5 .pin-code-cHc1y .field-UwpOs.active-L7A57 { border: 0.14rem solid rgba(255, 255, 255, 0.75); }
html.etv-tv .code-modal-j_wR5 .pin-code-cHc1y .field-UwpOs:not(:empty) { background: #f5b43c; border-color: #f5b43c; }
html.etv-tv .code-modal-j_wR5 .pin-code-cHc1y .input-HMpas { outline: none !important; box-shadow: none !important; }
/* ---- profile picker (beta.6): big round avatars, a ring around the focused one (gap, then a gold ring), a remote hint ----
   Hashed Profile.less / UserProfiles.less names, guarded by tools/check-build.mjs. The ring is a ::before circle, not an outline:
   Chromium 79 draws outlines as rectangles. Stremio sets overflow:hidden on every element, so the tile and the avatar wrapper
   get overflow:visible or the ring is clipped to a square. Hover shows it in pointer (Magic Remote) mode. */
.user-profiles-container-llpXq .profile-CVQEQ { width: 19rem; padding: 1.5rem 1rem; opacity: 0.8; overflow: visible; outline: none !important; box-shadow: none !important; }
.user-profiles-container-llpXq .profile-CVQEQ .avatar-wrapper-RF9tz { margin-bottom: 1.8rem; overflow: visible; isolation: isolate; transition: transform 0.15s ease-out; }
.user-profiles-container-llpXq .profile-CVQEQ .avatar-wrapper-RF9tz::before { content: ""; z-index: -1; position: absolute; top: -0.7rem; left: -0.7rem; right: -0.7rem; bottom: -0.7rem; border-radius: 50%; border: 0.15rem solid rgba(255, 255, 255, 0.22); pointer-events: none; }
.user-profiles-container-llpXq .profile-CVQEQ .avatar-o1eb2 { width: 14rem; height: 14rem; border-radius: 50%; border: 0; overflow: hidden; font-size: 5rem; }
.user-profiles-container-llpXq .profile-CVQEQ .content-aNTYg .header-RQ7al { font-size: 1.8rem; font-weight: 600; }
.user-profiles-container-llpXq .profile-CVQEQ .content-aNTYg .label-xRSMw { display: none; }
.user-profiles-container-llpXq .profile-CVQEQ.locked-bfLPw { opacity: 0.3; }
html:not(.etv-pointer) .user-profiles-container-llpXq .profile-CVQEQ:focus,
html.etv-pointer .user-profiles-container-llpXq .profile-CVQEQ:not(.locked-bfLPw):hover { opacity: 1; outline: none !important; box-shadow: none !important; }
html:not(.etv-pointer) .user-profiles-container-llpXq .profile-CVQEQ:focus .avatar-wrapper-RF9tz,
html.etv-pointer .user-profiles-container-llpXq .profile-CVQEQ:not(.locked-bfLPw):hover .avatar-wrapper-RF9tz { transform: scale(1.06); }
html:not(.etv-pointer) .user-profiles-container-llpXq .profile-CVQEQ:focus .avatar-wrapper-RF9tz::before,
html.etv-pointer .user-profiles-container-llpXq .profile-CVQEQ:not(.locked-bfLPw):hover .avatar-wrapper-RF9tz::before { border: 0; background-color: #f5b43c; box-shadow: 0 0 1.6rem rgba(245, 180, 60, 0.55); }
/* beta.7, minimal: only "Who's watching?", the profiles and the remote hint. Stremio's title text is hidden and the
   question (data-etv-title, set by profiles.ts) is shown instead; the Log out button and the ADMIN label are hidden (Log out
   stays in Settings and in the profile menu). */
html.etv-tv .user-profiles-container-llpXq .content-xzzw_ .title-container-xsU5x { font-size: 0; margin-bottom: 3.5rem; }
html.etv-tv .user-profiles-container-llpXq .content-xzzw_ .title-container-xsU5x[data-etv-title]::before { content: attr(data-etv-title); font-size: 2.8rem; font-weight: 700; }
html.etv-tv .user-profiles-container-llpXq .content-xzzw_ .actions-ljJQ5 { display: none !important; }
html.etv-tv .user-profiles-container-llpXq .content-xzzw_ .profiles-wrapper-yBQ2K { margin-bottom: 0; }
.etv-picker-hint { margin-top: 3rem; font-size: 1.15rem; line-height: 1.5; text-align: center; color: var(--foreground-color-primary, #fff); opacity: 0.8; }
`;

/** Enhanced settings pages. Ported from upstream settingsStyles.ts and resized for the TV. */
export const SETTINGS_CSS = `
.enhanced-page-container { display: none; }
.enhanced-open .enhanced-page-container { display: block; }
.enhanced-open [class*="pane-"] > :not(.enhanced-page-container) { display: none !important; }

#enhanced[data-show="themes"] > .enhanced-category:not([data-category="themes"]),
#enhanced[data-show="plugins"] > .enhanced-category:not([data-category="plugins"]),
#enhanced[data-show="marketplace"] > .enhanced-category:not([data-category="marketplace"]),
#enhanced[data-show="player"] > .enhanced-category:not([data-category="player"]),
#enhanced[data-show="about"] > .enhanced-category:not([data-category="about"]),
#enhanced[data-show="tv"] > .enhanced-category:not([data-category="tv"]) { display: none; }

#enhanced h1 { font-size: 36px; }
#enhanced h2 { font-size: 32px; }
.enhanced-subsection-title {
  color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.6)); font-size: 24px; font-weight: 700;
  letter-spacing: 0.06em; text-transform: uppercase; margin: 28px 0 12px 4px;
}
.enhanced-note { color: rgba(255, 255, 255, 0.72); font-size: 24px; line-height: 1.45; margin: 4px 4px 18px; word-break: break-word; }
.enhanced-heading-block { color: #fff; margin: 0 0 20px; font-size: 26px; line-height: 1.6; }
.enhanced-heading-block a { color: var(--accent-color, var(--primary-accent-color, #f5b43c)); }

.enhanced-option {
  display: flex; align-items: center; justify-content: space-between; gap: 24px; box-sizing: border-box;
  min-height: 72px; padding: 14px 24px; margin-bottom: 12px; border-radius: var(--border-radius, 16px);
  background: var(--surface-background-color, var(--overlay-color, rgba(255, 255, 255, 0.06)));
}
.enhanced-option-heading { flex: 1; min-width: 0; }
.enhanced-option-label { color: var(--foreground-color-primary, #fff); font-size: 26px; line-height: 1.3; white-space: normal; word-break: break-word; }
.enhanced-option-description { font-size: 22px; color: var(--foreground-color-secondary, rgba(255, 255, 255, 0.62)); margin-top: 6px; line-height: 1.4; word-break: break-word; }
.enhanced-option-content { flex: none; display: flex; align-items: center; gap: 14px; max-width: 55%; }
/* BUG-7: inside dialogs the control column gets a real width (a text input used to collapse to ~90px) */
.etv-modal .enhanced-option-content { flex: 0 0 46%; max-width: 46%; min-width: 0; justify-content: flex-end; }
.etv-modal .enhanced-option-content > .etv-input-label, .etv-modal .enhanced-option-content > .etv-select-btn { flex: 1 1 auto; min-width: 0; width: 100%; }
.enhanced-option.etv-disabled { opacity: 0.6; }
.enhanced-option.etv-disabled .enhanced-option-reason { color: #ffd27a; font-size: 22px; margin-top: 6px; line-height: 1.4; }
.enhanced-option[tabindex], .enhanced-option [tabindex] { cursor: pointer; }

.enhanced-option-content .button, .enhanced-button {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-height: 64px; padding: 0 36px; border-radius: 32px; font-size: 24px; font-weight: 700; white-space: nowrap; cursor: pointer;
  background: var(--surface-background-color, rgba(255, 255, 255, 0.12)); color: var(--foreground-color-primary, #fff);
}
.enhanced-option-content .button:hover, .enhanced-button:hover { background: var(--accent-color, var(--primary-accent-color, #5b45d6)); }
.enhanced-option-content .toggle-container-lZfHP { flex: none; }
.enhanced-option.etv-disabled .toggle-container-lZfHP { pointer-events: none; }

.enhanced-link { display: block; padding: 18px 24px; border-radius: var(--border-radius, 16px); background: var(--surface-background-color, rgba(255, 255, 255, 0.06)); cursor: pointer; font-size: 24px; }
.enhanced-link-label { color: var(--foreground-color-primary, #fff); font-weight: 600; }
.enhanced-link:hover { background: var(--accent-color, var(--primary-accent-color, #5b45d6)); }

.marketplace-item-card { transition: border-color 0.2s, background-color 0.2s; }
.marketplace-title { white-space: normal !important; overflow: visible !important; text-overflow: unset !important; word-break: break-word !important; max-width: none !important; }
.marketplace-title.etv-t { font-size: 28px; font-weight: 700; color: #fff; line-height: 1.3; }
.modActionBtn { cursor: pointer; user-select: none; }
.modActionBtn.install-button-container-yfcq5 { background-color: var(--action-background-color, var(--action-color, var(--accent-color, var(--primary-accent-color, #735bf2)))); color: #fff; }
.modActionBtn.uninstall-button-container-oV4Yo { background-color: rgba(220, 38, 38, 0.78); color: #fff; }
.logo-WrsGF { max-width: 100%; max-height: 100%; object-fit: contain; }
.etv-act {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-width: 150px; min-height: 64px; padding: 0 30px; border-radius: 12px; font-weight: 700; font-size: 24px; cursor: pointer; color: #fff; text-decoration: none;
}
.etv-act .label-OnWh2 { color: #fff; font-weight: 700; font-size: 24px; }
.etv-act.disabled { opacity: 0.6; }
.etv-act-repo { background: rgba(255, 255, 255, 0.1); }
.etv-act-update { background-color: #f5bf42; color: #000; }
.etv-act-update .label-OnWh2 { color: #000; }
.etv-act-icon { min-width: 64px; padding: 0 14px; background: rgba(255, 255, 255, 0.1); }
.etv-act-icon svg { width: 34px; height: 34px; fill: currentcolor; }

#mods-list, #enhanced-plugins-list, #enhanced-themes-list {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; width: 100%; box-sizing: border-box; align-items: stretch;
}
#enhanced-plugins-list > [name$="-box"], #enhanced-themes-list > [name$="-box"] { display: flex; min-width: 0; }
#enhanced-plugins-list > [name$="-box"] > .addon-container-lC5KN, #enhanced-themes-list > [name$="-box"] > .addon-container-lC5KN { width: 100%; margin-bottom: 0 !important; }
#enhanced .addon-container-lC5KN .name-container-qIAg8 { font-size: 28px; white-space: normal; }
#enhanced .addon-container-lC5KN .version-container-zdPyN { font-size: 22px; }
#enhanced .addon-container-lC5KN .description-container-v7Jhe { font-size: 24px; line-height: 1.4; max-height: none; white-space: normal; }
/* installed plugin/theme card: info on top, action buttons below (a side-by-side row squeezed the name to ~44px) */
#enhanced .addon-container-lC5KN { flex-direction: column; align-items: stretch; flex-wrap: nowrap; }
#enhanced .addon-container-lC5KN .info-container-AdMB6 { width: 100%; max-width: none; min-width: 0; flex: none; }
#enhanced .addon-container-lC5KN .buttons-container-g0xXr { flex-wrap: wrap; width: 100% !important; max-width: none; margin-top: 12px; justify-content: flex-start; }
#enhanced .addon-container-lC5KN .action-buttons-container-xMVmz { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
#mods-list > :not(.marketplace-item-card), #enhanced-plugins-list > :not([name$="-box"]), #enhanced-themes-list > :not([name$="-box"]) { grid-column: 1 / -1; }
.enhanced-toolbar-row { flex-wrap: wrap; }
/* BUG-9: toolbar buttons keep their natural width (the 55% cap on the content column clipped their labels) */
.enhanced-toolbar-row > .enhanced-option-content { flex: 1 1 auto; max-width: none; flex-wrap: wrap; }
.enhanced-toolbar-row .enhanced-button, .enhanced-toolbar-row .button { flex: none; }
.enhanced-layout-controls { margin-left: auto; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.enhanced-icon-button { width: 64px; height: 64px; min-height: 64px; padding: 0 !important; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.14); box-sizing: border-box; }
.enhanced-icon-button.active { background: var(--accent-color, var(--primary-accent-color, #5b45d6)); border-color: transparent; }
#enhanced[data-list-columns="1"] #mods-list, #enhanced[data-list-columns="1"] #enhanced-plugins-list, #enhanced[data-list-columns="1"] #enhanced-themes-list { grid-template-columns: 1fr; }
.enhanced-page-container.enhanced-wide-layout, .enhanced-page-container.enhanced-wide-layout > #enhanced, .enhanced-page-container.enhanced-wide-layout > #enhanced > .enhanced-category { max-width: none !important; width: 100% !important; flex: 1 1 100% !important; box-sizing: border-box; }
#plugin-reload-warning { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; color: #fff; font-size: 24px; margin: 10px 4px 18px; }
.marketplace-search { display: flex; align-items: center; width: 100%; box-sizing: border-box; min-height: 72px; padding: 0 28px; margin-bottom: 18px; border-radius: var(--border-radius, 16px); background: var(--surface-background-color, rgba(255, 255, 255, 0.08)); border: 2px solid rgba(255, 255, 255, 0.14); }
.marketplace-search input { flex: 1; background: transparent; border: none; outline: none; color: var(--foreground-color-primary, #fff); font-size: 28px; height: 68px; }
.marketplace-search svg { width: 34px; height: 34px; fill: rgba(255, 255, 255, 0.6); margin-left: 12px; flex: none; }
.etv-legend { display: grid; grid-template-columns: 300px 1fr; gap: 8px 24px; font-size: 24px; margin: 4px 4px 18px; }
.etv-legend-k { font-weight: 700; color: #fff; }
.etv-legend-v { color: rgba(255, 255, 255, 0.75); }
.etv-diag { white-space: pre-wrap; font-size: 22px; line-height: 1.5; color: rgba(255, 255, 255, 0.8); user-select: text; margin: 0 4px 18px; }
@media (max-width: 720px) {
  #mods-list, #enhanced-plugins-list, #enhanced-themes-list { grid-template-columns: 1fr; }
}
`;
