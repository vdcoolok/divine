<script lang="ts">
  import Icon from "./Icon.svelte";

  let { src, size = 16 }: { src?: string | null; size?: number } = $props();
  let failed = $state(false);

  $effect(() => {
    void src;
    failed = false;
  });
</script>

{#if src && !failed}
  <img
    src={src}
    alt=""
    draggable="false"
    loading="lazy"
    decoding="async"
    onerror={() => (failed = true)}
  />
{:else}
  <Icon name="music" size={size} />
{/if}

<style>
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
</style>
