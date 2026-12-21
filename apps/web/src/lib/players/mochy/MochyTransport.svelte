<script lang="ts">
  import MochyIcon from "./MochyIcon.svelte";
  import type { FlagshipTransportLayout, PlayerButtonsStyle } from "./types.ts";

  let {
    playing = false,
    buttonsStyle = "DEFAULT",
    transportLayout = "THREE",
    shuffle = false,
    repeat = "off",
    compact = false,
    accent = "#F1ECEC",
    onPlayPause,
    onNext,
    onPrev,
    onShuffle,
    onRepeat,
    onQueue,
    class: className = "",
  }: {
    playing?: boolean;
    buttonsStyle?: PlayerButtonsStyle;
    transportLayout?: FlagshipTransportLayout;
    shuffle?: boolean;
    repeat?: "off" | "all" | "one";
    compact?: boolean;
    accent?: string;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onQueue?: () => void;
    class?: string;
  } = $props();

  const showShuffle = $derived(transportLayout === "QUEUE_REPEAT");
  const showRepeat = $derived(transportLayout === "QUEUE_REPEAT");
  const repeatIcon = $derived(repeat === "one" ? "repeatOne" : "repeat");
  const repeatOn = $derived(repeat !== "off");
</script>

<div
  class={`mochy-transport mochy-transport--${buttonsStyle.toLowerCase()} ${className}`}
  class:mochy-transport--compact={compact}
  style:--mochy-accent={accent}
>
  {#if showShuffle}
    <button
      type="button"
      class="mochy-circle mochy-transport__side"
      class:mochy-circle--active={shuffle}
      aria-label="Shuffle"
      aria-pressed={shuffle}
      onclick={onShuffle}
    >
      <MochyIcon name="shuffle" size={compact ? 18 : 20} />
    </button>
  {/if}
  {#if transportLayout === "TEN_SECONDS"}
    <button type="button" class="mochy-circle mochy-transport__side" aria-label="Back ten seconds" onclick={() => onPrev?.()}>
      <MochyIcon name="prev" size={compact ? 18 : 20} />
    </button>
  {:else}
    <button type="button" class="mochy-circle mochy-transport__side" aria-label="Previous" onclick={() => onPrev?.()}>
      <MochyIcon name="prev" size={compact ? 18 : 20} />
    </button>
  {/if}
  <button
    type="button"
    class="mochy-circle mochy-transport__play"
    class:mochy-transport__play--primary={buttonsStyle === "PRIMARY"}
    aria-label={playing ? "Pause" : "Play"}
    onclick={onPlayPause}
  >
    <MochyIcon name={playing ? "pause" : "play"} size={compact ? 22 : 26} />
  </button>
  <button type="button" class="mochy-circle mochy-transport__side" aria-label="Next" onclick={() => onNext?.()}>
    <MochyIcon name="next" size={compact ? 18 : 20} />
  </button>
  {#if showRepeat}
    <button
      type="button"
      class="mochy-circle mochy-transport__side"
      class:mochy-circle--active={repeatOn}
      aria-label={`Repeat ${repeat}`}
      onclick={onRepeat}
    >
      <MochyIcon name={repeatIcon} size={compact ? 18 : 20} />
    </button>
  {:else if onQueue}
    <button type="button" class="mochy-circle mochy-transport__side" aria-label="Queue" onclick={onQueue}>
      <MochyIcon name="queue" size={compact ? 18 : 20} />
    </button>
  {/if}
</div>
