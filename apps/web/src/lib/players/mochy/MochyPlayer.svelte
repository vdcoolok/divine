<script lang="ts">
  import "./styles.css";
  import MochyAlternate from "./MochyAlternate.svelte";
  import MochyBedside from "./MochyBedside.svelte";
  import MochyFlagship from "./MochyFlagship.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyIpod from "./MochyIpod.svelte";
  import MochyModule from "./MochyModule.svelte";
  import MochySettings from "./MochySettings.svelte";
  import MochyVideo from "./MochyVideo.svelte";
  import {
    activeLineIndex,
    formatTime,
    loadMochyOptions,
    normalizeLyrics,
    saveMochyOptions,
  } from "./themes.ts";
  import {
    DEFAULT_MOCHY_OPTIONS,
    MOCHY_ATTRIBUTION,
    PLAYER_STYLES,
    type MochyOptions,
    type MochyPlayerProps,
  } from "./types.ts";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    attribution = MOCHY_ATTRIBUTION,
    reducedMotion = false,
    isLandscape = false,
    likedTrackIds = [],
    shuffle = false,
    repeat = "off",
    initialOptions,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onClose,
  }: MochyPlayerProps = $props();

  const stored = loadMochyOptions();

  function mergeInitial(): MochyOptions {
    const merged: MochyOptions = {
      ...DEFAULT_MOCHY_OPTIONS,
      ...stored,
      ...(initialOptions ?? {}),
    };
    merged.romanize = {
      ...DEFAULT_MOCHY_OPTIONS.romanize,
      ...(stored.romanize ?? {}),
      ...(initialOptions?.romanize ?? {}),
    };
    if (merged.playerStyle === "VIDEO") merged.playerStyle = "FLAGSHIP";
    return merged;
  }

  let options = $state<MochyOptions>(mergeInitial());
  let settingsOpen = $state(false);
  let lockVisible = $state(false);
  let floatDrag = $state<{ x: number; y: number; dragging: boolean } | null>(null);

  const normalizedLyrics = $derived(normalizeLyrics(lyrics));
  const effectiveDuration = $derived(durationMs || track?.durationMs || 0);
  const liked = $derived(
    Boolean(track?.liked) || Boolean(track?.id && likedTrackIds.includes(track.id)),
  );
  const style = $derived(options.playerStyle);
  const activeLyric = $derived.by(() => {
    const lines = normalizedLyrics?.lines ?? [];
    const index = activeLineIndex(lines, positionMs);
    return index >= 0 ? lines[index] : null;
  });

  $effect(() => {
    saveMochyOptions({ ...options, romanize: { ...options.romanize } });
  });

  function patchOptions(patch: Partial<MochyOptions>) {
    options = { ...options, ...patch };
  }

  function cycleStyle(delta: number) {
    const index = Math.max(0, PLAYER_STYLES.indexOf(style));
    const next = PLAYER_STYLES[(index + delta + PLAYER_STYLES.length) % PLAYER_STYLES.length];
    patchOptions({ playerStyle: next });
  }

  function handleLike() {
    if (track) onLike?.(track);
  }

  function exitVideo() {
    if (options.videoModeReturnStyle === "RETURN_TO_VIDEO_LIST" && onClose) onClose();
    else patchOptions({ playerStyle: "FLAGSHIP" });
  }

  function startFloatDrag(event: PointerEvent) {
    if ((event.target as HTMLElement).closest("button")) return;
    const baseX = options.floatingLyricsX;
    const baseY = options.floatingLyricsY;
    const startX = event.clientX;
    const startY = event.clientY;
    floatDrag = { x: baseX, y: baseY, dragging: true };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      if (!floatDrag) return;
      floatDrag = {
        x: Math.max(0, baseX + moveEvent.clientX - startX),
        y: Math.max(0, baseY + moveEvent.clientY - startY),
        dragging: true,
      };
    };
    const up = () => {
      if (floatDrag) {
        patchOptions({
          floatingLyricsX: Math.round(floatDrag.x),
          floatingLyricsY: Math.round(floatDrag.y),
        });
      }
      floatDrag = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
</script>

<div
  class="mochy-root mochy-root--{style.toLowerCase()}"
  class:mochy-root--landscape={isLandscape}
  style:--mochy-floating-x={`${floatDrag?.x ?? options.floatingLyricsX}px`}
  style:--mochy-floating-y={`${floatDrag?.y ?? options.floatingLyricsY}px`}
>
  {#if style === "FLAGSHIP" || style === "TURNTABLE"}
    <MochyFlagship
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      {volume}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      {liked}
      {shuffle}
      {repeat}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onVolumeChange={onVolumeChange}
      onLike={handleLike}
      onShuffle={onShuffle}
      onRepeat={onRepeat}
      onClose={onClose}
    />
  {:else if style === "POSTER" || style === "TIMELINE" || style === "LYRICS"}
    <MochyAlternate
      {style}
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      {liked}
      {shuffle}
      {repeat}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onLike={handleLike}
      onShuffle={onShuffle}
      onRepeat={onRepeat}
      onClose={onClose}
      onRequestStyle={cycleStyle}
      onOpenQueue={() => patchOptions({ playerStyle: "FLAGSHIP" })}
    />
  {:else if style === "IPOD"}
    <MochyIpod
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onClose={onClose}
    />
  {:else if style === "BEDSIDE" || style === "BEDSIDE_TILES"}
    <MochyBedside
      variant={style === "BEDSIDE_TILES" ? "BEDSIDE_TILES" : "BEDSIDE"}
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      {shuffle}
      {repeat}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onShuffle={onShuffle}
      onRepeat={onRepeat}
      onClose={onClose}
      onOpenSettings={() => (settingsOpen = true)}
    />
  {:else if style === "VIDEO"}
    <MochyVideo
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      {volume}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onVolumeChange={onVolumeChange}
      onClose={exitVideo}
    />
  {:else}
    <MochyModule
      {track}
      {queue}
      {queueIndex}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      {volume}
      lyrics={normalizedLyrics}
      {options}
      {reducedMotion}
      {isLandscape}
      {liked}
      {shuffle}
      {repeat}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrev={onPrev}
      onSeek={onSeek}
      onSelectTrack={onSelectTrack}
      onVolumeChange={onVolumeChange}
      onLike={handleLike}
      onShuffle={onShuffle}
      onRepeat={onRepeat}
      onUpdateOptions={patchOptions}
      onClose={onClose}
    />
  {/if}

  {#if options.floatingLyrics && style !== "BEDSIDE" && style !== "BEDSIDE_TILES"}
    <div
      class="mochy-floating-lyric"
      class:mochy-floating-lyric--dragging={floatDrag?.dragging}
      style:left={`${floatDrag?.x ?? options.floatingLyricsX}px`}
      style:top={`${floatDrag?.y ?? options.floatingLyricsY}px`}
      onpointerdown={startFloatDrag}
      role="button"
      tabindex="0"
      aria-label="Floating lyrics"
    >
      <span>{activeLyric?.text ?? normalizedLyrics?.lines?.[0]?.text ?? "Lyrics"}</span>
      {#if options.lyricsThumbnailPlayPause}
        <button type="button" aria-label={playing ? "Pause" : "Play"} onclick={onPlayPause}>
          <MochyIcon name={playing ? "pause" : "play"} size={14} />
        </button>
      {/if}
    </div>
  {/if}

  {#if lockVisible && options.lockScreenStyle !== "OFF"}
    <div class="mochy-lockscreen" role="dialog" aria-label="Lock screen preview" style:--lock-accent="#F1ECEC">
      <div class="mochy-lockscreen__clock">
        <span>{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>
        <strong>{formatTime(new Date().getHours() * 3600000 + new Date().getMinutes() * 60000)}</strong>
      </div>
      <div class="mochy-lockscreen__player mochy-lockscreen__player--{options.lockScreenStyle.toLowerCase()}">
        {#if style !== "MODULE" || options.lockScreenStyle !== "MODULE"}
          <span class="mochy-lockscreen__title">{track?.title ?? "Nothing playing"}</span>
          <span class="mochy-lockscreen__artist">{track?.artist ?? "Unknown artist"}</span>
        {/if}
        {#if options.lockScreenFlagshipControls}
          <div class="mochy-lockscreen__controls">
            <button type="button" aria-label="Previous" onclick={onPrev}><MochyIcon name="prev" size={20} /></button>
            <button type="button" aria-label={playing ? "Pause" : "Play"} onclick={onPlayPause}>
              <MochyIcon name={playing ? "pause" : "play"} size={24} />
            </button>
            <button type="button" aria-label="Next" onclick={onNext}><MochyIcon name="next" size={20} /></button>
          </div>
        {/if}
        {#if options.lockScreenAlwaysOn}
          <span class="mochy-lockscreen__always">Always-on preview</span>
        {/if}
      </div>
      <div class="mochy-lockscreen__actions">
        <button type="button" onclick={() => (lockVisible = false)}>Unlock</button>
      </div>
    </div>
  {/if}

  <div class="mochy-root__corner-actions">
    {#if options.lockScreenStyle !== "OFF"}
      <button
        type="button"
        class="mochy-root__corner-btn"
        aria-label="Preview lock screen"
        title="Preview lock screen"
        onclick={() => (lockVisible = true)}
      >
        <MochyIcon name="lock" size={15} />
      </button>
    {/if}
    <button
      type="button"
      class="mochy-root__corner-btn"
      aria-label="Open Mochy customization"
      title="Mochy customization"
      onclick={() => (settingsOpen = true)}
    >
      <MochyIcon name="settings" size={16} />
    </button>
  </div>

  <div class="mochy-attribution" aria-label="Source attribution">{attribution}</div>

  {#if settingsOpen}
    <div class="mochy-settings-layer">
      <button type="button" class="mochy-settings-layer__scrim" aria-label="Close settings" onclick={() => (settingsOpen = false)}></button>
      <MochySettings {options} onUpdateOptions={patchOptions} onClose={() => (settingsOpen = false)} />
    </div>
  {/if}
</div>
