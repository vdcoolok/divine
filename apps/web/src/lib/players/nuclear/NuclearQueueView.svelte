<script lang="ts">
  import NuclearIcon from './NuclearIcon.svelte';
  import {
    nuclearFormatTime,
    nuclearTrackArtist,
    nuclearTrackArtwork,
    nuclearTrackTitle,
    type NuclearQueueItem,
  } from './types';

  let {
    queue = [],
    queueIndex = -1,
    onselecttrack,
    onremovefromqueue,
    onclearqueue,
  }: {
    queue?: NuclearQueueItem[];
    queueIndex?: number;
    onselecttrack?: (index: number, item: NuclearQueueItem) => void;
    onremovefromqueue?: (index: number) => void;
    onclearqueue?: () => void;
  } = $props();
</script>

<div class="nuc-queue" data-testid="queue-panel">
  <div class="nuc-queue-head">
    <h2 class="nuc-queue-title">
      Queue
      <span class="nuc-queue-count">{queue.length} {queue.length === 1 ? 'track' : 'tracks'}</span>
    </h2>
    {#if queue.length > 0}
      <button
        type="button"
        class="nuc-btn nuc-btn-tertiary nuc-btn-size-xs"
        aria-label="Clear queue"
        onclick={() => onclearqueue?.()}
      >
        Clear queue
      </button>
    {/if}
  </div>

  {#if queue.length === 0}
    <div class="nuc-empty" data-testid="queue-empty">
      <span class="nuc-empty-icon"><NuclearIcon name="list-music" size={48} /></span>
      <h2 class="nuc-empty-title">The queue is empty</h2>
      <p class="nuc-empty-desc">Tracks you add will appear here.</p>
    </div>
  {:else}
    <div class="nuc-queue-list" data-testid="queue-list">
      {#each queue as item, index (item.id ?? `${nuclearTrackTitle(item.track, 'track')}-${index}`)}
        {@const artwork = nuclearTrackArtwork(item.track)}
        <div
          class="nuc-queue-item"
          role="button"
          tabindex="0"
          data-current={index === queueIndex}
          data-status={item.status ?? 'idle'}
          data-testid="queue-item"
          onclick={() => onselecttrack?.(index, item)}
          onkeydown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onselecttrack?.(index, item);
            }
          }}
        >
          <div class="nuc-queue-thumb">
            {#if artwork}
              <img src={artwork} alt="" />
            {:else}
              <NuclearIcon name="disc" size={18} />
            {/if}
          </div>
          <div class="nuc-queue-meta">
            <div class="nuc-queue-name">{nuclearTrackTitle(item.track, 'Unknown track')}</div>
            <div class="nuc-queue-artist">{nuclearTrackArtist(item.track)}</div>
          </div>
          {#if item.status === 'error'}
            <span class="nuc-queue-error" title="Could not play">
              <NuclearIcon name="alert-circle" size={16} />
            </span>
          {/if}
          <span class="nuc-queue-duration">
            {item.track.durationMs ? nuclearFormatTime(item.track.durationMs / 1000) : ''}
          </span>
          <button
            type="button"
            class="nuc-iconbtn nuc-queue-remove"
            data-variant="text"
            aria-label="Remove from queue"
            title="Remove from queue"
            onclick={(event) => {
              event.stopPropagation();
              onremovefromqueue?.(index);
            }}
          >
            <NuclearIcon name="x" size={16} />
          </button>
        </div>
      {/each}
    </div>
  {/if}
</div>
