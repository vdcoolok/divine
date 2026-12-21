<script lang="ts">
  import "./styles.css";
  import {
    buildRiffThemeVars,
    cssVarsToString,
    formatRiffTime,
    hexToRgb,
    loadRiffCustomThemes,
    loadRiffSettings,
    riffIconRows,
    RIFF_DEFAULTS,
    rgbToHsl,
    saveRiffCustomThemes,
    saveRiffSettings,
    hslToHex,
    type RiffCustomThemeEntry,
    type RiffSettings,
  } from "./themes.ts";
  import type { RiffLyricLine, RiffPlayerProps, RiffTrack, RiffWord } from "./types.ts";
  import RiffLyrics from "./RiffLyrics.svelte";
  import RiffVisualizer from "./RiffVisualizer.svelte";
  import RiffSettingsPanel from "./RiffSettings.svelte";

  let {
    track = null,
    queue = [],
    playing = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    attribution = "Riff · github.com/rootscripts/riff · MIT",
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
  }: RiffPlayerProps = $props();

  let settings = $state<RiffSettings>(loadRiffSettings());
  let customThemes = $state<RiffCustomThemeEntry[]>(loadRiffCustomThemes());
  let settingsOpen = $state(false);
  let settingsTab = $state("appearance");
  let queueOpen = $state(false);
  let lyricsOpen = $state(false);
  let tvKaraokeOpen = $state(false);
  let tvToolsOpen = $state(false);
  let rightPanelVisible = $state(true);
  let autoArt = $state<{ accent: string; mode: "light" | "dark"; artwork: string } | null>(null);
  let progressEl: HTMLDivElement | undefined = $state();
  let dragging = $state<number | null>(null);
  let tvk = $state({ font: "Google Sans", align: "left", size: 90, weight: 500, gap: 4, anim: "slide", speed: 900, visualizer: true, visualizerLyrics: false, blur: 16 });

  const icons = riffIconRows();
  const activeIcon = $derived(icons.find((i) => i.id === settings.appIcon) ?? icons[0]);

  const effectiveDuration = $derived(
    durationMs > 0 ? durationMs : Math.max(track?.durationMs ?? 0, positionMs + 180000),
  );

  const effectiveSettings = $derived.by<RiffSettings>(() => {
    if (settings.themeMode !== "auto" || !autoArt || autoArt.artwork !== track?.artwork) return settings;
    return { ...settings, accent: autoArt.accent, themeMode: autoArt.mode };
  });

  const effectiveMode = $derived<"light" | "dark">(
    effectiveSettings.themeMode === "light" ? "light" : "dark",
  );

  const themeVars = $derived(buildRiffThemeVars(effectiveSettings, effectiveMode));
  const themeStyle = $derived(cssVarsToString(themeVars));

  const parsedLyrics = $derived.by(() => parseLyricsInput(lyrics, track?.title ?? ""));

  const shownPosition = $derived(dragging ?? positionMs);
  const progressFraction = $derived(effectiveDuration > 0 ? Math.min(1, Math.max(0, shownPosition / effectiveDuration)) : 0);

  const secondaryColor = $derived.by(() => {
    const { r, g, b } = hexToRgb(effectiveSettings.accent);
    const hsl = rgbToHsl(r, g, b);
    return hslToHex((hsl.h + 40) % 360, hsl.s, hsl.l);
  });

  const activeLineIndex = $derived.by(() => {
    if (!parsedLyrics.synced || parsedLyrics.lines.length === 0) return -1;
    const now = positionMs + effectiveSettings.lyricsOffsetMs;
    let found = -1;
    for (let i = 0; i < parsedLyrics.lines.length; i += 1) {
      if (parsedLyrics.lines[i].fromMs <= now) found = i;
      else break;
    }
    return found;
  });

  const activeLyricText = $derived(
    activeLineIndex >= 0 ? parsedLyrics.lines[activeLineIndex]?.text ?? "" : (track?.title ?? ""),
  );

  function parseLyricsInput(
    input: RiffPlayerProps["lyrics"],
    title: string,
  ): { lines: RiffLyricLine[]; plainText: string; synced: boolean; wordTimed: boolean } {
    if (!input) return { lines: [], plainText: "", synced: false, wordTimed: false };
    if (typeof input === "string") {
      const text = input.trim();
      if (!text) return { lines: [], plainText: "", synced: false, wordTimed: false };
      if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(text) || /<\d{1,3}:\d{2}/.test(text)) {
        return parseLrc(text);
      }
      return { lines: [], plainText: text, synced: false, wordTimed: false };
    }
    if (Array.isArray(input)) {
      const lines = normalizeLines(input);
      return { lines, plainText: lines.map((l) => l.text).join("\n"), synced: lines.some((l) => l.fromMs > 0), wordTimed: lines.some((l) => (l.words?.length ?? 0) > 0) };
    }
    const lines = normalizeLines(input.lines ?? []);
    const synced = input.synced ?? lines.some((l) => l.fromMs > 0);
    return {
      lines,
      plainText: input.plainText ?? (lines.length ? lines.map((l) => l.text).join("\n") : ""),
      synced,
      wordTimed: input.wordTimed ?? lines.some((l) => (l.words?.length ?? 0) > 0),
    };
    function normalizeLines(raw: RiffLyricLine[]): RiffLyricLine[] {
      return raw
        .map((line, i, arr) => ({
          fromMs: Math.max(0, Math.round(line.fromMs ?? 0)),
          toMs: line.toMs ?? arr[i + 1]?.fromMs ?? (line.fromMs ?? 0) + 5000,
          text: line.text ?? "",
          words: line.words,
        }))
        .sort((a, b) => a.fromMs - b.fromMs);
    }
  }

  function parseLrc(text: string): { lines: RiffLyricLine[]; plainText: string; synced: boolean; wordTimed: boolean } {
    const out: { fromMs: number; text: string; words?: RiffWord[] }[] = [];
    const tagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    let wordTimed = false;
    for (const rawLine of text.split(/\r?\n/)) {
      const stamps: number[] = [];
      let match: RegExpExecArray | null;
      tagRe.lastIndex = 0;
      while ((match = tagRe.exec(rawLine))) {
        const ms = parseInt(match[1], 10) * 60000 + parseInt(match[2], 10) * 1000 + (match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0);
        stamps.push(ms);
      }
      if (stamps.length === 0) continue;
      const body = rawLine.replace(tagRe, "").trim();
      if (!body) continue;
      const wordRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
      const words: RiffWord[] = [];
      let wm: RegExpExecArray | null;
      while ((wm = wordRe.exec(body))) {
        const ms = parseInt(wm[1], 10) * 60000 + parseInt(wm[2], 10) * 1000 + (wm[3] ? parseInt(wm[3].padEnd(3, "0").slice(0, 3), 10) : 0);
        words.push({ fromMs: ms, toMs: ms, text: wm[4] });
      }
      if (words.length > 0) wordTimed = true;
      const plain = words.length > 0 ? words.map((w) => w.text).join("") : body;
      for (const ms of stamps) out.push({ fromMs: ms, text: plain, ...(words.length > 0 ? { words } : {}) });
    }
    out.sort((a, b) => a.fromMs - b.fromMs);
    const lines: RiffLyricLine[] = out.map((line, i) => {
      const toMs = out[i + 1]?.fromMs ?? line.fromMs + 5000;
      const words = line.words?.map((w, wi, arr) => ({
        fromMs: w.fromMs,
        toMs: arr[wi + 1]?.fromMs ?? toMs,
        text: w.text,
      }));
      return { fromMs: line.fromMs, toMs, text: line.text, ...(words ? { words } : {}) };
    });
    return { lines, plainText: lines.map((l) => l.text).join("\n"), synced: lines.length > 0, wordTimed };
  }

  function seekFromEvent(event: PointerEvent) {
    if (!progressEl) return;
    const rect = progressEl.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * effectiveDuration);
  }

  function onProgressDown(event: PointerEvent) {
    if (event.button !== 0 || !progressEl) return;
    const ms = seekFromEvent(event);
    if (ms == null) return;
    dragging = ms;
    progressEl.setPointerCapture?.(event.pointerId);
  }
  function onProgressMove(event: PointerEvent) {
    if (dragging === null) return;
    const ms = seekFromEvent(event);
    if (ms != null) dragging = ms;
  }
  function onProgressUp(event: PointerEvent) {
    if (dragging === null) return;
    const ms = seekFromEvent(event) ?? dragging;
    dragging = null;
    onSeek?.(ms);
  }
  function onProgressKey(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 5000 : event.key === "ArrowLeft" ? -5000 : 0;
    if (step === 0) return;
    event.preventDefault();
    onSeek?.(Math.min(effectiveDuration, Math.max(0, positionMs + step)));
  }

  function seekFraction(fraction: number) {
    onSeek?.(Math.round(Math.min(1, Math.max(0, fraction)) * effectiveDuration));
  }

  function onVolumeInput(event: Event) {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    onVolumeChange?.(Math.min(1, Math.max(0, value)));
  }

  // persist settings
  $effect(() => {
    saveRiffSettings(settings);
  });
  $effect(() => {
    saveRiffCustomThemes(customThemes);
  });

  // inject enabled custom CSS theme
  $effect(() => {
    const enabled = customThemes.filter((entry) => entry.enabled);
    if (typeof document === "undefined") return;
    const existing = document.getElementById("riff-custom-theme-style") as HTMLStyleElement | null;
    const css = enabled.map((e) => `/* ${e.name} */\n${e.css}`).join("\n");
    if (!css) {
      existing?.remove();
      return;
    }
    const el = existing ?? document.createElement("style");
    el.id = "riff-custom-theme-style";
    el.textContent = css;
    if (!existing) document.head.appendChild(el);
  });

  // Auto album theme: extract accent + luminance from artwork
  $effect(() => {
    const mode = settings.themeMode;
    const artwork = track?.artwork ?? "";
    if (mode !== "auto" || !artwork) {
      autoArt = null;
      return;
    }
    if (autoArt?.artwork === artwork) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 24;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0, count = 0;
        let lum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 60) continue;
          const pr = data[i], pg = data[i + 1], pb = data[i + 2];
          const l = (pr * 299 + pg * 587 + pb * 114) / 1000;
          lum += l;
          if (l > 40) {
            r += pr; g += pg; b += pb; count += 1;
          }
        }
        const pixels = data.length / 4;
        const avgLum = pixels ? lum / pixels : 0;
        const accent = count > 0 ? `#${[r / count, g / count, b / count].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` : "#5142d7";
        autoArt = { accent, mode: avgLum > 140 ? "dark" : "light", artwork };
      } catch {
        autoArt = { accent: "#5142d7", mode: "dark", artwork };
      }
    };
    img.onerror = () => {
      if (!cancelled) autoArt = { accent: "#5142d7", mode: "dark", artwork };
    };
    img.src = artwork;
    return () => {
      cancelled = true;
    };
  });

  // TV karaoke runtime
  let tvkCurrentIndex = $state(0);
  $effect(() => {
    if (!tvKaraokeOpen || parsedLyrics.lines.length === 0) return;
    const now = positionMs + effectiveSettings.lyricsOffsetMs;
    let idx = 0;
    parsedLyrics.lines.forEach((line, i) => {
      if (line.fromMs <= now) idx = i;
    });
    if (idx !== tvkCurrentIndex) tvkCurrentIndex = idx;
  });

  function closeTvKaraoke() {
    tvKaraokeOpen = false;
    tvToolsOpen = false;
  }
  function openTvKaraoke() {
    tvKaraokeOpen = true;
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      if (tvKaraokeOpen) closeTvKaraoke();
      else if (settingsOpen) settingsOpen = false;
      else if (queueOpen) queueOpen = false;
      return;
    }
    if (event.key === " " && !isInputTarget(event.target)) {
      event.preventDefault();
      onPlayPause?.();
    }
  }
  function isInputTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName) || target.isContentEditable;
  }
