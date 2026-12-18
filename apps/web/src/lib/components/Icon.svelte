<script lang="ts">
  let {
    name = "music",
    size = 24,
    strokeWidth = 2,
    filled = false,
  }: { name: string; size?: number; strokeWidth?: number; filled?: boolean } = $props();

  const solid = $derived(
    filled || name === "play" || name === "pause" || name === "skip-back" || name === "skip-forward" || name === "stop",
  );
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={solid ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  class="icon"
>
  {#if name === "play"}
    <path d="M7 4.2 19.4 12 7 19.8Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" />
  {:else if name === "pause"}
    <rect x="5" y="4" width="4.6" height="16" rx="1.6" stroke="none" />
    <rect x="14.4" y="4" width="4.6" height="16" rx="1.6" stroke="none" />
  {:else if name === "skip-back"}
    <path d="M11.4 5v14L3 12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M20.4 5v14L12 12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
  {:else if name === "skip-forward"}
    <path d="M3.6 5v14L12 12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M12.6 5v14L21 12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
  {:else if name === "heart"}
    <path
      d="M12 20.2S4 15.2 4 9.4A4.4 4.4 0 0 1 12 6.6a4.4 4.4 0 0 1 8 2.8c0 5.8-8 10.8-8 10.8Z"
      fill={filled ? "currentColor" : "none"}
    />
  {:else if name === "headset"}
    <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2" fill="none" />
    <rect x="3" y="13" width="4" height="7" rx="1.8" fill={filled ? "currentColor" : "none"} />
    <rect x="17" y="13" width="4" height="7" rx="1.8" fill={filled ? "currentColor" : "none"} />
    <path d="M19 20a3 3 0 0 1-3 2h-3" fill="none" stroke-width="1.6" />
  {:else if name === "shuffle"}
    <path d="M3 7h3.4c4.4 0 6.8 10 11.2 10H21" />
    <path d="M3 17h3.4c1.5 0 2.7-1.2 3.8-2.8M13.8 9.8C14.9 8.2 16.1 7 17.6 7H21" />
    <path d="m18 4 3 3-3 3M18 14l3 3-3 3" />
  {:else if name === "moon"}
    <path d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8 8.6 8.6 0 1 0 20.2 14.6Z" fill={filled ? "currentColor" : "none"} />
  {:else if name === "radio-outline" || name === "radio"}
    <circle cx="12" cy="12" r="2.2" fill={filled ? "currentColor" : "none"} />
    <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" />
  {:else if name === "speedometer-outline" || name === "speedometer"}
    <path d="M4 17a8.5 8.5 0 1 1 16 0" />
    <path d="m12 14 4.2-4.6" />
    <circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
    <path d="M4 20h16" />
  {:else if name === "lyrics"}
    <path d="M3 5.5h9.5M3 9.5h9.5M3 13.5h5.5" />
    <path d="M16.5 18V5.2a4.6 4.6 0 0 1 4.5 4.5" />
    <circle cx="13.8" cy="18" r="3.2" fill="currentColor" stroke="none" />
  {:else if name === "queue"}
    <rect x="3" y="3.5" width="18" height="6" rx="3" />
    <path d="M3.5 14.5h7M3.5 19.5h7M17.5 13.5v6M14.5 16.5h6" />
  {:else if name === "repeat" || name === "repeat-one"}
    <path d="M4 12V8.5A3.5 3.5 0 0 1 7.5 5H19M16 2l3 3-3 3M20 12v3.5a3.5 3.5 0 0 1-3.5 3.5H5M8 22l-3-3 3-3" />
    {#if name === "repeat-one"}
      <text
        x="12"
        y="15.5"
        text-anchor="middle"
        font-size="9"
        font-weight="800"
        font-family="DivineDot, sans-serif"
        fill="currentColor"
        stroke="none">1</text
      >
    {/if}
  {:else if name === "home"}
    <path d="M3 10.8 12 3l9 7.8" />
    <path d="M5.5 9.4V21h13V9.4" />
    <path d="M9.5 21v-6.5h5V21" />
  {:else if name === "library"}
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" />
  {:else if name === "search"}
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  {:else if name === "settings"}
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  {:else if name === "stop"}
    <rect x="6" y="6" width="12" height="12" rx="2" />
  {:else if name === "sliders"}
    <path d="M4 8h9M18 8h2M4 16h2M11 16h9" />
    <circle cx="15.5" cy="8" r="2.2" />
    <circle cx="8.5" cy="16" r="2.2" />
  {:else if name === "back"}
    <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
  {:else if name === "music"}
    <path d="M9 18V5l10-2v13" />
    <circle cx="6.5" cy="18" r="2.6" />
    <circle cx="16.5" cy="16" r="2.6" />
  {:else if name === "volume"}
    <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5Z" fill="currentColor" stroke="none" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  {:else if name === "mute"}
    <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5Z" fill="currentColor" stroke="none" />
    <path d="m16 9 5 6M21 9l-5 6" />
  {:else if name === "user"}
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 21c0-4 3.2-6 7.5-6s7.5 2 7.5 6" />
  {:else if name === "disc"}
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.4" />
    <path d="M12 3a9 9 0 0 1 9 9" />
  {:else if name === "checkmark"}
    <path d="m5 12.5 4.5 4.5L19 7" />
  {:else if name === "close"}
    <path d="m6 6 12 12M18 6 6 18" />
  {:else if name === "reorder-three"}
    <path d="M5 8h14M5 12h14M5 16h14" />
  {:else if name === "pencil"}
    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0 0-3L17 5a2.1 2.1 0 0 0-3 0L3.5 15.5V20H4Z" />
    <path d="m13.5 5.5 5 5" />
  {:else if name === "image"}
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="8.5" cy="9.5" r="1.6" fill="currentColor" stroke="none" />
    <path d="m4 17 4.8-4.8 3.4 3.4 3-3L20 17" />
  {:else if name === "archive"}
    <rect x="3" y="4" width="18" height="5" rx="1.5" />
    <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
  {:else if name === "trash"}
    <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 12.5h9L17.5 7" />
    <path d="M10 10.5v6M14 10.5v6" />
  {:else if name === "filter"}
    <path d="M4 6h16M7 12h10M10 18h4" />
  {:else if name === "list"}
    <path d="M8 6h12M8 12h12M8 18h12" />
    <circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none" />
  {:else if name === "grid"}
    <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
    <path d="M3.5 12h17M12 3.5v17" />
  {:else if name === "albums"}
    <rect x="8" y="4" width="12" height="12" rx="3" />
    <path d="M5 8v8a4 4 0 0 0 4 4h8" />
  {:else if name === "apps"}
    <circle cx="6" cy="6" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="6" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18" cy="6" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="6" cy="18" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="18" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18" cy="18" r="1.6" fill="currentColor" stroke="none" />
  {:else if name === "mic"}
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
  {:else if name === "sync"}
    <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4" />
    <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />
  {:else if name === "plus"}
    <path d="M12 5v14M5 12h14" />
  {:else if name === "check"}
    <path d="m5 12.5 4.5 4.5L19 7" />
  {:else if name === "chevron-right"}
    <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
  {:else if name === "chevron-left"}
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  {:else if name === "chevron-down"}
    <path d="m5.5 9 6.5 6.5L18.5 9" />
  {:else if name === "chevron-up"}
    <path d="m5.5 15 6.5-6.5L18.5 15" />
  {:else if name === "copy"}
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  {:else if name === "terminal"}
    <rect x="3" y="4.5" width="18" height="15" rx="3.5" />
    <path d="m7.5 9.5 3 2.5-3 2.5M13 14.5h3.5" />
  {:else if name === "google"}
    <path d="M21.4 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.3a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 2.9-4.3 2.9-7.4Z" fill="currentColor" stroke="none" />
    <path d="M12 21.8c2.7 0 4.9-.9 6.5-2.4l-3.2-2.5c-.9.6-2 1-3.3 1-2.6 0-4.7-1.7-5.5-4H3.2v2.6A9.8 9.8 0 0 0 12 21.8Z" fill="currentColor" stroke="none" />
    <path d="M6.5 13.9a5.9 5.9 0 0 1 0-3.8V7.5H3.2a9.8 9.8 0 0 0 0 9l3.3-2.6Z" fill="currentColor" stroke="none" />
    <path d="M12 6.2c1.5 0 2.8.5 3.8 1.5l2.8-2.8A9.8 9.8 0 0 0 3.2 7.5l3.3 2.6C7.3 8 9.4 6.2 12 6.2Z" fill="currentColor" stroke="none" />
  {:else if name === "spotify"}
    <circle cx="12" cy="12" r="9.5" />
    <path d="M7.5 9.4c3-.8 6.1-.5 8.9 1M8 12.5c2.4-.6 4.9-.4 7 .9M8.5 15.4c1.8-.4 3.5-.3 5 .7" />
  {:else if name === "youtube"}
    <rect x="2.5" y="5" width="19" height="14" rx="4" />
    <path d="m10 9 5.5 3-5.5 3Z" fill="currentColor" stroke="none" />
  {:else}
    <path d="M9 18V5l10-2v13" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  {/if}
</svg>

<style>
  .icon {
    display: block;
    flex-shrink: 0;
  }
</style>
