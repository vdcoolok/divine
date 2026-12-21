<script lang="ts">
  import SonoraIcon from './SonoraIcon.svelte';
  import SonoraLyrics from './SonoraLyrics.svelte';
  import SonoraVisualizer from './SonoraVisualizer.svelte';
  import SonoraSlider from './SonoraSlider.svelte';
  import {
    sonoraFormatTime,
    sonoraFormatTimeLeft,
    sonoraTrackArtist,
    sonoraTrackArtwork,
    sonoraTrackTitle,
    type SonoraLyrics as SonoraLyricsData,
    type SonoraLyricsCredits,
    type SonoraOptions,
    type SonoraTrack,
  } from './types';

  // Geometry and timing constants ported from crates/views/src/shells/fullscreen.rs.
  const COVER_TALL = 0.46;
  const COVER_WIDE = 0.34;
  const COVER_TALL_TIGHT = 0.6;
  const COVER_WIDE_TIGHT = 0.86;
  const COVER_MIN = 96;
  const COVER_MAX = 520;
  const SEEK_MAX = 420;
  const VISUALIZER_MIN = 160;
  const VEIL = 0.34;
  const VEIL_BLUR = 12;
  const TEXT_SHADOW_STRENGTH = 0.45;
  const DOCK_BLUR = 8;
  const REST_MS = 1000;
  const WAKE_DEBOUNCE_MS = 400;
  const WAKE_TRAVEL = 3;

  let {
    track = null,
    lyrics = null,
    positionMs = 0,
    durationMs = 0,
    isPlaying = false,
    isBuffering = false,
    isLiked = false,
    options,
    hasAside = true,
    lyricsOpen = true,
    playMode = 'fullscreen',
    onclose,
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
    onthemeopen,
  }: {
    track?: SonoraTrack | null;
    lyrics?: SonoraLyricsData | null;
    positionMs?: number;
    durationMs?: number;
    isPlaying?: boolean;
    isBuffering?: boolean;
    isLiked?: boolean;
    options: SonoraOptions;
    hasAside?: boolean;
    lyricsOpen?: boolean;
    playMode?: 'fullscreen' | 'workspace';
    onclose?: () => void;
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
    onthemeopen?: () => void;
  } = $props();

  let rootEl = $state<HTMLDivElement | null>(null);
  let width = $state(1280);
  let height = $state(720);
  let idle = $state(false);
  let lastPointer = $state({ x: 0, y: 0 });
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeTimer: ReturnType<typeof setTimeout> | null = null;

  function scheduleSleep() {
    if (options.fullscreenControlsAutohide !== 'automatic') {
      idle = false;
      return;
    }
    if (restTimer) clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      idle = true;
    }, REST_MS);
  }

  function wakeControls() {
    if (options.fullscreenControlsAutohide !== 'automatic') return;
    if (idle) {
      if (wakeTimer) clearTimeout(wakeTimer);
      wakeTimer = setTimeout(() => {
        idle = false;
        scheduleSleep();
      }, WAKE_DEBOUNCE_MS);
      return;
    }
    idle = false;
    scheduleSleep();
  }

  function handlePointerMove(event: PointerEvent) {
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    lastPointer = { x: event.clientX, y: event.clientY };
    if (Math.hypot(dx, dy) >= WAKE_TRAVEL) wakeControls();
    else if (options.fullscreenControlsAutohide === 'automatic' && !idle) scheduleSleep();
  }

  function handlePointerLeave() {
    if (options.fullscreenControlsAutohide === 'automatic') idle = true;
  }

  $effect(() => {
    const el = rootEl;
    if (!el) return;
    width = el.clientWidth || width;
    height = el.clientHeight || height;
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          width = entry.contentRect.width;
          height = entry.contentRect.height;
        }
      });
      ro.observe(el);
    }
    scheduleSleep();
    return () => {
      ro?.disconnect();
      if (restTimer) clearTimeout(restTimer);
      if (wakeTimer) clearTimeout(wakeTimer);
    };
  });

  $effect(() => {
    return () => {
      if (restTimer) clearTimeout(restTimer);
      if (wakeTimer) clearTimeout(wakeTimer);
    };
  });

  const controlsHidden = $derived(
    options.fullscreenControlsAutohide === 'always-hidden'
      ? true
      : options.fullscreenControlsAutohide === 'always-shown'
        ? false
        : idle,
  );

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

  // Cover geometry: tall uses 46% of height (0.34 wide), wide flips to 34% of width (0.86 tall),
  // clamped 96..520px; tight lyrics shrinks.

  const tall = $derived(height >= width * 1.02);
  const tight = $derived(width < 1180);
  const coverBase = $derived(
    tall
      ? height * (tight ? COVER_TALL_TIGHT : COVER_TALL)
      : Math.min(width * (tight ? COVER_WIDE_TIGHT : COVER_WIDE), height * 0.62),
  );
  const coverSize = $derived(
    Math.round(Math.min(COVER_MAX, Math.max(COVER_MIN, coverBase))),
  );
  const showVisualizer = $derived(
    options.visualizer.enabled && options.visualizer.style !== 'none' && !options.visualizer.absolute,
  );

  let draggingSeek = $state(false);
  let seekEl = $state<HTMLDivElement | null>(null);

  function handleSeek(clientX: number) {
    if (isBuffering || duration <= 0 || !seekEl) return;
    const rect = seekEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onseek?.(Math.round(ratio * duration));
  }

  function seekDown(event: PointerEvent) {
    if (isBuffering || duration <= 0) return;
    draggingSeek = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    handleSeek(event.clientX);
    wakeControls();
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
    if (isBuffering || duration <= 0) return;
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

  function onCredit(credits: SonoraLyricsCredits) {
    void credits;
  }
</script>

<div
  bind:this={rootEl}
  class="sonora-fullscreen"
  class:sonora-fullscreen--asleep={controlsHidden}
  class:sonora-fullscreen--workspace={playMode === 'workspace'}
  class:sonora-fullscreen--tight={tight}
  class:sonora-fullscreen--tall={tall}
  data-testid="sonora-fullscreen"
  data-idle={controlsHidden}
  role="region"
  aria-label="Now playing"
  onpointermove={handlePointerMove}
  onpointerleave={handlePointerLeave}
  onpointerdown={wakeControls}
  style={`--sonora-cover-size: ${coverSize}px; --sonora-veil: ${VEIL}; --sonora-text-shadow: 0 2px 8px rgba(0,0,0,${TEXT_SHADOW_STRENGTH});`}
>
  <!-- Backdrop: cover art behind veil/blur -->
  <div class="sonora-fullscreen-backdrop" aria-hidden="true">
    {#if options.backdrops && art}
      <img class="sonora-fullscreen-backdrop-art" src={art} alt="" />
    {/if}
    <div class="sonora-fullscreen-veil" style={`backdrop-filter: blur(${options.blur ? VEIL_BLUR : 0}px); background: rgba(0,0,0,${VEIL}); opacity: ${options.backdrops ? 1 : 0.55};`}></div>
  </div>

  <!-- Stage: cover + meta + lyrics aside -->
  <div class="sonora-fullscreen-main">
    <div class="sonora-fullscreen-chip-row">
      <button type="button" class="sonora-veil-btn" aria-label="Back" title="Back" onclick={() => onclose?.()}>
        <SonoraIcon name="chevron-down" size={18} />
      </button>
      <div class="sonora-fullscreen-chip-row-right">
        {#if options.lyrics.enabled}
          <button
            type="button"
            class="sonora-veil-btn"
            data-active={lyricsOpen}
            aria-label={lyricsOpen ? 'Hide lyrics' : 'Show lyrics'}
            title="Lyrics"
            onclick={() => ontogglelyrics?.()}
          >
            <SonoraIcon name="mic" size={16} />
          </button>
        {/if}
        <button
          type="button"
          class="sonora-veil-btn"
          aria-label="Appearance"
          title="Appearance"
          onclick={() => onthemeopen?.()}
        >
          <SonoraIcon name="picture" size={16} />
        </button>
      </div>
    </div>

    <div class="sonora-fullscreen-stage" class:sonora-fullscreen-stage--aside={hasAside && lyricsOpen}>
      <div class="sonora-fullscreen-deck">
        <div class="sonora-fullscreen-cover" style={`width: ${coverSize}px; height: ${coverSize}px`}>
          <div class="sonora-fullscreen-cover-pad" style={`padding: ${Math.max(6, coverSize * 0.02)}px`}>
            {#if art}
              <img src={art} alt={title} />
            {:else}
              <div class="sonora-fullscreen-cover-empty">
                <SonoraIcon name="disc" size={Math.max(42, coverSize * 0.32)} />
              </div>
            {/if}
          </div>
        </div>

        <div class="sonora-fullscreen-meta">
          <div class="sonora-fullscreen-title" style={`text-shadow: var(--sonora-text-shadow)`}>{title}</div>
          <div class="sonora-fullscreen-artist">{artist}</div>
          {#if track?.album}
            <div class="sonora-fullscreen-album">{track.album}</div>
          {/if}
          {#if showVisualizer}
            <SonoraVisualizer
              style={options.visualizer.style}
              enabled={options.visualizer.enabled}
              playing={isPlaying}
              {positionMs}
              variant="fullscreen"
            />
          {/if}
        </div>
      </div>

      {#if hasAside && lyricsOpen}
        <aside class="sonora-fullscreen-aside" data-testid="sonora-fullscreen-aside">
          <SonoraLyrics
            {track}
            {lyrics}
            {positionMs}
            {durationMs}
            lyricsOptions={options.lyrics}
            {isLoading}
            variant="fullscreen"
            playing={isPlaying}
            {onseek}
            oncredit={onCredit}
          />
        </aside>
      {/if}
    </div>
  </div>

  <!-- Dock: seek bar + transport + pill controls, lifts on wake -->
  <div class="sonora-fullscreen-dock" data-hidden={controlsHidden}>
    <div class="sonora-fullscreen-dock-inner">
      <div class="sonora-fullscreen-seek-row">
        <span class="sonora-fullscreen-clock">{elapsedLabel}</span>
        <div
          bind:this={seekEl}
          class="sonora-fullscreen-seek"
          role="slider"
          tabindex={isBuffering || duration <= 0 ? -1 : 0}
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
          <div class="sonora-fullscreen-seek-track">
            {#if isBuffering}
              <div class="sonora-seek-buffer"></div>
            {:else}
              <div class="sonora-fullscreen-seek-fill" style={`width: ${progress * 100}%`}></div>
              <div class="sonora-fullscreen-seek-thumb" style={`left: ${progress * 100}%`}></div>
            {/if}
          </div>
        </div>
        <span class="sonora-fullscreen-clock">{rightLabel}</span>
      </div>

      <div class="sonora-fullscreen-pill">
        <button
          type="button"
          class="sonora-fullscreen-pill-btn"
          data-active={options.playback.shuffle}
          aria-label="Shuffle"
          title="Shuffle"
          onclick={() => onshufflechange?.(!options.playback.shuffle)}
        >
          <SonoraIcon name="shuffle" size={17} />
        </button>
        <button type="button" class="sonora-fullscreen-pill-btn" aria-label="Previous track" title="Previous track" onclick={() => onprev?.()}>
          <SonoraIcon name="skip-back" size={20} />
        </button>
        <button
          type="button"
          class="sonora-fullscreen-pill-btn sonora-fullscreen-pill-play"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause' : 'Play'}
          onclick={handlePlayPause}
        >
          <SonoraIcon name={isPlaying ? 'pause' : 'play'} size={22} />
        </button>
        <button type="button" class="sonora-fullscreen-pill-btn" aria-label="Next track" title="Next track" onclick={() => onnext?.()}>
          <SonoraIcon name="skip-forward" size={20} />
        </button>
        <button
          type="button"
          class="sonora-fullscreen-pill-btn"
          data-active={options.playback.repeat !== 'off'}
          aria-label="Repeat"
          title={options.playback.repeat === 'all' ? 'Repeat all' : options.playback.repeat === 'one' ? 'Repeat one' : 'Repeat'}
          onclick={cycleRepeat}
        >
          <SonoraIcon name={options.playback.repeat === 'one' ? 'repeat-one' : 'repeat'} size={17} />
        </button>
        <span class="sonora-fullscreen-pill-divider"></span>
        <button
          type="button"
          class="sonora-fullscreen-pill-btn"
          data-active={isLiked}
          aria-label={isLiked ? 'Unlike' : 'Like'}
          title={isLiked ? 'Unlike' : 'Like'}
          onclick={() => onliketoggle?.()}
        >
          <SonoraIcon name={isLiked ? 'heart-filled' : 'heart'} size={17} />
        </button>
        <div class="sonora-fullscreen-volume">
          <button
            type="button"
            class="sonora-fullscreen-pill-btn"
            aria-label={volumePercent === 0 ? 'Unmute' : 'Mute'}
            title={volumePercent === 0 ? 'Unmute' : 'Mute'}
            onclick={toggleMute}
          >
            <SonoraIcon name={volumePercent === 0 ? 'volume-x' : 'volume'} size={17} />
          </button>
          <div class="sonora-fullscreen-volume-slider">
            <SonoraSlider value={volumePercent} min={0} max={100} step={1} ariaLabel="Volume" onValueChange={changeVolume} />
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
