<script lang="ts">
  import SonoraIcon from './SonoraIcon.svelte';
  import SonoraLyrics from './SonoraLyrics.svelte';
  import SonoraSlider from './SonoraSlider.svelte';
  import {
    sonoraFormatTime,
    sonoraFormatTimeLeft,
    sonoraTrackArtist,
    sonoraTrackArtwork,
    sonoraTrackTitle,
    type SonoraLyrics as SonoraLyricsData,
    type SonoraOptions,
    type SonoraTrack,
  } from './types';

  // Ported from crates/views/src/mini_player.rs: 2s idle rest, 16px sink, 6px doze blur.
  const REST_MS = 2000;
  const SINK = 16;
  const DOZE_BLUR = 6;
  const TAB_BAR_HEIGHT = 36;

  let {
    track = null,
    lyrics = null,
    positionMs = 0,
    durationMs = 0,
    isPlaying = false,
    isLiked = false,
    options,
    lyricsOpen = false,
    onplay,
    onpause,
    ontoggleplay,
    onnext,
    onprev,
    onseek,
    onvolumechange,
    onshufflechange,
    onrepeatchange,
    onliketoggle,
    ontogglelyrics,
    onclose,
    onshowmain,
  }: {
    track?: SonoraTrack | null;
    lyrics?: SonoraLyricsData | null;
    positionMs?: number;
    durationMs?: number;
    isPlaying?: boolean;
    isLiked?: boolean;
    options: SonoraOptions;
    lyricsOpen?: boolean;
    onplay?: () => void;
    onpause?: () => void;
    ontoggleplay?: () => void;
    onnext?: () => void;
    onprev?: () => void;
    onseek?: (positionMs: number) => void;
    onvolumechange?: (volume: number) => void;
    onshufflechange?: (enabled: boolean) => void;
    onrepeatchange?: (mode: SonoraOptions['playback']['repeat']) => void;
    onliketoggle?: () => void;
    ontogglelyrics?: () => void;
    onclose?: () => void;
    onshowmain?: () => void;
  } = $props();

  let rootEl = $state<HTMLDivElement | null>(null);
  let settled = $state(false);
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  let seekEl = $state<HTMLDivElement | null>(null);
  let draggingSeek = $state(false);

  function wake() {
    settled = false;
    if (restTimer) clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      settled = true;
    }, REST_MS);
  }

  $effect(() => {
    wake();
    return () => {
      if (restTimer) clearTimeout(restTimer);
    };
  });

  const art = $derived(sonoraTrackArtwork(track));
  const title = $derived(sonoraTrackTitle(track, 'Nothing playing'));
  const artist = $derived(sonoraTrackArtist(track) || 'Unknown artist');
  const duration = $derived(
    durationMs > 0 ? durationMs : track?.durationMs && track.durationMs > 0 ? track.durationMs : 0,
  );
  const clampedPos = $derived(duration > 0 ? Math.min(duration, Math.max(0, positionMs)) : Math.max(0, positionMs));
  const progress = $derived(duration > 0 ? Math.min(1, Math.max(0, clampedPos / duration)) : 0);
  const elapsedLabel = $derived(sonoraFormatTime(clampedPos / 1000));
  const rightLabel = $derived(
    duration > 0
      ? options.playerBar.timeLeft
        ? sonoraFormatTimeLeft((duration - clampedPos) / 1000)
        : sonoraFormatTime(duration / 1000)
      : '0:00',
  );
  const volumePercent = $derived(options.playback.muted ? 0 : Math.round(options.playback.volume * 100));

  const headerStyle = $derived(
    `transform: translateY(${settled ? -SINK : 0}px); opacity: ${settled ? 0 : 1}; filter: blur(${settled ? DOZE_BLUR : 0}px);`,
  );
  const controlsStyle = $derived(
    `transform: translateY(${settled ? SINK : 0}px); opacity: ${settled ? 0 : 1}; filter: blur(${settled ? DOZE_BLUR : 0}px);`,
  );

  function handleSeek(clientX: number) {
    if (duration <= 0 || !seekEl) return;
    const rect = seekEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onseek?.(Math.round(ratio * duration));
  }
  function seekDown(event: PointerEvent) {
    if (duration <= 0) return;
    draggingSeek = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    handleSeek(event.clientX);
    wake();
  }
  function seekMove(event: PointerEvent) {
    if (!draggingSeek) return;
    handleSeek(event.clientX);
  }
  function seekUp(event: PointerEvent) {
    if (!draggingSeek) return;
    draggingSeek = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  }
  function seekKey(event: KeyboardEvent) {
    if (duration <= 0) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = options.playback.skipSeconds * 1000 * (event.key === 'ArrowRight' ? 1 : -1);
    onseek?.(Math.min(duration, Math.max(0, clampedPos + delta)));
  }

  function handlePlayPause() {
    if (ontoggleplay) ontoggleplay();
    else if (isPlaying) onpause?.();
    else onplay?.();
  }
  function cycleRepeat() {
    const repeat = options.playback.repeat;
    onrepeatchange?.(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off');
  }
  function toggleMute() {
    onvolumechange?.(options.playback.muted ? Math.max(0.01, options.playback.volume || 1) : 0);
  }
  function changeVolume(value: number) {
    onvolumechange?.(Math.min(1, Math.max(0, value / 100)));
  }
</script>

<div
  bind:this={rootEl}
  class="sonora-mini"
  class:sonora-mini--settled={settled}
  class:sonora-mini--panel={lyricsOpen}
  data-testid="sonora-mini-player"
  role="region"
  aria-label="Mini player"
  onpointermove={wake}
  onpointerdown={wake}
  style={`--sonora-mini-sink: ${SINK}px; --sonora-mini-blur: ${DOZE_BLUR}px;`}
>
  <!-- header: tab bar (lyrics) + close + drag zone -->
  <div class="sonora-mini-header" style={headerStyle}>
    <div class="sonora-mini-tabs">
      <button
        type="button"
        class="sonora-mini-tab"
        data-active={!lyricsOpen}
        aria-label="Cover"
        title="Cover"
        onclick={() => ontogglelyrics?.()}
      >
        <SonoraIcon name="disc" size={14} />
      </button>
      {#if options.lyrics.enabled}
        <button
          type="button"
          class="sonora-mini-tab"
          data-active={lyricsOpen}
          aria-label="Lyrics"
          title="Lyrics"
          onclick={() => ontogglelyrics?.()}
        >
          <SonoraIcon name="mic" size={14} />
        </button>
      {/if}
    </div>
    <div class="sonora-mini-header-actions">
      <button type="button" class="sonora-iconbtn" aria-label="Open Sonora" title="Open Sonora" onclick={() => onshowmain?.()}>
        <SonoraIcon name="external-link" size={14} />
      </button>
      <button type="button" class="sonora-iconbtn" aria-label="Close mini player" title="Close" onclick={() => onclose?.()}>
        <SonoraIcon name="x" size={14} />
      </button>
    </div>
  </div>

  <!-- stage: cover, or lyrics when the panel is open -->
  <div class="sonora-mini-stage" class:sonora-mini-stage--settled={settled}>
    {#if lyricsOpen}
      <div class="sonora-mini-lyrics">
        <SonoraLyrics
          {track}
          {lyrics}
          {positionMs}
          {durationMs}
          lyricsOptions={options.lyrics}
          variant="panel"
          playing={isPlaying}
          {onseek}
        />
      </div>
    {:else}
      <div class="sonora-mini-cover-wrap" class:sonora-mini-cover-wrap--settled={settled}>
        {#if art}
          <img class="sonora-mini-cover" src={art} alt={title} />
        {:else}
          <div class="sonora-mini-cover sonora-mini-cover--empty">
            <SonoraIcon name="disc" size={48} />
          </div>
        {/if}
      </div>
      <div class="sonora-mini-info" style={`opacity: ${settled ? 0 : 1};`}>
        <div class="sonora-mini-title">{title}</div>
        <div class="sonora-mini-artist">{artist}</div>
      </div>
    {/if}
  </div>

  <!-- dock: seek + controls; sinks and blurs asleep -->
  <div class="sonora-mini-dock" style={controlsStyle}>
    <div class="sonora-mini-seek-row">
      <span class="sonora-mini-clock">{elapsedLabel}</span>
      <div
        bind:this={seekEl}
        class="sonora-mini-seek"
        role="slider"
        tabindex={duration <= 0 ? -1 : 0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        aria-valuenow={Math.round(clampedPos / 1000)}
        onpointerdown={seekDown}
        onpointermove={seekMove}
        onpointerup={seekUp}
        onpointercancel={seekUp}
        onkeydown={seekKey}
      >
        <div class="sonora-mini-seek-track">
          <div class="sonora-mini-seek-fill" style={`width: ${progress * 100}%`}></div>
          <div class="sonora-mini-seek-thumb" style={`left: ${progress * 100}%`}></div>
        </div>
      </div>
      <span class="sonora-mini-clock">{rightLabel}</span>
    </div>

    <div class="sonora-mini-controls">
      <button
        type="button"
        class="sonora-iconbtn"
        data-active={options.playback.shuffle}
        aria-label="Shuffle"
        title="Shuffle"
        onclick={() => onshufflechange?.(!options.playback.shuffle)}
      >
        <SonoraIcon name="shuffle" size={14} />
      </button>
      <button type="button" class="sonora-iconbtn" aria-label="Previous track" title="Previous track" onclick={() => onprev?.()}>
        <SonoraIcon name="skip-back" size={17} />
      </button>
      <button
        type="button"
        class="sonora-mini-play"
        aria-label={isPlaying ? 'Pause' : 'Play'}
        title={isPlaying ? 'Pause' : 'Play'}
        onclick={handlePlayPause}
      >
        <SonoraIcon name={isPlaying ? 'pause' : 'play'} size={18} />
      </button>
      <button type="button" class="sonora-iconbtn" aria-label="Next track" title="Next track" onclick={() => onnext?.()}>
        <SonoraIcon name="skip-forward" size={17} />
      </button>
      <button
        type="button"
        class="sonora-iconbtn"
        data-active={options.playback.repeat !== 'off'}
        aria-label="Repeat"
        title={options.playback.repeat === 'all' ? 'Repeat all' : options.playback.repeat === 'one' ? 'Repeat one' : 'Repeat'}
        onclick={cycleRepeat}
      >
        <SonoraIcon name={options.playback.repeat === 'one' ? 'repeat-one' : 'repeat'} size={14} />
      </button>
      <button
        type="button"
        class="sonora-iconbtn"
        data-active={isLiked}
        aria-label={isLiked ? 'Unlike' : 'Like'}
        title={isLiked ? 'Unlike' : 'Like'}
        onclick={() => onliketoggle?.()}
      >
        <SonoraIcon name={isLiked ? 'heart-filled' : 'heart'} size={14} />
      </button>
      <div class="sonora-mini-volume">
        <button
          type="button"
          class="sonora-iconbtn"
          aria-label={volumePercent === 0 ? 'Unmute' : 'Mute'}
          title={volumePercent === 0 ? 'Unmute' : 'Mute'}
          onclick={toggleMute}
        >
          <SonoraIcon name={volumePercent === 0 ? 'volume-x' : 'volume'} size={14} />
        </button>
        <div class="sonora-mini-volume-slider">
          <SonoraSlider value={volumePercent} min={0} max={100} step={1} ariaLabel="Volume" onValueChange={changeVolume} />
        </div>
      </div>
    </div>
  </div>
</div>
