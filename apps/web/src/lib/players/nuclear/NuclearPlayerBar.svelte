<script lang="ts">
  import NuclearIcon from './NuclearIcon.svelte';
  import NuclearSlider from './NuclearSlider.svelte';
  import {
    nuclearFormatTime,
    nuclearTrackArtist,
    nuclearTrackArtwork,
    nuclearTrackTitle,
    type NuclearOptions,
    type NuclearQueueItem,
    type NuclearRepeatMode,
    type NuclearTrack,
  } from './types';

  let {
    track = null,
    isPlaying = false,
    positionMs = 0,
    durationMs = 0,
    options,
    isBuffering = false,
    isFavorite = false,
    panel = 'player',
    onplay,
    onpause,
    ontoggleplay,
    onnext,
    onprev,
    onseek,
    onvolumechange,
    onshufflechange,
    onrepeatchange,
    ondiscoverychange,
    onfavorite,
    onpanelchange,
    onsettings,
  }: {
    track?: NuclearTrack | null;
    isPlaying?: boolean;
    positionMs?: number;
    durationMs?: number;
    options: NuclearOptions;
    isBuffering?: boolean;
    isFavorite?: boolean;
    panel?: 'player' | 'lyrics' | 'queue';
    onplay?: () => void;
    onpause?: () => void;
    ontoggleplay?: () => void;
    onnext?: () => void;
    onprev?: () => void;
    onseek?: (positionMs: number) => void;
    onvolumechange?: (volume: number) => void;
    onshufflechange?: (enabled: boolean) => void;
    onrepeatchange?: (mode: NuclearRepeatMode) => void;
    ondiscoverychange?: (enabled: boolean) => void;
    onfavorite?: (track: NuclearTrack | null) => void;
    onpanelchange?: (panel: 'player' | 'lyrics' | 'queue') => void;
    onsettings?: () => void;
  } = $props();

  let seekEl = $state<HTMLDivElement | null>(null);

  const title = $derived(nuclearTrackTitle(track, 'No track playing'));
  const artist = $derived(nuclearTrackArtist(track));
  const artwork = $derived(nuclearTrackArtwork(track));

  const effectiveDuration = $derived(
    durationMs > 0 ? durationMs : track?.durationMs && track.durationMs > 0 ? track.durationMs : 0,
  );
  const clampedPosition = $derived(
    effectiveDuration > 0 ? Math.min(effectiveDuration, Math.max(0, positionMs)) : Math.max(0, positionMs),
  );
  const elapsedSeconds = $derived(clampedPosition / 1000);
  const remainingMs = $derived(effectiveDuration > 0 ? clampedPosition - effectiveDuration : 0);
  const progressPercent = $derived(
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (clampedPosition / effectiveDuration) * 100)) : 0,
  );

  const volumePercent = $derived(
    options.playback.muted ? 0 : Math.round(options.playback.volume * 100),
  );

  const repeatMode = $derived(options.playback.repeat);

  function handleSeekClick(event: MouseEvent) {
    if (isBuffering || effectiveDuration <= 0) return;
    const el = seekEl;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const percent = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
    onseek?.(Math.round((percent / 100) * effectiveDuration));
  }

  function handleSeekKeydown(event: KeyboardEvent) {
    if (isBuffering || effectiveDuration <= 0) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = options.playback.skipSeconds * 1000 * (event.key === 'ArrowRight' ? 1 : -1);
    onseek?.(Math.min(effectiveDuration, Math.max(0, clampedPosition + delta)));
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
    const next: NuclearRepeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    onrepeatchange?.(next);
  }

  function handleVolumeChange(value: number) {
    onvolumechange?.(Math.min(1, Math.max(0, value / 100)));
  }

  function handleMuteToggle() {
    onvolumechange?.(options.playback.muted ? Math.max(0.01, options.playback.volume || 1) : 0);
  }

  function togglePanel(target: 'lyrics' | 'queue') {
    onpanelchange?.(panel === target ? 'player' : target);
  }

  const repeatTitle = $derived(
    repeatMode === 'all' ? 'Repeat: all' : repeatMode === 'one' ? 'Repeat: one' : 'Repeat: off',
  );
</script>

