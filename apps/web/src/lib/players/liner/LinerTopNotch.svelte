<script lang="ts">
  import LinerIcon from "./LinerIcon.svelte";
  import LinerLyricsNotchStatus from "./LinerLyricsNotchStatus.svelte";
  import LinerLyricsOffsetControl from "./LinerLyricsOffsetControl.svelte";
  import LinerNotch from "./LinerNotch.svelte";
  import type { LinerTrack } from "./types.ts";

  // Port of FullscreenTopNotch + LyricsNotchControls/Status. The notch is an
  // SVG-masked glass tab centered at top; groups are divided by a 1x14px
  // white/15 rule and outer button corners are rounded to 11px.
  let {
    showControls = false,
    hasLyrics = false,
    loading = false,
    missing = false,
    instrumental = false,
    timed = false,
    wordLevel = false,
    track = null,
    offsetMs = 0,
    onOffsetChange,
  }: {
    showControls?: boolean;
    hasLyrics?: boolean;
    loading?: boolean;
    missing?: boolean;
    instrumental?: boolean;
    timed?: boolean;
    wordLevel?: boolean;
    track?: LinerTrack | null;
    offsetMs?: number;
    onOffsetChange?: (offsetMs: number) => void;
  } = $props();

  const hasTrackQuery = $derived(Boolean(track?.title || track?.artists || track?.artist));
  const syncKind = $derived(
    wordLevel ? "word" : timed ? "line" : "plain",
  );
  const syncLabel = $derived(
    syncKind === "word" ? "Word" : syncKind === "line" ? "Line" : "Plain",
  );

  function openGenius() {
    const query = `!ducky site:genius.com ${[track?.artists || track?.artist, track?.title]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ")}`;
    window.open(`https://duckduckgo.com/?q=${encodeURIComponent(query)}`, "_blank", "noopener,noreferrer");
  }
</script>

{#if showControls || loading || missing}
  <LinerNotch
    align="center"
    tone="glass"
    blur={true}
    className="liner-top-notch"
    contentClassName="liner-top-notch__content"
  >
    {#if showControls && hasLyrics}
      <div class="liner-notch-group liner-notch-group--sync" title={syncLabel} aria-label={`${syncLabel} synced lyrics`}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="liner-sync-icon">
          <rect x="1" y="2" width="14" height="2" rx="1" fill="currentColor" opacity="0.4" />
          {#if syncKind === "plain"}
            <rect x="1" y="7" width="14" height="2" rx="1" fill="currentColor" opacity="0.4" />
          {:else if syncKind === "line"}
            <rect x="1" y="7" width="14" height="2" rx="1" fill="currentColor" />
          {:else}
            <rect x="1" y="7" width="4" height="2" rx="1" fill="currentColor" />
            <rect x="6.5" y="7" width="3.5" height="2" rx="1" fill="currentColor" />
            <rect x="11.5" y="7" width="3.5" height="2" rx="1" fill="currentColor" opacity="0.4" />
          {/if}
          <rect x="1" y="12" width="9" height="2" rx="1" fill="currentColor" opacity="0.4" />
        </svg>
        <span>{syncLabel}</span>
      </div>

      {#if hasTrackQuery}
        <span class="liner-notch-divider" aria-hidden="true"></span>
        <div class="liner-notch-group">
          <button
            type="button"
            class="liner-notch-btn"
            aria-label="Search on Genius"
            title="Search on Genius"
            onclick={(event) => {
              event.stopPropagation();
              openGenius();
            }}
          >
            <LinerIcon name="genius" size={13} />
          </button>
        </div>
      {/if}

      {#if timed}
        <span class="liner-notch-divider" aria-hidden="true"></span>
        <div class="liner-notch-group liner-notch-group--offset">
          <LinerLyricsOffsetControl {offsetMs} {onOffsetChange} />
        </div>
      {/if}
    {:else if loading}
      <LinerLyricsNotchStatus kind="loading" />
    {:else if missing}
      <LinerLyricsNotchStatus kind={instrumental ? "instrumental" : "missing"} />
    {/if}
  </LinerNotch>
{/if}
