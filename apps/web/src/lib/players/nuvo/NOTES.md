# Nuvo player surface — port notes

## Attribution & license

- **Nuvo** — source repository: <https://github.com/Ziuziuk-Denys/Nuvo> (local read-only reference: `/home/vd/projects/Nuvo`), site <https://nuvo.quest>. Author: **Denys Ziuziuk**.
- License: **AGPL-3.0-or-later**. Nuvo's NOTICE adds an author-credit term; this port keeps the "Nuvo by Denys Ziuziuk" attribution in `index.ts`, the settings panel, and `README`/surface metadata.
- Scene clips ("Songs you can watch") preserve Nuvo's required **"Made with Nuvo"** credit on previews and exported clips (`WATCH_CREDIT`).
- No source repository files were modified. No shared Divine files were modified; everything lives under `apps/web/src/lib/players/nuvo/`.
- Runtime replacement: upstream is React + Zustand + braccato (lyrics engine) + WebGL visual renderer. This port is dependency-free Svelte 5 runes + DOM/CSS, with one source dependency listed below (`svelte ^5.0.0` already in Divine).

## Source files read

### Player shell, layout, karaoke & lyrics
- `src/ui/karaoke/Karaoke.tsx` — shell state, CoverControl, transport, seek, volume (cover wheel + mute), offset ±100 ms, versions, highlight mode, controls mode, rest timer, tools, quiet state, made-by-Nuvo note, LookChoice gating, version pills, keyboard shortcuts.
- `src/ui/karaoke/Karaoke.module.css` (875 lines) — exact layout metrics (62 px top, 400 px cover at 97/122 px, title 424/459.4, artist 457/487.4, seek 486, times 509, transport 534, volume 542, tool/pill states, quiet/maker/meter/made, stage zone reveal, scene-tone light, keyframes settle/travel, reduced motion).
- `src/ui/karaoke/LyricsPane.tsx` + `LyricsPane.module.css` — synced line list, click-to-seek, word buttons, fill/step/word/line highlight application, instrumental/companion rows, plain/empty/error messages, autoscroll at `scrollRatio` 0.38, LTR/RTL handling, romanized sub-lines.
- `src/ui/karaoke/layout.ts` + `look.json` — 1100 px and 1200 px measurements, linear interpolation, `COVER_GROWTH = 24`, `PIXELS_PER_LINE = 40`, `LEVEL_PER_PIXEL = 0.0004`, `SEEK_STEP_MS = 5000`, `VOLUME_STEP = 0.05`, `DEFAULT_VOLUME_LEVEL = 0.7`.
- `src/ui/karaoke/lyricsTheme.ts` — braccato CSS variables/theme injection (`--blyrics-*`), adapted into `lyricsTheme()` text and `.nv-line`/`.nv-word` CSS with the same values (`32px`, weight `600`, line-height `1.4`, active `rgb(255 255 255)`, inactive `color(display-p3 1 1 1 / 0.3)`, padding-top `38cqh`, transition `140ms linear`).
- `src/ui/karaoke/nowMark.ts` — mark building: marks start at `fromMs`, live until `min(sungMs + 120 ms, nextStart)`, fill fraction for the word being sung; reimplemented as pure `highlightAt()` over data instead of DOM nodes.
- `src/ui/karaoke/highlightMode.ts`, `controlsMode.ts`, `useRest.ts` — persistence keys, mode lists, `REST_AFTER_MS = 3000`, `FIRST_VIEW_MS = 6000`, `HELD_CHECK_MS = 500`, hold selector.
- `src/ui/karaoke/CoverControl.tsx`, `MadeLyrics.tsx`, `backdrop/{Backdrop.tsx,Backdrop.module.css,flow.ts,shader.ts}` — cover click/wheel, written/timed-attribution line, cover-glow/paper/columns/ink/ridgeline/orbit/night visual layers. The WebGL flow shader is replaced by CSS gradient layers (`NuvoBackdrop.svelte`) carrying the same still-field composition and colour rules.
- `src/lyrics/{types.ts,parse.ts,tapSync.ts}` — LRC / enhanced LRC / TTML / plain parsing, `MAX_LINES = 5000`, `LAST_LINE_MS = 5000`, companion tags, instrumental detection, tap-sync cursor, `startSync`, `tap`, `endLine`, `untap`, `nudge`, `firstOpen`, `soundingAt`, `toLrc`, `toTtml`, `formatStamp`, `OFFSET_LIMIT_MS = 30000`.
- `src/ui/visual/choice/LookChoice.tsx` + `.module.css` + `demoLines.ts` — first-run Scene vs Karaoke chooser, demo lines (`Turn the music up / and every word / lands on the beat`, `DEMO_LINE_MS = 2600`), Scene/Karaoke previews, "Try both, keep one", "Switch between karaoke and the scene here, any time."

