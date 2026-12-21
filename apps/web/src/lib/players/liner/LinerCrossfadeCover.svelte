<script lang="ts">
  // Port of Liner's CrossfadeCover + CoverImage behavior: layers crossfade once
  // the incoming cover has loaded, then older layers are dropped.
  let {
    url = "",
    imageClass = "liner-object-cover",
    transitionMs = 250,
    placeholder = true,
    onLayerLoad,
    draggable = false,
  }: {
    url?: string;
    imageClass?: string;
    transitionMs?: number;
    placeholder?: boolean;
    onLayerLoad?: (url: string) => void;
    draggable?: boolean;
  } = $props();

  let layers = $state<string[]>([]);
  let loaded = $state<string[]>([]);

  $effect(() => {
    const next = url || "";
    if (!next) {
      if (layers.length > 0) {
        layers = [];
        loaded = [];
      }
      return;
    }
    if (layers[layers.length - 1] === next) return;
    layers = [...layers.filter((layer) => layer !== next), next];
  });

  function markLoaded(layer: string) {
    if (!loaded.includes(layer)) loaded = [...loaded, layer];
    onLayerLoad?.(layer);
  }

  function dropBelow(layer: string) {
    const index = layers.indexOf(layer);
    if (index <= 0) return;
    const keep = layers.slice(index);
    layers = keep;
    loaded = loaded.filter((item) => keep.includes(item));
  }

  function onLayerTransitionEnd(event: TransitionEvent, layer: string) {
    if (event.target !== event.currentTarget) return;
    if (event.propertyName !== "opacity") return;
    if (loaded.includes(layer)) dropBelow(layer);
  }
</script>

{#if placeholder && !url}
  <div class="liner-crossfade-placeholder"></div>
{/if}
{#if placeholder && url && !loaded.includes(url)}
  <div class="liner-crossfade-loading"></div>
{/if}
{#each layers as layer (layer)}
  <div
    class="liner-crossfade-layer"
    style={`opacity:${loaded.includes(layer) ? 1 : 0};transition:opacity ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`}
    ontransitionend={(event) => onLayerTransitionEnd(event, layer)}
  >
    <img
      src={layer}
      alt=""
      {draggable}
      class="liner-crossfade-image {imageClass}"
      onload={() => markLoaded(layer)}
      onerror={() => markLoaded(layer)}
    />
  </div>
{/each}
