# ReChord player surface

Attribution: **ReChord** by dabestakoh — https://github.com/dabestakoh/ReChord — GPL-3.0 (fork of BitChord by Kushagra Singh). Ported look, layouts, lyric treatments and controls from the local read-only reference at `/home/vd/projects/ReChord`. Source attribution is rendered in the player footer and settings drawer and exported on `RECHORD_SURFACE.attribution`.

## Files shipped

| File | Purpose |
| --- | --- |
| `index.ts` | `RECHORD_SURFACE` (`PlayerSurfaceDef`), enums, track/lyrics/palette types, props, 34 customization options + defaults. |
| `palette.ts` | Artwork sampling, HSL mesh palette adaptation, color parsing, seed cache. |
| `ReChordPlayer.svelte` | Root Svelte 5 component: all four layouts, three themes, five lyric styles, portrait/landscape/desktop, lyrics + queue panels, settings drawer. |
| `styles.css` | Scoped `.rc-*` styles, animations, vinyl finishes, tape reels, poster wave, responsive rules. |

## Reference files read

- `shared/src/jvmSharedMain/kotlin/com/music/bitchord/data/settings/PlayerEnums.kt` — `NowPlayingLayout`, `VinylColorMode`, `VinylFinish` (16), `VinylAppearance`, `ReelFinish`, `ReelColorMode`, `TapeColor`, `ReelCover`, `TapeDeckAppearance`, `LyricsStyle`, `PlayerTheme`, `LastPlayerScreen`.
- `app/src/main/java/com/music/bitchord/data/settings/AppSettings.kt` — persisted defaults (layout `DEFAULT`, theme `DEFAULT`, lyrics style `MOTION`, vinyl `BLACK`/`PLAIN`/`#FF275C79`, tape `ALUMINUM`/`NATURAL`/`#FF33668D`/`BROWN`/`CENTER`, last screen `MAIN`).
- `sharedUi/.../ui/player/NowPlayingScreen.kt` — default portrait layout, status caption, credits/marquee, progress/transport/volume, action rail, mesh/legacy/simple backdrops, overlays.
- `sharedUi/.../ui/player/AlternateNowPlaying.kt` — vinyl, poster and tape-deck alternate layouts, poster curved wave + rim visualizer, 3-line poster lyrics, layout credits, playback pill row.
- `sharedUi/.../ui/player/LandscapePlayer.kt` — two-pane wide layout, compact-height (<440dp) rules, gutter/pane widths, tabbed right pane.
- `sharedUi/.../ui/player/VinylRecord.kt` — vinyl geometry, groove/label/spindle layers, 16 finish treatments, colour mode resolution, stylus rotation while playing.
- `sharedUi/.../ui/player/TapeDeck.kt` — dual reels, supply/take-up rotation, reel finishes, colour modes, tape colours, cover modes.
- `sharedUi/.../ui/player/PlayerLyrics.kt` — `LyricsStyleVisualSpec`, rise/bloom/shimmer/feather/lift mapping, synced sweep and word-level highlighting.
- `sharedUi/.../ui/player/MeshGradient.kt`, `PlayerInk.kt`, `PlayerFrost.kt` — mesh blob generation, accent extraction and frosted surfaces.

## Mapped modes and themes

- **Layouts** (`nowPlayingLayout`): `DEFAULT` (artwork + mesh + expressive lyric preview), `VINYL` (spinning record, tonearm, action rail), `POSTER` (full-bleed poster with curved wave rim and 3-line lyrics), `TAPE_DECK` (dual reels, label, action rail).
- **Player themes** (`playerTheme`): `DEFAULT` artwork mesh, `LEGACY` four drifting quantised blobs, `SIMPLE` blurred cover backdrop.
- **Lyrics styles** (`lyricsStyle`): `DEFAULT`/`MOTION` rise + bloom, `WAVE` bloom + shimmer, `LIFT` rise only, `PLAIN` no effects. Synced word-level sweep, line-click seek, offset ±50 ms controls, blur unfocused lines, translation/romanization toggles.
- **Vinyl**: colour modes `BLACK`/`ALBUM`/`CUSTOM`; finishes `PLAIN`, `TRANSLUCENT`, `SMOKED`, `MARBLED`, `SWIRL`, `GALAXY`, `SPLATTER`, `SPLIT`, `COLOR_IN_COLOR`, `SHIMMER`, `METALLIC`, `GLITTER`, `PICTURE_DISC`, `PINWHEEL`, `TRI_COLOR`, `GOLD_RECORD`; custom + secondary colours.
- **Tape deck**: finishes `ALUMINUM`/`BLACK`/`GOLD`/`CHROME`/`SMOKED`; colour modes `NATURAL`/`ALBUM`/`CUSTOM`; tape `BROWN`/`BLACK`; cover `CENTER`/`WHOLE_REEL`/`FULL`.
- **Themes**: `DARK`, `LIGHT`, `SYSTEM` for app chrome, with artwork-derived accent/mesh via `palette.ts`.
- **Responsive**: portrait stack, wide two-pane (artwork left / tabs right: Player, Lyrics, Queue), compact landscape below 440 px height, narrow desktop split.
- **Excluded from scope**: Nuvo Section 5 features — Switchable Profiles, Lyrics Maker, Songs You Can Watch.

## Customization options

Exported in `RECHORD_CUSTOMIZATIONS` / `RECHORD_DEFAULT_CUSTOMIZATIONS`: themeMode, nowPlayingLayout, playerTheme, lyricsStyle, reduceAnimation, fullBleedArtwork, portraitCoverArt, hideSongStatus, hidePlayerHandle, hideLyricsPreview, syncedLyrics, lyricsBlur, lyricsEffects, lyricsOffsetMs, showTotalDuration, hideVolumeBar, showActionRail, showQueueHistory, showNerdStats, showBestPart, vinylColorMode, vinylFinish, vinylCustomColor, vinylSecondaryColor, reelFinish, reelColorMode, reelCustomColor, tapeColor, reelCover, layoutMode.

## Integration notes

- `RECHORD_SURFACE` matches the sibling `PlayerSurfaceDef` shape (`id: "rechord"`, `component: ReChordPlayer`). Register it in the host surface registry; nothing in shared Divine files was modified.
- Component props include generic track/lyrics/queue/state plus callbacks (`onPlay`, `onPause`, `onNext`, `onPrev`, `onSeek`, `onSeekFinished`, `onVolumeChange`, `onSelectTrack`, `onToggleShuffle`, `onCycleRepeat`, `onToggleLike`, `onOpenLyrics`, `onOpenQueue`, `onOpenAlbum`, `onOpenArtist`, `onShare`, `onClose`, `onBestPart`, `onProviderChange`, `onTranslateLyrics`, `onRomanizeLyrics`, `onCustomizationChange`, `emit`). Pass `settings` to preset layout/theme/vinyl/tape state, `palette` to override artwork extraction, `initialScreen` for `MAIN`/`LYRICS`/`QUEUE`.
- `showCustomizationPanel={false}` hides the inline settings drawer so a parent picker can own customization; `showSettings` toggle in the header remains wired to the callback path.
- Colors in customization state are hex strings (`#RRGGBB`) for native `<input type="color">`; `palette.ts` accepts `0xAARRGGBB` too when a host passes it.
- Keyboard: Space play/pause, Shift+←/→ prev/next, ←/→ seek ±5 s, Esc closes settings/panel.
