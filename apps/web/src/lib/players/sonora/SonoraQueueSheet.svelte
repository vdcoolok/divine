<script lang="ts">
  import SonoraIcon from './SonoraIcon.svelte';
  import {
    sonoraFormatTime,
    sonoraFormatTimeLeft,
    sonoraTrackArtist,
    sonoraTrackArtwork,
    sonoraTrackTitle,
    type SonoraOptions,
    type SonoraQueueItem,
    type SonoraTrack,
  } from './types';

  const QUEUE_ROW_GAP = 0.25;
  const ADDER_FACE = 1.4;
  const BULLET = '·';

  let {
    track = null,
    lyrics = null,
    positionMs = 0,
    durationMs = 0,
    queue = [],
    queueIndex = -1,
    isLoading = false,
    isPlaying = false,
    hasLyrics = true,
    options,
    onseek,
    onselecttrack,
    onremovefromqueue,
    onclearqueue,
    onimportfiles,
  }: {
    track?: SonoraTrack | null;
    lyrics?: SonoraLyrics | null;
    positionMs?: number;
    durationMs?: number;
    queue?: SonoraQueueItem[];
    queueIndex?: number;
    isLoading?: boolean;
    isPlaying?: boolean;
    hasLyrics?: boolean;
    options: SonoraOptions;
    onseek?: (positionMs: number) => void;
    onselecttrack?: (index: number, item: SonoraQueueItem) => void;
    onremovefromqueue?: (index: number) => void;
    onclearqueue?: () => void;
    onimportfiles?: (files: FileList) => void;
  } = $props();

  let importInput = $state<HTMLInputElement | null>(null);

  function trackDurationMs(t: SonoraTrack | null | undefined, item?: SonoraQueueItem): number {
    if (item?.track?.durationMs && item.track.durationMs > 0) return item.track.durationMs;
    if (t?.durationMs && t.durationMs > 0) return t.durationMs;
    return durationMs;
  }

  function remainingLabel(item: SonoraQueueItem, index: number): string {
    if (index === queueIndex) {
      const d = trackDurationMs(item.track, item);
      if (d > 0) return sonoraFormatTimeLeft(Math.max(0, d - positionMs) / 1000);
    }
    if (item.track.durationMs && item.track.durationMs > 0) {
      return sonoraFormatTime(item.track.durationMs / 1000);
    }
    return '';
  }

  const past = $derived(queueIndex > 0 ? queue.slice(0, queueIndex) : []);
  const current = $derived(queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null);
  const upcoming = $derived(queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue);
  const upcomingStartIndex = $derived(queueIndex >= 0 ? queueIndex + 1 : 0);

  function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) onimportfiles?.(input.files);
    input.value = '';
  }

  function rowIndex(i: number, section: 'past' | 'current' | 'upcoming'): number {
    if (section === 'past') return i;
    if (section === 'current') return queueIndex;
    return upcomingStartIndex + i;
  }
</script>

{#snippet queueRow(item: SonoraQueueItem, index: number, opts: { queued?: boolean; current?: boolean })}
  {@const t = item.track}
  {@const art = sonoraTrackArtwork(t)}
  {@const total = trackDurationMs(t, item)}
  <div
    class="sonora-queue-row"
    class:sonora-queue-row--current={opts.current}
    class:sonora-queue-row--past={index < queueIndex}
    data-testid="sonora-queue-row"
    role="button"
    tabindex="0"
    onclick={() => onselecttrack?.(index, item)}
    onkeydown={(event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onselecttrack?.(index, item);
      }
    }}
  >
    <div class="sonora-queue-cover">
      {#if art}
        <img src={art} alt="" />
      {:else}
        <SonoraIcon name="disc" size={14} />
      {/if}
    </div>
    <div class="sonora-queue-text">
      <div class="sonora-queue-title">{sonoraTrackTitle(t, 'Unknown title')}</div>
      <div class="sonora-queue-artist">
        {sonoraTrackArtist(t)}
        {#if opts.queued && item.addedBy}
          <span class="sonora-queue-sep">{BULLET}</span>
          <span class="sonora-queue-adder">{item.addedBy}</span>
        {/if}
      </div>
    </div>
    <div class="sonora-queue-duration">
      {#if opts.current && durationMs > 0}
        {sonoraFormatTime(Math.max(0, durationMs - positionMs) / 1000)}
      {:else if opts.current && total > 0}
        {sonoraFormatTimeLeft(Math.max(0, total - positionMs) / 1000)}
      {:else if t.durationMs && t.durationMs > 0}
        {sonoraFormatTime(t.durationMs / 1000)}
      {/if}
    </div>
    <button
      type="button"
      class="sonora-queue-remove sonora-iconbtn"
      aria-label="Remove from queue"
      title="Remove from queue"
      onclick={(event) => {
        event.stopPropagation();
        onremovefromqueue?.(index);
      }}
    >
      <SonoraIcon name="x" size={14} />
    </button>
  </div>
{/snippet}

<div class="sonora-queue-sheet" data-testid="sonora-queue-sheet" style={`gap: ${QUEUE_ROW_GAP}rem`}>
  <div class="sonora-queue-header">
    <div class="sonora-queue-heading">Queue</div>
    <div class="sonora-queue-count">{queue.length} {queue.length === 1 ? 'track' : 'tracks'}</div>
    <div class="sonora-queue-header-actions">
      <input
        bind:this={importInput}
        type="file"
        accept="audio/*"
        multiple
        class="sonora-hidden-input"
        onchange={handleFileChange}
      />
      <button type="button" class="sonora-iconbtn" aria-label="Add files" title="Add files" onclick={() => importInput?.click()}>
        <SonoraIcon name="plus" size={16} />
      </button>
      <button
        type="button"
        class="sonora-iconbtn"
        aria-label="Clear queue"
        title="Clear queue"
        disabled={queue.length === 0}
        onclick={() => onclearqueue?.()}
      >
        <SonoraIcon name="x" size={16} />
      </button>
    </div>
  </div>

  {#if queue.length === 0}
    <div class="sonora-queue-empty">
      <SonoraIcon name="list-music" size={28} />
      <span>Nothing queued</span>
      <span class="sonora-queue-empty-sub">Tracks you add to the queue appear here.</span>
    </div>
  {:else}
    <div class="sonora-queue-scroll">
      {#if past.length > 0}
        <div class="sonora-queue-section-label">Played</div>
        {#each past as item, i (`past-${i}`)}
          {@render queueRow(item, rowIndex(i, 'past'), { current: false })}
        {/each}
      {/if}

      {#if current}
        <div class="sonora-queue-section-label">Now playing</div>
        {@render queueRow(current, queueIndex, { current: true, queued: true })}
      {/if}

      {#if upcoming.length > 0}
        <div class="sonora-queue-section-label">Next up</div>
        {#each upcoming as item, i (`next-${i}`)}
          {@render queueRow(item, rowIndex(i, 'upcoming'), { queued: true })}
        {/each}
      {/if}
    </div>
  {/if}
</div>
