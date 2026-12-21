<script lang="ts">
  // Port of Liner's PixelMascot: fourteen-wide pixel critter (X body, E eye)
  // with blink, bounce, dance squish/sway frames.
  let { playing = false, reducedMotion = false }: { playing?: boolean; reducedMotion?: boolean } = $props();

  const REST = [
    "..............",
    "..............",
    "...XXXXXXXX...",
    "...XEXXXXEX...",
    ".XXXXXXXXXXXX.",
    "...XXXXXXXX...",
    "...XXXXXXXX...",
    "...X.X..X.X...",
  ];
  const BLINK = REST.map((row) => row.replace(/E/g, "X"));
  const SQUISH = [
    "..............",
    "..............",
    "..............",
    "..XXXXXXXXXX..",
    "..XXEXXXXEXX..",
    "XXXXXXXXXXXXXX",
    "..XXXXXXXXXX..",
    "..X..X..X..X..",
  ];
  const SWAY = [
    "..............",
    "..XXXXXXXX....",
    "X.XEXXXXEX....",
    "XXXXXXXXXXX...",
    "..XXXXXXXX.X..",
    "..XXXXXXXX....",
    "..X.X..X.X....",
    "..X.X..X.X....",
  ];
  const mirror = (frame: string[]) => frame.map((row) => [...row].reverse().join(""));
  const SWAY_LEFT = mirror(SWAY);
  const FRAMES = [REST, BLINK, SQUISH, SWAY, SQUISH, SWAY_LEFT, REST];

  let frameIndex = $state(0);

  $effect(() => {
    if (reducedMotion) {
      frameIndex = 0;
      return;
    }
    const interval = playing ? 150 : 1400;
    const id = window.setInterval(() => {
      frameIndex = (frameIndex + 1) % FRAMES.length;
    }, interval);
    return () => window.clearInterval(id);
  });

  const frame = $derived(FRAMES[frameIndex] ?? REST);
  const pixels = $derived.by(() => {
    const out: Array<{ x: number; y: number; eye: boolean }> = [];
    frame.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell === "X" || cell === "E") out.push({ x, y, eye: cell === "E" });
      });
    });
    return out;
  });
</script>

<div class="liner-pixel-mascot" aria-hidden="true">
  <svg class="liner-pixel-mascot__svg" viewBox="0 0 14 8" shape-rendering="crispEdges">
    <g class="liner-pixel-mascot__bounce" class:liner-pixel-mascot__bounce--on={playing && !reducedMotion}>
      {#each pixels as pixel (pixel.x + ":" + pixel.y)}
        <rect x={pixel.x} y={pixel.y} width="1" height="1" fill={pixel.eye ? "#ffffff" : "var(--liner-accent-fill, #ffffff)"} />
      {/each}
    </g>
  </svg>
</div>
