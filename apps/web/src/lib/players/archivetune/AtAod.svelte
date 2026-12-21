<script lang="ts">
  import AtIcons from "./AtIcons.svelte";
  import type {
    ArchiveTuneCustomizationState,
    ArchiveTuneTrack,
  } from "./index.ts";

  let {
    track,
    isPlaying = false,
    isLoading = false,
    positionMs = 0,
    durationMs = 0,
    lyricText = "",
    artworkColor = "#ffffff",
    settings,
    onPlayPause,
    onNext,
    onPrevious,
    onSeek,
    onSeekFinished,
    onExit,
  }: {
    track: ArchiveTuneTrack | null;
    isPlaying?: boolean;
    isLoading?: boolean;
    positionMs?: number;
    durationMs?: number;
    lyricText?: string;
    artworkColor?: string;
    settings: ArchiveTuneCustomizationState;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrevious?: () => void;
    onSeek?: (ms: number) => void;
    onSeekFinished?: () => void;
    onExit?: () => void;
  } = $props();

  let now = $state(new Date());
  let isLocked = $state(Boolean(settings.aodTouchLockEnabled));
  let lockedAtLock = $state(false);
  let dimmed = $state(false);
  let held = $state(false);
  let holdProgress = $state(0);
  let slideStartY = $state(0);
  let slideDelta = $state(0);
  let scratchPosition = $state<number | null>(null);
  let sliderEl: HTMLDivElement | undefined = $state();
  let holdTimer: ReturnType<typeof setInterval> | undefined;
  let lastInteraction = 0;

  $effect(() => {
    isLocked = Boolean(settings.aodTouchLockEnabled);
  });

  $effect(() => {
    const tick = setInterval(() => {
      now = new Date();
      if (Date.now() - lastInteraction > 30000) dimmed = true;
    }, 10000);
    return () => clearInterval(tick);
  });

  const accent = $derived(settings.aodAccentStyle === "THEME" ? artworkColor : "#ffffff");
  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const DISPLAY_POSITION = $derived(scratchPosition ?? positionMs);
  const PROGRESS = $derived(DURATION > 0 ? Math.max(0, Math.min(1, DISPLAY_POSITION / DURATION)) : 0);
  const TEXT_ALIGN = $derived(
    settings.aodTextAlignment === "START" ? "left" : settings.aodTextAlignment === "END" ? "right" : "center",
  );
  const ALIGN_ITEMS = $derived(
    settings.aodTextAlignment === "START" ? "flex-start" : settings.aodTextAlignment === "END" ? "flex-end" : "center",
  );
  const ALBUM_TITLE = $derived(
    typeof track?.album === "string" ? track.album : (track?.album?.title ?? ""),
  );
  const ARTIST_TEXT = $derived(
    track?.artists?.length ? track.artists.map((a) => a.name).join(", ") : (track?.artist ?? ""),
  );
  const ARTWORK = $derived(track?.artworkUrl ?? track?.thumbnail ?? "");

  const BOTTOM_PAD = $derived(settings.aodContentPosition === "TOP" ? "auto" : "32px");
  const TOP_PAD = $derived(settings.aodContentPosition === "BOTTOM" ? "auto" : "56px");

  function resetInteraction() {
    lastInteraction = Date.now();
    dimmed = false;
  }

  function commitSeek(ms: number) {
    scratchPosition = null;
    onSeekFinished?.();
    onSeek?.(Math.max(0, Math.min(DURATION, Math.round(ms))));
  }

  function seekFraction(event: PointerEvent): number {
    if (!sliderEl) return 0;
    const rect = sliderEl.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }

  function sliderDown(event: PointerEvent) {
    if (DURATION <= 0) return;
    resetInteraction();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    scratchPosition = seekFraction(event) * DURATION;
  }
  function sliderMove(event: PointerEvent) {
    if (scratchPosition == null) return;
    scratchPosition = seekFraction(event) * DURATION;
  }
  function sliderUp(event: PointerEvent) {
    if (scratchPosition == null) return;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    commitSeek(seekFraction(event) * DURATION);
  }

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function clockHour(): string {
    return now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  function clockParts(): [string, string] {
    const text = clockHour();
    return [text.slice(0, 2), text.slice(3)];
  }

  function startHold(event: PointerEvent) {
    if (settings.aodUnlockMethod !== "HOLD" || !isLocked) return;
    held = true;
    holdProgress = 0;
    const started = Date.now();
    clearInterval(holdTimer);
    holdTimer = setInterval(() => {
      holdProgress = Math.min(1, (Date.now() - started) / 900);
      if (holdProgress >= 1) {
        endHold();
        isLocked = false;
      }
    }, 30);
  }
  function endHold() {
    held = false;
    holdProgress = 0;
    clearInterval(holdTimer);
    holdTimer = undefined;
  }

  function slideDown(event: PointerEvent) {
    if (!isLocked || settings.aodUnlockMethod !== "SLIDE") return;
    slideStartY = event.clientY;
    slideDelta = 0;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }
  function slideMove(event: PointerEvent) {
    if (slideStartY === 0) return;
    slideDelta = Math.max(0, slideStartY - event.clientY);
    if (slideDelta > 110) {
      isLocked = false;
      slideStartY = 0;
      slideDelta = 0;
    }
  }
  function slideUp() {
    slideStartY = 0;
    slideDelta = 0;
  }
</script>

<div
  class="at-aod at-aod-bg-{settings.aodBackgroundStyle}"
  class:at-aod-dimmed={dimmed}
  data-accent-style={settings.aodAccentStyle}
  data-clock-style={settings.aodClockStyle}
  style={`--at-aod-accent:${accent};--at-aod-hpad:${settings.aodHorizontalPadding}px;--at-aod-vspace:${settings.aodVerticalSpacing}px;--at-aod-intensity:${settings.aodAmbientIntensity};`}
  onpointerdown={resetInteraction}
>
  <div class="at-aod-glow" aria-hidden="true"></div>
  {#if ARTWORK}
    <div class="at-aod-art-backdrop" style={`background-image:url("${ARTWORK}")`} aria-hidden="true"></div>
  {/if}

  {#if settings.aodShowExitButton && !isLocked}
    <button type="button" class="at-aod-exit" onclick={() => { resetInteraction(); onExit?.(); }} aria-label="Exit always-on display">
      <AtIcons name="close" size={22} />
    </button>
  {/if}

  <div
    class="at-aod-content"
    class:at-aod-pos-top={settings.aodContentPosition === "TOP"}
    class:at-aod-pos-center={settings.aodContentPosition === "CENTER"}
    class:at-aod-pos-bottom={settings.aodContentPosition === "BOTTOM"}
    style={`--at-aod-align:${TEXT_ALIGN};--at-aod-items:${ALIGN_ITEMS};`}
  >
    {#if settings.aodShowClock}
      <div class="at-aod-clock" aria-label={`Current time ${clockHour()}`}>
        {#if settings.aodClockStyle === "PIXEL_STACKED"}
          {@const parts = clockParts()}
          <span class="at-aod-clock-stack"><span>{parts[0]}</span><span>{parts[1]}</span></span>
        {:else}
          <span>{clockHour()}</span>
        {/if}
        {#if settings.aodShowBattery}
          <span class="at-aod-battery" aria-hidden="true"><i></i></span>
        {/if}
      </div>
    {/if}

    {#if settings.aodShowThumbnail && (!isLocked || !settings.aodTouchLockEnabled) && ARTWORK}
      <div
        class="at-aod-art-wrap"
        class:at-aod-art-glow={settings.aodArtworkGlow}
        style={`--at-aod-art-size:${settings.aodThumbnailSize}px;--at-aod-rot:${settings.aodThumbnailRotation}deg;`}
      >
        <img
          class="at-aod-art at-shape-{settings.aodThumbnailShape}"
          src={ARTWORK}
          alt={track?.title ?? "Artwork"}
          draggable="false"
        />
      </div>
    {/if}

    <div class="at-aod-meta">
      <div class:at-marquee={settings.aodMarqueeTitles} class="at-aod-title" style={`--at-aod-lines:${settings.aodTitleMaxLines};`}>
        {track?.title ?? "Nothing playing"}
      </div>
      {#if settings.aodShowArtist && ARTIST_TEXT}
        <div class="at-aod-artist">{ARTIST_TEXT}</div>
      {/if}
      {#if settings.aodShowLyricTicker && !isLocked && lyricText && !dimmed}
        <div class="at-aod-lyric" style={`color:${accent}`}>{lyricText}</div>
      {/if}
      {#if settings.aodShowAlbum && ALBUM_TITLE}
        <div class="at-aod-album">{ALBUM_TITLE}</div>
      {/if}
    </div>

    {#if settings.aodShowProgress && !dimmed && DURATION > 0}
      <div class="at-aod-progress">
        <div
          class="at-aod-slider"
          bind:this={sliderEl}
          role="slider"
          tabindex="0"
          aria-label="Seek"
          aria-valuemin="0"
          aria-valuemax={DURATION}
          aria-valuenow={Math.round(DISPLAY_POSITION)}
          onpointerdown={sliderDown}
          onpointermove={sliderMove}
          onpointerup={sliderUp}
          onpointercancel={sliderUp}
          onkeydown={(e) => {
            if (e.key === "ArrowRight") { e.preventDefault(); commitSeek(positionMs + 5000); }
            if (e.key === "ArrowLeft") { e.preventDefault(); commitSeek(positionMs - 5000); }
          }}
        >
          <div class="at-aod-slider-track">
            <div class="at-aod-slider-fill" style={`width:${(PROGRESS * 100).toFixed(2)}%`}></div>
            <div class="at-aod-slider-thumb" style={`left:${(PROGRESS * 100).toFixed(2)}%`}></div>
          </div>
        </div>
        {#if settings.aodShowTimeLabels}
          <div class="at-aod-times">
            <span>{formatTime(DISPLAY_POSITION)}</span>
            <span>{formatTime(DURATION)}</span>
          </div>
        {/if}
      </div>
    {/if}

    {#if settings.aodShowControls && !dimmed && !isLocked}
      <div class="at-aod-controls at-aod-controls-{settings.aodControlStyle}" style={`--at-aod-control:${settings.aodControlSize}px;`}>
        <button type="button" class="at-aod-skip" onclick={() => { resetInteraction(); onPrevious?.(); }} aria-label="Previous">
          <AtIcons name="prev" size={settings.aodControlSize * 0.46} />
        </button>
        <button type="button" class="at-aod-play" onclick={() => { resetInteraction(); onPlayPause?.(); }} aria-label={isPlaying ? "Pause" : "Play"}>
          {#if isLoading}
            <span class="at-spinner"></span>
          {:else}
            <AtIcons name={isPlaying ? "pause" : "play"} size={settings.aodControlSize * 0.52} />
          {/if}
        </button>
        <button type="button" class="at-aod-skip" onclick={() => { resetInteraction(); onNext?.(); }} aria-label="Next">
          <AtIcons name="next" size={settings.aodControlSize * 0.46} />
        </button>
      </div>
    {/if}

    {#if !isLocked}
      <button
        type="button"
        class="at-aod-lock-btn"
        onclick={() => { resetInteraction(); isLocked = true; lockedAtLock = true; }}
        aria-label="Lock AOD touch"
      >
        <AtIcons name="collapse" size={16} /> Slide to lock
      </button>
    {/if}
  </div>

  {#if isLocked}
    <div class="at-aod-unlock" aria-label="Unlock always-on display">
      <div class="at-aod-unlock-hint">
        <AtIcons name="expand" size={22} />
        <span>{settings.aodUnlockMethod === "HOLD" ? "Hold to unlock" : "Slide up to unlock"}</span>
      </div>
      <button
        type="button"
        class="at-aod-unlock-handle"
        class:at-aod-holding={held}
        aria-label={settings.aodUnlockMethod === "HOLD" ? "Hold to unlock" : "Slide up to unlock"}
        onpointerdown={(e) => (settings.aodUnlockMethod === "HOLD" ? startHold(e) : slideDown(e))}
        onpointermove={slideMove}
        onpointerup={endHold}
        onpointercancel={endHold}
        onpointerleave={endHold}
        style={settings.aodUnlockMethod === "HOLD" ? `--at-hold:${holdProgress}` : `--at-slide:${slideDelta}px`}
      >
        <span class="at-aod-unlock-fill"></span>
        <AtIcons name={settings.aodUnlockMethod === "HOLD" ? "aod" : "expand"} size={24} />
      </button>
    </div>
  {/if}
</div>
