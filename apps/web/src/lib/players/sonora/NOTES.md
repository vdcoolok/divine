# Sonora player surface

Ported from the local Sonora desktop checkout at `/home/vd/projects/sonora` (read-only reference).

## Source files read

- `crates/views/src/chrome/player_bar.rs` — four layouts (`classic`, `centered`, `compact`, `minimal`), island modes (`off` / wide / fits), floating + slim seek, stacked narrow layout, volume rising control, time-left clock, transport cluster, tool buttons, held-island logic.
- `crates/views/src/mini_player.rs` — mini player stage, tabs, idle rest (`2s`), sink (`16px`), doze blur (`6px`), header/controls transition.
- `crates/views/src/shells/fullscreen.rs` — cover share/limits (`0.46` tall / `0.34` wide, tight `0.6` / `0.86`, min `96` max `520`), page/column gaps, dock `1.15` / `1.7`, corner gap `8`, pill gap `2` / lift `8`, seek max `420`, visualizer min `160`, veil `0.34` + blur `12px`, text shadow `[2, 8]` @ `0.45`, dock blur `8px`, autohide rest `1000ms`, wake debounce `400ms`, wake travel `3px`, panel leave `0.24`.
- `crates/views/src/chrome/aside/{mod,sheet,queue,interlude,verse,words,body,placed}.rs` — aside tabs, titled workspace panel, lyric sheet constants (`FADE 96`, `VERSE_FADE 1.25`, `PAST 0.4`, `AHEAD 0.6`, `BLUR 0.13`, `VERSE_PADDING 0.15`, `PIN 0.3`, `LAG 24`, `INSTRUMENTAL_BREAK 5s`, karaoke 45Hz, plain growth 1.15), interlude dot timings, queue sections/rows/pin/adder.
- `crates/views/src/shells/workspace.rs` — right sidebar aside toggle/show/reveal, player bar footing, island placement.
- `crates/ui/src/theme.rs` — dark/light default palettes, token schema, `ThemeOverrides`, adaptive tint (`SURFACE_TINT 0.5`, `BORDER_TINT 0.4`, `TEXT_TINT 0.12`, `MIN_ACCENT_SATURATION 0.6`, `MAX_ACCENT_SATURATION 0.85`, `READABLE 4.5`, `LEGIBLE_DISTANCE 0.34`, `NEUTRAL_PIVOT 0.5`), see-through floors (`SURFACE_FLOOR 0.2`, `HEADER_FLOOR 0.15`, `EDGE_FLOOR 0.2`, `SURFACE_WEIGHT 0.68`, `HEADER_WEIGHT 0.5`, `CLEAR_RAMP 0.1`, `BACKDROP_TRANSPARENCY 0.15`).
- `crates/ui/src/{metrics,motion,layout,view,visualizer}.rs` — rounding radii (square 0 / subtle 6 / rounded 10 / round 20px), row sizes, pacing (slow / base / quick), stillness, breakpoints (`snug 420`, `roomy 620`, `wide 740`, `vast 1180`, `grand 1440`), visualizer styles (`none`, `bars`, `wave`, `both`).
- `crates/state/src/settings.rs` — default settings: layout `classic`, island `off`, island page on, transparent bar on, time left off, visualizer wave on, lyrics word-synced/karaoke/scroll-plain/romanized on, lyric scales 0.6–2.0, interface scale 0.5–2.0, font 10–24, fullscreen controls autohide `automatic`.
- `assets/themes/**/*.json` — all 15 bundled palettes (31 colour keys plus optional `status_*`).
- `assets/i18n/en-US/{player,settings}.ftl` — labels for queue, lyrics, player bar, settings, shortcuts.
- `crates/ui/src/visualizer.rs` — `VisualizerStyle { None, Bars, Wave, Both }` and `shown()`.

## Modes and layouts mapped

- **Workspace shell** (`shell: 'workspace'`): right-side aside panel with `Lyrics` / `Queue` tabs, hero now-playing stage with cover/title/artist/actions + visualizer, queue sheet with Played / Now playing / Next up sections, docked player bar, attribution footer.
- **Player bar layouts** (`playerBar.layout`):
  - `classic`: now playing | transport over seek | tools + volume + clock.
  - `centered`: left wing (cover + transport) | centered title/artist over seek | right wing (tools + volume + like).
  - `compact`: low row with small cover + details | transport + short seek | tools + volume.
  - `minimal`: transport | cover + title over slim seek (expands on hover, info hides while open) | tools + rising volume.
