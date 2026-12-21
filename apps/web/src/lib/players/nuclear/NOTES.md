# Nuclear player surface

Ported from the local Nuclear desktop checkout at `/home/vd/projects/nuclear` (read-only reference).

## Source files read

- `packages/tailwind-config/global.css` — default light/dark CSS custom properties (surfaces, accents, borders, shadows, typography, radii).
- `packages/tailwind-config/theme.css` — theme mappings (`--shadow`, `--shadow-nav`), dark/short/tall/narrow variants.
- `packages/tailwind-config/utilities.css` — `surface-*` utilities, `bg-stripes-diagonal` + `seekbar-stripes` keyframes, `font-stretch`/text utilities.
- `packages/themes/src/basic/{arctic-moss,aurora,ember,lagoon}.css` — exact light/dark palette and gradient overrides.
- `packages/themes/src/advanced/schema.ts` — advanced theme v2 schema (`version`, `name`, `author`, `description`, `tags`, `palette`, `vars`, `dark`) and key/value validation.
- `packages/i18n/src/locales/en_US.json` — playerBar, lyrics and queue strings.
- `packages/ui/src/components/PlayerBar/*` — `PlayerBar`, `PlayerBarRoot`, `PlayerBarNowPlaying`, `PlayerBarControls`, `PlayerBarVolume`, `PlayerBarSeekBar`, `useSeekBar`.
- `packages/ui/src/components/BottomBar.tsx` — `h-16 border-t px-4 surface-bottombar`.
- `packages/ui/src/components/Button/Button.tsx` — variants default/secondary/tertiary/noShadow/text/ghost and sizes.
- `packages/ui/src/components/Slider/Slider.tsx` — track, fill and interaction.
- `packages/ui/src/components/Stepper/{Stepper,StepperButton}.tsx` — divided stepper buttons and value cell.
- `packages/ui/src/components/Toggle/Toggle.tsx`, `Select/Select.tsx`, `Tooltip`, `Skeleton`, `EmptyState`, `ScrollableArea`.
- `packages/ui/src/components/QueuePanel/*`, `QueueItem/*` — queue list, row states (`idle/loading/success/error`), current row.
- `packages/ui/src/components/Lyrics/*` — `LyricsTypeBadge`, `SyncedLyrics`, `SyncedLyricsLines`, `LineSyncedText`, `WordSyncedText`, `InstrumentalBreak`, `LyricsSegment`, `LyricsBackgroundVocals`, `LyricsAnnotations`, `PlainLyrics`, `LyricsSkeleton`, empty states, current-line pill.
- `packages/player/src/components/ConnectedPlayerBar/{ConnectedPlayerBar,ConnectedControls,ConnectedNowPlaying,ConnectedSeekBar,ConnectedVolume}.tsx`.
- `packages/player/src/components/ConnectedQueuePanel.tsx`.
- `packages/player/src/views/Lyrics/*` and `packages/player/src/routes/lyrics.tsx` — toolbar, text sizes, auto-scroll, offset, state ordering.
- `packages/player/src/routes/__root.tsx` — shell placement of player bar and lyrics route.

## Modes and layouts mapped

- Desktop / landscape: `PlayerBar` stack — full-width `h-4` seek bar (elapsed left, negative remaining right, diagonal stripes while buffering) above the `h-16` three-column bottom bar (`minmax(0,1fr) auto minmax(0,1fr)`): 48px cover + title/artist + favorite, transport cluster, volume slider + mute + settings.
- Portrait / mobile: bottom bar reflows to two columns (`now playing + controls` over `now playing + volume`), stacked centered now-playing stage, compact controls, volume hidden at ≤560px, responsive lyrics padding/font sizes.
- Panels: `player` (now-playing stage + docked bar), `lyrics` (full toolbar + scrollable viewport + docked bar), `queue` (queue header, clear action, item list + docked bar).
- Lyrics responsive: `textSize` 0/1/2 maps to `1.5rem / 2rem / 3rem` desktop (scaled down under 560px), short-height padding reduction (`max-height: 740px`).

## Themes mapped