<div class="nuc-playerbar" data-testid="player-bar">
  <!-- PlayerBarSeekBar -->
  <div
    bind:this={seekEl}
    class="nuc-seekbar"
    role="slider"
    tabindex={isBuffering || effectiveDuration <= 0 ? -1 : 0}
    aria-label="Seek"
    aria-valuemin={0}
    aria-valuemax={Math.round(effectiveDuration / 1000)}
    aria-valuenow={Math.round(elapsedSeconds)}
    aria-disabled={isBuffering || effectiveDuration <= 0 ? 'true' : 'false'}
    onclick={handleSeekClick}
    onkeydown={handleSeekKeydown}
  >
    <div class="nuc-surface-seekbar-track nuc-seekbar-track">
      {#if isBuffering}
        <div class="nuc-bg-stripes-diagonal nuc-seekbar-loading"></div>
      {:else}
        <div
          class="nuc-surface-seekbar nuc-seekbar-fill"
          style="width: {progressPercent}%"
        ></div>
      {/if}
    </div>
    <div class="nuc-seekbar-row">
      <span class="nuc-tabular">{nuclearFormatTime(elapsedSeconds)}</span>
      <span class="nuc-tabular">{nuclearFormatTime(remainingMs / 1000)}</span>
    </div>
  </div>

  <!-- BottomBar + PlayerBarRoot -->
  <div class="nuc-surface-bottombar nuc-bottombar" data-testid="player-bar-root">
    <!-- PlayerBarNowPlaying -->
    <div class="nuc-nowplaying">
      <div class="nuc-nowplaying-cover">
        {#if artwork}
          <img src={artwork} alt="" />
        {:else}
          <NuclearIcon name="music2" size={20} />
        {/if}
      </div>
      <div class="nuc-nowplaying-meta">
        <p class="nuc-nowplaying-title">{title}</p>
        <p class="nuc-nowplaying-artist">{artist}</p>
      </div>
      {#if options.showFavorite}
        <div class="nuc-nowplaying-actions">
          <button
            type="button"
            class="nuc-iconbtn"
            data-variant="text"
            data-active={isFavorite}
            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={isFavorite}
            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onclick={() => onfavorite?.(track)}
          >
            <NuclearIcon name="heart" size={16} />
          </button>
        </div>
      {/if}
    </div>

    <!-- PlayerBarControls -->
    <div class="nuc-controls">
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant={options.playback.shuffle ? 'default' : 'text'}
        aria-label={options.playback.shuffle ? 'Shuffle: on' : 'Shuffle: off'}
        aria-pressed={options.playback.shuffle}
        title={options.playback.shuffle ? 'Shuffle: on' : 'Shuffle: off'}
        onclick={() => onshufflechange?.(!options.playback.shuffle)}
      >
        <NuclearIcon name="shuffle" size={16} />
      </button>
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant="text"
        aria-label="Previous track"
        title="Previous track"
        onclick={() => onprev?.()}
      >
        <NuclearIcon name="skip-back" size={16} />
      </button>
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant="default"
        aria-label={isPlaying ? 'Pause' : 'Play'}
        title={isPlaying ? 'Pause' : 'Play'}
        onclick={handlePlayPause}
      >
        <NuclearIcon name={isPlaying ? 'pause' : 'play'} size={16} />
      </button>
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant="text"
        aria-label="Next track"
        title="Next track"
        onclick={() => onnext?.()}
      >
        <NuclearIcon name="skip-forward" size={16} />
      </button>
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant={repeatMode !== 'off' ? 'default' : 'text'}
        aria-label={repeatTitle}
        aria-pressed={repeatMode !== 'off'}
        title={repeatTitle}
        onclick={cycleRepeat}
      >
        <NuclearIcon name={repeatMode === 'one' ? 'repeat-1' : 'repeat'} size={16} />
      </button>
      {#if options.showDiscovery}
        <button
          type="button"
          class="nuc-iconbtn"
          data-variant={options.playback.discovery ? 'default' : 'text'}
          aria-label={options.playback.discovery ? 'Discovery: on' : 'Discovery: off'}
          aria-pressed={options.playback.discovery}
          title={options.playback.discovery ? 'Discovery: on' : 'Discovery: off'}
          onclick={() => ondiscoverychange?.(!options.playback.discovery)}
        >
          <NuclearIcon name="boombox" size={16} />
        </button>
      {/if}
      {#if options.showLyricsButton}
        <button
          type="button"
          class="nuc-iconbtn"
          data-variant={panel === 'lyrics' ? 'default' : 'text'}
          aria-label="Lyrics"
          aria-pressed={panel === 'lyrics'}
          title="Lyrics"
          onclick={() => togglePanel('lyrics')}
        >
          <NuclearIcon name="mic-vocal" size={16} />
        </button>
      {/if}
      {#if options.showQueueButton}
        <button
          type="button"
          class="nuc-iconbtn"
          data-variant={panel === 'queue' ? 'default' : 'text'}
          aria-label="Queue"
          aria-pressed={panel === 'queue'}
          title="Queue"
          onclick={() => togglePanel('queue')}
        >
          <NuclearIcon name="list-music" size={16} />
        </button>
      {/if}
    </div>

    <!-- PlayerBarVolume -->
    <div class="nuc-volume">
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant="text"
        aria-label={volumePercent === 0 ? 'Unmute' : 'Mute'}
        title={volumePercent === 0 ? 'Unmute' : 'Mute'}
        onclick={handleMuteToggle}
      >
        <NuclearIcon name={volumePercent === 0 ? 'volume-x' : 'volume2'} size={16} />
      </button>
      {#if options.showVolume}
        <NuclearSlider
          class="nuc-volume-slider"
          value={volumePercent}
          min={0}
          max={100}
          step={1}
          ariaLabel="Volume"
          onValueChange={handleVolumeChange}
        />
      {/if}
      <button
        type="button"
        class="nuc-iconbtn"
        data-variant="text"
        aria-label="Player settings"
        title="Player settings"
        onclick={() => onsettings?.()}
      >
        <NuclearIcon name="settings" size={16} />
      </button>
    </div>
  </div>
</div>
