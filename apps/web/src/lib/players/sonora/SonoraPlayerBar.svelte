<script lang="ts">
  import SonoraIcon from './SonoraIcon.svelte';
  import SonoraSlider from './SonoraSlider.svelte';
  import {
    sonoraFormatTime,
    sonoraFormatTimeLeft,
    sonoraTrackArtist,
    sonoraTrackArtwork,
    sonoraTrackTitle,
    type SonoraOptions,
    type SonoraRepeatMode,
    type SonoraTrack,
  } from './types';
  import { SONORA_BREAKPOINTS, SONORA_SEE_THROUGH } from './themes';

  let {
    track = null,
    isPlaying = false,
    positionMs = 0,
    durationMs = 0,
    options,
    isBuffering = false,
    isLiked = false,
    hasSessions = false,
    showVisualizer = false,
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
    onfullscreen,
    onsettings,
    onsessions,
  }: {
    track?: SonoraTrack | null;
    isPlaying?: boolean;
    positionMs?: number;
    durationMs?: number;
    options: SonoraOptions;
    isBuffering?: boolean;
    isLiked?: boolean;
    hasSessions?: boolean;
    showVisualizer?: boolean;
    onplay?: () => void;
    onpause?: () => void;
    ontoggleplay?: () => void;
    onnext?: () => void;
    onprev?: () => void;
    onseek?: (positionMs: number) => void;
    onvolumechange?: (volume: number) => void;
    onshufflechange?: (enabled: boolean) => void;
    onrepeatchange?: (mode: SonoraRepeatMode) => void;
    onliketoggle?: () => void;
    onfullscreen?: () => void;
    onsettings?: () => void;
    onsessions?: () => void;
  } = $props();

  let rootEl = $state<HTMLDivElement | null>(null);
  let containerWidth = $state(1200);
  let seekEl = $state<HTMLDivElement | null>(null);
  let slimHover = $state(false);

  $effect(() => {
    const el = rootEl;
    if (!el || typeof ResizeObserver === 'undefined') return;
    containerWidth = el.clientWidth || 1200;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) containerWidth = entry.contentRect.width;
    });
    observer.observe(el);
    return () => observer.disconnect();
  });

  const layout = $derived(options.playerBar.layout);
  const floating = $derived(
    options.playerBar.island === 'fits'
      ? containerWidth >= SONORA_BREAKPOINTS.wide
      : options.playerBar.island === 'wide'
        ? containerWidth >= SONORA_BREAKPOINTS.vast
        : false,
  );
  const stacked = $derived(
    (layout === 'centered' || layout === 'minimal')
      ? containerWidth < SONORA_BREAKPOINTS.wide
      : containerWidth < SONORA_BREAKPOINTS.roomy,
  );
  const slim = $derived(floating || (layout === 'minimal' && !stacked));

  const title = $derived(sonoraTrackTitle(track, 'Nothing playing'));
  const artist = $derived(sonoraTrackArtist(track));
  const artwork = $derived(sonoraTrackArtwork(track));
  const duration = $derived(
    durationMs > 0 ? durationMs : track?.durationMs && track.durationMs > 0 ? track.durationMs : 0,
  );
  const clampedPos = $derived(
    duration > 0 ? Math.min(duration, Math.max(0, positionMs)) : Math.max(0, positionMs),
  );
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
  const repeat = $derived(options.playback.repeat);

  function handleSeek(clientX: number) {
    if (isBuffering || duration <= 0) return;
    const el = seekEl;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onseek?.(Math.round(ratio * duration));
  }

  let draggingSeek = $state(false);

  function seekPointerDown(event: PointerEvent) {
    if (isBuffering || duration <= 0) return;
    draggingSeek = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    handleSeek(event.clientX);
  }
  function seekPointerMove(event: PointerEvent) {
    if (!draggingSeek) return;
    handleSeek(event.clientX);
  }
  function seekPointerUp(event: PointerEvent) {
    if (!draggingSeek) return;
    draggingSeek = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  }

  function handleSeekKeydown(event: KeyboardEvent) {
    if (isBuffering || duration <= 0) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = options.playback.skipSeconds * 1000 * (event.key === 'ArrowRight' ? 1 : -1);
    onseek?.(Math.min(duration, Math.max(0, clampedPos + delta)));
  }

  function handlePlayPause() {
    if (ontoggleplay) {
      ontoggleplay();
      return;
    }
    if (isPlaying) onpause?.();
    else onplay?.();
  }

  function cycleRepeat() {
    const next: SonoraRepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    onrepeatchange?.(next);
  }

  function changeVolume(value: number) {
    onvolumechange?.(Math.min(1, Math.max(0, value / 100)));
  }

  function toggleMute() {
    onvolumechange?.(options.playback.muted ? Math.max(0.01, options.playback.volume || 1) : 0);
  }

  const repeatLabel = $derived(
    repeat === 'all' ? 'Repeat all' : repeat === 'one' ? 'Repeat one' : 'Repeat',
  );
  const thinSurfaceOpacity = $derived(
    options.playerBar.transparent && options.blur
      ? SONORA_SEE_THROUGH.HEADER_WEIGHT
      : options.playerBar.transparent
        ? Math.max(SONORA_SEE_THROUGH.HEADER_FLOOR, 0.82)
        : 1,
  );
