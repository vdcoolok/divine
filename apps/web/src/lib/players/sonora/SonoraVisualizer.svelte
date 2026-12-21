<script lang="ts">
  import type { SonoraVisualizerStyle } from './types';

  let {
    style = 'wave',
    enabled = true,
    playing = false,
    positionMs = 0,
    variant = 'fullscreen',
  }: {
    style?: SonoraVisualizerStyle;
    enabled?: boolean;
    playing?: boolean;
    positionMs?: number;
    variant?: 'fullscreen' | 'aside' | 'stage';
  } = $props();

  // Visualizer constants from crates/views/src/shells/fullscreen.rs
  const VISUALIZER_MIN = 160;
  const BARS = 48;
  const WAVE_POINTS = 64;

  function barLevel(index: number, count: number, posMs: number): number {
    const t = posMs / 1000;
    const phase = (index / count) * Math.PI * 5.4;
    const wobble = Math.sin(t * 3.1 + phase) * 0.24 + Math.sin(t * 5.7 + phase * 1.73) * 0.14;
    const envelope = 0.58 + 0.42 * Math.sin((index / count) * Math.PI);
    const live = playing ? 1 : 0.22;
    return Math.min(1, Math.max(0.08, (0.46 + wobble) * envelope * live));
  }

  function wavePoints(count: number, posMs: number): string {
    const t = posMs / 1000;
    const parts: string[] = ['0,32'];
    for (let i = 0; i <= count; i += 1) {
      const x = (i / count) * 100;
      const env = Math.sin((i / count) * Math.PI);
      const y =
        32 -
        env *
          (playing ? 1 : 0.22) *
          (10 + Math.sin(t * 3.4 + (i / count) * Math.PI * 6) * 6 + Math.sin(t * 6.3 + i * 0.7) * 3);
      parts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
    }
    parts.push('100,32');
    return parts.join(' ');
  }

  const showBars = $derived(enabled && style !== 'none');
  const isBars = $derived(style === 'bars' || style === 'both');
  const isWave = $derived(style === 'wave' || style === 'both');
</script>

{#if showBars}
  <div
    class="sonora-visualizer sonora-visualizer--{variant}"
    data-playing={playing}
    data-style={style}
    aria-hidden="true"
    style={`min-height: ${VISUALIZER_MIN}px`}
  >
    {#if isBars}
      <div class="sonora-visualizer-bars">
        {#each Array(BARS) as _, i}
          <span
            class="sonora-visualizer-bar"
            style={`height: ${(barLevel(i, BARS, positionMs) * 100).toFixed(1)}%`}
          ></span>
        {/each}
      </div>
    {/if}
    {#if isWave}
      <svg
        class="sonora-visualizer-wave"
        viewBox="0 0 100 64"
        preserveAspectRatio="none"
        role="presentation"
      >
        <polygon points={wavePoints(WAVE_POINTS, positionMs)} class="sonora-visualizer-wave-fill" />
      </svg>
    {/if}
  </div>
{/if}
