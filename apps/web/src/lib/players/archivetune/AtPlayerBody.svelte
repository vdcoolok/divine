<script lang="ts">
  import AtIcons from "./AtIcons.svelte";
  import AtSlider from "./AtSlider.svelte";
  import type {
    ArchiveTuneCustomizationState,
    ArchiveTunePalette,
    ArchiveTuneRepeatMode,
    ArchiveTuneTrack,
  } from "./index.ts";

  let {
    track,
    artworkUrl = "",
    isPlaying = false,
    isLoading = false,
    playbackState = "ready",
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    isLiked = false,
    shuffleEnabled = false,
    repeatMode = "OFF",
    sleepTimerEnabled = false,
    sleepTimerTimeLeftMs = 0,
    settings,
    palette,
    wide = false,
    compact = false,
    viewportWidth = 390,
    currentLyric = "",
    nextLyric = "",
    currentLineProgress = 0,
    showSettings = false,
    hasLyrics = false,
    queueLength = 0,
    queueIndex = 0,
    reducedMotion = false,
    onPlayPause,
    onNext,
    onPrevious,
    onScrub,
    onCommit,
    onVolumeChange,
    onToggleLike,
    onToggleShuffle,
    onCycleRepeat,
    onOpenLyrics,
    onOpenQueue,
    onOpenMenu,
    onOpenAod,
    onCollapse,
    onShare,
    onAddToPlaylist,
    onSleepTimer,
    onSelectTrack,
  }: {
    track: ArchiveTuneTrack | null;
    artworkUrl?: string;
    isPlaying?: boolean;
    isLoading?: boolean;
    playbackState?: "idle" | "buffering" | "ready" | "ended";
    positionMs?: number;
    durationMs?: number;
    volume?: number;
    isLiked?: boolean;
    shuffleEnabled?: boolean;
    repeatMode?: ArchiveTuneRepeatMode;
    sleepTimerEnabled?: boolean;
    sleepTimerTimeLeftMs?: number;
    settings: ArchiveTuneCustomizationState;
    palette: ArchiveTunePalette;
    wide?: boolean;
    compact?: boolean;
    viewportWidth?: number;
    currentLyric?: string;
    nextLyric?: string;
    currentLineProgress?: number;
    showSettings?: boolean;
    hasLyrics?: boolean;
    queueLength?: number;
    queueIndex?: number;
    reducedMotion?: boolean;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrevious?: () => void;
    onScrub?: (ms: number) => void;
    onCommit?: (ms: number) => void;
    onVolumeChange?: (v: number) => void;
    onToggleLike?: () => void;
    onToggleShuffle?: () => void;
    onCycleRepeat?: () => void;
    onOpenLyrics?: () => void;
    onOpenQueue?: () => void;
    onOpenMenu?: () => void;
    onOpenAod?: () => void;
    onCollapse?: () => void;
    onShare?: () => void;
    onAddToPlaylist?: () => void;
    onSleepTimer?: () => void;
    onSelectTrack?: (index: number, track: ArchiveTuneTrack) => void;
  } = $props();

  const DESIGN = $derived(settings.designStyle);
  const CLASSIC = $derived(["V1", "V2", "V3", "V4", "V5", "V6"].includes(DESIGN));
  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const ALBUM_TITLE = $derived(
    typeof track?.album === "string" ? track.album : (track?.album?.title ?? ""),
  );
  const ARTISTS = $derived(
    track?.artists?.length ? track.artists.map((a) => a.name).join(", ") : (track?.artist ?? ""),
  );
  const TITLE = $derived(track?.title ?? "Nothing playing");
  const CAN_PREV = $derived(queueIndex > 0 || positionMs > 3000 || true);
  const CAN_NEXT = $derived(queueLength === 0 || queueIndex < queueLength - 1 || true);
  const CODEc_LABEL = $derived(track?.source ? String(track.source).replace(/[_-]/g, " ").toUpperCase() : "LOSSLESS");
  const ART_FALLBACK = $derived(!artworkUrl);
  const MOTION_OFF = $derived(reducedMotion || settings.reduceAnimation);

  const fg = $derived(
    ["V7", "V8"].includes(DESIGN) ? "#ffffff" : palette.onField,
  );
  const accent = $derived(palette.accent);
  const ERROR = "#ffb4ab";
  const controlBg = $derived(settings.buttonsStyle === "SECONDARY" ? palette.secondary : fg);
  const controlFg = $derived(settings.buttonsStyle === "SECONDARY" ? palette.onField : palette.field);
  const V4_SCALE = $derived(
    Math.max(0.6, Math.min(1, ((((viewportWidth - 64 - 88 - 40) / 2) - 12) / 102))),
  );
  const V2_W = $derived(Math.max(1, viewportWidth));
  const V2_H = $derived(V2_W / 6);
  const V2_PLAY_W = $derived(V2_H * 1.6);
  const V2_SIDE_H = $derived(V2_H * 0.8);
  const V2_SIDE_W = $derived(V2_SIDE_H * 1.3);
  const QPAD = $derived.by(() => {
    if (DESIGN === "V5" || DESIGN === "V11") return 0;
    if (DESIGN === "V9") return 88 + (settings.showCodecOnPlayer ? 24 : 0) + (sleepTimerEnabled ? 42 : 0);
    if (DESIGN === "V10") {
      if (wide) return 0;
      return settings.showCodecOnPlayer ? 94 : 78;
    }
    if (DESIGN === "V7") return 72;
    return settings.showCodecOnPlayer ? 88 : 64;
  });
  const FOOTER_SHOWN = $derived.by(() => {
    if (DESIGN === "V5" || DESIGN === "V11") return false;
    if (wide && DESIGN !== "V9") return false;
    return true;
  });
  const DEVICE_NAME = "This device";
  const SOURCE_TITLE = $derived(
    track?.source ? String(track.source).replace(/[_-]/g, " ") : "Now playing",
  );
  const V4_STYLE = $derived(
    `--at-v4-small:${(46 * V4_SCALE).toFixed(1)}px;--at-v4-large:${(56 * V4_SCALE).toFixed(1)}px;--at-v4-gap:${(12 * V4_SCALE).toFixed(1)}px;--at-v4-sradius:${(16 * V4_SCALE).toFixed(1)}px;--at-v4-lradius:${(18 * V4_SCALE).toFixed(1)}px;`,
  );

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function seekTo(ms: number) {
    onCommit?.(Math.max(0, Math.min(DURATION, Math.round(ms))));
  }

  function volumeFraction(event: PointerEvent): number {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }

  function repeatLabel(): string {
    return repeatMode === "ONE" ? "Repeat one" : repeatMode === "ALL" ? "Repeat all" : "Repeat off";
  }
