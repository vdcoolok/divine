<script lang="ts">
  // Port of LyricsNotchStatus: loading spinner (14px ring), or a 16px music
  // icon + 12px/500 label in the 26px notch row.
  let {
    kind = "missing",
    label,
  }: {
    kind?: "loading" | "missing" | "instrumental";
    label?: string;
  } = $props();

  const text = $derived(
    label ?? (kind === "missing" ? "No lyrics" : "Instrumental"),
  );
</script>

{#if kind === "loading"}
  <span class="liner-notch-status liner-notch-status--loading" role="status" aria-label="Loading lyrics">
    <span class="liner-notch-status__spinner"></span>
  </span>
{:else}
  <span class="liner-notch-status">
    <span class="liner-notch-status__icon">
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M9 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 0V6l11-2.5v11m0 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"
          fill="currentColor"
        />
      </svg>
    </span>
    <span class="liner-notch-status__label">{text}</span>
  </span>
{/if}
