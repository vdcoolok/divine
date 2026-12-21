<script lang="ts">
  import { untrack } from "svelte";
  import {
    appState,
    onStateChange,
    selectQueueIndex,
    toggleLikedTrackId,
    setShuffle,
    cycleRepeat as cycleRepeatState,
    nextQueueIndex,
    removeQueueIndex,
    clearUpNext,
  } from "../state.ts";
  import {
    playNow,
    togglePlayback,
    pausePlayback,
    resumePlayback,
    seekToMs,
    setVolumeLevel,
    loadMoreQueue,
  } from "../player.ts";
  import { setLiked } from "../api.ts";
  import {
    cachedLyrics,
    fetchLyrics,
    getLyricsPref,
    storeLyrics,
    setLyricsPref,
    setLyricsOffset,
  } from "../lyrics.ts";
  import type { Lyrics } from "../lyrics.ts";
  import { closePlayer } from "../transition.ts";
  import { saveSetting, settingsStore } from "../settings.svelte.ts";
  import { normalizeThemeMode } from "../theme.ts";
  import {
    PLAYER_SURFACES,
    normalizePlayerSurfaceId,
  } from "../playerSurfaces.ts";
  import { extrasState, openExtras, bumpLyricsRevision } from "../extras.svelte.ts";
  import {
    resolveThemeMode,
    toCommonLyrics,
    toNuclearLyrics,
    toSonoraLyrics,
    toSurfaceQueue,
    toSurfaceTrack,
    toTimedLyrics,
    toWrappedQueue,
    upperRepeatMode,
  } from "../surfaceAdapter.ts";
  import { parseLrc, parseTtml, parseLyricsText } from "../players/nuvo/lyrics.ts";
  import { surfaceCustomizations } from "../surfaceCustomizationStore.svelte.ts";

  let { reducedMotion = appState.reducedMotion, visible = true } = $props();

  let currentTrack = $state(appState.currentTrack);
  let queue = $state(appState.queue.slice());
  let queueIndex = $state(appState.queueIndex);
  let isPlaying = $state(appState.isPlaying);
  let positionMs = $state(appState.positionMs);
  let durationMs = $state(appState.durationMs);
  let volume = $state(appState.volume);
  let shuffle = $state(appState.shuffle);
  let repeat = $state(appState.repeat);
  let likedIds = $state(appState.likedTrackIds.slice());
  let isLandscape = $state(appState.isLandscape);
  let systemDark = $state(
    typeof window === "undefined"
      ? true
      : !window.matchMedia?.("(prefers-color-scheme: light)").matches,
  );

  let lyrics = $state<Lyrics | null>(null);
  let lyricsLoading = $state(false);
  let lyricsTrackId = "";
  let lyricsRevision = -1;

  const playerTheme = $derived(normalizePlayerSurfaceId(settingsStore.value?.player_theme));
  const activeSurface = $derived(
    PLAYER_SURFACES.find((surface) => surface.id === playerTheme) ?? PLAYER_SURFACES[0],
  );
  const ActivePlayer = $derived(activeSurface.component as any);

  const portTrack = $derived(toSurfaceTrack(currentTrack));
  const portQueue = $derived(toSurfaceQueue(queue));
  const wrappedQueue = $derived(toWrappedQueue(queue));
  const effectiveDuration = $derived(
    durationMs > 0 ? durationMs : (currentTrack?.duration_ms ?? 0),
  );
  const isLiked = $derived(!!currentTrack && likedIds.includes(currentTrack.id));

  const themePreference = $derived(
    normalizeThemeMode(settingsStore.value?.theme_mode, settingsStore.value?.theme),
  );
  const resolvedMode = $derived(resolveThemeMode(themePreference, systemDark));
  const upperThemePreference = $derived(
    themePreference === "light" ? "LIGHT" : themePreference === "dark" ? "DARK" : "SYSTEM",
  );
  const metrolistThemeMode = $derived(
    themePreference === "light" ? "LIGHT" : themePreference === "dark" ? "DARK" : "AUTO",
  );
  const upperRepeat = $derived(upperRepeatMode(repeat));
  const lowerRepeat = $derived(repeat === "all" ? "all" : repeat === "one" ? "one" : "off");
  const upperMode = $derived(resolvedMode === "light" ? "LIGHT" : "DARK");

  const lyricsOffset = $derived(
    Math.max(
      -10000,
      Math.min(
        10000,
        (() => {
          const id = currentTrack?.id ?? "";
          const globalOffset = settingsStore.value?.lyrics_offset_ms ?? 0;
          const saved = id ? settingsStore.value?.lyrics_offsets?.[id] : undefined;
          const trackOffset =
            typeof saved === "number"
              ? saved
              : id
                ? getLyricsPref(id).offsetMs
                : 0;
          return trackOffset + globalOffset;
        })(),
      ),
    ),
  );
  const lyricsUnavailable = $derived(!!currentTrack && !lyricsLoading && lyrics === null);

  function stepQueue(dir: 1 | -1) {
    const total = appState.queue.length;
    if (total === 0) return;
    let index: number | null;
    if (appState.queueIndex < 0) index = dir === 1 ? 0 : total - 1;
    else if (dir === 1 && appState.repeat === "one") index = appState.queueIndex;
    else index = nextQueueIndex(dir);
    if (index === null) {
      if (dir === 1 && appState.queueSource?.hasMore) {
        void loadMoreQueue().then((added) => {
          if (added > 0) stepQueue(1);
        });
      }
      return;
    }
    if (index < 0 || index >= total) return;
    const next = appState.queue[index];
    if (!next) return;
    if (appState.queueIndex !== index) selectQueueIndex(index);
    playNow(next, appState.queue.slice(), index, appState.queueSource ?? undefined).catch(() => {});
  }

  function selectTrackAt(index: number) {
    const track = appState.queue[index];
    if (!track) return;
    if (appState.queueIndex !== index) selectQueueIndex(index);
    playNow(track, appState.queue.slice(), index, appState.queueSource ?? undefined).catch(() => {});
  }

  function togglePlay() {
    togglePlayback().catch(() => {});
  }

  function toggleLikeTrack(trackId: string, force?: boolean) {
    if (!trackId) return;
    const index = appState.likedTrackIds.indexOf(trackId);
    const currentlyLiked = index >= 0;
    const next = typeof force === "boolean" ? force : !currentlyLiked;
    if (next === currentlyLiked) return;
    toggleLikedTrackId(trackId, next);
    setLiked(trackId, next).catch(() => {
      toggleLikedTrackId(trackId, !next);
    });
  }

  function toggleLike(force?: boolean) {
    if (!currentTrack) return;
    toggleLikeTrack(currentTrack.id, force);
  }

  function handleLike(track?: { id?: string } | null) {
    if (track?.id && track.id !== currentTrack?.id) toggleLikeTrack(track.id);
    else toggleLike();
  }

  function toggleShuffle(force?: boolean) {
    setShuffle(typeof force === "boolean" ? force : !appState.shuffle);
  }

  function setShuffleExplicit(on: boolean) {
    setShuffle(!!on);
  }

  function setRepeatMode(mode?: string) {
    if (!mode) {
      cycleRepeatState();
      return;
    }
    const normalized = mode === "all" || mode === "one" ? mode : "off";
    for (let i = 0; i < 3 && appState.repeat !== normalized; i += 1) cycleRepeatState();
  }

  function seekTo(ms: number | undefined) {
    if (typeof ms !== "number" || !Number.isFinite(ms)) return;
    seekToMs(Math.max(0, ms));
  }

  function seekBy(deltaMs: number | undefined) {
    if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs)) return;
    const base = appState.positionMs > 0 ? appState.positionMs : positionMs;
    seekToMs(Math.max(0, base + deltaMs));
  }

  function changeVolume(value: number) {
    setVolumeLevel(Math.max(0, Math.min(1, value)));
  }

  function saveUserLyrics(
    content: string,
    info: { format: "lrc" | "plain" | "ttml"; synced: boolean; wordTimed: boolean },
  ) {
    const track = currentTrack;
    if (!track) return;
    const parsed =
      info.format === "ttml"
        ? parseTtml(content)
        : info.format === "lrc"
          ? parseLrc(content)
          : parseLyricsText(content);
    const lines = parsed.lines.map((line) => ({
      t: parsed.synced ? line.fromMs : null,
      end: parsed.synced ? line.toMs : null,
      text: line.text,
      words: line.words?.length
        ? line.words.map((word) => ({
            t: word.fromMs,
            end: word.toMs,
            text: word.text.trim(),
          }))
        : undefined,
    }));
    const next: Lyrics = {
      synced: parsed.synced,
      lines,
      provider: "user",
      label: "Lyrics Maker",
    };
    storeLyrics(track.id, next, "user");
    setLyricsPref(track.id, { provider: "user" });
    lyrics = next;
    lyricsTrackId = track.id;
    bumpLyricsRevision();
  }

  function changeLyricsOffset(ms: number) {
    const trackId = currentTrack?.id;
    if (!trackId) return;
    const rounded = Math.max(-10000, Math.min(10000, Math.round(ms / 50) * 50));
    const globalOffset = settingsStore.value?.lyrics_offset_ms ?? 0;
    const trackOffset = Math.max(-10000, Math.min(10000, rounded - globalOffset));
    const map = { ...(settingsStore.value?.lyrics_offsets ?? {}) };
    if (trackOffset === 0) delete map[trackId];
    else map[trackId] = trackOffset;
    setLyricsOffset(trackId, trackOffset);
    saveSetting("lyrics_offsets", map).catch(() => {});
  }

  function openProfiles() {
    openExtras("profiles");
  }

  function openWatch() {
    openExtras("watch");
  }

  function openLyricsMaker() {
    openExtras("lyrics");
  }

  function noop() {}

  $effect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const update = () => {
      systemDark = media.matches;
    };
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  });

  $effect(() => {
    const sync = () => {
      untrack(() => {
        if (appState.currentTrack !== currentTrack) {
          currentTrack = appState.currentTrack;
          durationMs = appState.durationMs > 0 ? appState.durationMs : (currentTrack?.duration_ms ?? 0);
          positionMs = 0;
        }
        isPlaying = appState.isPlaying;
        volume = appState.volume;
        positionMs = appState.positionMs ?? 0;
        durationMs = appState.durationMs > 0 ? appState.durationMs : (currentTrack?.duration_ms ?? 0);
        queue = appState.queue.slice();
        queueIndex = appState.queueIndex;
        shuffle = appState.shuffle;
        repeat = appState.repeat;
        likedIds = appState.likedTrackIds.slice();
        isLandscape = appState.isLandscape;
      });
    };
    sync();
    return onStateChange(sync);
  });

  $effect(() => {
    const id = currentTrack?.id ?? "";
    const revision = extrasState.lyricsRevision;
    return untrack(() => {
      if (id === lyricsTrackId && revision === lyricsRevision) return;
      lyricsTrackId = id;
      lyricsRevision = revision;
      const track = currentTrack;
      const pref = id ? getLyricsPref(id) : { offsetMs: 0 };
      const cached = id ? cachedLyrics(id, pref.provider) : undefined;
      lyrics = cached ?? null;
      lyricsLoading = false;
      if (!track) return;
      if (cached !== undefined && !(pref.provider && cached === null)) return;
      let alive = true;
      lyricsLoading = true;
      const durationSec =
        (appState.durationMs > 0 ? appState.durationMs : (track.duration_ms ?? 0)) / 1000;
      const load = pref.provider
        ? fetchLyrics(track, durationSec, pref.provider).then(
            (result) => result ?? fetchLyrics(track, durationSec),
          )
        : fetchLyrics(track, durationSec);
      load
        .then((result) => {
          if (!alive) return;
          lyrics = result;
          lyricsLoading = false;
        })
        .catch(() => {
          if (alive) lyricsLoading = false;
        });
      return () => {
        alive = false;
      };
    });
  });

  const sharedProps = $derived({
    track: portTrack,
    queue: portQueue,
    queueIndex,
    isPlaying,
    playing: isPlaying,
    isLoading: false,
    playbackState: currentTrack ? "ready" : "idle",
    positionMs,
    durationMs: effectiveDuration,
    bufferedMs: 0,
    volume,
    lyrics: toCommonLyrics(lyrics),
    lyricsLoading,
    lyricsUnavailable,
    lyricsLrc: null,
    lyricsOffsetMs: lyricsOffset,
    isLiked,
    liked: isLiked,
    likedTrackIds: likedIds,
    shuffleEnabled: shuffle,
    shuffle,
    repeatMode: upperRepeat,
    repeat: lowerRepeat,
    themeMode: upperMode,
    layout: "auto",
    showCustomizationPanel: false,
    autoplayEnabled: true,
    playedBy: null,
    playOrigin: null,
    reducedMotion,
    isLandscape,
    visible,
    attribution: activeSurface.attribution,
    offsetMs: lyricsOffset,
    onPlay: resumePlayback,
    onPause: pausePlayback,
    onTogglePlay: togglePlay,
    onPlayPause: togglePlay,
    onNext: () => stepQueue(1),
    onPrev: () => stepQueue(-1),
    onPrevious: () => stepQueue(-1),
    onSeek: seekTo,
    onSeekFinished: seekTo,
    onSliderValueChange: seekTo,
    onSliderValueChangeFinished: seekTo,
    onSeekBy: seekBy,
    onVolumeChange: changeVolume,
    onSelectTrack: (index: number) => selectTrackAt(index),
    onToggleShuffle: toggleShuffle,
    onShuffle: () => toggleShuffle(),
    onCycleRepeat: () => cycleRepeatState(),
    onRepeat: () => cycleRepeatState(),
    onToggleLike: toggleLike,
    onLike: handleLike,
    onOpenLyrics: noop,
    onOpenQueue: noop,
    onOpenMenu: noop,
    onOpenAod: noop,
    onCollapse: closePlayer,
    onClose: closePlayer,
    onOpenMain: noop,
    onOverlayAction: noop,
    onShare: noop,
    onAddToPlaylist: noop,
    onThemeChange: noop,
    onCustomizationChange: noop,
    onToggleAutoplay: noop,
    onTranslateLyrics: noop,
    onRomanizeLyrics: noop,
    onProviderChange: noop,
    onCast: noop,
    onVideo: noop,
    onBestPart: noop,
    onOpenAlbum: noop,
    onOpenArtist: noop,
    emit: noop,
  });

  const playerProps = $derived.by(() => {
    const id = activeSurface.id;
    if (id === "divine") {
      return { reducedMotion, visible };
    }
    if (id === "archivetune" || id === "bitchord" || id === "rechord") {
      return {
        ...sharedProps,
        themeMode: upperThemePreference,
        settings: surfaceCustomizations.get(activeSurface.id, activeSurface.customizations) as any,
      };
    }
    if (id === "metrolist") {
      return {
        ...sharedProps,
        themeMode: metrolistThemeMode,
        accentColor: null,
        settings: surfaceCustomizations.get(activeSurface.id, activeSurface.customizations) as any,
      };
    }
    if (id === "nuclear") {
      return {
        ...sharedProps,
        options: surfaceCustomizations.getExpanded(activeSurface.id, activeSurface.customizations) as any,
        queue: wrappedQueue,
        lyrics: toNuclearLyrics(lyrics),
        lyricsSources: [],
        selectedLyricsSourceId: "",
        hasLyricsProviders: true,
        dark: resolvedMode === "dark",
        isFavorite: isLiked,
        onplay: resumePlayback,
        onpause: pausePlayback,
        ontoggleplay: togglePlay,
        onnext: () => stepQueue(1),
        onprev: () => stepQueue(-1),
        onseek: seekTo,
        onvolumechange: changeVolume,
        onshufflechange: setShuffleExplicit,
        onrepeatchange: setRepeatMode,
        onselecttrack: (index: number) => selectTrackAt(index),
        onremovefromqueue: (index: number) => removeQueueIndex(index),
        onclearqueue: () => clearUpNext(),
        onfavorite: () => toggleLike(),
      };
    }
    if (id === "sonora") {
      const sonoraCustom = surfaceCustomizations.getExpanded(
        activeSurface.id,
        activeSurface.customizations,
      ) as Record<string, any>;
      return {
        ...sharedProps,
        queue: wrappedQueue,
        lyrics: toSonoraLyrics(lyrics),
        options: {
          ...sonoraCustom,
          playback: {
            ...(sonoraCustom.playback ?? {}),
            shuffle,
            repeat: lowerRepeat,
            volume,
          },
          shell: "fullscreen",
        },
        onplay: resumePlayback,
        onpause: pausePlayback,
        ontoggleplay: togglePlay,
        onnext: () => stepQueue(1),
        onprev: () => stepQueue(-1),
        onseek: seekTo,
        onvolumechange: changeVolume,
        onshufflechange: setShuffleExplicit,
        onrepeatchange: setRepeatMode,
        onliketoggle: () => toggleLike(),
        onselecttrack: (index: number) => selectTrackAt(index),
        onremovefromqueue: (index: number) => removeQueueIndex(index),
        onclearqueue: () => clearUpNext(),
      };
    }
    if (id === "riff") {
      return {
        ...sharedProps,
        lyrics: toTimedLyrics(lyrics, effectiveDuration, false),
        surfaceSettings: surfaceCustomizations.get(activeSurface.id, activeSurface.customizations),
        onSelectTrack: (index: number) => selectTrackAt(index),
      };
    }
    if (id === "nuvo") {
      return {
        ...sharedProps,
        lyrics: toTimedLyrics(lyrics, effectiveDuration, true),
        surfaceCustomization: surfaceCustomizations.get(activeSurface.id, activeSurface.customizations),
        offsetMs: lyricsOffset,
        onToggleLike: toggleLike,
        onDislike: () => toggleLike(false),
        onShuffleChange: setShuffleExplicit,
        onRepeatChange: setRepeatMode,
        onLyricsChange: saveUserLyrics,
        onOffsetChange: changeLyricsOffset,
        onOpenProfiles: openProfiles,
        onOpenWatch: openWatch,
        onOpenLyricsMaker: openLyricsMaker,
      };
    }
    if (id === "liner") {
      return {
        ...sharedProps,
        lyrics: toCommonLyrics(lyrics),
        loading: false,
        lyricsError: lyricsUnavailable ? "Lyrics unavailable" : null,
        variant: "fullscreen",
        initialOptions: surfaceCustomizations.getExpanded(activeSurface.id, activeSurface.customizations) as any,
        onLike: handleLike,
        onSelectTrack: (index: number) => selectTrackAt(index),
      };
    }
    if (id === "mochy") {
      return {
        ...sharedProps,
        initialOptions: surfaceCustomizations.getExpanded(activeSurface.id, activeSurface.customizations) as any,
        onLike: handleLike,
        onSelectTrack: (index: number) => selectTrackAt(index),
      };
    }
    return sharedProps;
  });
</script>

<ActivePlayer {...playerProps} />
