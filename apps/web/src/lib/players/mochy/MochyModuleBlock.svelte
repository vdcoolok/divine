<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import MochyTransport from "./MochyTransport.svelte";
  import { formatTime } from "./themes.ts";
  import type { MochyModuleContext, MochySkinBlock } from "./types.ts";
  import SelfBlock from "./MochyModuleBlock.svelte";

  let { block, ctx }: { block: MochySkinBlock; ctx: MochyModuleContext } = $props();

  const visible = $derived(!block.visibleWhen || Boolean(ctx.flags[block.visibleWhen]));
  const tokens = $derived(ctx.tokens);
  const color = $derived(
    block.color
      ? block.color.startsWith("#") || block.color.startsWith("rgb") || block.color.startsWith("var(")
        ? block.color
        : (tokens[block.color] ?? "inherit")
      : "inherit",
  );
  const isPanel = $derived(block.kind === "panel" || block.kind === "size");
  const isColumn = $derived(
    block.text === "column" || block.text === "col" || (isPanel && !block.children?.length),
  );
  const align = $derived(block.align ?? (isPanel ? "center" : "start"));
  const pulse = $derived(ctx.pulse);
  const barCount = 18;

  function barHeight(index: number): string {
    const wave = Math.sin(pulse * 0.09 + index * 0.7) * 0.5 + 0.5;
    const beat = Math.sin(pulse * 0.22 + index * 1.7) * 0.22;
    const base = 0.2 + wave * 0.55 + beat;
    return `${Math.max(0.12, Math.min(1, base)) * 100}%`;
  }
</script>

