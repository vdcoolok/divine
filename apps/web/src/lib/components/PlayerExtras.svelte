<script lang="ts">
  import {
    appState,
    onStateChange,
    selectQueueIndex,
    setShuffle,
    cycleRepeat,
    nextQueueIndex,
  } from "../state.ts";
  import {
    togglePlayback,
    playNow,
    seekToMs,
    setVolumeLevel,
    loadMoreQueue,
  } from "../player.ts";
  import { saveSetting, settingsStore } from "../settings.svelte.ts";
  import {
    cachedLyrics,
    storeLyrics,
    setLyricsPref,
  } from "../lyrics.ts";
  import type { DivineTrack } from "../api.ts";
  import type { Lyrics } from "../lyrics.ts";
  import {
    SwitchableProfiles,
    LyricsMaker,
    SongsYouCanWatch,
    NUVO_EXTRA_ATTRIBUTION,
  } from "../players/nuvo/extras/index.ts";
  import WatchStage from "../players/nuvo/extras/WatchStage.svelte";
  import {
    parseLrc,
    parseTtml,
    parseLyricsText,
  } from "../players/nuvo/lyrics.ts";
  import type {
    NuvoProfileEntry,
    NuvoProfileSettings,
    NuvoTrack,
  } from "../players/nuvo/types.ts";
  import {
    extrasState,
    closeExtras,
    bumpLyricsRevision,
  } from "../extras.svelte.ts";

  let { visible = true } = $props();

  let currentTrack = $state<DivineTrack | null>(appState.currentTrack);
  let queue = $state(appState.queue.slice());
  let isPlaying = $state(appState.isPlaying);
  let positionMs = $state(appState.positionMs);
  let durationMs = $state(appState.durationMs);
  let menuOpen = $state(false);
  let watchOpen = $state(false);

  const nuvoTracks = $derived<NuvoTrack[]>(
    queue.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      artists: [track.artist],
      album: track.album,
      coverUrl: track.thumbnail ?? undefined,
      artwork: track.thumbnail ?? undefined,
      durationMs: track.duration_ms ?? 0,
      source: track.source,
    })),
  );

  const currentNuvoTrack = $derived.by<NuvoTrack | null>(() => {
    const fromQueue = nuvoTracks.find((track) => track.id === currentTrack?.id);
    if (fromQueue) return fromQueue;
    const track = currentTrack;
    if (!track) return null;
    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      artists: [track.artist],
      album: track.album,
      coverUrl: track.thumbnail ?? undefined,
      artwork: track.thumbnail ?? undefined,
      durationMs: track.duration_ms ?? 0,
      source: track.source,
    };
  });

  const currentSettings = $derived<NuvoProfileSettings>({
    mode: settingsStore.value?.theme_mode === "light" ? "light" : settingsStore.value?.theme_mode === "dark" ? "dark" : "system",
    volume: appState.volume,
    shuffle: appState.shuffle,
    repeat: appState.repeat,
    lyricsOffsetMs: settingsStore.value?.lyrics_offset_ms ?? 0,
  });

  const activeLyricsText = $derived.by(() => {
    const id = currentTrack?.id;
    if (!id) return "";
    const saved = cachedLyrics(id);
    if (!saved) return "";
    return saved.lines.map((line) => line.text).join("\n");
  });

  $effect(() => {
    const sync = () => {
      currentTrack = appState.currentTrack;
      queue = appState.queue.slice();
      isPlaying = appState.isPlaying;
      positionMs = appState.positionMs;
      durationMs = appState.durationMs;
    };
    sync();
    return onStateChange(sync);
  });

  $effect(() => {
    if (!visible) {
      menuOpen = false;
      watchOpen = false;
      if (extrasState.open) closeExtras();
    }
  });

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

  function setRepeatMode(mode: string) {
    for (let i = 0; i < 3 && appState.repeat !== mode; i += 1) cycleRepeat();
  }

  function applyProfile(profile: NuvoProfileEntry) {
    const settings = profile.settings;
    if (settings) {
      if (typeof settings.volume === "number") setVolumeLevel(settings.volume);
      if (typeof settings.shuffle === "boolean") setShuffle(settings.shuffle);
      if (settings.repeat) setRepeatMode(settings.repeat);
      if (settings.mode) {
        void saveSetting("theme_mode", settings.mode === "system" ? "system" : settings.mode);
      }
      if (typeof settings.lyricsOffsetMs === "number") {
        void saveSetting("lyrics_offset_ms", settings.lyricsOffsetMs);
      }
    }
    closeExtras();
  }

  function saveMadeLyrics(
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
    const lyrics: Lyrics = {
      synced: parsed.synced,
      lines,
      provider: "user",
      label: "Lyrics Maker",
    };
    storeLyrics(track.id, lyrics, "user");
    setLyricsPref(track.id, { provider: "user" });
    bumpLyricsRevision();
    closeExtras();
  }

  function watchTrack(track: NuvoTrack, sceneId: string, aspect: string, quality: string) {
    extrasState.watchSceneId = sceneId;
    extrasState.watchAspect = aspect;
    extrasState.watchQuality = quality;
    const index = appState.queue.findIndex((candidate) => candidate.id === track.id);
    if (index >= 0) selectTrackAt(index);
    closeExtras();
    watchOpen = true;
  }
</script>

