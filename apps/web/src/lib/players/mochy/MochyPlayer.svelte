<script lang="ts">
  import { untrack } from "svelte";
  import "./styles.css";
  import MochyAlternate from "./MochyAlternate.svelte";
  import MochyBedside from "./MochyBedside.svelte";
  import MochyFlagship from "./MochyFlagship.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyIpod from "./MochyIpod.svelte";
  import MochyModule from "./MochyModule.svelte";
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

  $effect(() => {
    if (!initialOptions) return;
    const incoming = initialOptions;
    const current = untrack(() => options);
    const merged: MochyOptions = {
      ...current,
      ...incoming,
      romanize: {
        ...current.romanize,
        ...(incoming.romanize ?? {}),
      },
    };
    if (JSON.stringify(merged) !== JSON.stringify(current)) options = merged;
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

</div>