</script>

{#snippet artworkImg(cls: string)}
  <div class="at-art {cls}">
    {#if artworkUrl}
      <img src={artworkUrl} alt={track?.title ?? "Cover artwork"} draggable="false" />
    {:else}
      <div class="at-art-fallback" aria-hidden="true"><AtIcons name="music" size={44} /></div>
    {/if}
  </div>
{/snippet}

{#snippet titleBlock(align: "left" | "center" = "left", size: "sm" | "md" | "lg" = "md")}
  <div class="at-meta at-meta-{align} at-meta-{size}">
    <div class="at-title-row">
      <div class="at-title" title={TITLE}>
        {TITLE}
        {#if track?.explicit}<span class="at-explicit" aria-label="Explicit">E</span>{/if}
      </div>
    </div>
    <button type="button" class="at-artist" onclick={() => {}}>{ARTISTS || "Unknown artist"}</button>
  </div>
{/snippet}

{#snippet volumeBar(color: string)}
  {#if settings.showVolumeBar}
    <div class="at-volume" style={`--at-vol-color:${color};`}>
      <button type="button" class="at-volume-icon" onclick={() => onVolumeChange?.(volume > 0 ? 0 : 1)} aria-label={volume > 0 ? "Mute" : "Unmute"}>
        <AtIcons name={volume <= 0.001 ? "volume-off" : volume < 0.5 ? "volume-low" : "volume-high"} size={20} />
      </button>
      <div
        class="at-volume-track"
        role="slider"
        tabindex="0"
        aria-label="Volume"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(volume * 100)}
        onpointerdown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          onVolumeChange?.(volumeFraction(e));
        }}
        onpointermove={(e) => { if (e.buttons === 1) onVolumeChange?.(volumeFraction(e)); }}
        onkeydown={(e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); onVolumeChange?.(Math.min(1, volume + 0.05)); }
          if (e.key === "ArrowLeft") { e.preventDefault(); onVolumeChange?.(Math.max(0, volume - 0.05)); }
        }}
      >
        <div class="at-volume-fill" style={`width:${(volume * 100).toFixed(1)}%`}></div>
      </div>
      <button type="button" class="at-volume-icon" onclick={() => onVolumeChange?.(1)} aria-label="Maximum volume">
        <AtIcons name="volume-high" size={20} />
      </button>
    </div>
  {/if}
{/snippet}

{#snippet classicSlider(color: string, inactive: string, compactRow: boolean = false)}
  <div class="at-classic-slider">
    <AtSlider
      valueMs={positionMs}
      durationMs={DURATION}
      isPlaying={isPlaying}
      sliderStyle={settings.sliderStyle}
      activeColor={color}
      inactiveColor={inactive}
      compact={compactRow}
      onScrub={onScrub}
      onCommit={(ms) => seekTo(ms)}
    />
  </div>
  <div class="at-times" style={`color:${color};`}>
    <span>{formatTime(positionMs)}</span>
    {#if DESIGN === "V7" && settings.showCodecOnPlayer}
      <span class="at-codec"><AtIcons name="music" size={14} /> {CODEc_LABEL}</span>
    {:else}
      <span></span>
    {/if}
    <span>{DESIGN === "V7" ? `-${formatTime(Math.max(0, DURATION - positionMs))}` : formatTime(DURATION)}</span>
  </div>
{/snippet}

{#snippet playButton(sizeCls: string, bg: string, fgColor: string, radius: string = "50%", iconSize: number = 30)}
  <button
    type="button"
    class="at-playbtn {sizeCls}"
    style={`--at-play-bg:${bg};--at-play-fg:${fgColor};--at-play-radius:${radius};`}
    onclick={() => onPlayPause?.()}
    aria-label={isPlaying ? "Pause" : "Play"}
  >
    {#if isLoading || playbackState === "buffering"}
      <span class="at-spinner" style={`border-color:${fgColor} transparent ${fgColor} transparent;`}></span>
    {:else}
      <AtIcons name={isPlaying ? "pause" : "play"} size={iconSize} />
    {/if}
  </button>
{/snippet}

{#snippet skipButton(dir: "prev" | "next", sizeCls: string, color: string, circular: boolean = false, filled: boolean = false, iconSize: number = 28)}
  <button
    type="button"
    class="at-skipbtn {sizeCls}"
    class:at-skip-circular={circular}
    class:at-skip-filled={filled}
    style={`--at-skip-color:${color};`}
    onclick={() => (dir === "prev" ? onPrevious?.() : onNext?.())}
    aria-label={dir === "prev" ? "Previous" : "Next"}
  >
    <AtIcons name={dir} size={iconSize} />
  </button>
{/snippet}

{#snippet modeButton(kind: "shuffle" | "repeat", styleName: string, active: boolean, color: string, iconSize: number = 20)}
  <button
    type="button"
    class="at-modebtn {styleName}"
    class:at-modebtn-on={active}
    style={`--at-mode-color:${color};`}
    onclick={() => (kind === "shuffle" ? onToggleShuffle?.() : onCycleRepeat?.())}
    aria-label={kind === "shuffle" ? "Shuffle" : repeatLabel()}
    aria-pressed={active}
  >
    <AtIcons name={kind === "shuffle" ? "shuffle" : repeatMode === "ONE" ? "repeat-one" : "repeat"} size={iconSize} />
  </button>
{/snippet}

{#snippet classicActions(kind: "V1" | "V2" | "V3" | "V4" | "V6", color: string)}
  {#if kind === "V1"}
    <div class="at-actions at-actions-v1">
      <button type="button" class="at-action-circle at-action-v1-circle" style={`background:${controlBg};color:${controlFg};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={24} /></button>
      <button type="button" class="at-action-circle at-action-v1-circle" style={`background:${controlBg};color:${controlFg};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={24} /></button>
    </div>
  {:else if kind === "V2"}
    <div class="at-actions at-actions-v2">
      <button type="button" class="at-action-v2 at-action-v2-share" style={`background:${controlBg};color:${controlFg};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={24} /></button>
      <button type="button" class="at-action-v2 at-action-v2-fav" style={`background:${controlBg};color:${controlFg};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={24} /></button>
    </div>
  {:else if kind === "V3"}
    <div class="at-actions at-actions-v3">
      <button type="button" class="at-action-soft" style={`color:${color};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={20} /></button>
      <button type="button" class="at-action-soft" class:at-liked={isLiked} style={`color:${isLiked ? ERROR : color};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
    </div>
  {:else if kind === "V4"}
    <div class="at-actions at-actions-v4">
      <button type="button" class="at-action-card" style={`background:color-mix(in srgb,${color} 12%,transparent);color:${color};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={22} /></button>
      <button type="button" class="at-action-card" class:at-liked={isLiked} style={`background:${isLiked ? `color-mix(in srgb,${ERROR} 25%,transparent)` : `color-mix(in srgb,${color} 12%,transparent)`};color:${isLiked ? ERROR : color};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={22} /></button>
      <button type="button" class="at-action-card" style={`background:color-mix(in srgb,${color} 12%,transparent);color:${color};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={22} /></button>
    </div>
  {:else if kind === "V6"}
    <div class="at-actions at-actions-v6">
      <button type="button" class="at-action-v6-share" style={`color:${color};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={20} /></button>
      <button type="button" class="at-action-v6-fav" class:at-liked={isLiked} style={`color:${isLiked ? ERROR : color};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
      <button type="button" class="at-action-v6-more" style={`color:${color};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={20} /></button>
    </div>
  {/if}
{/snippet}

{#snippet classicControls(kind: "V1" | "V2" | "V3" | "V4" | "V6", color: string)}
  {#if kind === "V1"}
    <div class="at-transport at-transport-v1">
      <button type="button" class="at-v1-side" style={`color:${color};opacity:${repeatMode === "OFF" ? 0.5 : 1};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={24} /></button>
      <button type="button" class="at-v1-side" style={`color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={24} /></button>
      <button type="button" class="at-playbtn at-play-72" style={`--at-play-bg:${controlBg};--at-play-fg:${controlFg};--at-play-radius:${isPlaying ? "24px" : "36px"};`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading || playbackState === "buffering"}<span class="at-spinner" style={`border-color:${controlFg} transparent ${controlFg} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={36} />{/if}
      </button>
      <button type="button" class="at-v1-side" style={`color:${color};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={24} /></button>
      <button type="button" class="at-v1-side" style={`color:${isLiked ? ERROR : color};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={24} /></button>
    </div>
  {:else if kind === "V2"}
    <div class="at-transport at-transport-v2">
      <button type="button" class="at-v2-side" style={`width:${V2_SIDE_W}px;height:${V2_SIDE_H}px;background:${controlBg};color:${controlFg};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={32} /></button>
      <button type="button" class="at-v2-side" style={`width:${V2_PLAY_W}px;height:${V2_H}px;border-radius:32px;background:${controlBg};color:${controlFg};`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading || playbackState === "buffering"}<span class="at-spinner" style={`border-color:${controlFg} transparent ${controlFg} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={42} />{/if}
      </button>
      <button type="button" class="at-v2-side" style={`width:${V2_SIDE_W}px;height:${V2_SIDE_H}px;background:${controlBg};color:${controlFg};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={32} /></button>
    </div>
  {:else if kind === "V3"}
    <div class="at-transport at-transport-v3">
      <button type="button" class="at-v3-btn at-v3-shuffle" style={`color:${color};opacity:${shuffleEnabled ? 1 : 0.4};`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={22} /></button>
      <button type="button" class="at-v3-btn at-v3-skip" style={`color:color-mix(in srgb,${color} 90%,transparent);`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={26} /></button>
      <button type="button" class="at-playbtn at-play-70" style={`--at-play-bg:${controlBg};--at-play-fg:${controlFg};`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading || playbackState === "buffering"}<span class="at-spinner" style={`border-color:${controlFg} transparent ${controlFg} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={34} />{/if}
      </button>
      <button type="button" class="at-v3-btn at-v3-skip" style={`color:color-mix(in srgb,${color} 90%,transparent);`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={26} /></button>
      <button type="button" class="at-v3-btn at-v3-shuffle" style={`color:${color};opacity:${repeatMode === "OFF" ? 0.4 : 1};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={22} /></button>
    </div>
  {:else if kind === "V4"}
    <div class="at-transport at-transport-v4">
      <div class="at-v4-side at-v4-side-left">
        <button type="button" class="at-v4-small" style={`background:color-mix(in srgb,${color} ${shuffleEnabled ? "20%" : "8%"},transparent);color:color-mix(in srgb,${color} ${shuffleEnabled ? "100%" : "60%"},transparent);`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={Math.round(22 * V4_SCALE)} /></button>
        <span class="at-v4-gap"></span>
        <button type="button" class="at-v4-large" style={`background:color-mix(in srgb,${color} 15%,transparent);color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={Math.round(28 * V4_SCALE)} /></button>
      </div>
      <button type="button" class="at-playbtn at-play-88" style={`--at-play-bg:${controlBg};--at-play-fg:${controlFg};--at-play-radius:${isPlaying ? "28px" : "44px"};`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading || playbackState === "buffering"}<span class="at-spinner" style={`border-color:${controlFg} transparent ${controlFg} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={44} />{/if}
      </button>
      <div class="at-v4-side at-v4-side-right">
        <button type="button" class="at-v4-large" style={`background:color-mix(in srgb,${color} 15%,transparent);color:${color};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={Math.round(28 * V4_SCALE)} /></button>
        <span class="at-v4-gap"></span>
        <button type="button" class="at-v4-small" style={`background:color-mix(in srgb,${color} ${repeatMode !== "OFF" ? "20%" : "8%"},transparent);color:color-mix(in srgb,${color} ${repeatMode !== "OFF" ? "100%" : "60%"},transparent);`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={Math.round(22 * V4_SCALE)} /></button>
      </div>
    </div>
  {:else if kind === "V6"}
    <div class="at-v6-wrap" style={`color:${color};`}>
      <div class="at-v6-surface">
        <div class="at-v6-row">
          <button type="button" class="at-v6-skip at-v6-prev" style={`--at-v6-secondary:${palette.secondary};--at-v6-on-secondary:${palette.onField};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={28} /></button>
          <div class="at-v6-mid">
            <button type="button" class="at-playbtn" style={`width:88px;height:80px;--at-play-bg:${controlBg};--at-play-fg:${controlFg};--at-play-radius:28px;`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
              {#if isLoading || playbackState === "buffering"}<span class="at-spinner" style={`border-color:${controlFg} transparent ${controlFg} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={44} />{/if}
            </button>
          </div>
          <button type="button" class="at-v6-skip at-v6-next" style={`--at-v6-secondary:${palette.secondary};--at-v6-on-secondary:${palette.onField};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={28} /></button>
        </div>
      </div>
      <div class="at-v6-mode-row">
        <button type="button" class="at-v6-mode" style={`background:${shuffleEnabled ? accent : `color-mix(in srgb,${color} 8%,transparent)`};color:${shuffleEnabled ? palette.onAccent : `color-mix(in srgb,${color} 50%,transparent)`};`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={20} /></button>
        <button type="button" class="at-v6-mode" style={`background:${repeatMode !== "OFF" ? accent : `color-mix(in srgb,${color} 8%,transparent)`};color:${repeatMode !== "OFF" ? palette.onAccent : `color-mix(in srgb,${color} 50%,transparent)`};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={20} /></button>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet queueFooter(kind: "V1" | "V2" | "V3" | "V4" | "V6" | "V7" | "V8" | "V9" | "V10")}
  <div
    class={`at-qfooter at-qfooter-${kind === "V6" ? "v4" : kind.toLowerCase()}`}
    style={["V7", "V8"].includes(kind) ? "color:#ffffff;" : ""}
  >
    {#if kind !== "V7" && settings.showCodecOnPlayer}
      <div class="at-qcodec">{CODEc_LABEL}</div>
    {/if}
    {#if kind === "V1"}
      <div class="at-qrow">
        <button type="button" class="at-qtext" onclick={() => onOpenQueue?.()}><AtIcons name="queue" size={20} /><span>Queue</span></button>
        <button type="button" class="at-qtext at-qw12" onclick={() => onSleepTimer?.()}>
          <AtIcons name="bedtime" size={20} /><span>{sleepTimerEnabled ? formatTime(sleepTimerTimeLeftMs) : "Sleep timer"}</span>
        </button>
        <button type="button" class="at-qtext" onclick={() => onOpenLyrics?.()}><AtIcons name="lyrics" size={20} /><span>Lyrics</span></button>
      </div>
    {:else if kind === "V2"}
      <div class="at-qrow">
        <button type="button" class="at-qsquare at-qs-left" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={24} /></button>
        <button type="button" class="at-qsquare at-qs-round" onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
          {#if sleepTimerEnabled}<span class="at-q2time">{formatTime(sleepTimerTimeLeftMs)}</span>{:else}<AtIcons name="bedtime" size={24} />{/if}
        </button>
        <button type="button" class="at-qsquare at-qs-round" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={24} /></button>
        <button type="button" class="at-qsquare at-qs-right" onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()} style={`opacity:${repeatMode === "OFF" ? 0.5 : 1};`}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={24} /></button>
        <span class="at-qspacer"></span>
        <button type="button" class="at-qmenu" style={`background:${controlBg};color:${controlFg};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={24} /></button>
      </div>
    {:else if kind === "V3"}
      <div class="at-qrow">
        <button type="button" class="at-qtext3" onclick={() => onOpenQueue?.()}><AtIcons name="queue" size={18} /><span>Queue</span></button>
        <button type="button" class="at-qtext3" onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
          {#if sleepTimerEnabled}<span class="at-q3time">{formatTime(sleepTimerTimeLeftMs)}</span>{:else}<AtIcons name="bedtime" size={18} />{/if}
        </button>
        <button type="button" class="at-qtext3" onclick={() => onOpenLyrics?.()}><AtIcons name="lyrics" size={18} /><span>Lyrics</span></button>
        <button type="button" class="at-qmenu3" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={18} /></button>
      </div>
    {:else if kind === "V4" || kind === "V6"}
      <div class="at-qrow">
        <button type="button" class="at-qpill" onclick={() => onOpenQueue?.()}><AtIcons name="queue" size={22} /><span>Queue</span></button>
        <button type="button" class="at-qsleep" class:at-on={sleepTimerEnabled} onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
          {#if sleepTimerEnabled}{formatTime(sleepTimerTimeLeftMs)}{:else}<AtIcons name="bedtime" size={22} />{/if}
        </button>
        <button type="button" class="at-qpill" onclick={() => onOpenLyrics?.()}><AtIcons name="lyrics" size={22} /><span>Lyrics</span></button>
      </div>
    {:else if kind === "V7"}
      <div class="at-qrow">
        <button type="button" class="at-q7btn" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={24} /></button>
        <div class="at-q7center">
          <button type="button" class="at-q7btn" onclick={() => onShare?.()} aria-label={DEVICE_NAME}><AtIcons name="output" size={24} /></button>
          <span class="at-q7div" aria-hidden="true"></span>
          <button type="button" class="at-q7btn" onclick={() => onOpenMenu?.()} aria-label="Music together"><AtIcons name="person" size={23} /></button>
        </div>
        <button type="button" class="at-q7btn" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={25} /></button>
      </div>
      <div class="at-qdevice-label">{DEVICE_NAME}</div>
    {:else if kind === "V8"}
      <div class="at-qrow">
        <div class="at-q8left">
          <button type="button" class="at-qround" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={22} /></button>
          <button type="button" class="at-qround" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={22} /></button>
          <button type="button" class="at-qround" class:at-on={sleepTimerEnabled} onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
            <AtIcons name="bedtime" size={22} />{#if sleepTimerEnabled}<span>{formatTime(sleepTimerTimeLeftMs)}</span>{/if}
          </button>
        </div>
        <button type="button" class="at-qdevice" onclick={() => onShare?.()}><AtIcons name="output" size={16} /><span>{DEVICE_NAME}</span></button>
      </div>
    {:else if kind === "V9"}
      {#if sleepTimerEnabled}
        <button type="button" class="at-q9sleep" onclick={() => onSleepTimer?.()}><AtIcons name="bedtime" size={18} /><span>{formatTime(sleepTimerTimeLeftMs)}</span></button>
      {/if}
      <div class="at-q9rail">
        <button type="button" class="at-q9seg" class:at-on={shuffleEnabled} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={26} /></button>
        <button type="button" class="at-q9seg" class:at-on={repeatMode !== "OFF"} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={26} /></button>
        <button type="button" class="at-q9seg at-q9menu" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={28} /></button>
      </div>
    {:else if kind === "V10"}
      <div class="at-q10row">
        <button type="button" class="at-q10seg" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={20} /></button>
        <button type="button" class="at-q10seg" class:at-on={shuffleEnabled} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={20} /></button>
        <button type="button" class="at-q10seg" class:at-on={repeatMode !== "OFF"} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={20} /></button>
        <button type="button" class="at-q10seg" class:at-on={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
        <button type="button" class="at-q10seg" onclick={() => onAddToPlaylist?.()} aria-label="Add to playlist"><AtIcons name="playlist-add" size={20} /></button>
      </div>
    {/if}
  </div>
{/snippet}

<!-- ===================== V5 LITTLE PLAYER ===================== -->
{#if DESIGN === "V5"}
  <div class="at-v5" class:at-v5-wide={wide} style={`--at-v5-pct:${DURATION > 0 ? Math.min(100, (positionMs / DURATION) * 100) : 0}%;`}>
    <div class="at-v5-progress" aria-hidden="true"></div>
    <div class="at-v5-inner">
      <div class="at-v5-top">
        <div class="at-v5-meta">
          <div class="at-v5-title at-marquee">{TITLE}</div>
          {#if ALBUM_TITLE}<div class="at-v5-album at-marquee">{ALBUM_TITLE}</div>{/if}
          <div class="at-v5-artist at-marquee">by - {ARTISTS || "Unknown artist"}</div>
        </div>
        <div class="at-v5-time">
          {formatTime(positionMs)}{#if DURATION > 0}<span>/{formatTime(DURATION)}</span>{/if}
        </div>
      </div>
      <div class="at-v5-slider-hit">
        <AtSlider
          valueMs={positionMs}
          durationMs={DURATION}
          isPlaying={isPlaying}
          sliderStyle="Simple"
          activeColor={palette.onField}
          inactiveColor={`${palette.onField}2e`}
          onScrub={onScrub}
          onCommit={(ms) => seekTo(ms)}
        />
      </div>
      <div class="at-v5-actions">
        <button type="button" class="at-v5-icon" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={26} /></button>
        <div class="at-v5-actions-right">
          <button type="button" class="at-v5-icon" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={24} /></button>
          <button type="button" class="at-v5-icon" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={24} /></button>
          <button type="button" class="at-v5-icon" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={24} /></button>
        </div>
      </div>
    </div>
  </div>

<!-- ===================== V7 IMMERSIVE ===================== -->
{:else if DESIGN === "V7"}
  <div class="at-v7" class:at-v7-wide={wide}>
    <div class="at-v7-backdrop" aria-hidden="true">
      {#if artworkUrl}<img src={artworkUrl} alt="" />{/if}
      <div class="at-v7-scrim"></div>
    </div>
    <div class="at-v7-body" style={`padding-bottom:calc(${QPAD}px + var(--at-safe-bottom));`}>
      <div class="at-v7-art-col">
        <div class="at-v7-art-wrap">{@render artworkImg("at-art-v7")}</div>
      </div>
      <div class="at-v7-panel">
        <div class="at-v7-scroll">
          <section class="at-v7-meta-row">
            <div class="at-v7-titles">
              <div class="at-v7-title">{TITLE}{#if track?.explicit}<span class="at-explicit">E</span>{/if}</div>
              <div class="at-v7-artist">{ARTISTS || "Unknown artist"}</div>
            </div>
            <button type="button" class="at-v7-round" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={21} /></button>
            <button type="button" class="at-v7-round" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={21} /></button>
          </section>
          {@render classicSlider("#ffffff", "rgba(255,255,255,0.26)", compact)}
          <div class="at-v7-transport">
            <button type="button" class="at-v7-transport-btn" onclick={() => onToggleShuffle?.()} aria-label="Shuffle" style={`opacity:${shuffleEnabled ? 1 : 0.75};`}><AtIcons name="shuffle" size={21} /></button>
            <button type="button" class="at-v7-transport-btn" onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={32} /></button>
            {@render playButton("at-play-72", "transparent", "#ffffff")}
            <button type="button" class="at-v7-transport-btn" onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={32} /></button>
            <button type="button" class="at-v7-transport-btn" onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()} style={`opacity:${repeatMode !== "OFF" ? 1 : 0.75};`}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={21} /></button>
          </div>
          {@render volumeBar("#ffffff")}
        </div>
      </div>
    </div>
    <header class="at-v7-header">
      <button type="button" class="at-v7-round" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={24} /></button>
      <div class="at-header-spacer"></div>
      <button type="button" class="at-v7-round" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={20} /></button>
      <button type="button" class="at-v7-round" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={20} /></button>
      <button type="button" class="at-v7-round" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={20} /></button>
    </header>
    {#if FOOTER_SHOWN}{@render queueFooter("V7")}{/if}
  </div>

<!-- ===================== V8 CENTERED MEDIA ===================== -->
{:else if DESIGN === "V8"}
  <div class="at-v8" class:at-v8-wide={wide} class:at-v8-compact={compact} style="color:#ffffff;">
    <div class="at-v8-backdrop" aria-hidden="true">
      {#if artworkUrl}<img src={artworkUrl} alt="" />{/if}
      <div class="at-v8-scrim"></div>
    </div>
    {#if wide}
      <div class="at-v8-wide-layout">
        <div class="at-v8-wide-art">{@render artworkImg("at-art-v8-wide")}</div>
        <div class="at-v8-wide-controls">
          <div class="at-v8-wide-meta">
            {@render titleBlock("left", "md")}
            <div class="at-v8-icon-pair">
              <button type="button" class="at-v8-circle" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={24} /></button>
              <button type="button" class="at-v8-circle" onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={26} /></button>
            </div>
          </div>
          <div class="at-v8-slider">
            <AtSlider
              valueMs={positionMs}
              durationMs={DURATION}
              isPlaying={isPlaying}
              sliderStyle={settings.sliderStyle}
              activeColor="rgba(255,255,255,0.9)"
              inactiveColor="rgba(255,255,255,0.28)"
              onScrub={onScrub}
              onCommit={(ms) => seekTo(ms)}
            />
            <div class="at-v8-times">
              <span>{formatTime(positionMs)}</span>
              <span>{formatTime(DURATION)}</span>
            </div>
          </div>
          <div class="at-v8-transport">
            {@render skipButton("prev", "at-v8-skip", "#ffffff", false, false, 44)}
            {@render playButton("at-play-72 at-v8-play", "transparent", "#ffffff", "50%", 52)}
            {@render skipButton("next", "at-v8-skip", "#ffffff", false, false, 44)}
          </div>
          {@render volumeBar("rgba(255,255,255,0.86)")}
        </div>
      </div>
    {:else}
      <div class="at-v8-header">
        <div class="at-v8-header-title">Now playing</div>
        {#if ALBUM_TITLE || ARTISTS}<div class="at-v8-header-sub">{ALBUM_TITLE || ARTISTS}</div>{/if}
      </div>
      <div class="at-v8-shift" style={`padding-bottom:calc(${QPAD}px + var(--at-safe-bottom));`}>
        <div class="at-v8-artwrap">{@render artworkImg("at-art-v8")}</div>
        <div class="at-v8-meta">
          {@render titleBlock("left", "md")}
          <div class="at-v8-icon-pair">
            <button type="button" class="at-v8-circle" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={24} /></button>
            <button type="button" class="at-v8-circle" onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={26} /></button>
          </div>
        </div>
        <div class="at-v8-slider">
          <AtSlider
            valueMs={positionMs}
            durationMs={DURATION}
            isPlaying={isPlaying}
            sliderStyle={settings.sliderStyle}
            activeColor="rgba(255,255,255,0.9)"
            inactiveColor="rgba(255,255,255,0.28)"
            onScrub={onScrub}
            onCommit={(ms) => seekTo(ms)}
          />
          <div class="at-v8-times">
            <span>{formatTime(positionMs)}</span>
            <span>{formatTime(DURATION)}</span>
          </div>
        </div>
        <div class="at-v8-transport">
          {@render skipButton("prev", "at-v8-skip", "#ffffff", false, false, 44)}
          {@render playButton("at-play-72 at-v8-play", "transparent", "#ffffff", "50%", 52)}
          {@render skipButton("next", "at-v8-skip", "#ffffff", false, false, 44)}
        </div>
        {@render volumeBar("rgba(255,255,255,0.86)")}
      </div>
      {#if FOOTER_SHOWN}{@render queueFooter("V8")}{/if}
    {/if}
  </div>

<!-- ===================== V9 SQUIRCLE SHOWCASE ===================== -->
{:else if DESIGN === "V9"}
  <div class="at-v9" class:at-v9-wide={wide} class:at-v9-light={palette.field.startsWith("#f")}>
    <div class="at-v9-bg" aria-hidden="true"></div>
    <header class="at-v9-header">
      <button type="button" class="at-v9-round" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={26} /></button>
      <div class="at-v9-header-title">Now playing</div>
      <div class="at-v9-header-actions">
        <button type="button" class="at-v9-round" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={26} /></button>
        <button type="button" class="at-v9-round" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={26} /></button>
      </div>
    </header>
    <div class="at-v9-layout" style={`padding-bottom:calc(${QPAD}px + var(--at-safe-bottom));`}>
      <div class="at-v9-art-col">
        {@render artworkImg("at-art-v9")}
      </div>
      <div class="at-v9-info-col">
        <div class="at-v9-meta-row">
          {@render titleBlock("left", "lg")}
          <div class="at-v9-heart-wrap">
            <button type="button" class="at-v9-heart" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}>
              <AtIcons name={isLiked ? "heart" : "heart-outline"} size={32} />
            </button>
          </div>
        </div>
        <div class="at-v9-progress">
          <AtSlider
            valueMs={positionMs}
            durationMs={DURATION}
            isPlaying={isPlaying}
            sliderStyle="Wavy"
            activeColor={fg}
            inactiveColor={`color-mix(in srgb,${fg} 24%,transparent)`}
            onScrub={onScrub}
            onCommit={(ms) => seekTo(ms)}
          />
          <div class="at-times">
            <span>{formatTime(positionMs)}</span>
            <span></span>
            <span>{formatTime(DURATION)}</span>
          </div>
        </div>
        <div class="at-v9-transport">
          <button type="button" class="at-v9-skip" onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={30} /></button>
          {@render playButton("at-play-76 at-v9-play", fg, palette.field === "#ffffff" ? "#000" : (fg === "#ffffff" || fg === "#fff" ? "#000" : "#ffffff"), "50%", 36)}
          <button type="button" class="at-v9-skip" onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={30} /></button>
        </div>
      </div>
    </div>
    {#if FOOTER_SHOWN}{@render queueFooter("V9")}{/if}
  </div>

<!-- ===================== V10 EDITORIAL DIE-CUT ===================== -->
{:else if DESIGN === "V10"}
  <div class="at-v10" class:at-v10-wide={wide} style={`--at-v10-field:${palette.field};--at-v10-accent:${palette.accent};--at-v10-on-accent:${palette.onAccent};--at-v10-ink:${palette.onField};`}>
    <header class="at-v10-topbar">
      <button type="button" class="at-v10-circle" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={26} /></button>
      <div class="at-header-spacer"></div>
      {#if sleepTimerEnabled}
        <button type="button" class="at-v10-sleep-chip" onclick={() => onSleepTimer?.()}>
          {formatTime(sleepTimerTimeLeftMs)} <AtIcons name="bedtime" size={16} />
        </button>
      {:else}
        <button type="button" class="at-v10-circle" onclick={() => onSleepTimer?.()} aria-label="Sleep timer"><AtIcons name="bedtime" size={20} /></button>
      {/if}
      <button type="button" class="at-v10-circle" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={20} /></button>
      <button type="button" class="at-v10-circle" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={20} /></button>
    </header>
    <div class="at-v10-layout" style={wide ? undefined : `padding-bottom:calc(${QPAD}px + var(--at-safe-bottom));`}>
      <div class="at-v10-art-col">
        <button type="button" class="at-v10-diecut" onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
          <span class="at-v10-diecut-shadow" aria-hidden="true"></span>
          <span class="at-v10-diecut-inner">
            {#if artworkUrl}
              <img src={artworkUrl} alt={track?.title ?? "Cover artwork"} draggable="false" />
            {/if}
            <span class="at-v10-art-mark" aria-hidden="true"><AtIcons name={isPlaying ? "pause" : "play"} size={30} /></span>
          </span>
        </button>
      </div>
      <div class="at-v10-info-col">
        <div class="at-v10-headline">{TITLE}</div>
        {#if track?.explicit}<span class="at-explicit at-v10-explicit">E</span>{/if}
        <div class="at-v10-artist">{ARTISTS || "Unknown artist"}</div>
        <div class="at-v10-chips">
          <button type="button" class="at-v10-chip" class:at-chip-on={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}>
            <AtIcons name={isLiked ? "heart" : "heart-outline"} size={19} /> {isLiked ? "Liked" : "Like"}
          </button>
          <button type="button" class="at-v10-chip" onclick={() => onAddToPlaylist?.()} aria-label="Add to playlist">
            <AtIcons name="playlist-add" size={19} /> Playlist
          </button>
          <button type="button" class="at-v10-chip at-v10-chip-icon" onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
            <AtIcons name="bedtime" size={19} />
          </button>
          <button type="button" class="at-v10-chip at-v10-chip-icon" onclick={() => onOpenQueue?.()} aria-label="Queue">
            <AtIcons name="queue" size={19} />
          </button>
        </div>
        {@render classicSlider(palette.onField, `${palette.onField}30`, compact)}
        <div class="at-v10-transport">
          <button type="button" class="at-v10-play" style={`background:${palette.accent};color:${palette.onAccent};`} onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
            {#if isLoading}<span class="at-spinner" style={`border-color:${palette.onAccent} transparent ${palette.onAccent} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={32} />{/if}
          </button>
          <div class="at-v10-skips">
            <button type="button" onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={28} /></button>
            <button type="button" onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={28} /></button>
          </div>
        </div>
        {@render volumeBar(palette.onField)}
      </div>
    </div>
    {#if FOOTER_SHOWN}{@render queueFooter("V10")}{/if}
  </div>

<!-- ===================== V11 PALETTE STAGE ===================== -->
{:else if DESIGN === "V11"}
  <div class="at-v11" class:at-v11-wide={wide} class:at-v11-compact={compact} style={`--at-v11-field:${palette.field};--at-v11-onfield:${palette.onField};--at-v11-accent:${palette.accent};--at-v11-onaccent:${palette.onAccent};--at-v11-ambient:${palette.ambient};--at-v11-surface:${palette.surface};`}>
    <header class="at-v11-header">
      <button type="button" class="at-v11-iconbtn" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={24} /></button>
      <div class="at-v11-header-meta">
        <span class="at-v11-caption">Now playing</span>
      </div>
      <button type="button" class="at-v11-iconbtn" onclick={() => onOpenMenu?.()} aria-label="Menu"><AtIcons name="more-vert" size={22} /></button>
    </header>
    <div class="at-v11-layout">
      <div class="at-v11-stage-col">
        <div class="at-v11-stage">
          <span class="at-v11-halo" aria-hidden="true"></span>
          <div class="at-v11-art">{@render artworkImg("at-art-v11")}</div>
        </div>
      </div>
      <div class="at-v11-info-col">
        <div class="at-v11-details">
          <div class="at-v11-meta">
            <div class="at-v11-title">{TITLE}</div>
            <div class="at-v11-artist">{ARTISTS || "Unknown artist"}</div>
          </div>
          <div class="at-v11-seek">
            <AtSlider
              valueMs={positionMs}
              durationMs={DURATION}
              isPlaying={isPlaying}
              sliderStyle={settings.sliderStyle === "Thick" ? "Thick" : settings.sliderStyle}
              activeColor={palette.accent}
              inactiveColor={`${palette.onField}2e`}
              onScrub={onScrub}
              onCommit={(ms) => seekTo(ms)}
            />
            <div class="at-v11-times">
              <span>{formatTime(positionMs)}</span>
              {#if settings.showCodecOnPlayer}<span class="at-v11-codec"><AtIcons name="music" size={12} /> {CODEc_LABEL}</span>{/if}
              <span>{formatTime(DURATION)}</span>
            </div>
          </div>
          <div class="at-v11-transport">
            <button type="button" class="at-v11-skipbtn" onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={30} /></button>
            <button type="button" class="at-v11-playpill" onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
              {#if isLoading}<span class="at-spinner" style={`border-color:${palette.onAccent} transparent ${palette.onAccent} transparent;`}></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={32} />{/if}
              <span>{isPlaying ? "Pause" : "Play"}</span>
            </button>
            <button type="button" class="at-v11-skipbtn" onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={30} /></button>
          </div>
        </div>
        <div class="at-v11-toolbar">
          <button type="button" class="at-v11-tool" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={22} /></button>
          <button type="button" class="at-v11-tool" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={22} /></button>
          <button type="button" class="at-v11-tool" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={22} /></button>
          <button type="button" class="at-v11-tool" onclick={() => onAddToPlaylist?.()} aria-label="Add to playlist"><AtIcons name="playlist-add" size={22} /></button>
          {#if sleepTimerEnabled}
            <button type="button" class="at-v11-sleep-pill" onclick={() => onSleepTimer?.()}><AtIcons name="bedtime" size={16} /><span>{formatTime(sleepTimerTimeLeftMs)}</span></button>
          {/if}
        </div>
      </div>
    </div>
  </div>

<!-- ===================== CLASSIC V1-V4, V6 ===================== -->
{:else}
  <div
    class="at-classic at-classic-{DESIGN.toLowerCase()}"
    class:at-classic-wide={wide}
    class:at-classic-compact={compact}
    style={`--at-cl-ink:${palette.onField};--at-cl-accent:${palette.accent};--at-cl-onaccent:${palette.onAccent};${V4_STYLE}`}
  >
    {#if wide}
      <div class="at-classic-wide-layout">
        <div class="at-classic-art-col">
          {@render artworkImg("at-art-classic")}
        </div>
        <div class="at-classic-panel">
          <div class="at-classic-meta-row">
            {@render titleBlock("left", "md")}
            {@render classicActions(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
          </div>
          {@render classicSlider(palette.onField, `${palette.onField}2e`, compact)}
          {@render classicControls(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
          {@render volumeBar(palette.onField)}
        </div>
      </div>
    {:else}
      <div class="at-classic-artwrap">
        {@render artworkImg("at-art-classic")}
      </div>
      <div class="at-classic-meta-row">
        {@render titleBlock("left", "md")}
        {@render classicActions(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
      </div>
      {@render classicSlider(palette.onField, `${palette.onField}2e`, compact)}
      <div class="at-classic-controls-wrap" style={`padding-bottom:calc(${QPAD + 30}px + var(--at-safe-bottom));`}>
        {@render classicControls(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
        {@render volumeBar(palette.onField)}
      </div>
      {#if FOOTER_SHOWN}{@render queueFooter(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6")}{/if}
    {/if}
  </div>
{/if}
