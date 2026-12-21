<script lang="ts">
  import LinerTimelineSlider from "./LinerTimelineSlider.svelte";
  import { formatPlaybackTime } from "./themes.ts";

  // Port of FullscreenTimeline: md slider + tabular mm:ss captions showing the
  // scrub position while dragging and the track duration on the right.
  let {
    positionMs = 0,
    durationMs = 0,
    onSeek,
  }: {
    positionMs?: number;
    durationMs?: number;
    onSeek?: (positionMs: number) => void;
  } = $props();

  let scrubMs = $state<number | null>(null);
</script>

<div class="liner-timeline">
  <LinerTimelineSlider
    {positionMs}
    {durationMs}
    onScrub={(value) => (scrubMs = value)}
    onSeek={(value) => {
      scrubMs = null;
      onSeek?.(value);
    }}
    size="md"
    className="liner-timeline__slider"
  />
  <div class="liner-timeline__captions">
    <span>{formatPlaybackTime(scrubMs ?? positionMs)}</span>
    <span>{formatPlaybackTime(durationMs)}</span>
  </div>
</div>