{#if visible}
  {#if extrasState.open === "profiles"}
    <div class="nuvo-extras-theme">
      <SwitchableProfiles
        open={true}
        {currentSettings}
        queue={nuvoTracks}
        onClose={closeExtras}
        onSelect={applyProfile}
      />
    </div>
  {:else if extrasState.open === "lyrics" && currentTrack && currentNuvoTrack}
    <div class="nuvo-extras-theme">
      <LyricsMaker
        open={true}
        track={currentNuvoTrack}
        initialText={activeLyricsText}
        initialMode="edit"
        {positionMs}
        durationMs={durationMs > 0 ? durationMs : (currentTrack.duration_ms ?? 0)}
        playing={isPlaying}
        onClose={closeExtras}
        onSave={saveMadeLyrics}
        onSeek={(ms: number) => seekToMs(Math.max(0, ms))}
        onPlayPause={togglePlay}
      />
    </div>
  {:else if extrasState.open === "watch"}
    <div class="nuvo-extras-theme">
      <SongsYouCanWatch
        open={true}
        tracks={nuvoTracks}
        currentId={currentTrack?.id ?? null}
        playing={isPlaying}
        {positionMs}
        {durationMs}
        onClose={closeExtras}
        onSelectTrack={(index: number) => selectTrackAt(index)}
        onWatch={watchTrack}
        onPlayPause={togglePlay}
        onNext={() => stepQueue(1)}
        onPrev={() => stepQueue(-1)}
        onSeek={(ms: number) => seekToMs(Math.max(0, ms))}
      />
    </div>
  {:else}
    <div class="extras-wrap" class:landscape={appState.isLandscape}>
      {#if menuOpen}
        <div class="extras-menu" role="menu" aria-label="Nuvo extras">
          <button type="button" role="menuitem" class="extras-item" onclick={() => { menuOpen = false; extrasState.open = "profiles"; }}>
            <span class="extras-title">Switchable Profiles</span>
            <span class="extras-hint">Up to 8 listener profiles with cover mosaics</span>
          </button>
          <button type="button" role="menuitem" class="extras-item" onclick={() => { menuOpen = false; extrasState.open = "lyrics"; }}>
            <span class="extras-title">Lyrics Maker</span>
            <span class="extras-hint">Write, import and tap-sync LRC or TTML</span>
          </button>
          <button type="button" role="menuitem" class="extras-item" onclick={() => { menuOpen = false; extrasState.open = "watch"; }}>
            <span class="extras-title">Songs You Can Watch</span>
            <span class="extras-hint">Turn a queued song into a scene clip</span>
          </button>
          <p class="extras-credit">{NUVO_EXTRA_ATTRIBUTION}</p>
        </div>
      {/if}
      <button
        type="button"
        class="extras-launcher"
        class:open={menuOpen}
        aria-expanded={menuOpen}
        aria-label="Open Nuvo extras"
        onclick={() => (menuOpen = !menuOpen)}
      >
        Extras
      </button>
    </div>
  {/if}
{/if}
{#if watchOpen && currentNuvoTrack}
  <WatchStage
    open={watchOpen}
    track={currentNuvoTrack}
    sceneId={extrasState.watchSceneId}
    aspect={extrasState.watchAspect}
    quality={extrasState.watchQuality}
    playing={isPlaying}
    {positionMs}
    durationMs={durationMs > 0 ? durationMs : (currentTrack?.duration_ms ?? 0)}
    onClose={() => (watchOpen = false)}
    onPlayPause={togglePlay}
    onNext={() => stepQueue(1)}
    onPrev={() => stepQueue(-1)}
    onSeek={(ms: number) => seekToMs(Math.max(0, ms))}
  />
{/if}

<style>
  .extras-wrap {
    position: fixed;
    top: calc(14px + env(safe-area-inset-top, 0px));
    right: calc(14px + env(safe-area-inset-right, 0px));
    z-index: 70;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
  }

  .extras-wrap.landscape {
    top: calc(10px + env(safe-area-inset-top, 0px));
  }

  .extras-launcher {
    height: 34px;
    padding: 0 14px;
    border-radius: 17px;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.12));
    background: var(--glass-chrome, rgba(28, 28, 28, 0.82));
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(150%);
    box-shadow: var(--shadow-float);
    cursor: pointer;
  }

  .extras-launcher.open {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .extras-menu {
    width: min(300px, calc(100vw - 28px));
    padding: 8px;
    border-radius: 20px;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.12));
    background: var(--glass-menu, var(--glass-chrome, rgba(28, 28, 28, 0.92)));
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(28px * var(--bg-blur-scale, 1))) saturate(160%);
    -webkit-backdrop-filter: blur(calc(28px * var(--bg-blur-scale, 1))) saturate(160%);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .extras-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    font: inherit;
    cursor: pointer;
  }

  .extras-item:hover,
  .extras-item:focus-visible {
    background: var(--chrome-hover, rgba(255, 255, 255, 0.08));
    outline: none;
  }

  .extras-title {
    font-size: 14px;
    font-weight: 700;
  }

  .extras-hint {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
  }

  .extras-credit {
    margin: 6px 8px 4px;
    font-size: 10px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  .nuvo-extras-theme {
    --n-ink: var(--text, #f2f2ee);
    --n-ink-2: var(--text-2, #a8a8a2);
    --n-ink-3: var(--text-3, var(--text-2, #8c8c87));
    --n-raised: var(--float, #1c1c1c);
    --n-field: var(--recessed, #0b0b0b);
    --n-deep: var(--bg, #050505);
    --n-tint: var(--chrome-hover, rgba(255, 255, 255, 0.06));
    --n-hair: var(--chrome-border, rgba(255, 255, 255, 0.12));
    --n-accent: var(--accent, #f2f2ee);
    --n-font: var(--font-body, -apple-system, BlinkMacSystemFont, "Segoe UI Variable", system-ui, sans-serif);
  }
</style>
