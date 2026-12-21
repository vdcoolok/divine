<script lang="ts">
  import LinerIcon from "./LinerIcon.svelte";

  // Port of FullscreenCoverArt: 12px radius tile, black/20 backing, pulse while
  // the incoming cover loads, 200ms easeOut opacity + blur(8px -> 0) crossfade.
  let {
    url = "",
    title = "",
    sizes = "340px",
    class: className = "",
  }: {
    url?: string | null;
    title?: string;
    sizes?: string;
    class?: string;
  } = $props();

  let layers = $state<string[]>([]);
  let loaded = $state<string[]>([]);
  let dropTimer: number | null = null;

  $effect(() => {
    const next = url || "";
    if (!next) {
      layers = [];
      loaded = [];
      return;
    }
    if (layers[layers.length - 1] !== next) {
      layers = [...layers.filter((layer) => layer !== next), next];
    }
  });

  function markLoaded(layer: string) {
    if (!loaded.includes(layer)) loaded = [...loaded, layer];
  }

  function dropBelow(layer: string) {
    const index = layers.indexOf(layer);
    if (index <= 0) return;
    const keep = layers.slice(index);
    layers = keep;
    loaded = loaded.filter((item) => keep.includes(item));
  }

  function handleTransitionEnd(event: TransitionEvent, layer: string) {
    if (event.target !== event.currentTarget) return;
    if (event.propertyName !== "opacity") return;
    if (loaded.includes(layer)) dropBelow(layer);
  }

  const isPulsing = $derived(Boolean(url) && !loaded.includes(url || ""));
</script>

<div
  class="liner-cover-art {className}"
  class:liner-cover-art--pulse={isPulsing}
  data-sizes={sizes}
>
  {#if !url}
    <div class="liner-cover-art__empty">
      <LinerIcon name="music" size={64} />
    </div>
  {/if}
  {#each layers as layer (layer)}
    <div
      class="liner-cover-art__layer"
      style={`opacity:${loaded.includes(layer) ? 1 : 0};filter:blur(${loaded.includes(layer) ? "0px" : "8px"});transition:opacity 200ms ease-out, filter 200ms ease-out`}
      ontransitionend={(event) => handleTransitionEnd(event, layer)}
    >
      <img
        src={layer}
        alt={title}
        draggable="false"
        class="liner-cover-art__image"
        onload={() => markLoaded(layer)}
        onerror={() => markLoaded(layer)}
      />
    </div>
  {/each}
</div>
