<script lang="ts">
  // Cover-glow backdrop. Nuvo renders this with a WebGL flow shader
  // (src/ui/karaoke/backdrop/shader.ts); the port keeps the same still-field
  // composition (flow.ts stillBackground) as CSS layers so it stays dependency-free.
  let {
    cover = "",
    template = "glow",
    stage = false,
    reducedMotion = false,
  }: {
    cover?: string;
    template?: string;
    stage?: boolean;
    reducedMotion?: boolean;
  } = $props();

  const paper = $derived(template === "paper" || template === "ink");
  const columns = $derived(template === "columns");
  const night = $derived(template === "ink" || template === "ridgeline" || template === "orbit");
</script>

<div
  class="nvb-root"
  data-stage={stage ? "" : undefined}
  data-template={template}
  data-paper={paper ? "" : undefined}
  data-night={night ? "" : undefined}
  aria-hidden="true"
>
  {#if cover}
    <div class="nvb-cover" style="background-image: url('{cover}')"></div>
  {/if}
  <div class="nvb-still"></div>
  {#if columns}
    <div class="nvb-columns" style="background-image: url('{cover}')"></div>
  {/if}
  {#if paper}
    <div class="nvb-paper"></div>
  {/if}
  <div class="nvb-shade"></div>
  {#if !reducedMotion}
    <div class="nvb-drift nvb-driftA"></div>
    <div class="nvb-drift nvb-driftB"></div>
  {/if}
</div>

<style>
  .nvb-root {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: rgb(16, 19, 32);
    isolation: isolate;
  }

  .nvb-cover,
  .nvb-still,
  .nvb-columns,
  .nvb-paper,
  .nvb-shade,
  .nvb-drift {
    position: absolute;
    inset: 0;
  }

  .nvb-cover {
    inset: -12%;
    background-size: cover;
    background-position: center;
    filter: blur(64px) saturate(1.45);
    opacity: 0.75;
    transform: scale(1.08);
  }

  .nvb-still {
    background:
      radial-gradient(120% 90% at 20% 15%, rgba(90, 120, 200, 0.5) 0%, transparent 60%),
      radial-gradient(100% 80% at 85% 90%, rgba(30, 60, 130, 0.55) 0%, transparent 65%),
      rgb(16, 19, 32);
    opacity: 0.7;
  }

  .nvb-columns {
    background-size: cover;
    background-position: center;
    filter: blur(28px) saturate(1.6);
    opacity: 0.55;
    mask-image: repeating-linear-gradient(90deg, #000 0 12%, transparent 12% 18%);
    -webkit-mask-image: repeating-linear-gradient(90deg, #000 0 12%, transparent 12% 18%);
  }

  .nvb-paper {
    background:
      radial-gradient(120% 90% at 20% 15%, rgba(255, 252, 244, 0.9) 0%, transparent 60%),
      #f2ede1;
    opacity: 0.94;
  }

  .nvb-shade {
    background: rgba(0, 0, 0, 0.4);
  }

  .nvb-drift {
    width: 70%;
    height: 70%;
    inset: auto;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.35;
    animation: nvb-drift-a 38s ease-in-out infinite alternate;
  }

  .nvb-driftA {
    top: -18%;
    left: -12%;
    background: radial-gradient(circle, rgba(120, 150, 230, 0.55), transparent 65%);
  }

  .nvb-driftB {
    right: -16%;
    bottom: -22%;
    background: radial-gradient(circle, rgba(60, 90, 170, 0.5), transparent 65%);
    animation-duration: 52s;
    animation-direction: alternate-reverse;
  }

  @keyframes nvb-drift-a {
    from {
      transform: translate3d(0, 0, 0) scale(1);
    }
    to {
      transform: translate3d(6%, 8%, 0) scale(1.12);
    }
  }

  .nvb-root[data-stage] .nvb-shade {
    background: rgba(0, 0, 0, 0.34);
  }

  .nvb-root[data-night] .nvb-cover {
    filter: blur(80px) saturate(0.6) brightness(0.5);
    opacity: 0.5;
  }

  .nvb-root[data-night] .nvb-still {
    opacity: 0.9;
    background:
      radial-gradient(120% 90% at 30% 20%, rgba(50, 60, 90, 0.35) 0%, transparent 60%),
      rgb(6, 8, 14);
  }

  .nvb-root[data-paper] .nvb-shade {
    background: rgba(255, 255, 255, 0.08);
  }

  @media (prefers-reduced-motion: reduce) {
    .nvb-drift {
      animation: none;
    }
  }
</style>
