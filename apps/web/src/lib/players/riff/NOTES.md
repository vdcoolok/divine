# Riff player surface — port notes

## Attribution

- **Riff** — source repository: <https://github.com/rootscripts/riff> (local read-only reference: `/home/vd/projects/riff`).
- License note: `README.md` shows an MIT badge and references `./LICENSE`, while its License section reads "Distributed under the [AGPL 3.0 License](./LICENSE)". Nuvo's README credits Riff as MIT. This port records the discrepancy; upstream license terms govern reuse.
- Reused assets: `assets/01-default.svg` … `assets/20-halloween.svg` and `assets/icon-gta.svg` copied verbatim into `players/riff/assets/`.

## Source files read

- `src/renderer/defaults.json` — every persisted default (`riff_theme_mode`, `riff_theme_accent`, `riff_theme_intensity`, `riff_theme_brightness`, `riff_theme_mono_brightness`, `riff_palette_style`, `riff_font`, `riff_font_weight`, `riff_font_scale`, `riff_lyrics_ease`, `riff_lyrics_gradient_tightness`, `riff_lyrics_source`, `riff_lyrics_speed`, `riff_lyrics_word_style`, `riff_viz_*`, `riff_adv_*`).
- `src/renderer/modules/theme.js` — `PALETTE_STYLES`, `generateM3Palette`, mono/colour branches for light & dark, `tint()` usage of `--ui-alpha` / `--text-alpha`, `PALETTE_STYLES` saturation scaling, `brightness` (`B`/`LB`/`SB`), `monoBrightness` (`monoBr`), `--liked-hue-rotate` / `--local-hue-rotate`, cover accent extraction (dominant colour + luminance).
- `src/renderer/modules/ui.js` — `RIFF_APP_ICONS` list and settings wiring.
- `src/renderer/index.html` — settings tabs, labels, segmented controls, lyric mode toggle, visualizer/tvk controls.
- `src/renderer/modules/lyrics.js` — line/word karaoke modes, gradient/words styling, easing map, speed, gradient tightness, autoscroll and offset behaviour.
- `src/renderer/modules/visualizer.js` — Bars / Wave / Swift renderers, sensitivity, smoothing, connected wave, opacity.
- `src/renderer/styles.css` — layout, drawers, chips, pill controls, tv karaoke overlay.
- `assets/*.svg` — 21 icons.

## Exact mapping

