<script lang="ts">
  import { ICON_PATHS } from "./icons.ts";

  let {
    name,
    size = 24,
    color = "currentColor",
    stroke = false,
    class: className = "",
  }: {
    name: string;
    size?: number;
    color?: string;
    stroke?: boolean;
    class?: string;
  } = $props();

  const path = $derived(ICON_PATHS[name] ?? "");
</script>

<svg
  class={className}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={stroke ? "none" : color}
  stroke={stroke ? color : "none"}
  stroke-width={stroke ? 1.8 : 0}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  <path d={path} />
</svg>