</script>

<div
  bind:this={rootEl}
  class="sonora-bar sonora-bar--{layout}"
  class:sonora-bar--stacked={stacked}
  class:sonora-bar--floating={floating}
  class:sonora-bar--transparent={options.playerBar.transparent}
  class:sonora-bar--minimal={layout === 'minimal'}
  data-layout={layout}
  data-floating={floating}
  data-testid="sonora-player-bar"
  style="--sonora-bar-opacity: {thinSurfaceOpacity}"
>
  {#if !stacked && layout === 'centered'}
    <!-- Centered layout: left wing [cover + transport] | center [title/artist over seek] | right wing [tools + volume] -->
    <div class="sonora-bar-wing sonora-bar-wing--left">
      <div class="sonora-cover">
        {#if artwork}
          <img src={artwork} alt="" />
        {:else}
          <SonoraIcon name="disc" size={20} />
        {/if}
      </div>
      {@render transport()}
    </div>

    <div class="sonora-bar-center sonora-bar-center--centered">
      <div class="sonora-bar-details sonora-bar-details--center">
        <div class="sonora-track-title">{title}</div>
        <div class="sonora-track-artist">{artist}</div>
      </div>
      {@render fullSeek()}
    </div>

    <div class="sonora-bar-wing sonora-bar-wing--right">
      {@render tools()}
      {@render volume()}
      <button
        type="button"
        class="sonora-iconbtn"
        aria-label={isLiked ? 'Unlike' : 'Like'}
        title={isLiked ? 'Unlike' : 'Like'}
        data-active={isLiked}
        onclick={() => onliketoggle?.()}
      >
        <SonoraIcon name={isLiked ? 'heart-filled' : 'heart'} size={16} />
      </button>
      {@render endTools()}
    </div>
  {:else if !stacked && layout === 'minimal'}
    <!-- Minimal layout: transport | cover + title over slim seek | tools + volume -->
    <div class="sonora-bar-minimal-transport">
      {@render transport()}
    </div>
    <div class="sonora-bar-minimal-middle">
      <div class="sonora-bar-minimal-info" class:sonora-hidden-while-open={slimHover && slim}>
        <div class="sonora-cover sonora-cover--sm">
          {#if artwork}
            <img src={artwork} alt="" />
          {:else}
            <SonoraIcon name="disc" size={16} />
          {/if}
        </div>
        <div class="sonora-bar-details">
          <div class="sonora-track-title">{title}</div>
          <div class="sonora-track-artist">{artist}</div>
        </div>
      </div>
      <div
        class="sonora-slim-seek"
        class:sonora-slim-seek--open={slimHover}
        role="slider"
        tabindex="0"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        aria-valuenow={Math.round(clampedPos / 1000)}
        bind:this={seekEl}
        onpointerenter={() => (slimHover = true)}
        onpointerleave={() => (slimHover = false)}
        onpointerdown={seekPointerDown}
        onpointermove={seekPointerMove}
        onpointerup={seekPointerUp}
        onpointercancel={seekPointerUp}
        onkeydown={handleSeekKeydown}
      >
        <div class="sonora-slim-seek-track">
          <div class="sonora-slim-seek-fill" style="width: {progress * 100}%"></div>
        </div>
        {#if slimHover}
          <div class="sonora-slim-seek-clocks">
            <span>{elapsedLabel}</span>
            <span>{rightLabel}</span>
          </div>
        {/if}
      </div>
    </div>
    <div class="sonora-bar-wing sonora-bar-wing--right sonora-bar-wing--minimal">
      {@render tools()}
      {@render volume(true)}
    </div>
  {:else if !stacked && layout === 'compact'}
    <!-- Compact layout: low row with small cover + details | transport + short seek | tools + volume -->
    <div class="sonora-bar-now sonora-bar-now--compact">
      <div class="sonora-cover sonora-cover--sm">
        {#if artwork}
          <img src={artwork} alt="" />
        {:else}
          <SonoraIcon name="disc" size={16} />
        {/if}
      </div>
      <div class="sonora-bar-details">
        <div class="sonora-track-title">{title}</div>
        <div class="sonora-track-artist">{artist}</div>
      </div>
    </div>
    <div class="sonora-bar-center sonora-bar-center--compact">
      {@render transport()}
      <div class="sonora-bar-compact-seek">
        {@render fullSeek(true)}
      </div>
    </div>
    <div class="sonora-bar-wing sonora-bar-wing--right">
      {@render tools()}
      {@render volume()}
      {@render endTools()}
    </div>
  {:else if !stacked && layout === 'classic'}
    <!-- Classic layout: now playing | transport + seek | tools + volume + clock -->
    <div class="sonora-bar-now">
      <div class="sonora-cover">
        {#if artwork}
          <img src={artwork} alt="" />
        {:else}
          <SonoraIcon name="disc" size={20} />
        {/if}
      </div>
      <div class="sonora-bar-details">
        <div class="sonora-track-title">{title}</div>
        <div class="sonora-track-artist">{artist}</div>
      </div>
    </div>
    <div class="sonora-bar-center">
      {@render transport()}
      {@render fullSeek()}
    </div>
    <div class="sonora-bar-wing sonora-bar-wing--right">
      {@render tools()}
      {@render volume()}
      {@render endTools()}
    </div>
  {:else}
    <!-- Stacked layout shared by narrow windows: top row now playing + tools; bottom row transport + seek -->
    <div class="sonora-bar-stacked-top">
      <div class="sonora-bar-now">
        <div class="sonora-cover sonora-cover--sm">
          {#if artwork}
            <img src={artwork} alt="" />
          {:else}
            <SonoraIcon name="disc" size={16} />
          {/if}
        </div>
        <div class="sonora-bar-details">
          <div class="sonora-track-title">{title}</div>
          <div class="sonora-track-artist">{artist}</div>
        </div>
      </div>
      <div class="sonora-bar-wing sonora-bar-wing--right">
        {@render tools()}
        {@render endTools()}
      </div>
    </div>
    <div class="sonora-bar-stacked-bottom">
      {@render transport()}
      <div class="sonora-bar-stacked-seek">{@render fullSeek()}</div>
      {@render volume(true)}
    </div>
  {/if}
</div>

{#snippet transport()}
  <div class="sonora-transport">
    <button
      type="button"
      class="sonora-iconbtn"
      data-active={options.playback.shuffle}
      aria-label={options.playback.shuffle ? 'Shuffle on' : 'Shuffle off'}
      aria-pressed={options.playback.shuffle}
      title="Shuffle"
      onclick={() => onshufflechange?.(!options.playback.shuffle)}
    >
      <SonoraIcon name="shuffle" size={16} />
    </button>
    <button type="button" class="sonora-iconbtn" aria-label="Previous track" title="Previous track" onclick={() => onprev?.()}>
      <SonoraIcon name="skip-back" size={18} />
    </button>
    <button
      type="button"
      class="sonora-playbtn"
      aria-label={isPlaying ? 'Pause' : 'Play'}
      title={isPlaying ? 'Pause' : 'Play'}
      onclick={handlePlayPause}
    >
      <SonoraIcon name={isPlaying ? 'pause' : 'play'} size={18} />
    </button>
    <button type="button" class="sonora-iconbtn" aria-label="Next track" title="Next track" onclick={() => onnext?.()}>
      <SonoraIcon name="skip-forward" size={18} />
    </button>
    <button
      type="button"
      class="sonora-iconbtn"
      data-active={repeat !== 'off'}
      aria-label={repeatLabel}
      aria-pressed={repeat !== 'off'}
      title={repeatLabel}
      onclick={cycleRepeat}
    >
      <SonoraIcon name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={16} />
    </button>
  </div>
{/snippet}

{#snippet fullSeek(small = false)}
  <div class="sonora-seek" class:sonora-seek--small={small}>
    <div
      bind:this={seekEl}
      class="sonora-seek-area"
      role="slider"
      tabindex={isBuffering || duration <= 0 ? -1 : 0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration / 1000)}
      aria-valuenow={Math.round(clampedPos / 1000)}
      onclick={(event) => handleSeek(event.clientX)}
      onkeydown={handleSeekKeydown}
    >
      <div class="sonora-seek-track">
        {#if isBuffering}
          <div class="sonora-seek-buffer"></div>
        {:else}
          <div class="sonora-seek-fill" style="width: {progress * 100}%"></div>
          <div class="sonora-seek-thumb" style="left: {progress * 100}%"></div>
        {/if}
      </div>
    </div>
    <div class="sonora-seek-times">
      <span>{elapsedLabel}</span>
      <span>{rightLabel}</span>
    </div>
  </div>
{/snippet}

{#snippet tools()}
  {#if hasSessions}
    <button type="button" class="sonora-iconbtn" aria-label="Sessions" title="Sessions" onclick={() => onsessions?.()}>
      <SonoraIcon name="radio" size={16} />
    </button>
  {/if}
  <button
    type="button"
    class="sonora-iconbtn"
    data-active={isLiked}
    aria-label={isLiked ? 'Unlike' : 'Like'}
    title={isLiked ? 'Unlike' : 'Like'}
    onclick={() => onliketoggle?.()}
  >
    <SonoraIcon name={isLiked ? 'heart-filled' : 'heart'} size={16} />
  </button>
{/snippet}

{#snippet volume(rising = false)}
  <div class="sonora-volume" class:sonora-volume--rising={rising || floating}>
    <button
      type="button"
      class="sonora-iconbtn"
      aria-label={volumePercent === 0 ? 'Unmute' : 'Mute'}
      title={volumePercent === 0 ? 'Unmute' : 'Mute'}
      onclick={toggleMute}
    >
      <SonoraIcon name={volumePercent === 0 ? 'volume-x' : 'volume'} size={16} />
    </button>
    <div class="sonora-volume-slider">
      <SonoraSlider
        value={volumePercent}
        min={0}
        max={100}
        step={1}
        ariaLabel="Volume"
        onValueChange={changeVolume}
      />
    </div>
  </div>
{/snippet}

{#snippet endTools()}
  <button
    type="button"
    class="sonora-iconbtn"
    aria-label="Now playing"
    title="Now playing"
    onclick={() => onfullscreen?.()}
  >
    <SonoraIcon name="maximize" size={16} />
  </button>
  <button
    type="button"
    class="sonora-iconbtn"
    aria-label="Settings"
    title="Settings"
    onclick={() => onsettings?.()}
  >
    <SonoraIcon name="settings" size={16} />
  </button>
{/snippet}
