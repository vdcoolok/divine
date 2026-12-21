<script lang="ts">
  let { name, size = 24, stroke = 1.8 }: { name: string; size?: number; stroke?: number } = $props();
</script>

<svg
  class="at-icon"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  {#if name === "prev"}
    <path d="M6 5v14" /><path d="M19 5.5v13L9.5 12z" fill="currentColor" stroke="none" />
  {:else if name === "next"}
    <path d="M18 5v14" /><path d="M5 5.5v13L14.5 12z" fill="currentColor" stroke="none" />
  {:else if name === "play"}
    <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none" />
  {:else if name === "pause"}
    <rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
    <rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
  {:else if name === "shuffle"}
    <path d="M3 7h3.5c2 0 3 1 4.2 2.8l2.6 4.4c1.2 1.8 2.2 2.8 4.2 2.8H21" />
    <path d="M3 17h3.5c1.2 0 2-.4 2.8-1.2" /><path d="M14 8.2C14.9 7.4 15.8 7 17 7h4" />
    <path d="M18 4l3 3-3 3" /><path d="M18 14l3 3-3 3" />
  {:else if name === "repeat"}
    <path d="M4 11V9a3 3 0 0 1 3-3h12" /><path d="M16 3l3 3-3 3" />
    <path d="M20 13v2a3 3 0 0 1-3 3H5" /><path d="M8 21l-3-3 3-3" />
  {:else if name === "repeat-one"}
    <path d="M4 11V9a3 3 0 0 1 3-3h12" /><path d="M16 3l3 3-3 3" />
    <path d="M20 13v2a3 3 0 0 1-3 3H5" /><path d="M8 21l-3-3 3-3" />
    <path d="M11.2 10.4l1.3-.9v5" stroke-width="1.5" />
  {:else if name === "heart"}
    <path d="M12 20s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.1 4.4 4.4 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill="currentColor" stroke="none" />
  {:else if name === "heart-outline"}
    <path d="M12 20s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.1 4.4 4.4 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />
  {:else if name === "share"}
    <path d="M14 5v6C6.2 10.1 3.1 15.3 2 21c2.8-4 6.4-6 12-6v6l8-9z" fill="currentColor" stroke="none" />
  {:else if name === "more-vert"}
    <circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none" />
  {:else if name === "more-horiz"}
    <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
  {:else if name === "queue"}
    <path d="M4 6h11M4 11h11M4 16h7" /><path d="M18 9v9.5" /><circle cx="16" cy="18.5" r="2" />
  {:else if name === "lyrics"}
    <path d="M4 6h16v10H9l-5 4z" /><path d="M8 10h8M8 13h5" />
  {:else if name === "volume-low"}
    <path d="M4 9.5h3L11 6v12l-4-3.5H4z" fill="currentColor" stroke="none" /><path d="M14.5 9.5a3.5 3.5 0 0 1 0 5" />
  {:else if name === "volume-high"}
    <path d="M3 9.5h3L10 6v12l-4-3.5H3z" fill="currentColor" stroke="none" />
    <path d="M13.5 9a4.2 4.2 0 0 1 0 6M16.3 6.5a8 8 0 0 1 0 11" />
  {:else if name === "volume-off"}
    <path d="M4 9.5h3L11 6v12l-4-3.5H4z" fill="currentColor" stroke="none" /><path d="M15 9.5l5 5M20 9.5l-5 5" />
  {:else if name === "collapse"}
    <path d="M6 9l6 6 6-6" stroke-width="2.3" />
  {:else if name === "expand"}
    <path d="M6 15l6-6 6 6" stroke-width="2.3" />
  {:else if name === "sleep"}
    <path d="M4 13h16v5H4z" /><path d="M6 13V8.5A2.5 2.5 0 0 1 8.5 6h7A2.5 2.5 0 0 1 18 8.5V13" /><path d="M9 9h6" />
  {:else if name === "bedtime"}
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8.2 8.2 0 1 0 10.5 10.5z" />
  {:else if name === "playlist-add"}
    <path d="M4 6h11M4 11h11M4 16h7" /><path d="M18 10v7M14.5 13.5h7" />
  {:else if name === "close"}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === "settings"}
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.58 1.7 1.7 0 0 0 10.03 3V3a2 2 0 1 1 4 0v.09c0 .68.4 1.3 1.03 1.56a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87c.26.63.88 1.03 1.56 1.03H21a2 2 0 1 1 0 4h-.09c-.68 0-1.3.4-1.51 1.06z" />
  {:else if name === "aod"}
    <circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
  {:else if name === "output"}
    <rect x="4" y="6" width="16" height="10" rx="2" /><path d="M9 19h6M12 16v3" />
  {:else if name === "cast"}
    <path d="M4 18a2 2 0 0 1 2 2M4 14a6 6 0 0 1 6 6M4 10a10 10 0 0 1 10 10" /><rect x="4" y="5" width="16" height="14" rx="2" />
  {:else if name === "download"}
    <path d="M12 4v11M8 11l4 4 4-4M5 19h14" />
  {:else if name === "check"}
    <path d="M5 12.5l4.5 4.5L19 7" />
  {:else if name === "clock"}
    <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
  {:else if name === "swipe"}
    <path d="M4 12h16M7 8l-4 4 4 4M17 8l4 4-4 4" />
  {:else if name === "music"}
    <path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" />
  {:else if name === "person"}
    <circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" />
  {:else if name === "lock"}
    <rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  {:else if name === "lock-open"}
    <rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 7.5-2" />
  {:else}
    <circle cx="12" cy="12" r="8.5" />
  {/if}
</svg>
