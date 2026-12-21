# ArchiveTune player surface — port notes

**Attribution:** ArchiveTune player — [rukamori/ArchiveTune](https://github.com/rukamori/ArchiveTune), GPL-3.0. Ported look, layout, themes, lyrics and AOD surfaces from the Android app.

## Source files read (read-only reference `/home/vd/projects/ArchiveTune`)

- `app/src/main/kotlin/moe/rukamori/archivetune/constants/PreferenceKeys.kt` — all player/lyrics/AOD preference keys, enums and defaults.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/Player.kt` — main dispatch, V1–V11 branches, background selection, portrait/landscape branches, V5 little-player body.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/PlayerComponents.kt` — top actions (V1–V6 variants), sliders, backgrounds, player controls, V8/V9/V10 components, colour utilities.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/V11PlayerContent.kt` — V11 layout, HCT palette derivation, controls and action toolbar.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/AodPlayerScreen.kt` — AOD layout, backgrounds, clock styles, thumbnail shapes, controls, lock/unlock.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/LyricsScreen.kt` — lyrics backdrop styles, controls visibility, sync offset, text size/spacing.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/LandscapePlayerLayout.kt` — landscape layout composition.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/immersive/ImmersivePlayerScreen.kt` — V7 immersive backdrop and layout.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/component/Lyrics.kt`, `LyricsV2.kt`, `LyricsEnhanced.kt` — V2 / Enhanced lyrics rendering and Apple-style animations.
- `app/src/main/kotlin/moe/rukamori/archivetune/ui/player/phoneScreenshots/` — reference captures for every design/background/AOD.

## Files shipped

| File | Purpose |
| --- | --- |
| `index.ts` | `ARCHIVETUNE_SURFACE` (`PlayerSurfaceDef`), public types, 60 customisation options + defaults, attribution. |
| `ArchiveTunePlayer.svelte` | Root component: props wiring, theme resolution, palette seeding, view routing (player / lyrics / queue), settings drawer, AOD overlay, attribution footer. |
| `AtPlayerBody.svelte` | All eleven designs V1–V11 with portrait and wide layouts. |
| `AtSlider.svelte` | Five slider styles: Standard, Wavy, Thick, Circular, Simple. |
| `AtLyricsScreen.svelte` | Full-screen lyrics: V2 & Enhanced, six animation styles, four backdrops, line seek, auto-hide controls. |
| `AtAod.svelte` | Always-on display: 18 shapes, 7 backgrounds, 4 clock styles, accent, alignment, controls, slide/hold unlock. |
| `AtIcons.svelte` | Inline SVG icon set. |
| `palette.ts` | HCT-like tone maths, V9/V10/V11 palettes, artwork colour extraction. |
| `styles.css` | Scoped `.at-*` styles for every mode, theme and layout. |

## Mapped modes / themes / customisations

- **Designs (`designStyle`)**: `V1` Classic circles, `V2` Split pills, `V3` Compact rounded, `V4` Cinematic glass (default), `V5` Little player (progress strip, large title/time), `V6` Glass dock, `V7` Immersive (blurred rotated backdrop + glass panel), `V8` Centered media, `V9` Squircle showcase, `V10` Editorial die-cut (serif italic headline, accent offset block), `V11` Palette stage (HCT field/onField/accent/ambient + halo + action toolbar).
- **Backgrounds (`backgroundStyle`)**: `DEFAULT`, `GRADIENT`, `CUSTOM`, `BLUR`, `COLORING`, `BLUR_GRADIENT`, `GLOW`, `GLOW_ANIMATED`; V7–V11 keep fixed own backdrops as in source. Custom image supports `customBlur`, `customContrast`, `customBrightness`.
- **Buttons (`buttonsStyle`)**: `DEFAULT`, `SECONDARY` (transparent controls).
- **Sliders (`sliderStyle`)**: `Standard`, `Wavy`, `Thick`, `Circular`, `Simple`.
- **Lyrics**: `lyricsMode` `V2`/`ENHANCED`; `lyricsAnimationStyle` `NONE`/`FADE`/`GLOW`/`SLIDE`/`KARAOKE`/`APPLE`; `lyricsBackgroundStyle` `DEFAULT`/`FOLLOW_THEME`/`COLORING`/`CUSTOM`; `lyricsControlsVisibility` `HIDE`/`AUTO`/`SHOW`; `lyricsPosition` `LEFT`/`CENTER`/`RIGHT`; `lyricsTextSize`, `lyricsLineSpacing`, `lyricsLineBlur`, `lyricsSyncOffsetMs`.
- **AOD**: thumbnail shapes (`ROUNDED`, `SQUARE`, `CIRCLE`, `PILL`, `ARCH`, `SLANTED`, `DIAMOND`, `PENTAGON`, `TRIANGLE`, `HEART`, `FLOWER`, `CLOVER_4`, `COOKIE_6`, `COOKIE_9`, `SUNNY`, `SOFT_BURST`, `GHOSTISH`, `PIXEL_CIRCLE`), backgrounds (`PURE_BLACK`, `SOFT_RADIAL`, `TONAL_EDGE`, `AMBIENT_GLOW`, `ADAPTIVE_ART`, `FROSTED_WALLPAPER`, `ADAPTIVE_FROSTED`), accent (`MONOCHROME`/`THEME`), content position (`TOP`/`CENTER`/`BOTTOM`), text alignment (`START`/`CENTER`/`END`), control style (`FILLED`/`TONAL`/`MINIMAL`), clock (`BOLD_DIGITAL`/`MINIMAL`/`ELEGANT_THIN`/`PIXEL_STACKED`), unlock (`SLIDE`/`HOLD`), and all show/size/spacing/marquee/touch-lock flags.
- **Theme mode**: `SYSTEM` (follows `prefers-color-scheme`), `LIGHT`, `DARK`. Reads and falls back through Divine core CSS variables (`--bg`, `--surface`, `--text`, `--accent`) while owning a self-contained `.at-*` variable layer.
- **Layout**: mobile portrait default; `layout="auto"` switches to wide (landscape/desktop) at ≥900px and wider than tall; explicit `portrait` / `landscape` / `desktop` overrides. Compact tweaks for short landscape and narrow phones.
- **Controls / events**: play/pause, next/prev, seek (scrub + commit), volume, shuffle, repeat cycle, like, lyrics open/close, queue open + track select, menu, AOD open/close, collapse, share, add-to-playlist, settings changes; all callbacks also forwarded via `emit(event, detail)`.
- **Excluded**: Nuvo-only Section 5 scope (Switchable Profiles, Lyrics Maker, Songs You Can Watch) — not part of ArchiveTune.

## Integration notes

- Drop-in component props mirror `bitchord` conventions (`track`, `queue`, `queueIndex`, `isPlaying`, `isLoading`, `positionMs`, `durationMs`, `volume`, `lyrics`, `settings`, `palette`, `layout`, `themeMode`, callbacks, `emit`).
- Accepts either parsed `Lyrics`-shaped `lyrics.lines` or a raw `lyricsLrc` string (parsed internally).
- Artwork colour seeds from `track.color`; otherwise extracted from artwork via canvas, falling back to theme accent.
- No shared Divine core files were modified; all styles are scoped under `.at-*`.
