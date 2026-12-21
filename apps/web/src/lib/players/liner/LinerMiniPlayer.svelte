<script lang="ts">
  import LinerIcon from "./LinerIcon.svelte";
  import LinerTimelineSlider from "./LinerTimelineSlider.svelte";
  import { toVolumeLevel } from "./themes.ts";
  import type { LinerOptions, LinerTrack, RepeatMode } from "./types.ts";

  // Port of MiniPlayer: 66px bar in default (rounded 24) or rounded (pill)
  // shape, 50px cover with title/artist and like, centred transport with
  // active dots under shuffle/repeat and xs timeline with times, right-hand
  // queue/fullscreen tools.
  let {
    track = null,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    liked = false,
    shuffle = false,
    repeat = "off",
    options,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onLike,
    onShuffle,
    onRepeat,
    onOpenQueue,
    onOpenFullscreen,
  }: {
    track?: LinerTrack | null;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    liked?: boolean;
    shuffle?: boolean;
    repeat?: RepeatMode;
    options: LinerOptions;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onOpenQueue?: () => void;
    onOpenFullscreen?: () => void;
  } = $props();

  const coverUrl = $derived(track?.coverUrl || track?.cover || track?.artwork || track?.thumbnail || "");
  const title = $derived(track?.title || "Nothing playing");
  const artist = $derived(track?.artists || track?.artist || "");
  const total = $derived(durationMs || track?.durationMs || 0);
</script>

<div class="liner-mini" class:liner-mini--rounded={options.miniPlayerStyle === "rounded"}>
  <div class="liner-mini__left">
    <div class="liner-mini__cover" aria-hidden="true">
      {#if coverUrl}
        <img src={coverUrl} alt="" draggable="false" />
      {/if}
    </div>
    <div class="liner-mini__meta">
      <span class="liner-mini__title">{title}</span>
      <span class="liner-mini__artist">{artist}</span>
    </div>
    {#if !track?.isLocal}
      <button type="button" class="liner-mini__btn" aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} onclick={() => onLike?.()}>
        <LinerIcon name={liked ? "heart" : "heartOutline"} size={16} />
      </button>
    {/if}
  </div>

  <div class="liner-mini__center">
    <div class="liner-mini__transport" role="group" aria-label="Playback controls">
      <button type="button" class="liner-mini__btn" aria-label={shuffle ? "Shuffle on" : "Shuffle off"} aria-pressed={shuffle} onclick={() => onShuffle?.()}>
        <LinerIcon name="shuffle" size={16} />
        {#if shuffle}<span class="liner-mini__active-dot"></span>{/if}
      </button>
      <button type="button" class="liner-mini__btn" aria-label="Previous" onclick={() => onPrev?.()}>
        <LinerIcon name="skipPrev" size={16} />
      </button>
      <button type="button" class="liner-mini__btn liner-mini__btn--play" aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
        <LinerIcon name={playing ? "pause" : "play"} size={18} />
      </button>
      <button type="button" class="liner-mini__btn" aria-label="Next" onclick={() => onNext?.()}>
        <LinerIcon name="skipNext" size={16} />
      </button>
      <button type="button" class="liner-mini__btn" aria-label={repeat === "off" ? "Repeat off" : repeat === "one" ? "Repeat one" : "Repeat all"} aria-pressed={repeat !== "off"} onclick={() => onRepeat?.()}>
        <LinerIcon name={repeat === "one" ? "repeatOne" : "repeat"} size={16} />
        {#if repeat !== "off"}<span class="liner-mini__active-dot"></span>{/if}
      </button>
    </div>
    <div class="liner-mini__timeline">
      <LinerTimelineSlider {positionMs} durationMs={total} {onSeek} size="xs" showTime={true} />
    </div>
  </div>

  <div class="liner-mini__right">
    <button type="button" class="liner-mini__btn" aria-label="Queue" onclick={() => onOpenQueue?.()}>
      <LinerIcon name="queue" size={16} />
    </button>
    <button type="button" class="liner-mini__btn" aria-label="Open fullscreen player" onclick={() => onOpenFullscreen?.()} >
      <LinerIcon name="maximize" size={16} />
    </button>
  </div>
</div>
