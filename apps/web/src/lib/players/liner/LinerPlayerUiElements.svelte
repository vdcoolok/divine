<script lang="ts">
  import { onMount } from "svelte";
  import LinerCoverArt from "./LinerCoverArt.svelte";
  import LinerTimeline from "./LinerTimeline.svelte";
  import LinerTrackInfo from "./LinerTrackInfo.svelte";
  import LinerTransportControls from "./LinerTransportControls.svelte";
  import LinerVolumePicker from "./LinerVolumePicker.svelte";
  import type { LinerTrack, RepeatMode } from "./types.ts";

  // Port of PlayerUiElements: fullscreen left column. Scale math from
  // fullscreenScale.ts (BASE_COLUMN_WIDTH 340, controls 260, max 1.6), layout
  // transition 0.5s cubic-bezier(0.22,1,0.36,1), horizontal (compact) uses
  // 56px gap and a 360px-based unscaled column, vertical uses a 340px-based
  // column; child spacing 24/22/20/22px and a 60% sm volume picker.
  const BASE_COLUMN_WIDTH = 340;
  const CONTROLS_HEIGHT = 260;
  const MAX_COLUMN_SCALE = 1.6;

  function fullscreenColumnScale(width: number, height: number): number {
    const byWidth = (width * 0.32) / BASE_COLUMN_WIDTH;
    const byHeight = (height - 80 - CONTROLS_HEIGHT) / BASE_COLUMN_WIDTH;
    return Math.max(1, Math.min(byWidth, byHeight, MAX_COLUMN_SCALE));
  }

  let {
    track = null,
    liked = false,
    playing = false,
    loading = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    shuffle = false,
    repeat = "off",
    layout = "vertical",
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onOpenArtist,
  }: {
    track?: LinerTrack | null;
    liked?: boolean;
    playing?: boolean;
    loading?: boolean;
    positionMs?: number;
    durationMs?: number;
    volume?: number;
    shuffle?: boolean;
    repeat?: RepeatMode;
    layout?: "vertical" | "horizontal";
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onVolumeChange?: (gain: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onOpenArtist?: (artistId: string) => void;
  } = $props();

  let scale = $state(
    typeof window === "undefined"
      ? 1
      : fullscreenColumnScale(window.innerWidth, window.innerHeight),
  );

  onMount(() => {
    const update = () =>
      (scale = fullscreenColumnScale(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  });

  const scaled = $derived(scale > 1);
  const horizontal = $derived(layout === "horizontal");
  const columnWidth = $derived(Math.round(BASE_COLUMN_WIDTH * scale));
  const coverUrl = $derived(track?.coverUrl || track?.cover || track?.artwork || track?.thumbnail || "");
  const coverTitle = $derived(track?.title || "");
</script>

<div
  class="liner-ui"
  class:liner-ui--horizontal={horizontal}
  class:liner-ui--vertical={!horizontal}
  class:liner-ui--scaled={scaled}
  style={!horizontal && scaled ? `width:${columnWidth}px` : undefined}
>
  <div class="liner-ui__cover">
    <LinerCoverArt
      url={coverUrl}
      title={coverTitle}
      sizes={`${columnWidth}px`}
    />
  </div>

  <div
    class="liner-ui__column"
    style={horizontal && scaled ? `width:${columnWidth}px` : undefined}
  >
    <div class="liner-ui__info">
      <LinerTrackInfo
        {track}
        {liked}
        onLike={() => onLike?.()}
        onOpenArtist={(id) => onOpenArtist?.(id)}
      />
    </div>

    <div class="liner-ui__timeline">
      <LinerTimeline {positionMs} {durationMs} onSeek={(pos) => onSeek?.(pos)} />
    </div>

    <div class="liner-ui__transport">
      <LinerTransportControls
        {playing}
        {loading}
        {shuffle}
        {repeat}
        onPlayPause={() => onPlayPause?.()}
        onNext={() => onNext?.()}
        onPrev={() => onPrev?.()}
        onShuffle={() => onShuffle?.()}
        onRepeat={() => onRepeat?.()}
      />
    </div>

    <div class="liner-ui__volume">
      <LinerVolumePicker
        value={volume}
        size="sm"
        iconSize={22}
        showIcon={true}
        className="liner-ui__volume-picker"
        iconClassName="liner-ui__volume-icon"
        onVolumeChange={(gain) => onVolumeChange?.(gain)}
      />
    </div>
  </div>
</div>
