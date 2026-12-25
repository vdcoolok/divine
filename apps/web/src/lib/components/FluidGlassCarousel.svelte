<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassCarouselBridge, { type FluidGlassCarouselSlide } from "../../components/FluidGlassCarouselBridge.tsx";

  let {
    slides,
    ariaLabel,
    onPlay,
    onMenu,
    onSubtitleClick,
    orientation = "horizontal",
    height,
    slideSize,
    className = "",
  }: {
    slides: FluidGlassCarouselSlide[];
    ariaLabel: string;
    onPlay: (index: number, coverEl: HTMLElement | null) => void;
    onMenu?: (index: number, x: number, y: number, cardEl: HTMLElement | null) => void;
    onSubtitleClick?: (index: number) => void;
    orientation?: "horizontal" | "vertical";
    height?: string;
    slideSize?: string;
    className?: string;
  } = $props();

  let mode = $state<"light" | "dark">("dark");
  $effect(() => {
    const read = () => {
      mode = document.documentElement.dataset.themeMode === "light" ? "light" : "dark";
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme-mode", "data-theme"],
    });
    return () => observer.disconnect();
  });
</script>

{#key mode}
  <ReactIsland
    component={FluidGlassCarouselBridge}
    props={{ slides, ariaLabel, onPlay, onMenu, onSubtitleClick, orientation, height, slideSize, className }}
  />
{/key}

<style>
  :global(.divine-glass-carousel) {
    width: 100%;
  }
  :global(.divine-glass-carousel[data-orientation="vertical"]) {
    max-width: 24.5rem;
    margin-inline: auto;
  }
  :global(.divine-glass-carousel[data-orientation="vertical"] .dgc-card) {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    align-content: stretch;
    gap: 12px;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  :global(.divine-glass-carousel[data-orientation="vertical"] .dgc-cover) {
    aspect-ratio: auto;
    width: 100%;
    height: 100%;
    min-height: 0;
    box-shadow: 0 20px 44px rgba(0, 0, 0, 0.24);
  }
  :global(.divine-glass-carousel[data-orientation="vertical"] .dgc-info) {
    gap: 1px;
    padding: 0 4px 2px;
  }
  :global(.divine-glass-carousel .dgc-card) {
    display: flex;
    flex-direction: column;
    gap: 10px;
    cursor: pointer;
    outline: none;
    color: inherit;
    border-radius: 20px;
  }
  :global(.divine-glass-carousel .dgc-card:focus-visible) {
    outline: 2px solid var(--ring, #3291ff);
    outline-offset: 3px;
  }
  :global(.divine-glass-carousel .dgc-cover) {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: 20px;
    overflow: hidden;
    background: rgba(128, 128, 128, 0.16);
    box-shadow: 0 16px 32px rgba(0, 0, 0, 0.18);
  }
  :global(.divine-glass-carousel .dgc-cover img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    user-select: none;
  }
  :global(.divine-glass-carousel .dgc-placeholder) {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    opacity: 0.55;
  }
  :global(.divine-glass-carousel .dgc-play) {
    position: absolute;
    right: 10px;
    bottom: 10px;
    width: 34px;
    height: 34px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    color: #fff;
    background: rgba(12, 12, 14, 0.55);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
  }
  :global(.divine-glass-carousel .dgc-badge) {
    position: absolute;
    left: 10px;
    top: 10px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #fff;
    background: rgba(12, 12, 14, 0.58);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }
  :global(.divine-glass-carousel .dgc-eq) {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
  }
  :global(.divine-glass-carousel .dgc-eq i) {
    width: 2.5px;
    border-radius: 2px;
    background: currentColor;
    height: 100%;
    animation: dgc-eq 0.9s ease-in-out infinite;
  }
  :global(.divine-glass-carousel .dgc-eq i:nth-child(2)) {
    height: 60%;
    animation-delay: -0.25s;
  }
  :global(.divine-glass-carousel .dgc-eq i:nth-child(3)) {
    height: 80%;
    animation-delay: -0.5s;
  }
  @keyframes dgc-eq {
    0%, 100% { transform: scaleY(0.35); }
    50% { transform: scaleY(1); }
  }
  :global(.divine-glass-carousel .dgc-info) {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    text-align: left;
  }
  :global(.divine-glass-carousel .dgc-title) {
    font-size: 14px;
    font-weight: 650;
    color: var(--text, currentColor);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  :global(.divine-glass-carousel .dgc-subtitle) {
    all: unset;
    font-size: 12.5px;
    color: var(--text-secondary, rgba(140, 140, 135, 0.95));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    width: fit-content;
    max-width: 100%;
  }
  :global(.divine-glass-carousel .dgc-subtitle:hover) {
    text-decoration: underline;
  }
  :global(.divine-glass-carousel .dgc-meta) {
    font-size: 11px;
    color: var(--text-secondary, rgba(140, 140, 135, 0.85));
  }
</style>
