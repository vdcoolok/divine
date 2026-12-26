<script lang="ts">
  import DynamicBackground from "./DynamicBackground.svelte";
  import type { HomeWallpaperPrefs } from "../preferences.ts";

  let {
    prefs,
    imageUrl = null,
    thumbnail = null,
    tint = null,
    playing = false,
    reducedMotion = false,
  }: {
    prefs: HomeWallpaperPrefs;
    imageUrl?: string | null;
    thumbnail?: string | null;
    tint?: string | null;
    playing?: boolean;
    reducedMotion?: boolean;
  } = $props();

  const visible = $derived(prefs.enabled && (!!imageUrl || prefs.dynamic));
  const liquidSrc = $derived.by(() => {
    if (!prefs.dynamic) return null;
    if (playing && thumbnail) return thumbnail;
    return imageUrl ?? thumbnail ?? null;
  });
  const liquidFromTrack = $derived(prefs.dynamic && liquidSrc !== null && liquidSrc === thumbnail);
  const blurFilter = $derived(prefs.blur > 0 ? `blur(${prefs.blur}px)` : "none");
  const imageScale = $derived(prefs.scale + (prefs.blur > 0 ? Math.min(0.18, prefs.blur / 160) : 0));
</script>

{#if visible}
  <div class="home-wallpaper" aria-hidden="true">
    {#if prefs.dynamic}
      <div class="hw-dynamic" style:opacity={prefs.dynamicOpacity}>
        <DynamicBackground
          src={liquidSrc}
          tint={liquidFromTrack ? tint : null}
          active={!reducedMotion}
          visible={true}
          {reducedMotion}
        />
      </div>
    {/if}
    {#if imageUrl && !prefs.dynamic}
      <div class="hw-image-wrap" class:contain={prefs.fit === "contain"}>
        <img
          class="hw-image"
          src={imageUrl}
          alt=""
          draggable="false"
          style:opacity={prefs.opacity}
          style:filter={blurFilter}
          style:transform={`scale(${imageScale.toFixed(3)})`}
        />
      </div>
    {/if}
    {#if prefs.dim > 0}
      <div class="hw-scrim" style:opacity={prefs.dim}></div>
    {/if}
    <div class="hw-vignette"></div>
  </div>
{/if}

<style>
  .home-wallpaper {
    position: fixed;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    contain: strict;
  }

  .hw-dynamic {
    position: absolute;
    inset: 0;
  }

  .hw-dynamic::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--bg, #0a0a0a);
    opacity: 0;
    transition: opacity 240ms ease;
  }

  .hw-image-wrap {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .hw-image-wrap::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--bg, #0a0a0a);
    opacity: 0;
    transition: opacity 240ms ease;
  }

  .hw-image {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    user-select: none;
    -webkit-user-select: none;
    transition: opacity 180ms ease, filter 180ms ease;
  }

  .hw-image-wrap.contain .hw-image {
    object-fit: contain;
  }

  .hw-scrim {
    position: absolute;
    inset: 0;
    background: var(--bg, #0a0a0a);
    transition: opacity 180ms ease;
  }

  .hw-vignette {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(
        ellipse at 50% 28%,
        transparent 0%,
        color-mix(in srgb, var(--bg, #0a0a0a) 18%, transparent) 62%,
        color-mix(in srgb, var(--bg, #0a0a0a) 52%, transparent) 100%
      ),
      linear-gradient(
        to bottom,
        color-mix(in srgb, var(--bg, #0a0a0a) 26%, transparent) 0%,
        transparent 22%,
        transparent 70%,
        color-mix(in srgb, var(--bg, #0a0a0a) 46%, transparent) 100%
      );
  }

  :global(:root[data-theme-mode="light"]) .hw-dynamic::after {
    opacity: 0.55;
  }

  :global(:root[data-theme-mode="light"]) .hw-image-wrap::after {
    opacity: 0.22;
  }

  @media (prefers-reduced-motion: reduce) {
    .hw-dynamic::after,
    .hw-image-wrap::after,
    .hw-image,
    .hw-scrim {
      transition: none;
    }
  }
</style>