</script>

<svelte:window onkeydown={handleKey} />

<section
  class="riff-player"
  class:theme-light={effectiveMode === "light"}
  class:theme-dark={effectiveMode === "dark"}
  class:glass={settings.adv.liquid_glass}
  class:reduce-motion={settings.adv.reduce_motion}
  class:highlight-buttons={settings.adv.highlight_buttons}
  class:compact-controls={settings.adv.compact_engine_btns}
  style={themeStyle}
  data-riff-accent={effectiveSettings.accent}
>
  <div class="riff-bg" aria-hidden="true">
    <div class="riff-bg-mesh" class:visible={settings.adv.mesh_gradient}></div>
    {#if settings.adv.cover_bg && track?.artwork}
      <div class="riff-bg-cover" style="background-image:url('{track.artwork}')"></div>
      <div class="riff-bg-scrim"></div>
    {/if}
  </div>

  <!-- Top bar -->
  <header class="riff-topbar">
    <div class="riff-brand">
      {#if activeIcon?.src}
        <img src={activeIcon.src} alt="" class="riff-brand-icon" draggable="false" />
      {/if}
      <span class="riff-wordmark">Riff</span>
    </div>
    <div class="riff-top-actions">
      <button
        type="button"
        class="icon-btn"
        class:active={queueOpen}
        title="Queue"
        aria-label="Toggle queue"
        onclick={() => {
          queueOpen = !queueOpen;
          if (queueOpen) settingsOpen = false;
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10" /><path d="M19 15v5l3-2.5-3-2.5Z" fill="currentColor" stroke="none" /></svg>
      </button>
      <button type="button" class="icon-btn" title="Fullscreen karaoke" aria-label="Fullscreen karaoke" onclick={openTvKaraoke}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
      </button>
      <button
        type="button"
        class="icon-btn"
        class:active={settingsOpen}
        title="Settings"
        aria-label="Open settings"
        onclick={() => {
          settingsOpen = !settingsOpen;
          if (settingsOpen) queueOpen = false;
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54h.01A1.7 1.7 0 0 0 10 3V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" /></svg>
      </button>
    </div>
  </header>

  <!-- Main -->
  <main class="riff-main" class:settings-open={settingsOpen}>
    <div class="riff-stage">
      <div class="riff-now-playing" class:align-center={settings.npAlign === "center"} class:no-lyrics={!rightPanelVisible}>
        <div class="riff-toolbar" aria-label="Now playing toolbar">
          <button type="button" class="pill-icon-btn" title="Edit lyrics" aria-label="Edit lyrics" disabled>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
          </button>
          <button type="button" class="pill-icon-btn" title="Sync lyrics" aria-label="Sync lyrics" disabled>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          </button>
          <button type="button" class="pill-icon-btn" title="Toggle lyrics panel" aria-label="Toggle lyrics panel" onclick={() => (rightPanelVisible = !rightPanelVisible)}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M15 4v16" /></svg>
          </button>
          <button type="button" class="pill-icon-btn" title="Fullscreen karaoke" aria-label="Fullscreen karaoke" onclick={openTvKaraoke}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>

        <div class="riff-art-wrap">
          {#if track?.artwork}
            <div class="riff-cover-glow" style="background-image:url('{track.artwork}')"></div>
          {/if}
          {#if track?.artwork}
            <img class="riff-art" src={track.artwork} alt={track.title ? `${track.title} cover` : "Cover"} draggable="false" />
          {:else}
            <div class="riff-art riff-art-placeholder" aria-hidden="true">
              <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor" opacity="0.4"><path d="M12 3v10.55a4 4 0 1 0 2 3.45V7h4V3h-6Z" /></svg>
            </div>
          {/if}
        </div>

        <div class="riff-meta">
          <h1 class="riff-title">{track?.title ?? "Nothing playing"}</h1>
          <p class="riff-artist">{track?.artist ?? "Pick a track to start"}</p>
          {#if track?.album}<p class="riff-album">{track.album}</p>{/if}
          {#if track?.durationMs}
            <p class="riff-duration-line">{formatRiffTime(positionMs)} / {formatRiffTime(track.durationMs)}</p>
          {/if}
        </div>

        <div class="riff-inline-controls">
          <button type="button" class="icon-btn" title="Previous" aria-label="Previous track" onclick={() => onPrev?.()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
          </button>
          <button type="button" class="play-btn" class:filled={settings.adv.play_btn_bg} title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
            {#if playing}
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
            {:else}
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            {/if}
          </button>
          <button type="button" class="icon-btn" title="Next" aria-label="Next track" onclick={() => onNext?.()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
          </button>
        </div>

        <div class="riff-progress-wrap">
          <span class="riff-time">{formatRiffTime(shownPosition)}</span>
          <div
            class="riff-progress"
            class:wavy={settings.adv.wavy_progress}
            class:no-track={!settings.adv.progress_bg}
            class:with-knob={settings.adv.progress_knob}
            role="slider"
            tabindex="0"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration / 1000)}
            aria-valuenow={Math.round(shownPosition / 1000)}
            aria-valuetext={`${formatRiffTime(shownPosition)} of ${formatRiffTime(effectiveDuration)}`}
            bind:this={progressEl}
            onpointerdown={onProgressDown}
            onpointermove={onProgressMove}
            onpointerup={onProgressUp}
            onpointercancel={() => (dragging = null)}
            onkeydown={onProgressKey}
            style="--progress:{progressFraction * 100}%"
          >
            <span class="riff-progress-track"></span>
            <span class="riff-progress-fill"></span>
            {#if settings.adv.progress_knob}<span class="riff-progress-knob"></span>{/if}
          </div>
          <span class="riff-time">{formatRiffTime(effectiveDuration)}</span>
        </div>
      </div>

      {#if rightPanelVisible}
        <aside class="riff-right-panel" class:mobile-open={lyricsOpen} aria-label="Lyrics">
          <div class="right-panel-banner" aria-hidden="true">
            <div class="banner-image" style={track?.artwork ? `background-image:url('${track.artwork}')` : ""}></div>
            <div class="riff-panel-viz">
              <RiffVisualizer
                style={effectiveSettings.vizStyle}
                playing={playing}
                positionMs={positionMs}
                sensitivity={effectiveSettings.vizSensitivity}
                smooth={effectiveSettings.vizSmooth}
                connected={effectiveSettings.vizConnected}
                primary={themeVars["--riff-primary"]}
                secondary={secondaryColor}
              />
            </div>
          </div>
          <header class="right-panel-header">
            <div class="lyrics-panel-label">
              <span>Lyrics</span>
              <span class="lyrics-source-tag">{parsedLyrics.synced ? (parsedLyrics.wordTimed ? "Word synced" : "Synced") : "Plain"}</span>
            </div>
            <div class="right-panel-header-actions">
              <button type="button" class="lyrics-action-btn" title="Fullscreen karaoke" aria-label="Fullscreen karaoke" onclick={openTvKaraoke}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
              </button>
              <button
                type="button"
                class="lyrics-action-btn"
                title="Lyrics mode"
                aria-label="Toggle lyrics mode"
                onclick={() => (settings.lyricsMode = settings.lyricsMode === "line" ? "word" : "line")}
              >
                <span class="mode-chip">{settings.lyricsMode === "word" ? "Word" : "Line"}</span>
              </button>
              <button type="button" class="lyrics-action-btn" title="More options" aria-label="More options" onclick={() => (settingsOpen = true)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
              </button>
            </div>
          </header>
          <div class="right-panel-body">
            <RiffLyrics
              lines={parsedLyrics.lines}
              plainText={parsedLyrics.plainText}
              synced={parsedLyrics.synced}
              wordTimed={parsedLyrics.wordTimed}
              positionMs={positionMs}
              playing={playing}
              mode={settings.lyricsMode}
              wordStyle={settings.lyricsWordStyle}
              ease={settings.lyricsEase}
              speed={settings.lyricsSpeed}
              gradientTightness={settings.lyricsGradientTightness}
              karaokeWords={settings.adv.karaoke_words}
              autoscroll={settings.adv.lyrics_autoscroll}
              align={settings.npAlign}
              offsetMs={settings.lyricsOffsetMs}
              reduceMotion={settings.adv.reduce_motion}
              onSeek={onSeek}
            />
          </div>
        </aside>
      {/if}

      <div class="mobile-lyrics-sheet" class:open={lyricsOpen}>
        <div class="sheet-head">
          <span>Lyrics</span>
          <button type="button" class="icon-btn" aria-label="Close lyrics" onclick={() => (lyricsOpen = false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div class="sheet-body">
          <RiffLyrics
            lines={parsedLyrics.lines}
            plainText={parsedLyrics.plainText}
            synced={parsedLyrics.synced}
            wordTimed={parsedLyrics.wordTimed}
            positionMs={positionMs}
            playing={playing}
            mode={settings.lyricsMode}
            wordStyle={settings.lyricsWordStyle}
            ease={settings.lyricsEase}
            speed={settings.lyricsSpeed}
            gradientTightness={settings.lyricsGradientTightness}
            karaokeWords={settings.adv.karaoke_words}
            autoscroll={settings.adv.lyrics_autoscroll}
            align={settings.npAlign}
            offsetMs={settings.lyricsOffsetMs}
            reduceMotion={settings.adv.reduce_motion}
            onSeek={onSeek}
          />
        </div>
      </div>

      {#if queueOpen}
        <aside class="riff-queue" aria-label="Queue">
          <header class="queue-head">
            <div>
              <h2>Queue</h2>
              <span>{queue.length} {queue.length === 1 ? "track" : "tracks"}</span>
            </div>
            <button type="button" class="icon-btn" aria-label="Close queue" onclick={() => (queueOpen = false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </header>
          <ol class="queue-list">
            {#each queue as item, index (item.id ?? `${item.title}-${index}`)}
              {@const isCurrent = (item.id && track?.id && item.id === track.id) || (!track?.id && track?.title === item.title && track?.artist === item.artist)}
              <li>
                <button type="button" class="queue-row" class:current={isCurrent} onclick={() => onSelectTrack?.(index, item)}>
                  {#if item.artwork}
                    <img src={item.artwork} alt="" />
                  {:else}
                    <span class="queue-art-empty"></span>
                  {/if}
                  <span class="queue-meta">
                    <span class="queue-title">{item.title}</span>
                    <span class="queue-artist">{item.artist ?? "Unknown artist"}</span>
                  </span>
                  {#if item.durationMs}<span class="queue-duration">{formatRiffTime(item.durationMs)}</span>{/if}
                </button>
              </li>
            {:else}
              <li class="queue-empty">Queue is empty.</li>
            {/each}
          </ol>
        </aside>
      {/if}

      {#if settingsOpen}
        <div class="riff-settings-drawer">
          <RiffSettingsPanel bind:settings bind:customThemes bind:activeTab={settingsTab} onClose={() => (settingsOpen = false)} />
        </div>
      {/if}
    </div>
  </main>

  <!-- Bottom playbar -->
  <footer class="riff-playbar">
    <div class="playbar-info">
      {#if track?.artwork}
        <img class="playbar-art" src={track.artwork} alt="" draggable="false" />
      {:else}
        <div class="playbar-art playbar-art-empty"></div>
      {/if}
      <div class="playbar-meta">
        <span class="playbar-title">{track?.title ?? "Nothing playing"}</span>
        <span class="playbar-artist">{track?.artist ?? "—"}</span>
      </div>
    </div>

    <div class="playbar-center">
      <div class="playbar-buttons">
        <button type="button" class="icon-btn subtle" title="Previous" aria-label="Previous track" onclick={() => onPrev?.()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
        </button>
        <button type="button" class="playbar-play" class:filled={settings.adv.play_btn_bg} title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
          {#if playing}
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
          {:else}
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
          {/if}
        </button>
        <button type="button" class="icon-btn subtle" title="Next" aria-label="Next track" onclick={() => onNext?.()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
        </button>
      </div>
      <div class="playbar-progress-row">
        <span class="riff-time">{formatRiffTime(shownPosition)}</span>
        <div
          class="riff-progress compact"
          class:wavy={settings.adv.wavy_progress}
          class:no-track={!settings.adv.progress_bg}
          class:with-knob={settings.adv.progress_knob}
          role="slider"
          tabindex="0"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration / 1000)}
          aria-valuenow={Math.round(shownPosition / 1000)}
          onpointerdown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
            dragging = Math.round(ratio * effectiveDuration);
          }}
          onpointermove={(e) => {
            if (dragging === null) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
            dragging = Math.round(ratio * effectiveDuration);
          }}
          onpointerup={(e) => {
            if (dragging === null) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const ms = Math.round(ratio * effectiveDuration);
            dragging = null;
            onSeek?.(ms);
          }}
          onpointercancel={() => (dragging = null)}
          onkeydown={onProgressKey}
          style="--progress:{progressFraction * 100}%"
        >
          <span class="riff-progress-track"></span>
          <span class="riff-progress-fill"></span>
          {#if settings.adv.progress_knob}<span class="riff-progress-knob"></span>{/if}
        </div>
        <span class="riff-time">{formatRiffTime(effectiveDuration)}</span>
      </div>
    </div>

    <div class="playbar-right">
      <button type="button" class="icon-btn subtle mobile-lyrics-btn" title="Lyrics" aria-label="Show lyrics" onclick={() => (lyricsOpen = true)}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 11h12M4 16h9" /></svg>
      </button>
      <div class="volume-wrap">
        <button
          type="button"
          class="icon-btn subtle"
          title={volume <= 0 ? "Unmute" : "Mute"}
          aria-label={volume <= 0 ? "Unmute" : "Mute"}
          onclick={() => onVolumeChange?.(volume <= 0 ? 1 : 0)}
        >
          {#if volume <= 0}
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="m16 9 5 6M21 9l-5 6" /></svg>
          {:else}
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>
          {/if}
        </button>
        <input
          class="volume-slider"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          aria-label="Volume"
          oninput={onVolumeInput}
          style="--vol:{Math.round(volume * 100)}%"
        />
      </div>
      <button type="button" class="icon-btn subtle karaoke-bar-btn" title="Lyrics (Fullscreen)" aria-label="Fullscreen karaoke" onclick={openTvKaraoke}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a7 7 0 0 0-7 7v4a5 5 0 0 0 9.6 2H16a2 2 0 0 0 2-2V9a6 6 0 0 0-6-6Zm0 2a5 5 0 0 1 5 5h-2V9a3 3 0 0 0-6 0v1H7V10a5 5 0 0 1 5-5Z" /></svg>
      </button>
      <button
        type="button"
        class="icon-btn subtle"
        class:active={settingsOpen}
        title="Settings"
        aria-label="Open settings"
        onclick={() => (settingsOpen = !settingsOpen)}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
      </button>
    </div>
  </footer>

  <div class="riff-attribution" title={attribution}>{attribution}</div>

  <!-- Fullscreen TV karaoke -->
  {#if tvKaraokeOpen}
    <div
      class="riff-tvk"
      class:align-center={tvk.align === "center"}
      class:show-cover={false}
      style={`--tvk-size:${tvk.size};--tvk-weight:${tvk.weight};--tvk-gap:${tvk.gap};--tvk-blur:${tvk.blur}px;--tvk-speed:${tvk.speed}ms;--tvk-font:${tvk.font}`}
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen karaoke"
    >
      <div class="tvk-bg" aria-hidden="true">
        {#if track?.artwork}
          <div class="tvk-bg-image" style="background-image:url('{track.artwork}')"></div>
        {/if}
        <div class="tvk-bg-scrim"></div>
        {#if tvk.visualizer}
          <div class="tvk-viz" class:behind-lyrics={tvk.visualizerLyrics}>
            <RiffVisualizer
              style={effectiveSettings.vizStyle}
              playing={playing}
              positionMs={positionMs}
              sensitivity={effectiveSettings.vizSensitivity}
              smooth={effectiveSettings.vizSmooth}
              connected={effectiveSettings.vizConnected}
              primary={themeVars["--riff-primary"]}
              secondary={secondaryColor}
            />
          </div>
        {/if}
      </div>

      <div class="tvk-top">
        <button type="button" class="tvk-close" title="Edit lyrics" aria-label="Edit lyrics" disabled>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        </button>
        <button type="button" class="tvk-close" title="Customize lyrics" aria-label="Customize lyrics" onclick={() => (tvToolsOpen = !tvToolsOpen)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
        </button>
        <button type="button" class="tvk-close" title="Toggle album cover" aria-label="Toggle album cover" onclick={() => (tvk.visualizer = !tvk.visualizer)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="12" cy="12" r="3" /></svg>
        </button>
        <button type="button" class="tvk-close" title="More options" aria-label="More options" onclick={() => (tvToolsOpen = !tvToolsOpen)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
        </button>
      </div>

      {#if tvToolsOpen}
        <aside class="tvk-tools" aria-label="Karaoke customization">
          <h2>Karaoke style</h2>
          <label>
            <span>Font</span>
            <select bind:value={tvk.font}>
              <option value="Google Sans">Google Sans</option>
              <option value="Unbounded">Unbounded</option>
              <option value="System">System</option>
              <option value="Mono">Mono</option>
            </select>
          </label>
          <label>
            <span>Alignment</span>
            <div class="segmented">
              <button type="button" class="seg-btn" class:active={tvk.align === "left"} onclick={() => (tvk.align = "left")}>Left</button>
              <button type="button" class="seg-btn" class:active={tvk.align === "center"} onclick={() => (tvk.align = "center")}>Center</button>
            </div>
          </label>
          <label>
            <span>Size · {tvk.size}</span>
            <input type="range" min="40" max="160" step="2" bind:value={tvk.size} />
          </label>
          <label>
            <span>Weight · {tvk.weight}</span>
            <input type="range" min="300" max="800" step="100" bind:value={tvk.weight} />
          </label>
          <label>
            <span>Line gap · {tvk.gap}</span>
            <input type="range" min="0" max="24" step="1" bind:value={tvk.gap} />
          </label>
          <label>
            <span>Animation speed · {tvk.speed}ms</span>
            <input type="range" min="200" max="2000" step="100" bind:value={tvk.speed} />
          </label>
          <label>
            <span>Background blur · {tvk.blur}px</span>
            <input type="range" min="0" max="40" step="2" bind:value={tvk.blur} />
          </label>
          <label class="tvk-toggle">
            <span>Show visualizer</span>
            <button type="button" class="switch" class:on={tvk.visualizer} onclick={() => (tvk.visualizer = !tvk.visualizer)}><span></span></button>
          </label>
          <label class="tvk-toggle">
            <span>Visualizer behind lyrics</span>
            <button type="button" class="switch" class:on={tvk.visualizerLyrics} onclick={() => (tvk.visualizerLyrics = !tvk.visualizerLyrics)}><span></span></button>
          </label>
          <label class="tvk-toggle">
            <span>Word karaoke style</span>
            <button type="button" class="switch" class:on={settings.lyricsWordStyle === "gradient"} onclick={() => (settings.lyricsWordStyle = settings.lyricsWordStyle === "gradient" ? "words" : "gradient")}><span></span></button>
          </label>
        </aside>
      {/if}

      <div class="tvk-layout">
        <div class="tvk-meta">
          <div class="tvk-title-row">
            <span class="tvk-title">{track?.title ?? "Nothing playing"}</span>
          </div>
          <div class="tvk-artist-row">
            <span class="tvk-artist">{track?.artist ?? ""}</span>
            {#if track?.album}<span class="tvk-album"> · {track.album}</span>{/if}
          </div>
        </div>

        <div class="tvk-content" aria-live="polite">
          {#if parsedLyrics.synced && parsedLyrics.lines.length > 0}
            {@const prevIndex = Math.max(0, tvkCurrentIndex - 1)}
            {@const nextIndex = Math.min(parsedLyrics.lines.length - 1, tvkCurrentIndex + 1)}
            {#if tvkCurrentIndex > 0}
              <div class="tvk-line prev">{parsedLyrics.lines[prevIndex]?.text}</div>
            {/if}
            {@const current = parsedLyrics.lines[tvkCurrentIndex]}
            {@const now = positionMs + effectiveSettings.lyricsOffsetMs}
            <div class="tvk-line current">
              {#if parsedLyrics.wordTimed && current?.words?.length && settings.adv.karaoke_words}
                {#each current.words as word, wi (wi)}
                  {@const p = now <= word.fromMs ? 0 : now >= word.toMs ? 1 : (now - word.fromMs) / Math.max(1, word.toMs - word.fromMs)}
                  <span class="tvk-word" style={`--wp:${p}`}>{word.text}</span>
                {/each}
              {:else}
                {current?.text}
              {/if}
            </div>
            {#if tvkCurrentIndex < parsedLyrics.lines.length - 1}
              <div class="tvk-line next">{parsedLyrics.lines[nextIndex]?.text}</div>
            {/if}
          {:else}
            <div class="tvk-line current plain">{activeLyricText}</div>
            {#if parsedLyrics.plainText}
              <div class="tvk-plain-lines">
                {#each parsedLyrics.plainText.split("\n").slice(0, 8) as line, i (i)}
                  <div class="tvk-line next">{line}</div>
                {/each}
              </div>
            {/if}
          {/if}
        </div>
      </div>

      <div class="tvk-bottom">
        <div class="tvk-progress-row">
          <span>{formatRiffTime(shownPosition)}</span>
          <div
            class="riff-progress compact"
            role="slider"
            tabindex="0"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration / 1000)}
            aria-valuenow={Math.round(shownPosition / 1000)}
            onpointerdown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              seekFraction((e.clientX - rect.left) / Math.max(1, rect.width));
            }}
            onkeydown={onProgressKey}
            style="--progress:{progressFraction * 100}%"
          >
            <span class="riff-progress-track"></span>
            <span class="riff-progress-fill"></span>
          </div>
          <span>{formatRiffTime(effectiveDuration)}</span>
        </div>
        <div class="tvk-controls">
          <button type="button" class="icon-btn" title="Previous" aria-label="Previous track" onclick={() => onPrev?.()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
          </button>
          <button type="button" class="play-btn" title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
            {#if playing}
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
            {:else}
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            {/if}
          </button>
          <button type="button" class="icon-btn" title="Next" aria-label="Next track" onclick={() => onNext?.()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
          </button>
        </div>
        <button type="button" class="tvk-exit" title="Close (Esc)" aria-label="Close karaoke" onclick={closeTvKaraoke}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </div>
  {/if}
</section>