- Basic themes (`NUCLEAR_BASIC_THEMES`): `nuclear:default`, `nuclear:aurora`, `nuclear:ember`, `nuclear:lagoon`, `nuclear:arctic-moss`.
- Light and dark palettes for every theme: default from `global.css`, other four from `packages/themes/src/basic/*.css`, including `--background-gradient`, `--muted-gradient`, `--card-gradient`, `--popover-gradient`, `--primary-gradient`.
- Advanced theme JSON v2: `version: 2`, `name`, optional `author`, `description`, `tags`, `palette`, `vars`, `dark`; variable names without leading `--`, values reject `{`, `}`, `;`. Parsed and applied as inline custom properties on the surface root.
- Custom CSS variables map (`customVars`) applied on the surface root after advanced theme vars.
- Dark mode toggles `data-theme="dark"` (border-width 2px→1px, shadow 2px→0px, dark palette/gradients).

## Customization options mapped (`NUCLEAR_CUSTOMIZATION_OPTIONS`)

**Appearance**
- `theme` (select, default `nuclear:default`; options default/aurora/ember/lagoon/arctic-moss)
- `dark` (toggle, default false)
- `advancedTheme` (JSON v2, default null)
- `customVars` (JSON CSS variables, default `{}`)

**Lyrics**
- `lyrics.textSize` (stepper 0–2, default 1) — `core.lyrics.textSize`
- `lyrics.autoScroll` (toggle, default true) — `core.lyrics.autoScroll`
- `lyrics.offsetMs` (stepper ±100ms, default 0, range −30000..30000) — `core.lyrics.offsetMs`
- `lyrics.showToolbar` (toggle, default true)
- `lyrics.showSourcePicker` (toggle, default true)

**Playback**
- `playback.shuffle` (toggle, default false)
- `playback.repeat` (select off/all/one, default off) — button cycles off → all → one → off
- `playback.discovery` (toggle, default false)
- `playback.discoveryVariety` (range 0–1 step 0.05, default 0.5)
- `playback.volume` (range 0–1 step 0.01, default 1)
- `playback.muted` (toggle, default false)
- `playback.skipSeconds` (number 1–60, default 5)
- `playback.crossfadeMs` (number 0–5000 step 50, default 0)

**Player bar**
- `showDiscovery` (toggle, default true) — controls BoomBox discovery button visibility
- `showFavorite` (toggle, default true)
- `showVolume` (toggle, default true)
- `showLyricsButton` (toggle, default true)
- `showQueueButton` (toggle, default true)
- `panel` (select player/lyrics/queue, default player)

## Behaviour mapped

- Seek bar: click maps `clientX` ratio to `0..100%` and emits `onseek(percent * durationMs)`; disabled during loading/buffering (striped animation); arrow keys seek by `skipSeconds`.
- Transport: play/pause calls `ontoggleplay` or falls back to `onplay`/`onpause`; shuffle toggles active default variant; repeat cycles `off → all → one → off`; discovery/favorite/lyrics/queue toggle active default style.
- Volume: mute toggles volume to 0 or restores stored volume; icon switches `volume2`/`volume-x`; slider 0–100 mapped to 0–1.
- Lyrics active line: last timed line with `startMs <= positionMs - offsetMs`; clicking a line seeks to `startMs + offsetMs`.
- Auto-scroll: scrolls active line top to `viewport clientHeight * 0.3` with smooth scroll; current-line pill appears when the active line is out of view, pointing up/down and jumping back on click.
- Instrumental breaks: inserted when gap from previous line end (or 0) ≥ 5000ms; three dots with `--dot-fill: clamp(progress * 3 - index, 0, 1)`.
- Line-synced highlight: gradient `to bottom, transparent 60%, primary 60%` with `background-size` progress; word-synced: per-word `--fill-width` spans with `::before` bottom 40% primary fill.
- Plain lyrics: section labels, per-line vocalist headers (`label - vocalist names`), background vocals in italic semibold parentheses, annotations in sans normal tracking-normal at 0.6 opacity.
- Lyrics states in source order: nothing playing → no lyrics plugins → loading skeleton → instrumental → no result (provider names) → synced/plain lyrics.
- Ruby segments render `<ruby><span>text</span><rt>reading</rt></ruby>`; annotations support `data-type` and `lang`.

## Attribution

Nuclear — https://github.com/nukeop/nuclear — licensed AGPL-3.0-only. Player bar, bottom bar, lyrics view, queue panel, basic themes, advanced theme schema and player settings ported from the local Source checkout; attribution is shown in the surface metadata footer and in `index.ts`.
