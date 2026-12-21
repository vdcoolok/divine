<script lang="ts">
  import LinerIcon from "./LinerIcon.svelte";
  import type { RepeatMode } from "./types.ts";

  // Port of FullscreenTransportControls: 36px icon buttons, 44px play button,
  // 18px gap, shuffle 24px, prev/next 22px, 30px play/pause icon translated
  // x 2px when paused, 24px spinner while loading, repeat / repeat-one 24px.
  let {
    playing = false,
    loading = false,
    shuffle = false,
    repeat = "off",
    onPlayPause,
    onNext,
    onPrev,
    onShuffle,
    onRepeat,
  }: {
    playing?: boolean;
    loading?: boolean;
    shuffle?: boolean;
    repeat?: RepeatMode;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
  } = $props();
</script>

<div class="liner-transport" role="group" aria-label="Playback controls">
  <button
    type="button"
    class="liner-transport__btn"
    class:liner-transport__btn--dim={!shuffle}
    aria-label={shuffle ? "Shuffle on" : "Shuffle off"}
    aria-pressed={shuffle}
    onclick={() => onShuffle?.()}
  >
    <LinerIcon name="shuffle" size={24} />
  </button>

  <button
    type="button"
    class="liner-transport__btn"
    aria-label="Previous track"
    onclick={() => onPrev?.()}
  >
    <LinerIcon name="skipPrev" size={22} />
  </button>

  <button
    type="button"
    class="liner-transport__btn liner-transport__btn--play"
    aria-label={playing ? "Pause" : "Play"}
    onclick={() => onPlayPause?.()}
  >
    <span class="liner-transport__play-icon">
      <span
        class="liner-transport__morph"
        class:liner-transport__morph--loading={loading}
        class:liner-transport__morph--paused={!playing}
      >
        <LinerIcon name={playing ? "pause" : "play"} size={30} />
      </span>
      {#if loading}
        <span class="liner-transport__spinner" role="status" aria-label="Loading playback"></span>
      {/if}
    </span>
  </button>

  <button
    type="button"
    class="liner-transport__btn"
    aria-label="Next track"
    onclick={() => onNext?.()}
  >
    <LinerIcon name="skipNext" size={22} />
  </button>

  <button
    type="button"
    class="liner-transport__btn"
    class:liner-transport__btn--dim={repeat === "off"}
    aria-label={repeat === "off" ? "Repeat off" : repeat === "one" ? "Repeat one" : "Repeat all"}
    aria-pressed={repeat !== "off"}
    onclick={() => onRepeat?.()}
  >
    <LinerIcon name={repeat === "one" ? "repeatOne" : "repeat"} size={24} />
  </button>
</div>
