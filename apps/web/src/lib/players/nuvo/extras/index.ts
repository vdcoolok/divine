// Nuvo extras: Switchable Profiles, Lyrics Maker and Songs You Can Watch.
// Each component is standalone (dependency-free Svelte 5) and re-exports its
// shared metadata/helpers from ./helpers.ts.

import SwitchableProfiles from "./SwitchableProfiles.svelte";
import LyricsMaker from "./LyricsMaker.svelte";
import SongsYouCanWatch from "./SongsYouCanWatch.svelte";
import WatchStage from "./WatchStage.svelte";
import * as helpers from "./helpers.ts";

export { SwitchableProfiles, LyricsMaker, SongsYouCanWatch, WatchStage, helpers };

export const NUVO_EXTRA_ATTRIBUTION =
  "Extras derived from Nuvo by Denys Ziuziuk · github.com/Ziuziuk-Denys/Nuvo · AGPL-3.0-or-later; Scene clips keep the “Made with Nuvo” credit.";

export const NUVO_EXTRAS_METADATA = [
  {
    id: "profiles",
    name: "Switchable Profiles",
    component: "SwitchableProfiles.svelte",
    sourcePaths: [
      "src/data/profiles/profilesStore.ts",
      "src/ui/shell/profiles/ProfilePicker.tsx",
      "src/ui/shell/profiles/ProfilePicker.module.css",
      "src/ui/shell/profiles/Mosaic.tsx",
      "src/ui/shell/profiles/Mosaic.module.css",
    ],
    description:
      "Up to 8 listener profiles with 2x2 cover mosaics, per-profile settings snapshot, create/rename/remove (tap-again confirm) and “Ask at start” preference. Persists to localStorage key nuvo.profiles.v1.",
    props: ["open", "activeId", "currentSettings", "queue", "onClose", "onSelect", "onProfilesChange"],
    constants: {
      MAIN_PROFILE: helpers.MAIN_PROFILE,
      MAX_PROFILES: helpers.MAX_PROFILES,
      MAX_PROFILE_NAME: helpers.MAX_PROFILE_NAME,
      CHOSEN_HOLD_MS: helpers.CHOSEN_HOLD_MS,
      CONFIRM_MS: helpers.CONFIRM_MS,
      CARD: helpers.CARD,
    },
  },
  {
    id: "lyrics-maker",
    name: "Lyrics Maker",
    component: "LyricsMaker.svelte",
    sourcePaths: [
      "src/ui/screens/lyrics/TimingStage.tsx",
      "src/ui/screens/lyrics/TimingStage.module.css",
      "src/lyrics/tapSync.ts",
      "src/lyrics/parse.ts",
      "src/lyrics/types.ts",
    ],
    description:
      "Write or paste plain/LRC lyrics, import .lrc/.txt/.ttml, preview timed lines, then tap-sync word by word or line by line (Space/Enter/Arrows/Backspace/R/P or the on-screen pad). Exports LRC, TTML or plain text and saves through onSave.",
    props: ["open", "track", "initialText", "initialMode", "positionMs", "durationMs", "playing", "onClose", "onSave", "onSeek", "onPlayPause"],
    constants: {
      HOLD_MS: helpers.HOLD_MS,
      LEAD_IN_MS: helpers.LEAD_IN_MS,
      LAST_LINE_MS: helpers.LAST_LINE_MS,
      OFFSET_LIMIT_MS: helpers.OFFSET_LIMIT_MS,
      SPEEDS: [1, 0.75, 0.5],
    },
  },
  {
    id: "songs-you-can-watch",
    name: "Songs You Can Watch",
    component: "SongsYouCanWatch.svelte",
    sourcePaths: [
      "README.md (Scene feature: “Songs you can watch”, 4K MP4, 9:16/1:1/16:9, Made with Nuvo credit)",
      "src/visual/template/templates/index.ts (14 ready scenes)",
      "src/visual/template/schema.ts",
      "src/visual/template/scene.ts",
      "src/visual/settings.ts",
      "src/i18n/locales/en.json (visual.scene, visual.export, visual.done)",
    ],
    description:
      "Browse queue and pick the song to turn into a clip. Pick one of 14 Scene looks (Ice, Poster, Engraving, Emblem, Signal, Glass, Film, Lens, Glitch, Chrome, Depth, Rain type, Snowfall, Night rain), choose 9:16 / 1:1 / 16:9 and 1080p/4K, preview it with the cover and kinetic words, then Watch hands off to the player's scene stage. Includes mini player, queue, and the preserved “Made with Nuvo” credit. Upstream has no literal component by this name; see ../NOTES.md.",
    props: ["open", "tracks", "currentId", "playing", "positionMs", "durationMs", "onClose", "onSelectTrack", "onWatch", "onPlayPause", "onNext", "onPrev", "onSeek"],
    constants: {
      WATCH_SCENES: helpers.WATCH_SCENES.map((scene) => scene.id),
      WATCH_ASPECTS: helpers.WATCH_ASPECTS.map((aspect) => aspect.id),
      WATCH_QUALITIES: helpers.WATCH_QUALITIES.map((quality) => quality.id),
      WATCH_CREDIT: helpers.WATCH_CREDIT,
      SCENES_KEY: "nuvo.watch.scenes.v1",
    },
  },
] as const;

export type NuvoExtraId = "profiles" | "lyrics-maker" | "songs-you-can-watch";
