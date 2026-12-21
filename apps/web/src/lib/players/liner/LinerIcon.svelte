<script lang="ts">
  import { LINER_ICONS } from "./icons.ts";

  let {
    name,
    size = 24,
    className = "",
  }: { name: string; size?: number; className?: string } = $props();

  const path = $derived(LINER_ICONS[name] ?? "");
</script>

<svg
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  class={className}
  style="display:block;flex-shrink:0"
>
  <path d={path} fill="currentColor" />
</svg>
