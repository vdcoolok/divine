<script lang="ts">
  // Icon set drawn to match Nuvo's src/ui/icons/svg (24px grid, currentColor).
  // Kept as one component so the player and extras stay dependency-free.
  let {
    name,
    size = 20,
    stroke = 2,
  }: {
    name: string;
    size?: number;
    stroke?: number;
  } = $props();
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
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
  {#if name === "play"}
    <path d="M8 5.6v12.8c0 .8.9 1.3 1.6.9l10.2-6.4c.6-.4.6-1.4 0-1.8L9.6 4.7C8.9 4.3 8 4.8 8 5.6z" fill="currentColor" stroke="none" />
  {:else if name === "pause"}
    <rect x="6" y="4.6" width="4.4" height="14.8" rx="1.8" fill="currentColor" stroke="none" />
    <rect x="13.6" y="4.6" width="4.4" height="14.8" rx="1.8" fill="currentColor" stroke="none" />
  {:else if name === "next"}
    <path d="M5.4 5.6v12.8c0 .8.9 1.3 1.6.9l9.2-5.7c.6-.4.6-1.3 0-1.7L7 4.7c-.7-.4-1.6.1-1.6.9z" fill="currentColor" stroke="none" />
    <rect x="16.6" y="4.8" width="2.8" height="14.4" rx="1.4" fill="currentColor" stroke="none" />
  {:else if name === "previous"}
    <path d="M18.6 5.6v12.8c0 .8-.9 1.3-1.6.9l-9.2-5.7c-.6-.4-.6-1.3 0-1.7L17 4.7c.7-.4 1.6.1 1.6.9z" fill="currentColor" stroke="none" />
    <rect x="4.6" y="4.8" width="2.8" height="14.4" rx="1.4" fill="currentColor" stroke="none" />
  {:else if name === "shuffle"}
    <path d="M3 7h3.2c1.2 0 2.3.6 3 1.6l5.6 7.8c.7 1 1.8 1.6 3 1.6H21" />
    <path d="M3 17h3.2c1.2 0 2.3-.6 3-1.6l1.5-2.1" />
    <path d="M14.2 8.7l1.6-2.1c.7-1 1.8-1.6 3-1.6H21" />
    <path d="M18 2.8L21 5l-3 2.2" />
    <path d="M18 16.8L21 19l-3 2.2" />
  {:else if name === "repeat"}
    <path d="M17 2.8L20 5.5l-3 2.7" />
    <path d="M4 11V9.5A4 4 0 018 5.5h12" />
    <path d="M7 21.2L4 18.5l3-2.7" />
    <path d="M20 13v1.5a4 4 0 01-4 4H4" />
  {:else if name === "repeat-one"}
    <path d="M17 2.8L20 5.5l-3 2.7" />
    <path d="M4 11V9.5A4 4 0 018 5.5h12" />
    <path d="M7 21.2L4 18.5l3-2.7" />
    <path d="M20 13v1.5a4 4 0 01-4 4H4" />
    <path d="M11.4 10.2l1.4-.9v5.4" stroke-width="1.7" />
  {:else if name === "like"}
    <path d="M12 20.4l-1.5-1.35C5.4 14.36 2.4 11.63 2.4 8.28 2.4 5.55 4.55 3.4 7.28 3.4c1.54 0 3.02.72 3.98 1.86L12 6.12l.74-.86a5.02 5.02 0 013.98-1.86c2.73 0 4.88 2.15 4.88 4.88 0 3.35-3 6.08-8.1 10.77z" />
  {:else if name === "liked"}
    <path d="M12 20.4l-1.5-1.35C5.4 14.36 2.4 11.63 2.4 8.28 2.4 5.55 4.55 3.4 7.28 3.4c1.54 0 3.02.72 3.98 1.86L12 6.12l.74-.86a5.02 5.02 0 013.98-1.86c2.73 0 4.88 2.15 4.88 4.88 0 3.35-3 6.08-8.1 10.77z" fill="currentColor" />
  {:else if name === "dislike"}
    <path d="M12 3.6l1.5 1.35c5.1 4.69 8.1 7.42 8.1 10.77 0 2.73-2.15 4.88-4.88 4.88-1.54 0-3.02-.72-3.98-1.86L12 17.88l-.74.86a5.02 5.02 0 01-3.98 1.86c-2.73 0-4.88-2.15-4.88-4.88 0-3.35 3-6.08 8.1-10.77z" />
  {:else if name === "lyrics"}
    <path d="M5 5.5h14M5 10h9.5M5 14.5h11M5 19h6" />
  {:else if name === "edit"}
    <path d="M4 20h4.2L19.4 8.8a2.1 2.1 0 000-3l-1.2-1.2a2.1 2.1 0 00-3 0L4 15.8V20z" />
    <path d="M13.8 6.2l4 4" />
  {:else if name === "gallery"}
    <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.4" />
    <circle cx="8.6" cy="9.4" r="1.4" />
    <path d="M4.2 17l4.6-4.6 3.4 3.4 2.6-2.6 5 5" />
  {:else if name === "chevron-down"}
    <path d="M5.5 9l6.5 6.5L18.5 9" />
  {:else if name === "close"}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === "window-minimize"}
    <path d="M6 12h12" />
  {:else if name === "window-maximize"}
    <rect x="5" y="5" width="14" height="14" rx="1.8" />
  {:else if name === "window-restore"}
    <rect x="5" y="8" width="11" height="11" rx="1.6" />
    <path d="M8 8V5.8A1.8 1.8 0 019.8 4H18a2 2 0 012 2v8.2a1.8 1.8 0 01-1.8 1.8H16" />
  {:else if name === "window-close"}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === "volume-high"}
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
    <path d="M15.2 8.6a4.8 4.8 0 010 6.8M17.8 6a8.4 8.4 0 010 12" />
  {:else if name === "volume-low"}
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
    <path d="M15.2 8.6a4.8 4.8 0 010 6.8" />
  {:else if name === "volume-mute"}
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
    <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />
  {:else if name === "add"}
    <path d="M12 5v14M5 12h14" />
  {:else if name === "remove"}
    <path d="M5 12h14" />
  {:else if name === "check"}
    <path d="M5 12.5l4.5 4.5L19 7" />
  {:else if name === "trash"}
    <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2a1.6 1.6 0 001.6 1.5h6.2a1.6 1.6 0 001.6-1.5L17.5 7" />
    <path d="M10 10.5v7M14 10.5v7" />
  {:else if name === "queue"}
    <path d="M4 6.5h16M4 11.5h10M4 16.5h7" />
    <path d="M18.5 12.5v6.2M18.5 18.7l2.4-1.4" />
  {:else if name === "more"}
    <circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none" />
  {:else if name === "search"}
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  {:else if name === "playlist"}
    <path d="M4 6.5h16M4 11.5h9M4 16.5h6" />
    <path d="M16 10.5l4 2.5-4 2.5z" fill="currentColor" stroke="none" />
  {:else if name === "undo"}
    <path d="M4 9.5h9a5 5 0 010 10H8" />
    <path d="M7.5 5.5L4 9.5l3.5 4" />
  {:else if name === "sparkle"}
    <path d="M12 3.5l1.6 4.9 4.9 1.6-4.9 1.6L12 16.5l-1.6-4.9L5.5 10l4.9-1.6z" />
    <path d="M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z" />
  {:else if name === "video"}
    <rect x="3.2" y="5.5" width="12.4" height="13" rx="2.2" />
    <path d="M15.6 10l5.2-3v10l-5.2-3z" />
  {:else if name === "profile"}
    <circle cx="12" cy="8.5" r="3.6" />
    <path d="M4.8 20.2a7.2 7.2 0 0114.4 0" />
  {:else if name === "watch"}
    <circle cx="12" cy="12" r="8.4" />
    <path d="M10.2 8.8l5.2 3.2-5.2 3.2z" fill="currentColor" stroke="none" />
  {:else if name === "mic"}
    <rect x="9.2" y="3.2" width="5.6" height="10.2" rx="2.8" />
    <path d="M5.8 11.4a6.2 6.2 0 0012.4 0M12 17.6v3.2" />
  {:else if name === "settings"}
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 13.5l1.4 1-1.8 3.1-1.6-.6a7.5 7.5 0 01-1.7 1l-.3 1.7h-3.6l-.3-1.7a7.5 7.5 0 01-1.7-1l-1.6.6-1.8-3.1 1.4-1a7.6 7.6 0 010-2l-1.4-1 1.8-3.1 1.6.6a7.5 7.5 0 011.7-1l.3-1.7h3.6l.3 1.7a7.5 7.5 0 011.7 1l1.6-.6 1.8 3.1-1.4 1a7.6 7.6 0 010 2z" />
  {:else}
    <circle cx="12" cy="12" r="8" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
    overflow: visible;
  }
</style>
