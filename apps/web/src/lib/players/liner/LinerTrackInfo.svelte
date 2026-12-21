<script lang="ts">
  import LinerIcon from "./LinerIcon.svelte";
  import LinerScrollableText from "./LinerScrollableText.svelte";
  import type { LinerTrack } from "./types.ts";

  // Port of FullscreenTrackInfo: title (ScrollableText, 20px/600), explicit
  // badge, 18px avatar, truncated artist row, glass like button with 320ms
  // scale [0.6, 1.18, 1] pop.
  let {
    track = null,
    liked = false,
    onLike,
    onOpenArtist,
  }: {
    track?: LinerTrack | null;
    liked?: boolean;
    onLike?: () => void;
    onOpenArtist?: (artistId: string) => void;
  } = $props();

  const isLocal = $derived(Boolean(track?.isLocal));
  const title = $derived(track?.title || "");
  const artists = $derived(track?.artists || track?.artist || "");
  const initial = $derived((artists.trim()[0] || "?").toUpperCase());
</script>

<div class="liner-track-info">
  <div class="liner-track-info__text">
    <LinerScrollableText
      text={title}
      class="liner-track-info__title"
    />
    <p class="liner-track-info__meta">
      {#if track?.explicit}
        <span class="liner-explicit" aria-label="Explicit">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M2.2 1H7.8V2.4H3.8V4.3H7.2V5.7H3.8V7.6H7.8V9H2.2Z"
              fill="currentColor"
            />
          </svg>
        </span>
      {/if}
      {#if !isLocal}
        {#if track?.artistId}
          <button
            type="button"
            class="liner-track-info__avatar"
            aria-label={artists || "Artist"}
            onclick={() => track?.artistId && onOpenArtist?.(track.artistId)}
          >
            {initial}
          </button>
        {:else}
          <span class="liner-track-info__avatar" aria-hidden="true">{initial}</span>
        {/if}
      {/if}
      {#if !isLocal && track?.artistId}
        <button
          type="button"
          class="liner-track-info__artist liner-track-info__artist--link"
          onclick={() => track?.artistId && onOpenArtist?.(track.artistId)}
        >
          {artists}
        </button>
      {:else}
        <span class="liner-track-info__artist">{artists}</span>
      {/if}
    </p>
  </div>

  {#if !isLocal && track}
    <button
      type="button"
      class="liner-like-btn"
      aria-label={liked ? "Unlike" : "Like"}
      aria-pressed={liked}
      onclick={() => onLike?.()}
    >
      {#key liked}
        <span class="liner-like-btn__icon" class:liner-like-btn__icon--pop={liked}>
          <LinerIcon name={liked ? "heart" : "heartOutline"} size={20} />
        </span>
      {/key}
    </button>
  {/if}
</div>