### Themes, look persistence, visual Scene
- `src/data/look/{presets.ts,presetTokens.json,lookStore.ts,apply.ts}` — 9 presets × light/dark token tables (copied verbatim into `PRESET_TOKENS`), retired preset migration, `LOOK_KEY = "nuvo.look.v1"`, `LEGACY_LOOK_KEY = "nuvo_customization_v1"`, `LOOK_VERSION = 2`, wallpaper blur 0–30 / dim 0–80 / fit, localStorage load/save, token application & legacy aliases.
- `src/ui/visual/settings.ts`, `src/visual/template/{schema.ts,scene.ts,parts.ts}`, `src/visual/template/templates/index.ts` — `VISUAL_KEY = "nuvo.visual"`, templates (`random`, `glow`, `paper`, `columns`, `kinetic`, `ink`, `ridgeline`, `orbit`), 14 ready scenes, scene parts (backgrounds/atmospheres/centrepieces/lyrics), aspect frames.
- `src/ui/screens/lyrics/TimingStage.tsx` + `.module.css` + `lyricsTools.ts` — tap/check mode, word/line unit, held-line end (`HOLD_MS = 450`), 5 s / 0.5 s / 0.1 s nudges, keyboard map (Space/Enter/Arrows/Backspace/R/P), replay, seek bar with line markers, clock, speed 1/0.75/0.5, export LRC/TTML, progress count, Save synced.
- `src/data/profiles/profilesStore.ts` + `src/ui/shell/profiles/{ProfilePicker.tsx,ProfilePicker.module.css,Mosaic.tsx,Mosaic.module.css}` — `MAIN_PROFILE = "main"`, `MAX_PROFILES = 8`, `MAX_PROFILE_NAME = 32`, `CHOSEN_HOLD_MS = 260`, `CONFIRM_MS = 3000`, `CARD = 192`, create/rename/remove/select, tap-again delete confirm, manage mode, Ask at start, 2×2 cover mosaic.
- `src/i18n/locales/en.json` — English labels for karaoke, profiles, lyrics/timing, Scene and errors.
- `README.md` — Scene feature description: "Songs you can watch. Each song draws itself to the beat…", 13+ ready scenes, 4K MP4 export, 9:16 / 1:1 / 16:9, "Made with Nuvo" credit.

## Exact mapping

