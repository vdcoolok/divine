<script lang="ts">
  import type {
    ArchiveTuneCustomizationOption,
    ArchiveTuneCustomizationState,
    ArchiveTuneCustomizationValue,
    ArchiveTuneLyricLine,
    ArchiveTuneLyrics,
    ArchiveTunePalette,
    ArchiveTunePlayerProps,
    ArchiveTuneTrack,
  } from "./index.ts";
  import {
    ARCHIVETUNE_CUSTOMIZATIONS,
    ARCHIVETUNE_DEFAULT_CUSTOMIZATIONS,
  } from "./index.ts";
  import {
    buildPalette,
    extractArtworkColor,
    fixedStagePalette,
    parseHex,
    v11Palette,
  } from "./palette.ts";
  import AtPlayerBody from "./AtPlayerBody.svelte";
  import AtLyricsScreen from "./AtLyricsScreen.svelte";
  import AtAod from "./AtAod.svelte";
  import AtIcons from "./AtIcons.svelte";
  import "./styles.css";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    isPlaying = false,
    isLoading = false,
    playbackState = "ready",
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    lyricsLoading = false,
    lyricsUnavailable = false,
    lyricsLrc = null,
    isLiked = false,
    shuffleEnabled = false,
    repeatMode = "OFF",
    sleepTimerEnabled = false,
    sleepTimerTimeLeftMs = 0,
    layout = "auto",
    themeMode = null,
    settings: settingsOverride = undefined,
    palette: paletteOverride = null,
    showCustomizationPanel = true,
    designPaletteSeeds = null,
    onPlay,
    onPause,
    onNext,
    onPrev,
    onPrevious,
    onSeek,
    onSeekFinished,
    onSliderValueChange,
    onSliderValueChangeFinished,
    onVolumeChange,
    onSelectTrack,
    onToggleShuffle,
    onCycleRepeat,
    onToggleLike,
    onOpenLyrics,
    onOpenQueue,
    onOpenMenu,
    onOpenAod,
    onCollapse,
    onClose,
    onShare,
    onAddToPlaylist,
    onThemeChange,
    onCustomizationChange,
    emit,
  }: ArchiveTunePlayerProps = $props();

  const initialSettings = {
    ...ARCHIVETUNE_DEFAULT_CUSTOMIZATIONS,
    ...(settingsOverride ?? {}),
  } as ArchiveTuneCustomizationState;

  let settings = $state<ArchiveTuneCustomizationState>(initialSettings);
  let activeView = $state<"player" | "lyrics" | "queue">("player");
  let showAod = $state(false);
  let showMenu = $state(false);
  let showSettings = $state(false);
  let systemDark = $state(true);
  let viewportWidth = $state(typeof window === "undefined" ? 412 : window.innerWidth);
  let viewportHeight = $state(typeof window === "undefined" ? 915 : window.innerHeight);
  let scratchPosition = $state<number | null>(null);
  let localVolume = $state(volume);
  let localLiked = $state(isLiked);
  let localShuffle = $state(shuffleEnabled);
  let localRepeat = $state(repeatMode);
  let seedColor = $state<string | null>(null);

  $effect(() => {
    settings = { ...ARCHIVETUNE_DEFAULT_CUSTOMIZATIONS, ...(settingsOverride ?? {}) } as ArchiveTuneCustomizationState;
  });

  $effect(() => {
    localVolume = volume;
  });
  $effect(() => {
    localLiked = isLiked;
  });
  $effect(() => {
    localShuffle = shuffleEnabled;
  });
  $effect(() => {
    localRepeat = repeatMode;
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (mq) {
      systemDark = mq.matches;
      const onChange = (e: MediaQueryListEvent) => {
        systemDark = e.matches;
      };
      mq.addEventListener?.("change", onChange);
      onResize();
      return () => {
        window.removeEventListener("resize", onResize);
        mq.removeEventListener?.("change", onChange);
      };
    }
    window.addEventListener("resize", onResize);
    onResize();
    return () => window.removeEventListener("resize", onResize);
  });

  const EFFECTIVE_THEME = $derived(themeMode ?? settings.themeMode);
  const IS_DARK = $derived(
    EFFECTIVE_THEME === "SYSTEM" ? systemDark : EFFECTIVE_THEME !== "LIGHT",
  );
  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const SHOWN_POSITION = $derived(
    scratchPosition != null
      ? scratchPosition
      : Math.max(0, Math.min(DURATION || Number.MAX_SAFE_INTEGER, positionMs)),
  );
  const ARTWORK_URL = $derived(track?.artworkUrl ?? track?.thumbnail ?? "");
  const IS_WIDE = $derived(
    layout === "landscape" ||
      layout === "desktop" ||
      (layout === "auto" && viewportWidth >= 900 && viewportWidth > viewportHeight * 1.05),
  );
  const IS_COMPACT = $derived(
    (IS_WIDE && viewportHeight < 480) || viewportHeight < 620,
  );
  const REDUCED_MOTION = $derived(Boolean(settings.reduceAnimation));
  const BACKGROUND = $derived(settings.backgroundStyle);
  const DESIGN = $derived(settings.designStyle);

  // Artwork colour seed: host `track.color` wins; otherwise pull the dominant
  // artwork colour in the browser (falls back to the theme accent seed).
  $effect(() => {
    const url = ARTWORK_URL;
    const explicit = track?.color;
    if (explicit && parseHex(explicit)) {
      seedColor = explicit;
      return;
    }
    if (!url) {
      seedColor = null;
      return;
    }
    let cancelled = false;
    extractArtworkColor(url).then((color) => {
      if (!cancelled) seedColor = color;
    });
    return () => {
      cancelled = true;
    };
  });

  const PALETTE = $derived.by<ArchiveTunePalette>(() => {
    const base = (() => {
      if (DESIGN === "V11" || designPaletteSeeds) {
        const p = buildPalette(track, IS_DARK, designPaletteSeeds ?? null, null);
        return {
          ...p,
          ...v11Palette(designPaletteSeeds ?? null, IS_DARK, track),
        };
      }
      if (DESIGN === "V10") return fixedStagePalette(track, IS_DARK, "V10");
      if (DESIGN === "V9") return fixedStagePalette(track, IS_DARK, "V9");
      return buildPalette(track, IS_DARK, null, seedColor);
    })();
    const seeded = seedColor ? buildPalette(track, IS_DARK, null, seedColor) : base;
    const merged: ArchiveTunePalette = {
      ...base,
      ...seeded,
      ...(DESIGN === "V9" || DESIGN === "V10" ? { field: base.field, onField: base.onField, gradient: base.gradient } : {}),
    };
    return { ...merged, ...(paletteOverride ?? {}) };
  });

  const LINES = $derived<ArchiveTuneLyricLine[]>(() => {
    if (lyrics && lyrics.lines.length > 0) return lyrics.lines;
    if (lyricsLrc) return parseLrc(lyricsLrc);
    return [];
  });
  const SYNCED = $derived(lyrics?.synced ?? LINES.some((l) => l.t != null));
  const HAS_LYRICS = $derived(LINES.length > 0);
  const LYRIC_POSITION = $derived(SHOWN_POSITION - (settings.lyricsSyncOffsetMs || 0));
  const ACTIVE_LYRIC_INDEX = $derived.by(() => {
    if (!LINES.length) return -1;
    let found = -1;
    for (let i = 0; i < LINES.length; i += 1) {
      const t = LINES[i].t;
      if (t == null) continue;
      if (t <= LYRIC_POSITION) found = i;
      else break;
    }
    return found;
  });
  const CURRENT_LINE = $derived(ACTIVE_LYRIC_INDEX >= 0 ? LINES[ACTIVE_LYRIC_INDEX] : null);
  const CURRENT_LINE_PROGRESS = $derived.by(() => {
    if (!CURRENT_LINE || CURRENT_LINE.t == null) return 0;
    const start = CURRENT_LINE.t;
    let end = CURRENT_LINE.end ?? null;
    if (end == null) {
      for (let i = ACTIVE_LYRIC_INDEX + 1; i < LINES.length; i += 1) {
        if (LINES[i].t != null) {
          end = LINES[i].t;
          break;
        }
      }
    }
    if (end == null) end = start + 4000;
    if (end <= start) return 0;
    return Math.max(0, Math.min(1, (LYRIC_POSITION - start) / (end - start)));
  });
  const TICKER_LINE = $derived(CURRENT_LINE?.text ?? LINES[0]?.text ?? "");

  const FONT_FAMILY = $derived(
    DESIGN === "V10"
      ? "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif"
      : "'Poppins', system-ui, sans-serif",
  );

  const ROOT_STYLE = $derived(
    [
      `--at-field:${PALETTE.field}`,
      `--at-onfield:${PALETTE.onField}`,
      `--at-accent:${PALETTE.accent}`,
      `--at-onaccent:${PALETTE.onAccent}`,
      `--at-ambient:${PALETTE.ambient}`,
      `--at-surface:${PALETTE.surface}`,
      `--at-surface-variant:${PALETTE.surfaceVariant}`,
      `--at-outline:${PALETTE.outline}`,
      `--at-g1:${PALETTE.gradient[0]}`,
      `--at-g2:${PALETTE.gradient[1]}`,
      `--at-g3:${PALETTE.gradient[2]}`,
      `--at-blur:${settings.disableBlur ? 0 : settings.blurRadius}px`,
      `--at-font:${FONT_FAMILY}`,
      `--at-error:#ffb4ab`,
    ].join(";"),
  );

  const ROOT_CLASS = $derived.by(() => {
    const classes = ["at-root", `at-bg-${BACKGROUND.toLowerCase()}`, `at-design-${DESIGN.toLowerCase()}`];
    if (IS_WIDE) classes.push("at-wide");
    if (IS_COMPACT) classes.push("at-compact");
    if (REDUCED_MOTION) classes.push("at-reduce-motion");
    if (BACKGROUND === "CUSTOM") classes.push("at-bg-custom");
    return classes.join(" ");
  });

  function parseLrc(lrc: string): ArchiveTuneLyricLine[] {
    const out: ArchiveTuneLyricLine[] = [];
    for (const raw of lrc.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      let offset = 0;
      const tag = /^\[offset:([+-]?\d+)\]$/i.exec(line);
      if (tag) {
        offset = Number.parseInt(tag[1], 10);
        continue;
      }
      const matches = [...line.matchAll(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
      if (matches.length === 0) {
        if (!line.startsWith("[")) out.push({ t: null, text: line });
        continue;
      }
      const text = line.replace(/\[[^\]]+\]/g, "").trim();
      for (const m of matches) {
        const min = Number.parseInt(m[1], 10);
        const sec = Number.parseInt(m[2], 10);
        const fracRaw = (m[3] ?? "0").padEnd(3, "0").slice(0, 3);
        const ms = min * 60000 + sec * 1000 + Number.parseInt(fracRaw, 10) + offset;
        out.push({ t: ms, text });
      }
    }
    out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
    return out;
  }

  function emitEvent(event: string, detail?: unknown) {
    emit?.(event, detail);
  }

  function togglePlay() {
    let next = false;
    if (isPlaying) {
      onPause?.();
      emitEvent("pause");
    } else {
      next = true;
      onPlay?.();
      emitEvent("play");
    }
    emitEvent(next ? "isPlaying" : "isPlaying", next);
  }

  function goNext() {
    onNext?.();
    emitEvent("next");
  }

  function goPrev() {
    if (onPrevious) onPrevious();
    else onPrev?.();
    emitEvent("prev");
  }

  function seekCommit(ms: number) {
    const clamped = Math.max(0, Math.min(DURATION || ms, Math.round(ms)));
    scratchPosition = null;
    onSeek?.(clamped);
    onSeekFinished?.(clamped);
    onSliderValueChangeFinished?.();
    emitEvent("seek", clamped);
  }

  function seekScrub(ms: number | null) {
    scratchPosition = ms;
    if (ms != null) {
      onSliderValueChange?.(ms);
      onSeek?.(Math.max(0, Math.min(DURATION || ms, Math.round(ms))));
    }
  }

  function changeVolume(v: number) {
    const clamped = Math.max(0, Math.min(1, v));
    localVolume = clamped;
    onVolumeChange?.(clamped);
    emitEvent("volume", clamped);
  }

  function toggleLike() {
    const next = !localLiked;
    localLiked = next;
    onToggleLike?.(next);
    emitEvent("like", next);
  }

  function toggleShuffle() {
    localShuffle = !localShuffle;
    onToggleShuffle?.();
    emitEvent("shuffle", localShuffle);
  }

  function cycleRepeat() {
    const next = localRepeat === "OFF" ? "ALL" : localRepeat === "ALL" ? "ONE" : "OFF";
    localRepeat = next;
    onCycleRepeat?.();
    emitEvent("repeat", next);
  }

  function openLyrics() {
    activeView = "lyrics";
    onOpenLyrics?.();
    emitEvent("lyrics");
  }

  function openQueue() {
    activeView = "queue";
    onOpenQueue?.();
    emitEvent("queue");
  }

  function openAod() {
    showAod = true;
    onOpenAod?.();
    emitEvent("aod");
  }

  function openMenu() {
    showMenu = true;
    onOpenMenu?.();
    emitEvent("menu");
  }

  function closeMenu() {
    showMenu = false;
  }

  function setSetting(id: string, value: ArchiveTuneCustomizationValue) {
    const next = { ...settings, [id]: value } as ArchiveTuneCustomizationState;
    settings = next;
    if (id === "themeMode") onThemeChange?.(next.themeMode);
    onCustomizationChange?.(next);
    emitEvent("settings", next);
  }

  function selectQueueTrack(index: number) {
    const target = queue[index];
    if (!target) return;
    onSelectTrack?.(index, target);
    emitEvent("track", { index, track: target });
    activeView = "player";
  }

  function groupedOptions(): { group: string; options: ArchiveTuneCustomizationOption[] }[] {
    const order = ["Player", "Appearance", "Controls", "Lyrics", "AOD"];
    return order.map((group) => ({
      group,
      options: ARCHIVETUNE_CUSTOMIZATIONS.filter((o) => o.group === group),
    }));
  }

  function formatMs(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  const queueGroups = groupedOptions();
</script>

<div
  class={ROOT_CLASS}
  style={`${ROOT_STYLE};--at-user-bg:${settings.customImageUrl ? `url("${settings.customImageUrl}")` : "none"};--at-user-blur:${settings.customBlur}px;--at-user-contrast:${settings.customContrast};--at-user-brightness:${settings.customBrightness};`}
  data-theme={IS_DARK ? "dark" : "light"}
  data-layout={IS_WIDE ? "wide" : "portrait"}
>
  {#if activeView === "lyrics"}
    <AtLyricsScreen
      {track}
      {isPlaying}
      {isLoading}
      positionMs={SHOWN_POSITION}
      {durationMs}
      lines={LINES}
      synced={SYNCED}
      {settings}
      palette={PALETTE}
      reducedMotion={REDUCED_MOTION}
      onClose={() => { activeView = "player"; emitEvent("close-lyrics"); }}
      onPlayPause={togglePlay}
      onNext={goNext}
      onPrevious={goPrev}
      onSeek={(ms) => { emitEvent("seek", ms); onSeek?.(ms); }}
      onSeekFinished={(ms) => { onSeekFinished?.(ms); }}
      onSettings={showCustomizationPanel ? () => { showSettings = !showSettings; } : undefined}
    />
  {:else if activeView === "queue"}
    <div class="at-queue-view" role="dialog" aria-label="Queue">
      <header class="at-queue-header">
        <button type="button" class="at-ghost-btn" onclick={() => { activeView = "player"; emitEvent("close-queue"); }} aria-label="Back">
          <AtIcons name="collapse" size={24} />
        </button>
        <div class="at-queue-heading">
          <div class="at-queue-kicker">Up next</div>
          <div class="at-queue-title">{queue.length > 0 ? `${queue.length} tracks` : "Queue"}</div>
        </div>
        {#if showCustomizationPanel}
          <button type="button" class="at-ghost-btn" onclick={() => { showSettings = !showSettings; }} aria-label="Settings">
            <AtIcons name="settings" size={19} />
          </button>
        {/if}
      </header>
      <div class="at-queue-list">
        {#if queue.length === 0}
          <div class="at-queue-empty">Nothing else in the queue.</div>
        {:else}
          {#each queue as item, i (item.id ?? `${item.title}-${i}`)}
            <button
              type="button"
              class="at-queue-item"
              class:at-queue-current={i === queueIndex}
              onclick={() => selectQueueTrack(i)}
            >
              <span class="at-queue-num">
                {#if i === queueIndex}
                  <AtIcons name="music" size={14} />
                {:else}
                  {i + 1}
                {/if}
              </span>
              <span class="at-queue-art">
                {#if item.artworkUrl ?? item.thumbnail}
                  <img src={item.artworkUrl ?? item.thumbnail ?? ""} alt="" />
                {:else}
                  <AtIcons name="music" size={16} />
                {/if}
              </span>
              <span class="at-queue-meta">
                <span class="at-queue-item-title">{item.title}</span>
                <span class="at-queue-item-artist">{item.artist}</span>
              </span>
              <span class="at-queue-duration">{formatMs(item.durationMs ?? 0)}</span>
            </button>
          {/each}
        {/if}
      </div>
    </div>
  {:else}
    <AtPlayerBody
      {track}
      artworkUrl={ARTWORK_URL}
      {isPlaying}
      {isLoading}
      {playbackState}
      positionMs={SHOWN_POSITION}
      {durationMs}
      volume={localVolume}
      isLiked={localLiked}
      shuffleEnabled={localShuffle}
      repeatMode={localRepeat}
      {sleepTimerEnabled}
      {sleepTimerTimeLeftMs}
      {settings}
      palette={PALETTE}
      wide={IS_WIDE}
      compact={IS_COMPACT}
      viewportWidth={viewportWidth}
      currentLyric={TICKER_LINE}
      currentLineProgress={CURRENT_LINE_PROGRESS}
      hasLyrics={HAS_LYRICS}
      queueLength={queue.length}
      queueIndex={queueIndex}
      reducedMotion={REDUCED_MOTION}
      onPlayPause={togglePlay}
      onNext={goNext}
      onPrevious={goPrev}
      onScrub={seekScrub}
      onCommit={seekCommit}
      onVolumeChange={changeVolume}
      onToggleLike={toggleLike}
      onToggleShuffle={toggleShuffle}
      onCycleRepeat={cycleRepeat}
      onOpenLyrics={openLyrics}
      onOpenQueue={openQueue}
      onOpenMenu={openMenu}
      onOpenAod={openAod}
      onCollapse={() => { onCollapse?.(); emitEvent("collapse"); }}
      onShare={() => { onShare?.(); emitEvent("share"); }}
      onAddToPlaylist={() => { onAddToPlaylist?.(); emitEvent("add-to-playlist"); }}
      onSleepTimer={() => { emitEvent("sleep-timer"); }}
    />
  {/if}

  {#if showSettings && showCustomizationPanel}
    <aside class="at-settings" role="dialog" aria-label="ArchiveTune customization">
      <header class="at-settings-header">
        <div>
          <div class="at-settings-kicker">ArchiveTune</div>
          <div class="at-settings-title">Player customisation</div>
        </div>
        <button type="button" class="at-ghost-btn" onclick={() => { showSettings = false; }} aria-label="Close settings">
          <AtIcons name="close" size={20} />
        </button>
      </header>
      <div class="at-settings-body">
        {#each queueGroups as { group, options } (group)}
          <section class="at-settings-group">
            <h3>{group}</h3>
            {#each options as option (option.id)}
              <label class="at-setting-row" class:at-setting-select={option.type === "select"} class:at-setting-toggle={option.type === "toggle"} class:at-setting-range={option.type === "range"}>
                <span class="at-setting-label" title={option.description ?? option.label}>{option.label}</span>
                {#if option.type === "toggle"}
                  <input
                    type="checkbox"
                    checked={Boolean(settings[option.id])}
                    onchange={(e) => setSetting(option.id, (e.currentTarget as HTMLInputElement).checked)}
                  />
                {:else if option.type === "select"}
                  <select
                    value={String(settings[option.id] ?? option.default)}
                    onchange={(e) => setSetting(option.id, (e.currentTarget as HTMLSelectElement).value)}
                  >
                    {#each option.options ?? [] as opt (opt.value)}
                      <option value={opt.value}>{opt.label}</option>
                    {/each}
                  </select>
                {:else if option.type === "range"}
                  <span class="at-setting-range-wrap">
                    <input
                      type="range"
                      min={option.min ?? 0}
                      max={option.max ?? 100}
                      step={option.step ?? 1}
                      value={Number(settings[option.id] ?? option.default)}
                      oninput={(e) => setSetting(option.id, Number((e.currentTarget as HTMLInputElement).value))}
                    />
                    <span class="at-setting-value">{Number(settings[option.id] ?? option.default)}{option.unit ?? ""}</span>
                  </span>
                {:else if option.type === "text"}
                  <input
                    type="text"
                    value={String(settings[option.id] ?? "")}
                    placeholder="https://…"
                    onchange={(e) => setSetting(option.id, (e.currentTarget as HTMLInputElement).value)}
                  />
                {/if}
              </label>
            {/each}
          </section>
        {/each}
      </div>
    </aside>
  {/if}

  {#if showMenu}
    <div class="at-menu-scrim" role="presentation" onclick={closeMenu}></div>
    <div class="at-menu-sheet" role="dialog" aria-label="Player menu">
      <div class="at-menu-handle" aria-hidden="true"></div>
      <button type="button" class="at-menu-item" onclick={() => { closeMenu(); onSleepTimer?.(); emitEvent("sleep-timer"); }}>
        <AtIcons name="bedtime" size={22} /><span>Sleep timer</span>
      </button>
      <button type="button" class="at-menu-item" onclick={() => { closeMenu(); openAod(); }}>
        <AtIcons name="aod" size={22} /><span>Always-on display</span>
      </button>
      <button type="button" class="at-menu-item" onclick={() => { closeMenu(); onShare?.(); emitEvent("share"); }}>
        <AtIcons name="share" size={22} /><span>Share</span>
      </button>
      <button type="button" class="at-menu-item" onclick={() => { closeMenu(); onAddToPlaylist?.(); emitEvent("add-to-playlist"); }}>
        <AtIcons name="playlist-add" size={22} /><span>Add to playlist</span>
      </button>
      <button type="button" class="at-menu-item at-menu-cancel" onclick={closeMenu}>
        <AtIcons name="close" size={22} /><span>Close</span>
      </button>
    </div>
  {/if}

  {#if showAod}
    <div class="at-aod-overlay">
      <AtAod
        {track}
        {isPlaying}
        {isLoading}
        positionMs={SHOWN_POSITION}
        {durationMs}
        lyricText={TICKER_LINE}
        artworkColor={PALETTE.accent}
        {settings}
        onPlayPause={togglePlay}
        onNext={goNext}
        onPrevious={goPrev}
        onSeek={(ms) => { onSeek?.(ms); emitEvent("seek", ms); }}
        onSeekFinished={(ms) => { onSeekFinished?.(ms); }}
        onExit={() => { showAod = false; emitEvent("close-aod"); }}
      />
    </div>
  {/if}
</div>
