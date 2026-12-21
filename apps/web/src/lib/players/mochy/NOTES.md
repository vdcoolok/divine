# Mochy player surface — port notes

Source: [Mochy Music](https://github.com/realidkroo/Mochy-Music) (local reference `/home/vd/projects/Mochy-Music`), GPL-3.0.
Attribution line shown in the player: `Mochy Music · github.com/realidkroo/Mochy-Music · GPL-3.0`.

The upstream player is Android/Kotlin/Jetpack Compose. This port is a self-contained Svelte 5 runes implementation with local types, tone helpers and CSS; it has no external UI dependencies and does not touch Divine shared files.

## Source files read

### Preference / settings
- `app/src/main/kotlin/com/mochyy/mochymusic/constants/PreferenceKeys.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/screens/settings/NowPlayingSettingsScreen.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/PlayerStudioOverlays.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/PlayerLayoutTweaks.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/StudioType.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/StudioSheets.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/EditParts.kt`
- `app/src/main/kotlin/com/mochyy/mochymusic/ui/player/studio/PlayerStudioState.kt`

### Style routing, kit and shared expressive UI
- `.../ui/player/styles/PlayerSelector.kt`
- `.../ui/player/styles/AlternatePlayerStyles.kt`
- `.../ui/player/styles/StyleKit.kt`
- `.../ui/player/styles/ExpressiveText.kt`
- `.../ui/player/styles/PlayerCoverLayout.kt`
- `.../ui/player/styles/PlayerCoverStyles.kt`
- `.../ui/player/styles/PlayerBackgroundStyles.kt`

### Flagship / Turntable
- `.../ui/player/components/SkinPlayerInfo.kt`
- `.../ui/player/components/SkinBottomBar.kt`
- `.../ui/player/components/FlagshipBottomBar.kt`
- `.../ui/player/components/CanvasArtworkPlayer.kt`
- `.../ui/player/components/FlagshipTransport.kt`
- `.../ui/player/styles/FlagshipLandscape.kt`
- `.../ui/player/components/BottomSheetPlayer.kt`
- `.../ui/player/components/PlayerControls.kt`
- `.../ui/player/components/DiscCover.kt`
- `.../ui/player/components/TurntableControls.kt`
- `.../ui/player/components/TurntableArt.kt`
- `.../ui/player/components/TurntableArm.kt`
- `.../ui/player/components/MorphingCover.kt`

### iPod
- `.../ui/player/styles/IpodLook.kt`
- `.../ui/player/styles/IpodGeometry.kt`
- `.../ui/player/components/IpodScreen.kt`
- `.../ui/player/components/IpodOptions.kt`

### Bedside / Bedside Tiles
- `.../ui/player/styles/BedsidePlayerStyle.kt`
- `.../ui/player/styles/BedsideClock.kt`
- `.../ui/player/styles/BedsideChrome.kt`
- `.../ui/player/styles/BedsideOptions.kt`
- `.../ui/player/styles/BedsideRest.kt`
- `.../ui/player/styles/BedsideTilesStyle.kt`
- `.../ui/player/components/BedsideNowPlaying.kt`
- `.../ui/player/components/BedsideMusicTile.kt`
- `.../ui/player/components/BedsideInfoTile.kt`

### Video
- `.../ui/player/styles/VideoModeScreen.kt`
- `.../ui/player/styles/VideoModeControls.kt`
- `.../ui/player/styles/VideoModeMenu.kt`

### Module
- `.../ui/player/styles/ModulePlayerStyle.kt`

### Lyrics
- `.../ui/player/components/LyricsScreen.kt`
- `.../ui/player/components/FloatingPill.kt`
- `.../ui/player/components/PlayerModels.kt`

## Modes mapped

All 10 current `PlayerStyle` values:

| Style | Layout / behavior ported |
|---|---|
| `FLAGSHIP` | Frosted moving cover-colour background, artwork stage, title/artist slots, inline lyric peek, split progress, transport row, bottom bar with stack/volume variants, queue sheet, menu popover. |
| `TURNTABLE` | Flagship shell with record disc, label, spindle, halo and animated or resting tonearm. |
| `VIDEO` | Black video frame, ambient edge blobs, auto-hiding top/center/bottom controls, 10-second skip, volume rail, whole-video toggle, swipeable/draggable Lyrics / Queue / Menu / Song info panes, return-style handling. |
| `IPOD` | Silver / Black / U2 / True Dark body, click wheel with wheel colour overrides, tall-screen toggle, body shadow, Now Playing / Menu / Cover Flow / Lyrics / Songs pages. |
| `POSTER` | Giant rotating disc, ring, visualizer, pill actions, split progress, primary transport, horizontal/vertical swipe style switching. |
| `TIMELINE` | Oversized elapsed clock, played/remaining report bar, thick scrubber, inline lyrics, transport. |
| `LYRICS` | Lyrics-first stage with header cover, active lyric focus, progress and transport footer. |
| `BEDSIDE` | Pure-black clock/now-playing pages, four clock faces (BIG, STACKED, ANALOG, COVER), night tint, page dots, chrome, dim rest state. |
| `BEDSIDE_TILES` | Two stacked/swipeable tiles: music tile (cover/card pages) and info tile (lyrics, stacked clock, dial, clock+bars, dial+bars), clock-face switcher. |
| `MODULE` | User-authored skin renderer with block layout, conditional `@Flag` visibility, colour tokens, visualizer, queue/lyrics/transport/volume modules, mini bar, skin editor. |

Legacy style ids from `PreferenceKeys` are normalised by `normalizePlayerStyle`:
- `SIMPLE`, `SIMPLE_COMPACT` → `TIMELINE`
- `LYRICS_ABSTRACT` → `LYRICS`
- `DEFAULT`, `CLASSIC` → `FLAGSHIP`

## Themes / looks mapped

- **Tone palette** (`rememberStyleTones`): hue from track title/artist (or artwork accent when supplied), saturation clamped to `0.06..0.24`; played tone `hsl(h s 45%)`, remaining tone `hsl(h s 30%)`, accent `hsl(h s 64%)`, ink `#F1ECEC`, ink soft `62%`, chip `white 22%`.
- **Backgrounds** (`PlayerBackgroundStyle`): `COVER_GRADIENT`, `SOLID`, `DARK_GRADIENT`, `APPLE_MUSIC` (animated mesh), `AMBIENT` (blurred artwork + drifting colour fields).
- **Cover styles** (`PlayerCoverStyle`): `EDGE_TO_EDGE`, `SQUARED`, `DISC_SMALL_FULL`, `DISC_SMALL_LABEL`, `DISC_BIG_FULL`, `DISC_BIG_LABEL`, `DISC_ALBUM`, `TURNTABLE`; label content variants `CUSTOM`, `MUSIC_NAME`, `ARTIST_NAME`, `ALBUM_NAME`, `MUSIC_AND_ARTIST`, `NONE`; zoom, realistic sheen, rotation, big-disc halo and custom label text.
- **Buttons** (`PlayerButtonsStyle`): `DEFAULT`, `PRIMARY`, `TERTIARY`.
- **Transport layouts** (`FlagshipTransportLayout`): `THREE`, `TEN_SECONDS`, `QUEUE_REPEAT`.
- **Bottom bar** (`PlayerBottomBarStyle`): `STACK`, `VOLUME`.
- **End timestamp** (`PlayerEndTimestamp`): `END_TIME`, `TIME_LEFT`.
- **Text content** (`PlayerTextContent`): `MUSIC_NAME`, `ALBUM_NAME`, `ARTIST_NAME`, `COMBINED`.
- **Title / subtitle slots**: `TOP`, `INLINE`, `HIDDEN`.
- **Side button**: `NONE`, `QUEUE`, `LYRICS`, `VOLUME`, `MENU`.
- **iPod body themes**: `SILVER`, `BLACK`, `U2`, `TRUE_DARK`; **wheel colours**: `THEME`, `WHITE`, `BLACK`, `RED`.
- **Bedside clock faces**: `BIG`, `STACKED`, `ANALOG`, `COVER`; **night tints**: `OFF`, `ORANGE`, `COVER`.
- **Lock screen styles**: `OFF`, `FLAGSHIP`, `TURNTABLE`, `MODULE`, with flagship controls and always-on flags.
- **Lyrics animation styles**: `NONE`, `FADE`, `GLOW`, `SLIDE`, `KARAOKE`, `APPLE`, `APPLE_V2`, `MOCHY_1`, `LYRICS_V2`, `METRO_LYRICS`.
- **Lyrics motion styles**: `MOTION`, `LEGACY`, `BORING`, `PLAIN`; **text positions**: `TOP`, `CENTER`, `BOTTOM`; **reading scripts**: `ORIGINAL`, `ROMANIZED`, `TRANSLATED`, `BOTH`.
- **Video return styles**: `STAY`, `RETURN_TO_PLAYER`, `RETURN_TO_VIDEO_LIST`.

## Customization options exposed (all persisted to `divine:mochy-options:v1`)

### Flagship / shell
`coverStyle`, `backgroundStyle`, `bottomBarStyle`, `transportLayout`, `buttonsStyle`, `endTimestamp`, `textContent`, `menuSlots`, `sideButton`, `controlsShift`, `cardGrowth`, `discLabelContent`, `showBigDiscStyles`, `discRotating`, `discRealistic`, `discName`, `coverZoom`, `titleSlot`, `subtitleSlot`, `miniPlayerBackground`, `posterVisualizer`.

### Lyrics
`showLyrics`, `swipeLyrics`, `carLyrics`, `notificationLyrics`, `islandLyrics`, `islandLyricsLeadMs`, `floatingLyrics`, `floatingLyricsX`, `floatingLyricsY`, `lyricsThumbnailPlayPause`, `lyricsClick`, `lyricsWaveAnimation`, `lyricsHighBloom`, `lyricsSoftLight`, `lyricsScroll`, `romanize` (12 language flags: Japanese, Korean, Chinese, Russian, Ukrainian, Serbian, Bulgarian, Belarusian, Kyrgyz, Macedonian, Hindi, Punjabi), `romanizeAsMain`, `transliterateCyrillicByLine`, `translateLyrics`, `lyricsReadingScript`, `syncLyricsToVideo`, `lyricsGlowEffect`, `appleMusicLyricsBlur`, `lyricsStandardBlur`, `lyricsMotionStyle`, `lyricsAnimationStyle`, `lyricsTextSize`, `lyricsLineSpacing`, `lyricsTextPosition`.

### iPod
`ipodTheme`, `ipodWheelColor`, `ipodTallScreen`, `ipodShadow`.

### Bedside
`bedsideClockFace`, `bedsideNightTint`, `bedsideScreenSaver`, `bedsideKeepAwake`, `bedsideLockScreen`, `bedsideMusicTilePage`, `bedsideInfoTilePage`.

### System / video / module
`volume`, `statusBar`, `navBar`, `videoModeReturnStyle`, `videoModeWholeVideo`, `lockScreenStyle`, `lockScreenFlagshipControls`, `lockScreenAlwaysOn`, `moduleSkins`, `activeModuleSkinId`, `moduleEditorOpen`.

Module editor exposes: block kind (`cover`, `artwork`, `title`, `artist`, `album`, `progress`, `timeline`, `transport`, `volume`, `lyrics`, `spacer`, `clock`, `visualizer`, `queue`, `chip`, `panel`, `flow`, `bubble-menu`, `size`), span, height, alignment, `@Flag` visibility, colour token or custom hex, text, nested row/column panels, portrait/landscape layouts, skin name/background/accent/ink/radius, new/duplicate/delete.

## Component files

- `MochyPlayer.svelte` — root wrapper, option persistence/merge, style switch, floating lyrics, lock-screen preview, settings layer, attribution.
- `MochyFlagship.svelte` — FLAGSHIP + TURNTABLE.
- `MochyAlternate.svelte` — POSTER, TIMELINE, LYRICS.
- `MochyIpod.svelte` — IPOD.
- `MochyBedside.svelte` — BEDSIDE + BEDSIDE_TILES.
- `MochyVideo.svelte` — VIDEO.
- `MochyModule.svelte`, `MochyModuleBlock.svelte`, `MochyModuleEditor.svelte`, `MochyModuleBlockEditor.svelte` — MODULE renderer/editor/mini bar.
- `MochyLyrics.svelte`, `MochyCover.svelte`, `MochyProgress.svelte`, `MochyTransport.svelte`, `MochyIcon.svelte`, `MochySettings.svelte`.
- `types.ts`, `themes.ts`, `icons.ts`, `index.ts`, `styles.css`.

## Behaviour notes

- Props accept `track`, `queue`, `queueIndex`, `playing`, `positionMs`, `durationMs`, `volume`, `lyrics` (plain string, synced lines, word-level, or `MochyLyricsInput`), `likedTrackIds`, `shuffle`, `repeat`, `reducedMotion`, `isLandscape`, `attribution`, `initialOptions`; callbacks cover `onPlayPause`, `onNext`, `onPrev`, `onSeek`, `onSelectTrack`, `onVolumeChange`, `onLike`, `onShuffle`, `onRepeat`, `onClose`.
- Portrait and landscape layouts are both styled, including desktop-width landscape. Layouts respond to `isLandscape` and short-height/landscape media queries.
- Reduced-motion settings stop disc rotation, ambient animation, visualizer motion, and CSS transitions.
- `normalizeLyrics` accepts Divine-style lyric lines, word arrays, plain text, or an already-normalized `MochyLyricsInput`.

## Attribution

Mochy Music — github.com/realidkroo/Mochy-Music — GPL-3.0. Ported UI, styles, strings and behavior reference from the upstream Android application; this adaptation is distributed under the same GPL-3.0 terms.