| Nuvo feature | Divine port |
|---|---|
| 9 presets (`nuvo`, `ink`, `frost`, `moss`, `matcha`, `amber`, `dusk`, `blossom`, `velvet`) with light/dark `--n-*` tables | `PRESET_TOKENS`, `PRESETS`, `presetCssVars()` in `themes.ts`; applied inline on `.nv-root` |
| `LOOK_KEY` persisted look (`preset`, `coverGlow`, `accentFromCover`, `backgroundImage`, `backgroundBlur`, `backgroundDim`, `backgroundFit`, `playerControls`, `navigation`, `railOpen`) | `LookFields`, `loadLook`/`saveLook`/`sanitizeLook`/`resetLookWallpaper`, `Monday` migration from `nuvo_customization_v1` |
| Retired presets (`editor`, `orbit`, `vinyl`, `cosmos`, `sunset`, `amethyst`, `y2k`, `cassette`, `marshmallow`, `indigo`) | `RETIRED_PRESETS` + `migratePresetId()` |
| Highlight modes Line / Word / Fill / Step (`nuvo.karaoke.highlight`, legacy `nuvo.karaoke.words`) | `HIGHLIGHT_MODES`, `HIGHLIGHT_MODE_TEXT`, `highlightAt()` (line/word/fill/step); pill buttons in player |
| Controls fade vs always (`nuvo.karaoke.controls`) | `CONTROLS_MODES`; auto-rest effect (3 s rest, 6 s first view, hold selector, pointer/key wake) |
| Romanized / Aa toggle (`nuvo.lyricsRomanized`, `romanize` prop callback) | `loadRomanizedChoice`/`saveRomanizedChoice`; `Aa` pill button + sub-line under each lyric line |
| Lyrics scale (`nuvo.lyricsScale`, 0.75–1.5) | `loadLyricsScale`/`saveLyricsScale`; `--n-lyrics-scale` |
| Measured layout (1100 / 1200 px) | `NUVO_NARROW`, `NUVO_WIDE`, `NUVO_LAYOUT_METRICS`, `lyricsVarsFor()` → `--k-left`, `--k-lyrics`, `--k-lines`; CSS in `styles.css` |
| Cover click play/pause + flash mark; wheel adjusts volume by `0.0004 * delta` | `onCoverClick`, `onCoverWheel`, `flash()`, `setLevel()` |
| Seek bar drag/keyboard ±5 s, transport prev/play/next/shuffle/repeat (off → all → one), mute + volume bar step 0.05 | `NuvoBar.svelte` + NuvoPlayer transport/volume markup |
| Lyrics pane: synced line click-to-seek, word click-to-seek, active line highlight, companion/instrumental lines, autoscroll 38 %, quiet "no lyrics" with Find/Paste/Load buttons, instrumental message, plain text | `NuvoPlayer.svelte` `.nv-lines` + `lyrics.ts` parsing/resolution |
| Offset pill (−100 ms / reset / +100 ms, limit ±30 s), versions menu, highlight mode selector, "Line only" note | `.nv-pill` in `NuvoPlayer.svelte`; `onOffsetChange`, `onVersionSelect`, `resolved.versions` |
| Made-by-Nuvo note (`Written by Nuvo…` / `Timed by Nuvo…`) with Edit | `.nv-made` + `resolved.made`; opens Lyrics Maker edit mode |
| Scene stage (`stage`), Scene vs Karaoke first-run choice, "Switch between…" hint | `NuvoPlayer` `stageOn`, `look.chosen`, `.nv-choice` with demo lines, `.nv-cornerHint`, tool button |
| Visual templates / 14 scenes / parts / aspect frames | `VISUAL_TEMPLATES`, `VISUAL_SCENE_IDS`, `VISUAL_SCENES`, `VISUAL_PARTS`, `visualTemplateFor`, `NuvoBackdrop` CSS scene layers, `NuvoPlayer` scene lyric stage |
| Settings panel | `NuvoSettings.svelte` — preset grid, light/dark, cover glow, accent from cover, background file/URL/blur/dim/fit, highlight, lyrics size, controls, attribution |
| **Extras: Switchable Profiles** | `extras/SwitchableProfiles.svelte` + `extras/helpers.ts` profile store; localStorage `nuvo.profiles.v1`; 8 profiles, mosaic, rename/create/delete (tap-again confirm), manage mode, Ask at start, per-profile settings snapshot, number-key selection, hold-to-choose |
| **Extras: Lyrics Maker** | `extras/LyricsMaker.svelte` + `extras/helpers.ts` tapSync port; edit/preview/import, Set timing stage (word/line, tap/check, hold-to-end-line, nudges, replay, speed), LRC/TTML/plain export download, `onSave(content, { format, synced, wordTimed })` |
| **Extras: Songs You Can Watch** | `extras/SongsYouCanWatch.svelte`; scene catalog from the 14 scenes, CSS scene previews, frame 9:16/1:1/16:9, quality 1080p/4K, watch action → `onWatch`, mini player (prev/play/next, progress bar with click-to-seek when `positionMs`/`durationMs`/`onSeek` are supplied), queue, per-track scene memory (`nuvo.watch.scenes.v1`), "Made with Nuvo" credit. **Derived, not literal upstream**: upstream describes "Songs you can watch" in README and implements it as the Scene engine + export; no component with this name exists in the source. See honesty note below. |

## Extras honesty notes

- **SwitchableProfiles** is a direct functional port of Nuvo's profile picker and store. Upstream persists via Electron `window.nuvoShell.setMainSetting("profiles", …)`; here it persists to `localStorage` under `nuvo.profiles.v1` and accepts optional callbacks (`onSelect`, `onProfilesChange`) so Divine can host or sync it.
- **LyricsMaker** combines Nuvo's lyrics editor (`ui/screens/lyrics` editor) and `TimingStage` into one surface. Online "find lyrics" provider search/translation is not implemented because no provider endpoint or network dependency is shipped with the port; the Write tab handles paste/import/export and the Timing tab is a complete tap-sync stage.
- **SongsYouCanWatch** is derived from Nuvo's Scene visual engine as described in its README ("Songs you can watch", 14 ready scenes, 4K MP4, 9:16/1:1/16:9, "Made with Nuvo" credit). Upstream does not have a component literally named `SongsYouCanWatch`; this port provides the browse/queue, per-song scene selection, preview with cover/kinetic words/atmospheres, frame/quality selectors, mini player (optional `positionMs`, `durationMs`, `onSeek`, `onNext`, `onPrev`) and `onWatch` handoff to the player's scene stage. Real video encoding/export is delegated to the host via `onWatch(track, sceneId, aspect, quality)`.
- Upstream Scene exports include the "Made with Nuvo" watermark; this port keeps `WATCH_CREDIT = "Made with Nuvo"` on the preview, note text, and mini player.

