<script lang="ts">
  import { onDestroy } from "svelte";
  import LinerCrossfadeCover from "./LinerCrossfadeCover.svelte";
  import LinerIcon from "./LinerIcon.svelte";
  import LinerLyricsTray from "./LinerLyricsTray.svelte";
  import { toOverlayLyrics } from "./lyrics.ts";
  import type { LinerLyricsInput, LinerOptions, LinerTrack, RepeatMode } from "./types.ts";

  // Port of OverlayPlayer: 48px compact card on a blurred, shifted cover
  // backdrop, progress fill, dimmed cover/title swap, transport row, wheel
  // scrubbing with 220ms settle, double click opens main, lyrics tray below.
  let {
    track = null,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    lyrics = null,
    liked = false,
    options,
    visible = true,
    reducedMotion = false,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onLike,
    onOpenMain,
  }: {
    track?: LinerTrack | null;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    lyrics?: LinerLyricsInput;
    liked?: boolean;
    options: LinerOptions;
    visible?: boolean;
    reducedMotion?: boolean;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onLike?: () => void;
    onOpenMain?: () => void;
  } = $props();

  const coverUrl = $derived(track?.coverUrl || track?.cover || track?.artwork || track?.thumbnail || "");
  const title = $derived(track?.title || "Nothing playing");
  const artist = $derived(track?.artists || track?.artist || "");
  const total = $derived(durationMs || track?.durationMs || 0);
  const overlayLyrics = $derived(toOverlayLyrics(lyrics, track?.id ?? title));
  const trayOpen = $derived(Boolean(options.overlay.showLyrics && overlayLyrics && overlayLyrics.lines.length > 0));

  let scrubMs = $state<number | null>(null);
  let settleTimer: number | null = null;
  const shownPosition = $derived(scrubMs ?? positionMs);
  const progress = $derived(total > 0 ? Math.min(1, Math.max(0, shownPosition / total)) : 0);

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    if (total <= 0) return;
    const base = scrubMs ?? positionMs;
    const next = Math.max(0, Math.min(total, base + event.deltaY * 50));
    scrubMs = next;
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = null;
      const target = scrubMs;
      scrubMs = null;
      if (target !== null) onSeek?.(target);
    }, 220);
  }

  function handleDoubleClick(event: MouseEvent) {
    if ((event.target as HTMLElement | null)?.closest("button")) return;
    if (options.overlay.openMainOnDoubleClick) onOpenMain?.();
  }

  onDestroy(() => {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
  });
</script>

{#if visible}
  <div class="liner-overlay" data-theme="dark">
    <div
      class="liner-overlay__card liner-overlay__enter"
      role="region"
      aria-label="Liner compact player"
      onwheel={handleWheel}
      ondblclick={handleDoubleClick}
    >
      {#if coverUrl}
        <div class="liner-overlay__backdrop" aria-hidden="true">
          <img class="liner-overlay__backdrop-image" src={coverUrl} alt="" draggable="false" />
          <div class="liner-overlay__backdrop-scrim"></div>
        </div>
      {/if}

      <div class="liner-overlay__shell">
        <div
          class="liner-overlay__progress"
          class:liner-overlay__progress--scrubbing={scrubMs !== null}
          style={`width:${progress * 100}%`}
          aria-hidden="true"
        ></div>
        <div class="liner-overlay__row" data-tauri-drag-region>
          <div class="liner-overlay__cover" aria-hidden="true">
            <LinerCrossfadeCover {coverUrl} imageClass="liner-object-cover" />
          </div>
          <div class="liner-overlay__meta">
            <span class="liner-overlay__title">{title}</span>
            <span class="liner-overlay__artist">{artist}</span>
          </div>
          <div class="liner-overlay__controls">
            {#if !track?.isLocal}
              <button
                type="button"
                class="liner-overlay__btn liner-overlay__btn--like"
                class:liner-overlay__btn--liked={liked}
                aria-label={liked ? "Unlike" : "Like"}
                aria-pressed={liked}
                onclick={() => onLike?.()}
              >
                <LinerIcon name={liked ? "heart" : "heartOutline"} size={18} />
              </button>
            {/if}
            <button type="button" class="liner-overlay__btn" aria-label="Previous" onclick={() => onPrev?.()}>
              <LinerIcon name="skipPrev" size={18} />
            </button>
            <button type="button" class="liner-overlay__btn liner-overlay__btn--play" aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
              <span class="liner-transport__play-icon">
                <span class="liner-transport__morph" class:liner-transport__morph--paused={!playing}>
                  <LinerIcon name={playing ? "pause" : "play"} size={18} />
                </span>
              </span>
            </button>
            <button type="button" class="liner-overlay__btn" aria-label="Next" onclick={() => onNext?.()}>
              <LinerIcon name="skipNext" size={18} />
            </button>
          </div>
        </div>
      </div>

      <LinerLyricsTray
        open={trayOpen}
        lyrics={overlayLyrics}
        positionMs={shownPosition}
        {playing}
        mascot={options.overlay.mascot}
        {reducedMotion}
      />
    </div>
  </div>
{/if}