| Riff default / feature | Divine port |
|---|---|
| Theme mode `dark` / Light / Dark / Auto (album) | `settings.themeMode`; Auto samples cover luminance to choose mode + accent |
| Palette style `classic` (Classic, Tonal spot, Expressive, Vibrant, Neutral) | `settings.paletteStyle` → `RIFF_PALETTE_STYLES` |
| Accent `#5142d7` + swatches `#B69DF8` Purple, `#7AA7FF` Blue, `#56C5C5` Teal, `#6DD58C` Green, `#F5B83D` Amber, `#F28B82` Red, `#F48FB1` Pink + custom colour | `settings.accent`, `RIFF_ACCENTS`, colour input |
| Intensity `0` (0–100; `<8` is monochrome) | `settings.intensity`; `isMonochrome` in `buildRiffThemeVars` |
| Brightness `0` (0–100) | `settings.brightness` (`B`, `LB`, `SB`) |
| Monochrome brightness `72` | `settings.monoBrightness` |
| Font `sf` (`google` Google Sans, `sf` SF Pro, `system` System, `inter` Inter) | `settings.font`, `RIFF_FONTS` |
| Font weight `300` (200–800), font scale `115` (80–150), corner radius `8` (0–28) | `settings.fontWeight`, `fontScale`, `cornerRadius` |
| UI alpha `33`, text alpha `100` | `--riff-ui-pct` / `--riff-text-pct`, applied via `color-mix` |
| App icon `01-default.svg` + 20 more + GTA 6 | `RIFF_APP_ICONS`, `settings.appIcon` |
| Lyrics mode `word` (Line/Word toggle) | `settings.lyricsMode` |
| Word style `gradient` (Gradient/Words) | `settings.lyricsWordStyle` |
| Ease `inout` (Cubic), `quad` (Quad), `sine` (Sine), `out` (Quart), `outsine`, `expo` (Snappy), `linear` | `RIFF_EASINGS`, `settings.lyricsEase` |
| Animation speed `0.5` (0.5x–2.5x), gradient tightness `2` (2–24%), offset `0 ms` | `settings.lyricsSpeed`, `lyricsGradientTightness`, `lyricsOffsetMs` |
| Provider preferences (Auto/LRCLIB/Musixmatch/Kugou/NetEase/Genius, word source Auto/NetEase/Estimate) | Displayed as read-only preference in Settings (Divine supplies parsed lyric lines) |
| Visualizer style `wave` (Bars/Wave/Swift), sensitivity `90`, smooth `0`, connected `1`, opacity `100` | `settings.vizStyle`, `vizSensitivity`, `vizSmooth`, `vizConnected`, `vizOpacity`; `RiffVisualizer.svelte` |
| `riff_adv_*` toggles: `karaoke_words`, `lyrics_autoscroll`, `cover_bg`, `reduce_motion`, `intensity_bg`, `mesh_gradient`, `liquid_glass`, `wavy_progress`, `progress_bg`, `progress_knob`, `play_btn_bg`, `highlight_buttons`, `compact_engine_btns` | `settings.adv.*`, toggled in Settings → Advanced and applied via classes/CSS |
| `riff_np_viz`/`riff_bar_viz_opacity`/`riff_bar_viz_pos` | Visualizer panel banner + `--riff-viz-opacity` |
| TV karaoke (`riff_tvk` JSON: font, align, size 90, weight 500, gap 4, anim slide, speed 900; cover blur 16, cover mode, fx preset, visualizer, visualizer lyrics, visualizer opacity) | Fullscreen `tvKaraokeOpen` overlay with `tvk` rune state + tools drawer, prev/current/next lines and word progress |
| Custom CSS themes (2 MB cap, list/toggle/remove) | `loadRiffCustomThemes` / `saveRiffCustomThemes`, injected `<style id="riff-custom-theme-style">` scoped by player selectors |
| Layout | Desktop: now-playing stage + 390px lyrics panel + 72px playbar; mobile (≤820px): single column + bottom sheet lyrics, stacked playbar |
| Queue | Right-side drawer with track rows, current highlight, duration, selection callback |
| Scrubber | Pointer drag, keyboard ←/→ ±5s, optional wavy fill, track background and knob, time labels |

## Files

- `index.ts` — `PlayerSurfaceDef` (`RIFF_SURFACE`), `RiffCustomizationOption[]`, re-exports & types.
- `types.ts` — `RiffTrack`, `RiffLyricLine`, `RiffWord`, `RiffLyricsInput`, `RiffPlayerProps`, child prop shapes.
- `themes.ts` — palette maths, M3 token generator, presets, easing map, icon metadata/`import.meta.glob` asset resolution, persistence helpers for settings and custom CSS themes.
- `RiffPlayer.svelte` — shell, background layers, topbar, now-playing stage, lyrics panel, mobile sheet, queue drawer, settings drawer, bottom playbar, tv karaoke overlay, keyboard shortcuts.
- `RiffLyrics.svelte` — synced line/word lyrics with autoscroll, active/past blur, seek-on-click, plain fallback.
- `RiffVisualizer.svelte` — canvas bars/wave/swift visualizer.
- `RiffSettings.svelte` — Appearance / Lyrics / Visualizer / CSS Themes / Advanced tabs.
- `styles.css` — self-contained Riff styling using `--md-sys-color-*` and `--riff-*` vars with built-in fallbacks; respects Divine CSS variables on the host where present.
- `assets/` — original 21 SVG icons.

## Props (RiffPlayer.svelte)

`track`, `queue`, `playing`, `positionMs`, `durationMs`, `volume`, `lyrics` (string LRC / plain text, `RiffLyricsInput`, or `RiffLyricLine[]`), `attribution`; callbacks `onPlayPause`, `onNext`, `onPrev`, `onSeek(positionMs)`, `onSelectTrack(index, track)`, `onVolumeChange(volume)`.