## Bundled files

- `index.ts` — `PlayerSurfaceDef` (`NUVO_SURFACE`), `NUVO_CUSTOMIZATIONS`, `NUVO_DEFAULT_CUSTOMIZATIONS`, `NUVO_EXTRA_COMPONENTS`, attribution, re-exports (themes, lyrics utilities, extras, components, types), default export.
- `types.ts` — `NuvoTrack`, `NuvoWord`, `NuvoLyricLine`, `NuvoLyricsInput`, `NuvoPlayerProps`, layout types, settings props, profile types, `NuvoWatchTrack`.
- `themes.ts` — preset token tables, look fields + persistence, highlight/controls/romanized/scale persistence, rest constants, visual/Scene settings, template/scene catalog, legacy token aliases, token application.
- `lyrics.ts` — LRC/enhanced-LRC/TTML/plain parse, resolve, normalise, layout metrics interpolation, `lyricsTheme()`, `highlightAt()`, `markSingingLines()`, LRC/TTML export helpers, timing formatters.
- `styles.css` — namespaced `.nv-*` port of `Karaoke.module.css`/`LyricsPane.module.css`/Scene choice styles, self-contained fallback tokens, mobile overrides, reduced motion.
- `NuvoPlayer.svelte` — full karaoke shell, layout interpolation, cover/seek/transport/volume, tools pill, lyrics pane/scene stage, first-run LookChoice, settings, hosted extras, keyboard.
- `NuvoSettings.svelte` — look/background/lyrics settings dialog.
- `NuvoBackdrop.svelte` — CSS cover-glow/paper/columns/ink/ridgeline/night backdrop.
- `NuvoBar.svelte` — pointer/keyboard slider port of Nuvo's `Bar`.
- `NuvoIcon.svelte` — SVG icon set matching Nuvo's icon usage.
- `extras/helpers.ts` — tap-sync port, profiles store/CRUD, watch catalog/scene lookup, download/file helpers.
- `extras/SwitchableProfiles.svelte`, `extras/LyricsMaker.svelte`, `extras/SongsYouCanWatch.svelte`, `extras/index.ts`.
- `NOTES.md` — this file.

## Player props (NuvoPlayer.svelte)

`track` (`NuvoTrack | null`), `queue`, `playing`, `positionMs`, `durationMs`, `volume`, `lyrics` (`NuvoLyricsInput | NuvoLyricLine[] | string | null`), `liked`, `shuffle`, `repeat`, `volume`, `offsetMs`, `highlightMode`, `controlsMode`, `stage`, `attribution`, `romanize(text)`.

Callbacks: `onPlayPause`, `onNext`, `onPrev`, `onSeek(positionMs)`, `onSelectTrack(index, track)`, `onVolumeChange(volume)`, `onToggleLike(liked)`, `onDislike(track, scope)`, `onShuffleChange(bool)`, `onRepeatChange(mode)`, `onLyricsChange(content, info)`, `onOffsetChange(ms)`, `onVersionSelect(provider)`, `onOpenProfiles`, `onOpenWatch`, `onOpenLyricsMaker`, `onLookChange(look)`, `onClose`, `onMinimize`, `onMaximize`.

When `onOpenProfiles`/`onOpenWatch`/`onOpenLyricsMaker` are omitted, the player hosts the corresponding extra itself; when supplied, the corresponding button calls the callback instead.

## Shared helpers (extras/helpers.ts)

- Tap-sync: `SyncUnit`, `SyncLine`, `SyncCursor`, `startSync`, `tap`, `endLine`, `untap`, `nudge`, `timedCount`, `isComplete`, `firstOpen`, `soundingAt`, `formatStamp`, `formatDuration`, `toLrc`, `toTtml`, `toPlainText`, `detectFormat`, `splitWords`, `downloadText`, `safeFilename`.
- Profiles: `MAIN_PROFILE`, `MAX_PROFILES`, `MAX_PROFILE_NAME`, `DEFAULT_PROFILES`, `loadProfiles`, `saveProfiles`, `createProfile`, `renameProfile`, `removeProfile`, `selectProfile`, `updateProfileSettings`, `setAskAtStart`, `activeProfile`, `profileName`, `PROFILES_KEY`.
- Watch: `WATCH_SCENES` (14), `WATCH_ASPECTS` (9:16, 1:1, 16:9), `WATCH_QUALITIES` (1080p, 4K), `WATCH_CREDIT`, `sceneForTrack`, `watchableTracks`, `trackCover`, `trackArtists`, `watchCreditLine`.