- **Island** (`playerBar.island`): `off`; `wide` (floats at ≥1180px); `fits` (floats at ≥740px). Floating bar is trimmed, rounded, shadowed, volume rises on hover, and uses the slim seek bar.
- **Stacked narrow layout**: `<740px` for centered/minimal, `<620px` for classic/compact — top row now playing + tools, bottom row transport + seek + volume.
- **Responsive**: portrait/mobile workspace stacks page over aside, hero centers, player bar wraps, volume slider narrows, fullscreen volume hides, mini player fills width, settings panel full width; ≤420px compacts rows and controls; short height (≤620px) compresses cover/stage and hides fullscreen visualizer.
- **Mini player** (`shell: 'mini'`): 420px rounded card, header tabs (cover / lyrics) + open/close, cover stage or lyrics panel, seek + transport + like + rising volume; 2s idle sinks header/controls 16px with 6px blur, wake on pointer move/down.
- **Fullscreen / Now playing** (`shell: 'fullscreen'`): cover art backdrop + veil (`0.34`) and blur (`12px`), floating top chips (back, lyrics, appearance), deck with square cover (46%/34% geometry, clamped 96–520px, tight lyrics shrink), title/artist/album with `[2, 8]` @ `0.45` text shadow, visualizer, full-height lyrics aside, bottom dock with 420px-max seek and pill (shuffle, prev, play, next, repeat, like, volume); controls autohide after 1s idle, wake debounce 400ms / travel 3px; modes `automatic`, `always-shown`, `always-hidden`.
- **Lyrics** (`SonoraLyrics.svelte`): synced scroll with top pin at 30%, fade masks 96px, past 0.4 / ahead 0.6 opacity, inactive blur 0.13rem, karaoke word fill bottom-up to `--word-progress` or line sweep to `--line-progress`, instrumental break dots for ≥5s gaps, romanization, translation, credits, plain mode with auto-scroll growth 1.15, loading skeleton, instrumental/no-track/off/no-result states; panel scale vs fullscreen scale.
- **Queue sheet** (`SonoraQueueSheet.svelte`): Played / Now playing / Next up sections, row height from `rowSize`, artwork, title/artist, `addedBy` attribution with `·`, per-row duration/remaining, current highlight, remove button, add-files input, clear, empty state.
- **Visualizer** (`SonoraVisualizer.svelte`): styles `none`, `bars`, `wave`, `both`; fullscreen/stage/panel variants; animated from `positionMs` and `isPlaying`.

## Themes mapped

- Default palettes: `dark` (`#0b0b0b` / `#fafafa` / primary `#fafafa` / progress `#f5f5f5`, radius 6, font 14) and `light` (`#fafafa` / `#171717`), both with all 31 tokens plus `status_*`.
- 15 bundled palettes: `catppuccin-latte`, `catppuccin-frappe`, `catppuccin-macchiato`, `catppuccin-mocha`, `rose-pine-dawn`, `rose-pine-main`, `rose-pine-moon`, `gruvbox-light`, `gruvbox-light-hard`, `gruvbox-dark`, `gruvbox-dark-hard`, `solarized-light`, `solarized-dark`, `nord`, `dracula` — exact JSON token maps from `assets/themes`.
- Palette applied as `--sonora-*` CSS custom properties; `radius` from `rounding` (`square` 0 / `subtle` 6 / `rounded` 10 / `round` 20) overriding via `--sonora-radius`; `fontSize` and `interfaceScale` scale the root.
- Adaptive theme from cover: `SONORA_ADAPTIVE` constants, `tintSonoraPalette` washing surfaces toward the cover tint and clamping accent saturation (`readableAccentFromTint`); driven by the `artworkTint` prop when `adaptiveTheme` is on.
- See-through transparency: `SONORA_SEE_THROUGH` constants (`HEADER_FLOOR`, `SURFACE_WEIGHT`, `BACKDROP_TRANSPARENCY`) for transparent player bar / blur levels.
- Theme overrides (`SonoraThemeOverrides`): `colors`, `radius`, `fontSize`, editable in Settings via sliders.