{#if visible}
  <div
    class={`mochy-module-block mochy-module-block--${block.kind}`}
    class:mochy-module-panel={isPanel}
    class:mochy-module-panel--row={isPanel && !isColumn}
    class:mochy-module-panel--col={isPanel && isColumn}
    class:mochy-module-block--align-{align}
    style:flex={`${block.span ?? 1} 1 ${block.height ? `${block.height}px` : "0%"}`}
    style:min-width="0"
    style:min-height="0"
    style:justify-content={align === "center" ? "center" : align === "end" ? "flex-end" : "flex-start"}
    style:color={color}
    style:--module-accent={tokens.Accent}
  >
    {#if block.kind === "panel" || block.kind === "size"}
      {#if block.children?.length}
        {#each block.children as child (child.id)}
          <SelfBlock block={child} {ctx} />
        {/each}
      {:else}
        <span class="mochy-module-block__empty"></span>
      {/if}
    {:else if block.kind === "cover" || block.kind === "artwork"}
      <div class="mochy-module-cover">
        <MochyCover
          coverStyle={block.kind === "artwork" ? "SQUARED" : (ctx.options.coverStyle === "EDGE_TO_EDGE" ? "SQUARED" : ctx.options.coverStyle)}
          coverZoom={ctx.options.coverZoom}
          discRotating={ctx.options.discRotating}
          discRealistic={ctx.options.discRealistic}
          discLabelContent={ctx.options.discLabelContent}
          discName={ctx.options.discName}
          track={ctx.track}
          playing={ctx.playing}
          reducedMotion={ctx.reducedMotion}
          size="100%"
          radius={ctx.options.playerStyle === "MODULE" ? 14 : 0}
        />
      </div>
    {:else if block.kind === "title"}
      <h1 class="mochy-module-title" style:color={block.color ? "inherit" : tokens.Ink}>
        {block.text && !block.text.startsWith("@") ? block.text : (ctx.track?.title ?? "Nothing playing")}
      </h1>
    {:else if block.kind === "artist"}
      <p class="mochy-module-artist" style:color={block.color ? "inherit" : tokens.InkSoft}>
        {block.text && !block.text.startsWith("@") ? block.text : (ctx.track?.artist ?? "Unknown artist")}
      </p>
    {:else if block.kind === "album"}
      <p class="mochy-module-album" style:color={block.color ? "inherit" : tokens.InkSoft}>
        {block.text && !block.text.startsWith("@") ? block.text : (ctx.track?.album ?? "")}
      </p>
    {:else if block.kind === "chip"}
      <span class="mochy-module-chip">
        <i style:background={tokens.Accent}></i>
        {block.text && !block.text.startsWith("@") ? block.text : ctx.track?.album || "LOSSLESS"}
      </span>
    {:else if block.kind === "progress"}
      <MochyProgress
        positionMs={ctx.positionMs}
        durationMs={ctx.durationMs || ctx.track?.durationMs || 0}
        playing={ctx.playing}
        variant="line"
        onSeek={ctx.callbacks.onSeek}
        reducedMotion={ctx.reducedMotion}
        endTimestamp={ctx.options.endTimestamp}
      />
    {:else if block.kind === "timeline"}
      <MochyProgress
        positionMs={ctx.positionMs}
        durationMs={ctx.durationMs || ctx.track?.durationMs || 0}
        playing={ctx.playing}
        variant="split"
        showTimes
        showThumbs={!ctx.reducedMotion}
        onSeek={ctx.callbacks.onSeek}
        reducedMotion={ctx.reducedMotion}
        endTimestamp={ctx.options.endTimestamp}
      />
    {:else if block.kind === "transport"}
      <MochyTransport
        playing={ctx.playing}
        buttonsStyle={ctx.options.buttonsStyle === "PRIMARY" ? "PRIMARY" : "DEFAULT"}
        transportLayout={ctx.options.transportLayout}
        shuffle={ctx.shuffle}
        repeat={ctx.repeat}
        accent={tokens.Accent}
        compact
        onPlayPause={ctx.callbacks.onPlayPause}
        onNext={ctx.callbacks.onNext}
        onPrev={ctx.callbacks.onPrev}
        onShuffle={ctx.callbacks.onShuffle}
        onRepeat={ctx.callbacks.onRepeat}
      />
    {:else if block.kind === "volume"}
      <div class="mochy-module-volume">
        <MochyIcon name={ctx.volume <= 0.01 ? "mute" : "volume"} size={17} />
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={ctx.volume}
          aria-label="Volume"
          oninput={(event) => ctx.callbacks.onVolumeChange?.(Number((event.currentTarget as HTMLInputElement).value))}
        />
      </div>
    {:else if block.kind === "lyrics" || block.kind === "flow"}
      <div class={`mochy-module-lyrics mochy-module-lyrics--${block.kind}`}>
        <MochyLyrics
          lyrics={ctx.lyrics}
          positionMs={ctx.positionMs}
          playing={ctx.playing}
          options={ctx.options}
          reducedMotion={ctx.reducedMotion}
          variant={block.kind === "flow" ? "inline" : "pane"}
          onSeek={ctx.callbacks.onSeek}
          onTitle={ctx.callbacks.onPlayPause}
        />
      </div>
    {:else if block.kind === "clock"}
      <div class="mochy-module-clock">{ctx.nowLabel}</div>
    {:else if block.kind === "visualizer"}
      <div class="mochy-module-visualizer" aria-hidden="true">
        {#each Array.from({ length: barCount }) as _, index (index)}
          <i style:height={barHeight(index)} style:background={tokens.Accent}></i>
        {/each}
      </div>
    {:else if block.kind === "queue"}
      <div class="mochy-module-queue">
        {#each ctx.queue.slice(0, 5) as item, index (item.id ?? `${item.title}:${index}`)}
          <button
            type="button"
            class:mochy-module-queue-active={index === ctx.queueIndex}
            onclick={() => ctx.callbacks.onSelectTrack?.(index, item)}
          >
            <span>{item.title}</span>
            <em>{item.artist ?? ""}</em>
          </button>
        {/each}
      </div>
    {:else if block.kind === "bubble-menu"}
      <div class="mochy-module-bubbles">
        <button type="button" aria-label="Queue" onclick={() => ctx.callbacks.onOpenBubble?.("queue")}>
          <MochyIcon name="queue" size={17} />
        </button>
        <button type="button" aria-label="Lyrics" onclick={() => ctx.callbacks.onOpenBubble?.("lyrics")}>
          <MochyIcon name="lyrics" size={17} />
        </button>
        <button type="button" aria-label="Like" class:mochy-module-bubble-on={ctx.liked} onclick={ctx.callbacks.onLike}>
          <MochyIcon name="heart" size={17} />
        </button>
        <button type="button" aria-label="Menu" onclick={() => ctx.callbacks.onOpenBubble?.("menu")}>
          <MochyIcon name="more" size={17} />
        </button>
      </div>
    {:else if block.kind === "spacer"}
      <span class="mochy-module-spacer" aria-hidden="true"></span>
    {:else}
      <span class="mochy-module-block__fallback">{formatTime(ctx.positionMs)}</span>
    {/if}
  </div>
{/if}
