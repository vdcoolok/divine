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
    onToggleSettings,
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
    onToggleSettings?: () => void;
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
    ["V8", "V9"].includes(DESIGN) ? "#ffffff" : palette.onField,
  );
  const accent = $derived(DESIGN === "V1" || DESIGN === "V2" || DESIGN === "V3" || DESIGN === "V4" || DESIGN === "V6"
    ? palette.accent
    : palette.accent);
  const controlBg = $derived(settings.buttonsStyle === "SECONDARY" ? "transparent" : palette.onField);
  const controlFg = $derived(settings.buttonsStyle === "SECONDARY" ? palette.onField : palette.field);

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

{#snippet headerActions(rightExtra: boolean = true)}
  <header class="at-header">
    <button type="button" class="at-ghost-btn" onclick={() => onCollapse?.()} aria-label="Collapse player">
      <AtIcons name="collapse" size={26} />
    </button>
    <div class="at-header-spacer"></div>
    <div class="at-header-actions">
      <button type="button" class="at-ghost-btn" onclick={() => onOpenAod?.()} aria-label="Always-on display">
        <AtIcons name="aod" size={21} />
      </button>
      {#if hasLyrics}
        <button type="button" class="at-ghost-btn" onclick={() => onOpenLyrics?.()} aria-label="Lyrics">
          <AtIcons name="lyrics" size={21} />
        </button>
      {/if}
      <button type="button" class="at-ghost-btn" onclick={() => onOpenQueue?.()} aria-label="Queue">
        <AtIcons name="queue" size={21} />
      </button>
      {#if rightExtra}
        <button type="button" class="at-ghost-btn" onclick={() => onOpenMenu?.()} aria-label="More options">
          <AtIcons name="more-vert" size={21} />
        </button>
      {/if}
    </div>
  </header>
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
    {#if DESIGN === "V7"}
      {#if settings.showCodecOnPlayer}
        <span class="at-codec"><AtIcons name="music" size={12} /> {CODEc_LABEL}</span>
      {/if}
    {:else}
      <span class="at-times-sep">·</span>
    {/if}
    <span>{DESIGN === "V7" ? `-${formatTime(Math.max(0, DURATION - positionMs))}` : formatTime(DURATION)}</span>
  </div>
{/snippet}

{#snippet playButton(sizeCls: string, bg: string, fgColor: string, radius: string = "50%")}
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
      <AtIcons name={isPlaying ? "pause" : "play"} size={30} />
    {/if}
  </button>
{/snippet}

{#snippet skipButton(dir: "prev" | "next", sizeCls: string, color: string, circular: boolean = false, filled: boolean = false)}
  <button
    type="button"
    class="at-skipbtn {sizeCls}"
    class:at-skip-circular={circular}
    class:at-skip-filled={filled}
    style={`--at-skip-color:${color};`}
    onclick={() => (dir === "prev" ? onPrevious?.() : onNext?.())}
    aria-label={dir === "prev" ? "Previous" : "Next"}
  >
    <AtIcons name={dir} size={28} />
  </button>
{/snippet}

{#snippet modeButton(kind: "shuffle" | "repeat", styleName: string, active: boolean, color: string)}
  <button
    type="button"
    class="at-modebtn {styleName}"
    class:at-modebtn-on={active}
    style={`--at-mode-color:${color};`}
    onclick={() => (kind === "shuffle" ? onToggleShuffle?.() : onCycleRepeat?.())}
    aria-label={kind === "shuffle" ? "Shuffle" : repeatLabel()}
    aria-pressed={active}
  >
    <AtIcons name={kind === "shuffle" ? "shuffle" : repeatMode === "ONE" ? "repeat-one" : "repeat"} size={20} />
  </button>
{/snippet}

{#snippet classicActions(kind: "V1" | "V2" | "V3" | "V4" | "V6", color: string)}
  {#if kind === "V1"}
    <div class="at-actions at-actions-v1">
      <button type="button" class="at-action-circle at-action-v1-circle" style={`background:${controlBg};color:${controlFg};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={19} /></button>
      <button type="button" class="at-action-circle at-action-v1-circle" style={`background:${controlBg};color:${controlFg};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={19} /></button>
    </div>
  {:else if kind === "V2"}
    <div class="at-actions at-actions-v2">
      <button type="button" class="at-action-v2 at-action-v2-share" style={`background:${palette.accent};color:${palette.onAccent};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={20} /></button>
      <button type="button" class="at-action-v2 at-action-v2-fav" style={`background:${palette.accent};color:${palette.onAccent};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
    </div>
  {:else if kind === "V3"}
    <div class="at-actions at-actions-v3">
      <button type="button" class="at-action-soft" onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={19} /></button>
      <button type="button" class="at-action-soft" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={19} /></button>
    </div>
  {:else if kind === "V4"}
    <div class="at-actions at-actions-v4">
      <button type="button" class="at-action-card" style={`background:${color}1f;color:${color};`} onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={20} /></button>
      <button type="button" class="at-action-card" class:at-liked={isLiked} style={`background:${isLiked ? palette.accent + "40" : color + "1f"};color:${isLiked ? accent : color};`} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
      <button type="button" class="at-action-card" style={`background:${color}1f;color:${color};`} onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={20} /></button>
    </div>
  {:else if kind === "V6"}
    <div class="at-actions at-actions-v6">
      <button type="button" class="at-action-v6-share" onclick={() => onShare?.()} aria-label="Share"><AtIcons name="share" size={18} /></button>
      <button type="button" class="at-action-v6-fav" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={18} /></button>
      <button type="button" class="at-action-v6-more" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={18} /></button>
    </div>
  {/if}
{/snippet}

{#snippet classicControls(kind: "V1" | "V2" | "V3" | "V4" | "V6", color: string)}
  {#if kind === "V1"}
    <div class="at-transport at-transport-v1">
      {@render skipButton("prev", "at-skip-32", color)}
      {@render playButton("at-play-72", controlBg, controlFg)}
      {@render skipButton("next", "at-skip-32", color)}
    </div>
    <div class="at-mode-row at-mode-row-v1">
      {@render modeButton("shuffle", "at-mode-v1", shuffleEnabled, color)}
      {@render modeButton("repeat", "at-mode-v1", repeatMode !== "OFF", color)}
    </div>
  {:else if kind === "V2"}
    <div class="at-transport at-transport-v2">
      <button type="button" class="at-v2-side at-v2-prev" style={`background:${palette.accent}24;color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous">
        <AtIcons name="prev" size={30} />
      </button>
      {@render playButton("at-play-84", controlBg, controlFg)}
      <button type="button" class="at-v2-side at-v2-next" style={`background:${palette.accent}24;color:${color};`} onclick={() => onNext?.()} aria-label="Next">
        <AtIcons name="next" size={30} />
      </button>
    </div>
    <div class="at-mode-row at-mode-row-v2">
      {@render modeButton("shuffle", "at-mode-v2", shuffleEnabled, color)}
      {@render modeButton("repeat", "at-mode-v2", repeatMode !== "OFF", color)}
    </div>
  {:else if kind === "V3"}
    <div class="at-transport at-transport-v3">
      <button type="button" class="at-transport-side" style={`background:${color}14;color:${color};`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={20} /></button>
      <button type="button" class="at-transport-mid" style={`background:${color}14;color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={26} /></button>
      {@render playButton("at-play-70", palette.accent, palette.onAccent)}
      <button type="button" class="at-transport-mid" style={`background:${color}14;color:${color};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={26} /></button>
      <button type="button" class="at-transport-side" style={`background:${color}14;color:${color};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={20} /></button>
    </div>
  {:else if kind === "V4"}
    <div class="at-transport at-transport-v4">
      <button type="button" class="at-v4-small" style={`background:${color}1c;color:${shuffleEnabled ? accent : color};`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={22} /></button>
      <button type="button" class="at-v4-large" style={`background:${color}1c;color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={30} /></button>
      {@render playButton("at-play-88", palette.accent, palette.onAccent, "28px")}
      <button type="button" class="at-v4-large" style={`background:${color}1c;color:${color};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={30} /></button>
      <button type="button" class="at-v4-small" style={`background:${color}1c;color:${repeatMode !== "OFF" ? accent : color};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={22} /></button>
    </div>
  {:else if kind === "V6"}
    <div class="at-transport at-transport-v6" style={`background:${color}14;`}>
      <button type="button" class="at-v6-side" style={`color:${color};`} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={22} /></button>
      <button type="button" class="at-v6-side" style={`color:${color};`} onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={28} /></button>
      {@render playButton("at-play-v6", palette.accent, palette.onAccent, "28px")}
      <button type="button" class="at-v6-side" style={`color:${color};`} onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={28} /></button>
      <button type="button" class="at-v6-side" style={`color:${color};`} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={22} /></button>
    </div>
  {/if}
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
    <div class="at-v7-body">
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
      <button type="button" class="at-v7-round" onclick={() => onOpenAod?.()} aria-label="Always-on display"><AtIcons name="aod" size={20} /></button>
      <button type="button" class="at-v7-round" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-vert" size={20} /></button>
    </header>
  </div>

<!-- ===================== V8 CENTERED MEDIA ===================== -->
{:else if DESIGN === "V8"}
  <div class="at-v8" class:at-v8-wide={wide} class:at-v8-compact={compact}>
    <div class="at-v8-backdrop" aria-hidden="true">
      {#if artworkUrl}<img src={artworkUrl} alt="" />{/if}
      <div class="at-v8-scrim"></div>
    </div>
    {#if wide}
      <div class="at-v8-wide-layout">
        <div class="at-v8-wide-art">{@render artworkImg("at-art-v8-wide")}</div>
        <div class="at-v8-wide-controls">
          {#if ALBUM_TITLE}<div class="at-v8-sub">{ALBUM_TITLE}</div>{/if}
          <div class="at-v8-wide-meta">
            {@render titleBlock("center", "md")}
            <div class="at-v8-icon-pair">
              <button type="button" class="at-v8-circle" onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
              <button type="button" class="at-v8-circle" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={20} /></button>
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
              {#if settings.showCodecOnPlayer}<span class="at-v8-codec"><AtIcons name="music" size={13} /> {CODEc_LABEL}</span>{/if}
              <span>{formatTime(DURATION)}</span>
            </div>
          </div>
          <div class="at-v8-transport">
            {@render skipButton("prev", "at-v8-skip", "#ffffff", true)}
            {@render playButton("at-play-72 at-v8-play", "rgba(255,255,255,0.16)", "#ffffff")}
            {@render skipButton("next", "at-v8-skip", "#ffffff", true)}
          </div>
          {@render volumeBar("rgba(255,255,255,0.86)")}
        </div>
      </div>
    {:else}
      {@render headerActions()}
      <div class="at-v8-shift">
        {#if ALBUM_TITLE}<div class="at-v8-sub">{ALBUM_TITLE}</div>{/if}
        <div class="at-v8-artwrap">{@render artworkImg("at-art-v8")}</div>
        <div class="at-v8-meta">
          {@render titleBlock("center", "md")}
          <div class="at-v8-icon-pair">
            <button type="button" class="at-v8-circle" onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={20} /></button>
            <button type="button" class="at-v8-circle" onclick={() => onOpenMenu?.()} aria-label="More"><AtIcons name="more-horiz" size={20} /></button>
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
            {#if settings.showCodecOnPlayer}<span class="at-v8-codec"><AtIcons name="music" size={13} /> {CODEc_LABEL}</span>{/if}
            <span>{formatTime(DURATION)}</span>
          </div>
        </div>
        <div class="at-v8-transport">
          {@render skipButton("prev", "at-v8-skip", "#ffffff", true)}
          {@render playButton("at-play-72 at-v8-play", "rgba(255,255,255,0.16)", "#ffffff")}
          {@render skipButton("next", "at-v8-skip", "#ffffff", true)}
        </div>
        {@render volumeBar("rgba(255,255,255,0.86)")}
      </div>
    {/if}
  </div>

<!-- ===================== V9 SQUIRCLE SHOWCASE ===================== -->
{:else if DESIGN === "V9"}
  <div class="at-v9" class:at-v9-wide={wide} class:at-v9-light={palette.field.startsWith("#f")}>
    <div class="at-v9-bg" aria-hidden="true"></div>
    <header class="at-v9-header">
      <button type="button" class="at-v9-round" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={22} /></button>
      <div class="at-header-spacer"></div>
      <button type="button" class="at-v9-round" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={20} /></button>
      <button type="button" class="at-v9-round" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={20} /></button>
      <button type="button" class="at-v9-round" onclick={() => onOpenAod?.()} aria-label="Always-on display"><AtIcons name="aod" size={20} /></button>
    </header>
    <div class="at-v9-layout">
      <div class="at-v9-art-col">
        {@render artworkImg("at-art-v9")}
      </div>
      <div class="at-v9-info-col">
        <div class="at-v9-meta-row">
          {@render titleBlock("left", "lg")}
          <div class="at-v9-heart-wrap">
            <button type="button" class="at-v9-heart" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}>
              <AtIcons name={isLiked ? "heart" : "heart-outline"} size={30} />
            </button>
            <button type="button" class="at-v9-heart at-v9-more" onclick={() => onOpenMenu?.()} aria-label="More">
              <AtIcons name="more-horiz" size={26} />
            </button>
          </div>
        </div>
        <div class="at-v9-progress">
          <AtSlider
            valueMs={positionMs}
            durationMs={DURATION}
            isPlaying={isPlaying}
            sliderStyle={settings.sliderStyle === "Simple" ? "Standard" : settings.sliderStyle}
            activeColor={palette.accent}
            inactiveColor="rgba(255,255,255,0.2)"
            onScrub={onScrub}
            onCommit={(ms) => seekTo(ms)}
          />
          <div class="at-times">
            <span>{formatTime(positionMs)}</span>
            {#if settings.showCodecOnPlayer}<span class="at-codec"><AtIcons name="music" size={12} /> {CODEc_LABEL}</span>{/if}
            <span>{formatTime(DURATION)}</span>
          </div>
        </div>
        <div class="at-v9-transport">
          <button type="button" class="at-v9-mode" class:at-modebtn-on={shuffleEnabled} onclick={() => onToggleShuffle?.()} aria-label="Shuffle"><AtIcons name="shuffle" size={21} /></button>
          <button type="button" class="at-v9-skip" onclick={() => onPrevious?.()} aria-label="Previous"><AtIcons name="prev" size={30} /></button>
          {@render playButton("at-play-76 at-v9-play", palette.accent, palette.onAccent)}
          <button type="button" class="at-v9-skip" onclick={() => onNext?.()} aria-label="Next"><AtIcons name="next" size={30} /></button>
          <button type="button" class="at-v9-mode" class:at-modebtn-on={repeatMode !== "OFF"} onclick={() => onCycleRepeat?.()} aria-label={repeatLabel()}><AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={21} /></button>
        </div>
        <div class="at-v9-bottom-row">
          <button type="button" class="at-pill-toggle" class:at-pill-on={shuffleEnabled} onclick={() => onToggleShuffle?.()}>
            <AtIcons name="shuffle" size={17} /> Shuffle
          </button>
          <button type="button" class="at-pill-toggle" class:at-pill-on={repeatMode !== "OFF"} onclick={() => onCycleRepeat?.()}>
            <AtIcons name={repeatMode === "ONE" ? "repeat-one" : "repeat"} size={17} /> {repeatMode === "ONE" ? "Repeat 1" : repeatMode === "ALL" ? "Repeat all" : "Repeat"}
          </button>
          <span class="at-v9-device">{queueLength > 0 ? `${queueIndex + 1} / ${queueLength}` : "This device"}</span>
        </div>
      </div>
    </div>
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
    <div class="at-v10-layout">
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
  </div>

<!-- ===================== V11 PALETTE STAGE ===================== -->
{:else if DESIGN === "V11"}
  <div class="at-v11" class:at-v11-wide={wide} class:at-v11-compact={compact} style={`--at-v11-field:${palette.field};--at-v11-onfield:${palette.onField};--at-v11-accent:${palette.accent};--at-v11-onaccent:${palette.onAccent};--at-v11-ambient:${palette.ambient};--at-v11-surface:${palette.surface};`}>
    <header class="at-v11-header">
      <button type="button" class="at-v11-iconbtn" onclick={() => onCollapse?.()} aria-label="Collapse"><AtIcons name="collapse" size={24} /></button>
      <div class="at-v11-header-meta">
        {#if ALBUM_TITLE}<span class="at-v11-caption">{ALBUM_TITLE}</span>{/if}
        <span class="at-v11-headtitle">{TITLE}</span>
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
          <button type="button" class="at-v11-tool" onclick={() => onOpenQueue?.()} aria-label="Queue"><AtIcons name="queue" size={21} /><span>Queue</span></button>
          <button type="button" class="at-v11-tool" onclick={() => onOpenLyrics?.()} aria-label="Lyrics"><AtIcons name="lyrics" size={21} /><span>Lyrics</span></button>
          <button type="button" class="at-v11-tool" class:at-liked={isLiked} onclick={() => onToggleLike?.()} aria-label={isLiked ? "Unlike" : "Like"}><AtIcons name={isLiked ? "heart" : "heart-outline"} size={21} /><span>Like</span></button>
          <button type="button" class="at-v11-tool" onclick={() => onAddToPlaylist?.()} aria-label="Add to playlist"><AtIcons name="playlist-add" size={21} /><span>Save</span></button>
          <button type="button" class="at-v11-tool" class:at-tool-active={sleepTimerEnabled} onclick={() => onSleepTimer?.()} aria-label="Sleep timer">
            <AtIcons name="bedtime" size={21} /><span>{sleepTimerEnabled ? formatTime(sleepTimerTimeLeftMs) : "Sleep"}</span>
          </button>
          <button type="button" class="at-v11-tool at-v11-tool-aod" onclick={() => onOpenAod?.()} aria-label="Always-on display"><AtIcons name="aod" size={21} /><span>AOD</span></button>
        </div>
      </div>
    </div>
  </div>

<!-- ===================== CLASSIC V1-V4, V6 ===================== -->
{:else}
  <div class="at-classic at-classic-{DESIGN.toLowerCase()}" class:at-classic-wide={wide} class:at-classic-compact={compact} style={`--at-cl-ink:${palette.onField};--at-cl-accent:${palette.accent};--at-cl-onaccent:${palette.onAccent};`}>
    {#if wide}
      <div class="at-classic-wide-layout">
        <div class="at-classic-art-col">
          {@render artworkImg("at-art-classic")}
        </div>
        <div class="at-classic-panel">
          {@render headerActions(true)}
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
      {@render headerActions(true)}
      <div class="at-classic-artwrap">
        {@render artworkImg("at-art-classic")}
      </div>
      <div class="at-classic-meta-row">
        {@render titleBlock("left", "md")}
        {@render classicActions(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
      </div>
      {@render classicSlider(palette.onField, `${palette.onField}2e`, compact)}
      <div class="at-classic-controls-wrap">
        {@render classicControls(DESIGN as "V1" | "V2" | "V3" | "V4" | "V6", palette.onField)}
        {@render volumeBar(palette.onField)}
      </div>
    {/if}
  </div>
{/if}
