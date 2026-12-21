<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import { clamp, formatTime, rememberStyleTones } from "./themes.ts";
  import type { MochyLyricsInput, MochyOptions, MochyTrack } from "./types.ts";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    options,
    reducedMotion = false,
    isLandscape = false,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
    onClose,
  }: {
    track?: MochyTrack | null;
    queue?: MochyTrack[];
    queueIndex?: number;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    volume?: number;
    lyrics?: MochyLyricsInput | null;
    options: MochyOptions;
    reducedMotion?: boolean;
    isLandscape?: boolean;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onVolumeChange?: (volume: number) => void;
    onClose?: () => void;
  } = $props();

  type VideoPane = "lyrics" | "queue" | "menu" | "info" | null;
  let pane = $state<VideoPane>(null);
  let controlsShown = $state(true);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let paneEl = $state<HTMLElement | null>(null);
  let paneDragX = $state(0);
  let paneDragging = $state(false);
  let paneStartX = 0;
  let paneWidth = 360;
  let videoEl = $state<HTMLVideoElement | null>(null);
  let wholeVideo = $state(options.videoModeWholeVideo);
  let lastTrackId = $state("");
  let ambientReady = $state(false);

  const seed = $derived(`${track?.title ?? ""}:${track?.artist ?? ""}`);
  const tones = $derived(rememberStyleTones(seed));
  const duration = $derived(durationMs || track?.durationMs || 0);
  const progress = $derived(duration > 0 ? clamp(positionMs / duration, 0, 1) : 0);
  const ambientA = $derived(`hsl(${(seed.length * 47) % 360} 38% 26%)`);
  const ambientB = $derived(`hsl(${(seed.length * 47 + 110) % 360} 34% 18%)`);

  $effect(() => {
    wholeVideo = options.videoModeWholeVideo;
  });

  $effect(() => {
    if (track?.id === lastTrackId) return;
    lastTrackId = track?.id ?? "";
    ambientReady = false;
    const timer = setTimeout(() => {
      ambientReady = true;
    }, reducedMotion ? 0 : 1400);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const v = videoEl;
    if (!v) return;
    if (playing) void v.play().catch(() => undefined);
    else v.pause();
  });

  $effect(() => {
    const v = videoEl;
    if (!v) return;
    const target = positionMs / 1000;
    if (Number.isFinite(target) && Math.abs(v.currentTime - target) > 0.75) {
      try {
        v.currentTime = target;
      } catch {
        /* metadata not ready */
      }
    }
  });

  $effect(() => {
    scheduleHide();
    return () => {
      if (hideTimer) clearTimeout(hideTimer);
    };
  });

  function scheduleHide() {
    if (hideTimer) clearTimeout(hideTimer);
    if (!playing || pane) return;
    hideTimer = setTimeout(() => {
      hideTimer = null;
      controlsShown = false;
    }, 3500);
  }

  function touched() {
    controlsShown = true;
    scheduleHide();
  }

  function toggleControls() {
    controlsShown = !controlsShown;
    if (controlsShown) scheduleHide();
    else if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function openPane(next: VideoPane) {
    pane = pane === next ? null : next;
    paneDragX = 0;
    touched();
  }

  function skip(deltaMs: number) {
    const next = clamp(positionMs + deltaMs, 0, duration || positionMs + deltaMs);
    onSeek?.(next);
    touched();
  }

  function onPanePointerDown(event: PointerEvent) {
    if ((event.target as HTMLElement).closest("button, input")) return;
    paneDragging = true;
    paneStartX = event.clientX;
    paneWidth = paneEl?.getBoundingClientRect().width ?? 360;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function onPanePointerMove(event: PointerEvent) {
    if (!paneDragging) return;
    paneDragX = Math.max(0, event.clientX - paneStartX);
  }

  function onPanePointerUp(event: PointerEvent) {
    if (!paneDragging) return;
    paneDragging = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (paneDragX > paneWidth * 0.7) pane = null;
    paneDragX = 0;
  }

  function onVideoPointerUp(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (target.closest("button, input, .mochy-progress, .mochy-video__pane")) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width);
    if (x < 0.28) skip(-10000);
    else if (x > 0.72) skip(10000);
    else toggleControls();
  }
</script>

<div
  class="mochy-video"
  class:mochy-video--landscape={isLandscape}
  class:mochy-video--portrait-frame={!isLandscape}
  class:mochy-video--whole={wholeVideo}
  class:mochy-video--controls={controlsShown}
  class:mochy-video--pane={pane !== null}
  style:--mochy-accent={tones.accent}
  style:--video-ambient-a={ambientA}
  style:--video-ambient-b={ambientB}
  onpointermove={touched}
  onpointerdown={touched}
>
  <div class="mochy-video__stage">
    <div class="mochy-video__frame" onpointerup={onVideoPointerUp} role="presentation">
      <div class="mochy-video__ambient mochy-video__ambient--a" class:ready={ambientReady} aria-hidden="true"></div>
      <div class="mochy-video__ambient mochy-video__ambient--b" class:ready={ambientReady} aria-hidden="true"></div>
      <div class="mochy-video__media">
        {#if track?.videoUrl}
          <video bind:this={videoEl} src={track.videoUrl} poster={track.artwork} playsinline preload="metadata"></video>
        {:else}
          <div class="mochy-video__art-fill">
            {#if track?.artwork}
              <img src={track.artwork} alt="" draggable="false" />
            {:else}
              <MochyCover coverStyle="SQUARED" {track} size="100%" radius={0} />
            {/if}
          </div>
        {/if}
        <div class="mochy-video__scrim" class:dim={pane !== null}></div>
      </div>

      <header class="mochy-video__top">
        <div class="mochy-video__watermark" class:full={controlsShown}>
          <MochyCover coverStyle="SQUARED" {track} size="48px" radius={12} />
        </div>
        <div class="mochy-video__title-wrap">
          <button type="button" class="mochy-video__title-btn" onclick={() => { touched(); if (!controlsShown) controlsShown = true; else openPane("info"); }}>
            <strong>{track?.title ?? "Nothing playing"}</strong>
            <span>{track?.artist ?? "Unknown artist"}</span>
          </button>
        </div>
        <div class="mochy-video__top-actions">
          <button type="button" class="mochy-video__round" aria-label="Exit video mode" onclick={onClose}>
            <MochyIcon name="exitFullscreen" size={16} />
          </button>
          <button type="button" class="mochy-video__round" aria-label="Close" onclick={onClose}>
            <MochyIcon name="close" size={16} />
          </button>
        </div>
      </header>

      <div class="mochy-video__center">
        <button type="button" class="mochy-video__skip" aria-label="Back ten seconds" onclick={() => skip(-10000)}>
          <MochyIcon name="prev" size={22} />
          <em>10</em>
        </button>
        <button type="button" class="mochy-video__play" aria-label={playing ? "Pause" : "Play"} onclick={() => { onPlayPause?.(); touched(); }}>
          <MochyIcon name={playing ? "pause" : "play"} size={30} />
        </button>
        <button type="button" class="mochy-video__skip" aria-label="Forward ten seconds" onclick={() => skip(10000)}>
          <MochyIcon name="next" size={22} />
          <em>10</em>
        </button>
      </div>

      <div class="mochy-video__left-volume">
        <MochyIcon name={volume <= 0.01 ? "mute" : "volume"} size={18} />
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          aria-label="Volume"
          oninput={(event) => onVolumeChange?.(Number((event.currentTarget as HTMLInputElement).value))}
        />
      </div>

      <footer class="mochy-video__bottom">
        <button type="button" class="mochy-video__round mochy-video__chevron" aria-label="Video menu" onclick={() => openPane("menu")}>
          <MochyIcon name="chevronUp" size={18} />
        </button>
        <div class="mochy-video__seek">
          <MochyProgress
            {positionMs}
            durationMs={duration}
            {playing}
            variant="line"
            onSeek={(ms) => { onSeek?.(ms); touched(); }}
            {reducedMotion}
          />
          <div class="mochy-video__times">
            <span>{formatTime(positionMs)}</span>
            <span>-{formatTime(Math.max(0, duration - positionMs))}</span>
          </div>
        </div>
      </footer>

      {#if pane}
        <div class="mochy-video__pane-backdrop" onclick={() => (pane = null)} role="presentation"></div>
        <aside
          class="mochy-video__pane mochy-video__pane--{pane}"
          bind:this={paneEl}
          style:transform={`translateX(${paneDragX}px)`}
          aria-label={`Video ${pane}`}
          onpointerdown={onPanePointerDown}
          onpointermove={onPanePointerMove}
          onpointerup={onPanePointerUp}
          onpointercancel={onPanePointerUp}
        >
          <div class="mochy-video__pane-head">
            <span class="mochy-video__pane-grip" aria-hidden="true"></span>
            <h2>
              {pane === "lyrics" ? "Lyrics" : pane === "queue" ? "Queue" : pane === "menu" ? "Options" : "Song info"}
            </h2>
            <button type="button" class="mochy-video__round" aria-label="Close pane" onclick={() => (pane = null)}>
              <MochyIcon name="close" size={16} />
            </button>
          </div>

          {#if pane === "lyrics"}
            <div class="mochy-video__pane-body mochy-video__lyrics">
              <MochyLyrics {lyrics} {positionMs} {playing} {options} {reducedMotion} variant="pane" onSeek={onSeek} />
            </div>
          {:else if pane === "queue"}
            <div class="mochy-video__pane-body mochy-video__queue">
              {#each queue as item, index (item.id ?? `${item.title}:${index}`)}
                <button
                  type="button"
                  class="mochy-queue-row"
                  class:mochy-queue-row--active={index === queueIndex}
                  onclick={() => { onSelectTrack?.(index, item); touched(); }}
                >
                  <MochyCover coverStyle="SQUARED" track={item} size="42px" radius={10} />
                  <span class="mochy-queue-row__meta">
                    <span class="mochy-queue-row__title">{item.title}</span>
                    <span class="mochy-queue-row__artist">{item.artist ?? "Unknown artist"}</span>
                  </span>
                </button>
              {/each}
            </div>
          {:else if pane === "menu"}
            <div class="mochy-video__pane-body mochy-video__menu">
              <div class="mochy-video__song-row">
                <MochyCover coverStyle="SQUARED" {track} size="52px" radius={12} />
                <div>
                  <strong>{track?.title ?? "Nothing playing"}</strong>
                  <span>{track?.artist ?? "Unknown artist"}</span>
                </div>
              </div>
              <label class="mochy-video__toggle">
                <span>Play whole video</span>
                <input
                  type="checkbox"
                  checked={wholeVideo}
                  onchange={(event) => { wholeVideo = (event.currentTarget as HTMLInputElement).checked; touched(); }}
                />
              </label>
              <label class="mochy-video__toggle">
                <span>Lyrics in video</span>
                <input
                  type="checkbox"
                  checked={options.syncLyricsToVideo}
                  onchange={() => touched()}
                />
              </label>
              <button type="button" class="mochy-video__menu-row" onclick={() => openPane("lyrics")}>
                <MochyIcon name="lyrics" size={18} /><span>Lyrics pane</span>
              </button>
              <button type="button" class="mochy-video__menu-row" onclick={() => openPane("queue")}>
                <MochyIcon name="queue" size={18} /><span>Queue · {queue.length}</span>
              </button>
              <button type="button" class="mochy-video__menu-row" onclick={() => openPane("info")}>
                <MochyIcon name="info" size={18} /><span>Song info</span>
              </button>
            </div>
          {:else}
            <div class="mochy-video__pane-body mochy-video__info">
              <MochyCover coverStyle="SQUARED" {track} size="160px" radius={18} />
              <h3>{track?.title ?? "Nothing playing"}</h3>
              <p>{track?.artist ?? "Unknown artist"}</p>
              {#if track?.album}<p class="muted">{track.album}</p>{/if}
              <dl>
                <div><dt>Duration</dt><dd>{formatTime(duration)}</dd></div>
                <div><dt>Source</dt><dd>{track?.videoUrl ? "Video stream" : "Artwork / audio"}</dd></div>
                <div><dt>Return style</dt><dd>{options.videoModeReturnStyle}</dd></div>
              </dl>
            </div>
          {/if}
        </aside>
      {/if}
    </div>
  </div>
</div>