## Customization options mapped (`SONORA_CUSTOMIZATION_OPTIONS`)

**Appearance**
- `theme` (select, default `dark`) — dark, light + 15 bundled JSON palettes
- `adaptiveTheme` (toggle, default false)
- `ambient` (toggle, default true)
- `ambientMotion` (toggle, default true)
- `rounding` (select, default `rounded`) — square / subtle / rounded / round
- `rowSize` (select, default `regular`) — compact / regular / spacious
- `pageWidth` (select, default `centered`) — centered / wide
- `fontSize` (range 10–24, default 14)
- `interfaceScale` (range 0.5–2, step 0.1, default 1)
- `blur` (toggle, default true)
- `fullscreenControlsAutohide` (select, default `automatic`) — automatic / always-shown / always-hidden
- `backdrops` (toggle, default true)

**Player bar**
- `playerBar.layout` (select, default `classic`) — classic / centered / compact / minimal
- `playerBar.island` (select, default `off`) — off / wide / fits
- `playerBar.islandPage` (toggle, default true)
- `playerBar.transparent` (toggle, default true)
- `playerBar.timeLeft` (toggle, default false)

**Visualizer**
- `visualizer.enabled` (toggle, default true)
- `visualizer.style` (select, default `wave`) — none / bars / wave / both
- `visualizer.absolute` (toggle, default false)

**Lyrics**
- `lyrics.enabled` (toggle, default true)
- `lyrics.preferWordSynced` (toggle, default true)
- `lyrics.karaoke` (toggle, default true)
- `lyrics.blur` (toggle, default true)
- `lyrics.scrollPlain` (toggle, default true)
- `lyrics.romanized` (toggle, default true)
- `lyrics.panelScale` (range 0.6–2, step 0.05, default 1)
- `lyrics.fullscreenScale` (range 0.6–2, step 0.05, default 1)

**Playback**
- `playback.shuffle` (toggle, default false)
- `playback.repeat` (select, default `off`) — off / all / one
- `playback.volume` (range 0–1, step 0.01, default 1)
- `playback.muted` (toggle, default false)
- `playback.skipSeconds` (number 1–60, default 5)
- `playback.sponsorBlock` (toggle, default false)
- `playback.gapless` (toggle, default true)
- `playback.normalisation` (toggle, default false)
- `autoplaySimilar` (toggle, default true)

**Surface**
- `shell` (select, default `workspace`) — workspace / fullscreen / mini
- `panel` (select, default `lyrics`) — lyrics / queue

## Behaviour mapped

- Seek: pointer drag/click maps `clientX` ratio to duration; arrow keys seek ±`skipSeconds`; buffer state shows animated stripes; seek disabled while buffering or without duration.
- Transport: play/pause via `ontoggleplay` or `onplay`/`onpause`; repeat cycles `off → all → one → off`; shuffle toggles; like toggles `heart`/`heart-filled`.
- Volume: 0–100 slider mapped 0–1; mute toggles; `volume-x` when silent; rising volume on minimal/floating/hover.
- Fullscreen autohide: `always-hidden` hides, `always-shown` pins, `automatic` sleeps after 1000ms of no pointer travel ≥3px and wakes after 400ms debounce.
- Mini player sleep: 2s rest, header rises -16px, dock sinks +16px, both blur 6px; any pointer move/down wakes.
- Lyrics active line: last timed line with `startMs <= positionMs`; clicking a line seeks to its start; word timing uses explicit word start/end or even character distribution across the line.
- Instrumental breaks inserted when gap between previous end and next start ≥5000ms, or for explicit instrumental lines; dots fill across the break.

## Attribution

Sonora — https://github.com/sonorahq/sonora — licensed GPL-3.0-or-later. Player bar layouts, island mode, mini player, fullscreen Now playing shell, aside lyrics/queue, visualizer, settings and theme palettes ported from the local Sonora checkout; attribution is shown in the surface metadata footer and in `index.ts`.
