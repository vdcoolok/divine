<script lang="ts">
  import "./styles.css";
  import { onMount } from "svelte";
  import NuvoIcon from "./NuvoIcon.svelte";
  import NuvoBar from "./NuvoBar.svelte";
  import NuvoBackdrop from "./NuvoBackdrop.svelte";
  import { SwitchableProfiles, LyricsMaker, SongsYouCanWatch } from "./extras/index.ts";
  import type { NuvoPlayerProps, NuvoTrack, NuvoProfileEntry, NuvoProfileSettings, NuvoRepeatMode } from "./types.ts";
  import {
    loadLook,
    saveLook,
    loadHighlightMode,
    saveHighlightMode,
    loadControlsMode,
    saveControlsMode,
    loadRomanizedChoice,
    saveRomanizedChoice,
    loadLyricsScale,
    saveLyricsScale,
    loadVisualSettings,
    saveVisualSettings,
    exampleScene,
    HIGHLIGHT_MODES,
    HIGHLIGHT_MODE_TEXT,
    presetCssVars,
    type LookFields,
    type PresetMode,
    type HighlightMode,
    type ControlsMode,
    type VisualSettings,
  } from "./themes.ts";
  import {
    resolveLyrics,
    highlightAt,
    markSingingLines,
    lyricsVarsFor,
    formatTime,
    SEEK_STEP_MS,
    VOLUME_STEP,
    DEFAULT_VOLUME_LEVEL,
    COVER_LEVEL_PER_PIXEL,
    COVER_PIXELS_PER_LINE,
  } from "./lyrics.ts";

  let {
    track = null,
    queue = [],
    playing = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    liked = false,
    shuffle = false,
    repeat = "off",
    offsetMs = 0,
    romanize = null,
    highlightMode,
    controlsMode,
    stage = false,
    surfaceCustomization,
    onClose,
    onMinimize,
    onMaximize,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
    onToggleLike,
    onDislike,
    onShuffleChange,
    onRepeatChange,
    onLyricsChange,
    onOffsetChange,
    onVersionSelect,
    onOpenProfiles,
    onOpenWatch,
    onOpenLyricsMaker,
    onLookChange,
  }: NuvoPlayerProps = $props();

  const DEMO_MS = 2600;
  const DEMO_TEXTS = ["Turn the music up", "and every word", "lands on the beat"];
  const LEAVE_MS = 420;
  const HINT_MS = 5000;
  const TOUR_STEPS = [
    "This is the scene. The song plays under the words.",
    "Switch between karaoke and the scene here, any time.",
  ];

  let rootEl: HTMLDivElement | undefined = $state();
  let scrollerEl: HTMLDivElement | undefined = $state();
  let glyphEl: HTMLSpanElement | undefined = $state();
  let volumeMarkEl: HTMLSpanElement | undefined = $state();
  let windowWidth = $state(1200);
  let reducedMotion = $state(false);

  let look = $state<LookFields>(loadLook());
  let appearance = $state<PresetMode>("dark");
  let visual = $state<VisualSettings>(loadVisualSettings());
  let highlight = $state<HighlightMode>(highlightMode ?? loadHighlightMode());
  let controls = $state<ControlsMode>(controlsMode ?? loadControlsMode());
  let romanized = $state(loadRomanizedChoice());
  let lyricsScale = $state(loadLyricsScale());
  let lyricsOffset = $state(offsetMs);
  let level = $state(volume);
  let lastVolumeProp = volume;
  let lastOffsetProp = offsetMs;
  let dragFraction = $state<number | null>(null);
  let pillOpen = $state(false);
  let versionOpen = $state(false);
  let profilesOpen = $state(false);
  let watchOpen = $state(false);
  let makerOpen = $state(false);
  let makerMode = $state<"edit" | "timing" | "find">("edit");
  let choiceView = $state<"scene" | "karaoke">("scene");
  let leaving = $state(false);
  let demoAt = $state(0);
  let hint = $state(false);
  let tourStep = $state(0);
  let lastScrolledLine = -1;
  let lastVolumeBeforeMute = DEFAULT_VOLUME_LEVEL;
  let activeProfile = $state<NuvoProfileEntry | null>(null);

  const cover = $derived(track?.coverUrl ?? track?.artwork ?? "");
  const artist = $derived(track?.artist ?? track?.artists?.join(", ") ?? "");
  const total = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const resolved = $derived(resolveLyrics(lyrics, total, offsetMs));
  const effectiveMode = $derived<HighlightMode>(resolved.wordTimed ? highlight : "line");
  const atMs = $derived(Math.max(0, positionMs + lyricsOffset));
  const highlightState = $derived(highlightAt(resolved.lines, atMs, effectiveMode, reducedMotion));
  const activeLineSet = $derived(markSingingLines(resolved.lines, highlightState.line));
  const shownFraction = $derived(
    dragFraction ?? (total > 0 ? Math.min(1, Math.max(0, positionMs / total)) : 0),
  );
  const stageOn = $derived(visual.chosen && (stage || (visual.enabled && visual.stage)));
  const touring = $derived(stageOn && !visual.toured);
  const isPlaying = $derived(playing);
  const lyricsReady = $derived(resolved.status === "ready" && resolved.lines.length > 0 && resolved.synced);
  const tokenStyle = $derived(
    Object.entries(presetCssVars(look.preset, appearance))
      .map(([name, value]) => `${name}:${value}`)
      .join(";"),
  );
  const layoutStyle = $derived.by(() => {
    const vars = lyricsVarsFor(windowWidth);
    return `--k-left:${vars.left};--k-lyrics:${vars.lyrics};--k-lines:${vars.lines};--n-lyrics-scale:${lyricsScale};`;
  });
  const choiceDemoLine = $derived(Math.floor((demoAt % (DEMO_TEXTS.length * DEMO_MS)) / DEMO_MS));

  let appliedSurfaceCustomization = "";
  $effect(() => {
    const signature = JSON.stringify(surfaceCustomization ?? {});
    if (signature === appliedSurfaceCustomization) return;
    appliedSurfaceCustomization = signature;
    const overrides = surfaceCustomization;
    if (!overrides || typeof overrides !== "object") return;
    const lookPatch: Partial<LookFields> = {};
    if (typeof overrides.preset === "string") lookPatch.preset = overrides.preset as LookFields["preset"];
    if (typeof overrides.coverGlow === "boolean") lookPatch.coverGlow = overrides.coverGlow;
    if (typeof overrides.accentFromCover === "boolean") lookPatch.accentFromCover = overrides.accentFromCover;
    if (typeof overrides.backgroundImage === "string" || overrides.backgroundImage === null) {
      lookPatch.backgroundImage = (overrides.backgroundImage as string | null) || null;
    }
    if (typeof overrides.backgroundBlur === "number") lookPatch.backgroundBlur = overrides.backgroundBlur;
    if (typeof overrides.backgroundDim === "number") lookPatch.backgroundDim = overrides.backgroundDim;
    if (typeof overrides.backgroundFit === "string") lookPatch.backgroundFit = overrides.backgroundFit as LookFields["backgroundFit"];
    if (Object.keys(lookPatch).length > 0) {
      look = { ...look, ...lookPatch };
      saveLook(look);
    }
    if (overrides.mode === "light" || overrides.mode === "dark") appearance = overrides.mode;
    if (typeof overrides.highlightMode === "string") {
      highlight = overrides.highlightMode as HighlightMode;
      saveHighlightMode(highlight);
    }
    if (overrides.controlsMode === "fade" || overrides.controlsMode === "always") {
      controls = overrides.controlsMode;
      saveControlsMode(controls);
    }
    if (typeof overrides.lyricsScale === "number") {
      lyricsScale = overrides.lyricsScale;
      saveLyricsScale(lyricsScale);
    }
    const visualPatch: Partial<VisualSettings> = {};
    if (typeof overrides.scene === "boolean") {
      visualPatch.stage = overrides.scene;
      visualPatch.chosen = true;
    }
    if (typeof overrides.visualTemplate === "string") visualPatch.template = overrides.visualTemplate;
    if (Object.keys(visualPatch).length > 0) {
      visual = { ...visual, ...visualPatch };
      saveVisualSettings(visual);
    }
  });

  $effect(() => {
    if (highlightMode) highlight = highlightMode;
  });

  $effect(() => {
    if (controlsMode) controls = controlsMode;
  });

  $effect(() => {
    if (volume !== lastVolumeProp) {
      lastVolumeProp = volume;
      level = volume;
    }
  });

  $effect(() => {
    if (offsetMs !== lastOffsetProp) {
      lastOffsetProp = offsetMs;
      lyricsOffset = offsetMs;
    }
  });

  $effect(() => {
    if (visual.chosen) return;
    const id = setInterval(() => (demoAt = performance.now()), 80);
    return () => clearInterval(id);
  });

  $effect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => (hint = false), HINT_MS);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (hint) return;
    const dismiss = () => (hint = false);
    window.addEventListener("pointerdown", dismiss, { once: true });
    return () => window.removeEventListener("pointerdown", dismiss);
  });

  $effect(() => {
    const line = highlightState.line;
    const scroller = scrollerEl;
    if (!scroller || line < 0 || line === lastScrolledLine) return;
    lastScrolledLine = line;
    const el = scroller.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (!el) return;
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const target = Math.max(0, top - scroller.clientHeight * 0.38);
    scroller.scrollTo({ top: target, behavior: reducedMotion ? "auto" : "smooth" });
  });

  $effect(() => {
    const el = rootEl;
    if (!el) return;
    delete el.dataset.rest;
    const awake = controls === "always" || !isPlaying || !visual.chosen || hint || touring || profilesOpen || watchOpen || makerOpen;
    if (awake) return;
    const REST_AFTER_MS = 3000;
    const FIRST_VIEW_MS = 6000;
    const HOLDS = "[data-hold]:hover, [data-hold]:active, :focus-visible, [aria-expanded='true']";
    const seenKey = "nuvo.rest.seen";
    let seen = false;
    try {
      seen = sessionStorage.getItem(seenKey) === "1";
      sessionStorage.setItem(seenKey, "1");
    } catch {
      seen = false;
    }
    let last = performance.now() + (seen ? 0 : FIRST_VIEW_MS - REST_AFTER_MS);
    let timer = 0;
    let pointer = "";
    const check = () => {
      const left = last + REST_AFTER_MS - performance.now();
      if (left > 0) timer = window.setTimeout(check, left);
      else if (el.querySelector(HOLDS)) timer = window.setTimeout(check, 500);
      else el.dataset.rest = "";
    };
    const wake = () => {
      last = Math.max(last, performance.now());
      if (!("rest" in el.dataset)) return;
      delete el.dataset.rest;
      timer = window.setTimeout(check, REST_AFTER_MS);
    };
    const onMove = (event: PointerEvent) => {
      const at = `${event.screenX},${event.screenY}`;
      if (at === pointer) return;
      pointer = at;
      wake();
    };
    check();
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", wake);
    el.addEventListener("wheel", wake, { passive: true });
    el.addEventListener("focusin", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(timer);
      delete el.dataset.rest;
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", wake);
      el.removeEventListener("wheel", wake);
      el.removeEventListener("focusin", wake);
      window.removeEventListener("keydown", wake);
    };
  });

  onMount(() => {
    const onResize = () => (windowWidth = window.innerWidth);
    onResize();
    window.addEventListener("resize", onResize);
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion = media.matches;
    const onMedia = () => (reducedMotion = media.matches);
    media.addEventListener("change", onMedia);
    return () => {
      window.removeEventListener("resize", onResize);
      media.removeEventListener("change", onMedia);
    };
  });

  function flash(element: HTMLElement | undefined, holdMs: number) {
    if (!element || typeof element.animate !== "function") return;
    element.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.55 },
        { opacity: 0, offset: 1 },
      ],
      { duration: holdMs, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
  }

  function togglePlay() {
    onPlayPause?.();
  }

  function onCoverClick() {
    togglePlay();
    flash(glyphEl, 620);
  }

  function onCoverWheel(event: WheelEvent) {
    event.preventDefault();
    const pixels = event.deltaMode === 0 ? event.deltaY : event.deltaY * COVER_PIXELS_PER_LINE;
    setLevel(level - pixels * COVER_LEVEL_PER_PIXEL);
    flash(volumeMarkEl, 1100);
  }

  function setLevel(next: number) {
    const clamped = Math.min(1, Math.max(0, next));
    if (clamped > 0) lastVolumeBeforeMute = clamped;
    level = clamped;
    onVolumeChange?.(clamped);
  }

  function seekTo(ms: number) {
    onSeek?.(Math.max(0, Math.min(total || ms, Math.round(ms))));
  }

  function onSeekChange(fraction: number, final: boolean) {
    dragFraction = fraction;
    if (final) {
      dragFraction = null;
      if (total > 0) seekTo(fraction * total);
    }
  }

  function onSeekStep(direction: 1 | -1) {
    if (total > 0) seekTo(Math.min(total, Math.max(0, positionMs + direction * SEEK_STEP_MS)));
  }

  function cycleRepeat() {
    const order: NuvoRepeatMode[] = ["off", "all", "one"];
    const next = order[(order.indexOf(repeat) + 1) % order.length];
    onRepeatChange?.(next);
  }

  function setHighlight(mode: HighlightMode) {
    highlight = mode;
    saveHighlightMode(mode);
  }

  function toggleRomanized() {
    romanized = !romanized;
    saveRomanizedChoice(romanized);
  }

  function nudgeOffset(delta: number) {
    lyricsOffset = Math.max(-30000, Math.min(30000, lyricsOffset + delta));
    onOffsetChange?.(lyricsOffset);
  }

  function clearOffset() {
    lyricsOffset = 0;
    onOffsetChange?.(0);
  }

  function updateLook(patch: Partial<LookFields>) {
    look = { ...look, ...patch };
    saveLook(look);
    onLookChange?.({ preset: look.preset, mode: appearance, stage: stageOn });
  }

  function setAppearance(mode: PresetMode) {
    appearance = mode;
    updateLook({});
  }

  function updateVisual(patch: Partial<VisualSettings>) {
    visual = { ...visual, ...patch };
    saveVisualSettings(visual);
  }

  function chooseLook(view: "scene" | "karaoke") {
    updateVisual({ enabled: true, stage: view === "scene", chosen: true });
    if (view === "karaoke") {
      hint = true;
      return;
    }
    const scene = exampleScene(appearance === "light");
    updateVisual({ scene, template: "own", toured: false });
    tourStep = 0;
  }

  function useLook() {
    if (leaving) return;
    leaving = true;
    window.setTimeout(() => {
      leaving = false;
      chooseLook(choiceView);
    }, LEAVE_MS);
  }

  function setView(view: "scene" | "karaoke") {
    if (leaving) return;
    choiceView = view;
    updateVisual({ enabled: true, stage: view === "scene", chosen: true });
    if (view === "karaoke") {
      hint = true;
      return;
    }
    const scene = exampleScene(appearance === "light");
    updateVisual({ scene, template: "own" });
  }

  function finishTour() {
    updateVisual({ toured: true });
  }

  function toggleStage() {
    const next = !stageOn;
    updateVisual({ stage: next, enabled: true });
    if (next) {
      const scene = exampleScene(appearance === "light");
      updateVisual({ scene, template: "own" });
    }
  }

  function openMaker(mode: "edit" | "timing" | "find" = "edit") {
    if (onOpenLyricsMaker) {
      onOpenLyricsMaker();
      return;
    }
    makerMode = mode;
    makerOpen = true;
  }

  function openProfiles() {
    if (onOpenProfiles) return onOpenProfiles();
    profilesOpen = true;
  }

  function openWatch() {
    if (onOpenWatch) return onOpenWatch();
    watchOpen = true;
  }

  function applyProfile(profile: NuvoProfileEntry) {
    activeProfile = profile;
    const settings = profile.settings;
    if (!settings) return;
    if (settings.preset) updateLook({ preset: settings.preset as LookFields["preset"] });
    if (settings.mode && settings.mode !== "system") appearance = settings.mode;
    if (settings.highlightMode) setHighlight(settings.highlightMode);
    if (typeof settings.lyricsOffsetMs === "number") {
      lyricsOffset = settings.lyricsOffsetMs;
      onOffsetChange?.(lyricsOffset);
    }
    if (typeof settings.volume === "number") setLevel(settings.volume);
    if (typeof settings.shuffle === "boolean" && settings.shuffle !== shuffle) onShuffleChange?.(settings.shuffle);
    if (settings.repeat && settings.repeat !== repeat) onRepeatChange?.(settings.repeat);
    if (typeof settings.romanized === "boolean" && settings.romanized !== romanized) {
      romanized = settings.romanized;
      saveRomanizedChoice(romanized);
    }
  }

  function profileSettings(): NuvoProfileSettings {
    return {
      preset: look.preset,
      mode: appearance,
      highlightMode: highlight,
      lyricsOffsetMs: lyricsOffset,
      volume: level,
      shuffle,
      repeat,
      romanized,
    };
  }

  function onLyricsSave(content: string, info: { format: "lrc" | "plain" | "ttml"; synced: boolean; wordTimed: boolean }) {
    onLyricsChange?.(content, info);
    makerOpen = false;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]")) return;
    if (event.key === "Escape" || event.key === "f" || event.key === "F") {
      if (profilesOpen || watchOpen || makerOpen) return;
      if (!visual.chosen || hint) {
        event.preventDefault();
        hint = false;
        return;
      }
      event.preventDefault();
      onClose?.();
    }
  }

  function romanizedText(text: string): string | null {
    if (!romanized || !romanize) return null;
    const value = romanize(text);
    return value && value !== text ? value : null;
  }

  function watchTracks(): NuvoTrack[] {
    if (queue.length > 0) return queue;
    return track ? [track] : [];
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  bind:this={rootEl}
  class="nv-root"
  style="{tokenStyle};{layoutStyle}"
  data-theme={appearance}
  data-scene-tone={stageOn && appearance === "light" ? "light" : undefined}
  data-choosing={visual.chosen ? undefined : ""}
>
  {#if stageOn}
    <NuvoBackdrop cover={cover} template={visual.template === "random" ? "glow" : visual.template} stage reducedMotion={reducedMotion} />
    <div class="nv-stageDim"></div>
  {:else}
    <NuvoBackdrop cover={cover} template={look.preset === "ink" ? "ink" : look.preset === "frost" ? "orbit" : "glow"} reducedMotion={reducedMotion} />
  {/if}

  {#if !visual.chosen}
    <div
      class="nv-choice"
      data-view={choiceView}
      data-tone={choiceView === "scene" && appearance === "light" ? "light" : undefined}
      data-leaving={leaving ? "" : undefined}
    >
      <div class="nv-choiceView nv-choiceScene" aria-hidden="true">
        <NuvoBackdrop cover={cover} template="kinetic" reducedMotion={reducedMotion} />
        <div class="nv-sceneDemo">
          {#each DEMO_TEXTS as text, index}
            <p data-active={index === choiceDemoLine ? "" : undefined}>{text}</p>
          {/each}
        </div>
      </div>
      <div class="nv-choiceView nv-choiceKaraoke" aria-hidden="true">
        {#each DEMO_TEXTS as text, index}
          <p class="nv-choiceLine" style="--d: {index - choiceDemoLine}" data-active={index === choiceDemoLine ? "" : undefined}>{text}</p>
        {/each}
      </div>
      <div class="nv-choiceBar">
        <p class="nv-choiceAsk"><b>How should songs look?</b> Try both, keep one.</p>
        <div class="nv-choiceControls">
          <div
            class="nv-choiceTray"
            role="radiogroup"
            aria-label="Look"
            tabindex="0"
            onkeydown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              if (!leaving) choiceView = choiceView === "scene" ? "karaoke" : "scene";
            }}
          >
            <button type="button" role="radio" aria-checked={choiceView === "scene"} disabled={leaving} onclick={() => (choiceView = "scene")}>Scene</button>
            <button type="button" role="radio" aria-checked={choiceView === "karaoke"} disabled={leaving} onclick={() => (choiceView = "karaoke")}>Karaoke</button>
          </div>
          <button type="button" class="nv-choiceUse" disabled={leaving} onclick={useLook}>
            {choiceView === "scene" ? "Use Scene" : "Use Karaoke"}
          </button>
        </div>
      </div>
    </div>
  {/if}

  <header class="nv-top" data-hold="">
    {#if onClose}
      <button type="button" class="nv-close" aria-label="Close" onclick={() => onClose?.()}>
        <NuvoIcon name="chevron-down" size={20} />
      </button>
    {/if}
    {#if onMinimize || onMaximize || onClose}
      <div class="nv-windowButtons">
        {#if onMinimize}
          <button type="button" class="nv-window" aria-label="Minimize" onclick={() => onMinimize?.()}>
            <NuvoIcon name="window-minimize" size={18} />
          </button>
        {/if}
        {#if onMaximize}
          <button type="button" class="nv-window" aria-label="Maximize" onclick={() => onMaximize?.()}>
            <NuvoIcon name="window-maximize" size={18} />
          </button>
        {/if}
        {#if onClose}
          <button type="button" class="nv-window nv-quit" aria-label="Close window" onclick={() => onClose?.()}>
            <NuvoIcon name="window-close" size={18} />
          </button>
        {/if}
      </div>
    {/if}
  </header>

  <div class={stageOn ? "nv-stageZone" : "nv-zoneOff"}>
    <section class="nv-left" aria-label="Now playing">
      <div
        class="nv-cover"
        role="button"
        tabindex="0"
        aria-label={isPlaying ? "Pause" : "Play"}
        onpointerdowncapture={(event) => {
          if (event.pointerType !== "mouse" && rootEl?.dataset.rest !== undefined) event.stopPropagation();
        }}
        onclick={onCoverClick}
        onkeydown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onCoverClick();
          }
        }}
        onwheel={onCoverWheel}
        data-hold=""
      >
        {#if cover}
          <img class="nv-coverArt" src={cover} alt="" draggable="false" />
        {:else}
          <span class="nv-coverFallback">{track?.title?.slice(0, 1)?.toUpperCase() ?? "N"}</span>
        {/if}
        <span class="nv-mark" bind:this={glyphEl}>
          <NuvoIcon name={isPlaying ? "pause" : "play"} size={72} />
        </span>
        <span class="nv-mark" bind:this={volumeMarkEl}>{Math.round(level * 100)}</span>
      </div>

      <h1 class="nv-title">{track?.title ?? ""}</h1>
      <p class="nv-artist">{artist}</p>

      {#if track}
        <div class="nv-opinion" data-hold="">
          <button
            type="button"
            class="nv-like"
            aria-label="Not interested"
            title="Not interested"
            onclick={() => onDislike?.(track, "exact")}
          >
            <NuvoIcon name="dislike" size={20} />
          </button>
          <button
            type="button"
            class="nv-like"
            aria-label={liked ? "Remove like" : "Like"}
            aria-pressed={liked}
            onclick={() => onToggleLike?.(!liked)}
          >
            <NuvoIcon name={liked ? "liked" : "like"} size={20} />
          </button>
        </div>
      {/if}

      <NuvoBar
        label="Seek"
        className="nv-seek"
        value={shownFraction}
        valueNow={Math.round(positionMs / 1000)}
        valueMax={Math.round(total / 1000)}
        valueText={`${formatTime(positionMs)} / ${formatTime(total)}`}
        onChange={onSeekChange}
        onStep={onSeekStep}
      />
      <div class="nv-times">
        <span>{formatTime(positionMs)}</span>
        <span>{formatTime(total)}</span>
      </div>

      <div class="nv-transport" data-hold="">
        <button
          type="button"
          class="nv-side nv-mode"
          aria-label={shuffle ? "Shuffle on" : "Shuffle off"}
          aria-pressed={shuffle}
          data-on={shuffle ? "" : undefined}
          onclick={() => onShuffleChange?.(!shuffle)}
        >
          <NuvoIcon name="shuffle" size={18} />
        </button>
        <button type="button" class="nv-side" aria-label="Previous track" onclick={() => onPrev?.()}>
          <NuvoIcon name="previous" size={26} />
        </button>
        <button type="button" class="nv-play" aria-label={isPlaying ? "Pause" : "Play"} onclick={togglePlay}>
          <NuvoIcon name={isPlaying ? "pause" : "play"} size={38} />
        </button>
        <button type="button" class="nv-side" aria-label="Next track" onclick={() => onNext?.()}>
          <NuvoIcon name="next" size={26} />
        </button>
        <button
          type="button"
          class="nv-side nv-mode nv-repeat"
          aria-label={repeat === "one" ? "Repeat one" : repeat === "all" ? "Repeat all" : "Repeat off"}
          aria-pressed={repeat !== "off"}
          data-on={repeat !== "off" ? "" : undefined}
          onclick={cycleRepeat}
        >
          <NuvoIcon name={repeat === "one" ? "repeat-one" : "repeat"} size={18} />
        </button>
      </div>

      <div class="nv-volume" data-hold="">
        <button
          type="button"
          class="nv-mute"
          aria-label={level > 0 ? "Mute" : "Unmute"}
          onclick={() => {
            if (level === 0) setLevel(lastVolumeBeforeMute || DEFAULT_VOLUME_LEVEL);
            else {
              lastVolumeBeforeMute = level;
              setLevel(0);
            }
          }}
        >
          <NuvoIcon name={level === 0 ? "volume-mute" : level < 0.5 ? "volume-low" : "volume-high"} size={20} />
        </button>
        <NuvoBar
          label="Volume"
          className="nv-level"
          value={level}
          valueNow={Math.round(level * 100)}
          valueMax={100}
          valueText={`${Math.round(level * 100)}%`}
          onChange={(fraction) => setLevel(fraction)}
          onStep={(direction) => setLevel(level + direction * VOLUME_STEP)}
        />
      </div>
    </section>
  </div>

  {#if visual.chosen}
    <div class="nv-tools" data-hold="">
      {#if lyricsReady}
        <div class="nv-pill" data-open={pillOpen ? "" : undefined}>
          <button type="button" class="nv-small" aria-label="Show lyrics earlier" onclick={() => nudgeOffset(-100)}>
            <NuvoIcon name="remove" size={18} />
          </button>
          <button type="button" class="nv-offset" aria-label="Reset the lyrics timing" onclick={clearOffset}>
            {(lyricsOffset / 1000).toFixed(1)}s
          </button>
          <button type="button" class="nv-small" aria-label="Show lyrics later" onclick={() => nudgeOffset(100)}>
            <NuvoIcon name="add" size={18} />
          </button>
          {#if resolved.versions.length > 0}
            <button
              type="button"
              class="nv-small"
              aria-label="Lyrics version"
              aria-expanded={versionOpen}
              onclick={() => (versionOpen = !versionOpen)}
            >
              <NuvoIcon name="lyrics" size={18} />
            </button>
            {#if versionOpen}
              <div class="nv-versionMenu" role="menu">
                {#each resolved.versions as version}
                  <button
                    type="button"
                    role="menuitem"
                    data-active={version.provider === resolved.activeVersion ? "" : undefined}
                    onclick={() => {
                      onVersionSelect?.(version.provider);
                      versionOpen = false;
                    }}
                  >
                    {version.label || version.provider}
                  </button>
                {/each}
              </div>
            {/if}
          {/if}
          {#if romanize}
            <button
              type="button"
              class="nv-romaji"
              aria-label="Romanized lyrics"
              aria-pressed={romanized}
              data-on={romanized ? "" : undefined}
              onclick={toggleRomanized}
            >
              Aa
            </button>
          {/if}
          {#if resolved.wordTimed && !stageOn}
            <div class="nv-modes" role="group" aria-label="Highlight">
              {#each HIGHLIGHT_MODES as option}
                <button
                  type="button"
                  class="nv-words"
                  aria-pressed={option === highlight}
                  data-on={option === highlight ? "" : undefined}
                  title={HIGHLIGHT_MODE_TEXT[option].hint}
                  onclick={() => setHighlight(option)}
                >
                  {HIGHLIGHT_MODE_TEXT[option].label}
                </button>
              {/each}
            </div>
          {:else if resolved.synced}
            <span class="nv-lineOnly" title="Line only: no word timing for this song">Line only: no word timing for this song</span>
          {/if}
          {#if !resolved.synced && track}
            <button type="button" class="nv-words" onclick={() => openMaker("find")}>Find lyrics</button>
          {/if}
          <button type="button" class="nv-words" onclick={() => openMaker("timing")}>Time words</button>
        </div>
      {/if}
      {#if lyricsReady}
        <button
          type="button"
          class="nv-tool"
          aria-label="Lyrics timing and look"
          aria-expanded={pillOpen}
          data-on={pillOpen ? "" : undefined}
          onclick={() => (pillOpen = !pillOpen)}
        >
          <NuvoIcon name="lyrics" size={20} />
        </button>
      {/if}
      <button type="button" class="nv-tool" aria-label="Switch profile" onclick={openProfiles}>
        <NuvoIcon name="profile" size={20} />
      </button>
      <button type="button" class="nv-tool" aria-label="Songs you can watch" onclick={openWatch}>
        <NuvoIcon name="watch" size={20} />
      </button>
      {#if track}
        <button type="button" class="nv-tool" aria-label="Edit lyrics" onclick={() => openMaker("edit")}>
          <NuvoIcon name="mic" size={20} />
        </button>
      {/if}
      {#if visual.enabled || stage}
        <button
          type="button"
          class="nv-tool"
          aria-label={stageOn ? "Show the lyrics" : "Show the scene"}
          aria-pressed={stageOn}
          data-on={stageOn ? "" : undefined}
          onclick={toggleStage}
        >
          <NuvoIcon name="gallery" size={20} />
        </button>
      {/if}
    </div>
  {/if}

  {#if visual.chosen}
    {#if stageOn}
      <div class="nv-sceneLyrics" aria-hidden={resolved.status !== "ready"}>
        {#if lyricsReady && highlightState.line >= 0}
          {@const line = resolved.lines[highlightState.line]}
          <p class="nv-sceneLine" data-kinetic={visual.template === "kinetic" ? "" : undefined}>
            {#if effectiveMode !== "line" && line.words && line.words.length > 0}
              {#each line.words as word, index}
                <span
                  class="nv-sceneWord"
                  data-sung={highlightState.words[index]?.sung || highlightState.words[index]?.current ? "" : undefined}
                  style={highlightState.words[index]?.fill != null ? `--nv-fill:${highlightState.words[index].fill}` : undefined}
                >{word.text}</span>
              {/each}
            {:else}
              {line.text}
            {/if}
          </p>
          {#if resolved.lines[highlightState.line + 1] && !resolved.lines[highlightState.line + 1].companion}
            <p class="nv-sceneNext">{resolved.lines[highlightState.line + 1].text}</p>
          {/if}
        {:else if track}
          <p class="nv-noLyrics">This song has no lyrics yet.</p>
        {/if}
      </div>
      <div class="nv-stageLayer" data-stage-reveal="">
        {#if track && !lyricsReady}
          <button type="button" class="nv-addLyrics" onclick={() => openMaker("find")}>Find lyrics</button>
        {/if}
      </div>
    {:else}
      <div class="nv-lines">
        {#if resolved.status === "ready" && resolved.synced && resolved.lines.length > 0}
          <div class="nv-scroller" bind:this={scrollerEl}>
            {#each resolved.lines as line, index (index)}
              <p
                class="nv-line"
                data-line={index}
                data-active={activeLineSet.has(index) ? "" : undefined}
                data-companion={line.companion ? "" : undefined}
                data-instrumental={line.instrumental ? "" : undefined}
                data-rtl={/[֐-׿؀-ۿ]/.test(line.text) ? "" : undefined}
                onclick={() => seekTo(line.fromMs)}
                onkeydown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    seekTo(line.fromMs);
                  }
                }}
                role="button"
                tabindex="-1"
              >
                {#if effectiveMode !== "line" && line.words && line.words.length > 0}
                  {#each line.words as word, wordIndex}
                    <button
                      type="button"
                      class="nv-word"
                      data-sung={highlightState.line === index && highlightState.words[wordIndex]?.sung ? "" : undefined}
                      data-current={highlightState.line === index && highlightState.words[wordIndex]?.current ? "" : undefined}
                      data-fill={highlightState.line === index && highlightState.words[wordIndex]?.fill != null ? "" : undefined}
                      style={highlightState.line === index && highlightState.words[wordIndex]?.fill != null
                        ? `--nv-fill:${highlightState.words[wordIndex].fill}`
                        : undefined}
                      onclick={(event) => {
                        event.stopPropagation();
                        seekTo(word.fromMs);
                      }}
                    >{word.text}</button>
                  {/each}
                {:else if effectiveMode === "fill" && highlightState.line === index && highlightState.lineFill != null}
                  <span class="nv-lineFill" style="--nv-fill:{highlightState.lineFill}">{line.text}</span>
                {:else}
                  {line.text}
                {/if}
                {#if romanizedText(line.text)}
                  <small class="nv-romanized">{romanizedText(line.text)}</small>
                {/if}
              </p>
            {/each}
          </div>
        {:else if resolved.error}
          <div class="nv-message">{resolved.error}</div>
        {:else if resolved.status === "none" && track}
          <div class="nv-quiet">
            <p>Looks like we don't have lyrics for this one yet.</p>
            <div class="nv-sources">
              <button type="button" class="nv-addLyrics" onclick={() => openMaker("find")}>Find lyrics</button>
              <button type="button" class="nv-addLyrics" onclick={() => openMaker("edit")}>Paste text</button>
              <button type="button" class="nv-textButton" onclick={() => openMaker("edit")}>Load an .lrc file</button>
            </div>
          </div>
        {:else if resolved.status === "instrumental"}
          <div class="nv-quiet"><p>Instrumental</p></div>
        {:else if !track}
          <div class="nv-quiet"><p>Nothing playing.</p></div>
        {:else}
          <div class="nv-quiet"><p>Looks like we don't have lyrics for this one yet.</p></div>
        {/if}
      </div>
    {/if}
  {/if}

  {#if visual.chosen && resolved.made && track}
    <div class={stageOn ? "nv-stageLayer" : "nv-zoneOff"} data-stage-reveal={stageOn ? "" : undefined}>
      <div class="nv-made">
        <span>{resolved.made === "written" ? "Written by Nuvo, may have mistakes" : "Timed by Nuvo, may be off in places"}</span>
        <button type="button" class="nv-textButton" onclick={() => openMaker("edit")}>Edit</button>
      </div>
    </div>
  {/if}

  {#if hint}
    <div class="nv-cornerHint" role="status">
      <p>Switch between karaoke and the scene here, any time.</p>
      <button type="button" class="nv-textButton" onclick={() => (hint = false)}>Got it</button>
    </div>
  {/if}

  {#if touring && !hint}
    <div class="nv-tour" role="dialog" aria-label="Scene tour">
      <p>{TOUR_STEPS[Math.min(tourStep, TOUR_STEPS.length - 1)]}</p>
      <div class="nv-tourRow">
        <span>{tourStep + 1} / {TOUR_STEPS.length}</span>
        <button type="button" class="nv-textButton" onclick={finishTour}>Skip</button>
        <button
          type="button"
          class="nv-tourNext"
          onclick={() => {
            if (tourStep >= TOUR_STEPS.length - 1) finishTour();
            else tourStep += 1;
          }}
        >
          {tourStep >= TOUR_STEPS.length - 1 ? "Done" : "Next"}
        </button>
      </div>
    </div>
  {/if}


  {#if profilesOpen}
    <SwitchableProfiles
      open={profilesOpen}
      activeId={activeProfile?.id ?? "main"}
      currentSettings={profileSettings()}
      onClose={() => (profilesOpen = false)}
      onSelect={(profile) => {
        applyProfile(profile);
        profilesOpen = false;
      }}
    />
  {/if}

  {#if watchOpen}
    <SongsYouCanWatch
      open={watchOpen}
      tracks={watchTracks()}
      currentId={track?.id ?? null}
      {playing}
      onClose={() => (watchOpen = false)}
      onSelectTrack={(index, selected) => {
        onSelectTrack?.(index, selected);
        watchOpen = false;
      }}
      onWatch={() => {
        updateVisual({ enabled: true, chosen: true, stage: true });
        watchOpen = false;
      }}
      onPlayPause={togglePlay}
    />
  {/if}

  {#if makerOpen && track}
    <LyricsMaker
      open={makerOpen}
      {track}
      initialText={resolved.plainText || resolved.lines.map((line) => line.text).join("\n")}
      initialMode={makerMode}
      {positionMs}
      {durationMs}
      {playing}
      onClose={() => (makerOpen = false)}
      onSave={onLyricsSave}
      onSeek={seekTo}
      onPlayPause={togglePlay}
    />
  {/if}
</div>

<style>
  .nv-versionMenu {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6px);
    display: grid;
    min-width: 150px;
    padding: 4px;
    border-radius: 12px;
    background: rgba(20, 20, 24, 0.94);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 16px 40px rgba(0, 0, 0, 0.45);
    z-index: 3;
  }

  .nv-versionMenu button {
    display: block;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    color: rgba(255, 255, 255, 0.72);
    font-size: 12px;
    text-align: left;
    justify-items: start;
  }

  .nv-versionMenu button[data-active] {
    color: #fff;
    background: rgba(255, 255, 255, 0.12);
  }

  .nv-sceneDemo {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    pointer-events: none;
  }

  .nv-sceneDemo p {
    margin: 0;
    font-size: clamp(30px, 5.4vw, 68px);
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.02;
    color: rgba(255, 255, 255, 0.24);
    transition: color 320ms cubic-bezier(0.22, 0.61, 0.36, 1), transform 320ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .nv-sceneDemo p[data-active] {
    color: #fff;
    transform: scale(1.04);
  }

  .nv-sceneLyrics {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 0 8vw;
    text-align: center;
    pointer-events: none;
  }

  .nv-sceneLine {
    margin: 0;
    font-size: clamp(32px, 5.6vw, 76px);
    font-weight: 700;
    letter-spacing: -0.035em;
    line-height: 1.04;
    color: #fff;
    text-wrap: balance;
  }

  .nv-sceneWord {
    display: inline-block;
    color: rgba(255, 255, 255, 0.3);
    transition: color 140ms linear, transform 180ms cubic-bezier(0.2, 0.7, 0.2, 1);
    white-space: pre-wrap;
  }

  .nv-sceneWord[data-sung] {
    color: #fff;
    transform: translateY(-0.02em);
  }

  .nv-sceneLine[data-kinetic] .nv-sceneWord[data-sung] {
    animation: nv-punch 320ms cubic-bezier(0.2, 0.9, 0.2, 1) both;
  }

  @keyframes nv-punch {
    from {
      opacity: 0;
      transform: translateY(0.14em) scale(1.16);
    }
  }

  .nv-sceneNext {
    margin: 0;
    max-width: 72vw;
    font-size: clamp(18px, 2.4vw, 30px);
    font-weight: 500;
    line-height: 1.25;
    color: rgba(255, 255, 255, 0.34);
  }

  .nv-cornerHint {
    position: absolute;
    right: 16px;
    bottom: 66px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 320px;
    padding: 8px 8px 8px 14px;
    border-radius: 14px;
    background: rgba(14, 15, 20, 0.82);
    color: rgba(255, 255, 255, 0.72);
    font-size: 12px;
    line-height: 17px;
  }

  .nv-cornerHint p {
    margin: 0;
  }

  .nv-cornerHint .nv-textButton {
    color: #fff;
    background: rgba(255, 255, 255, 0.12);
  }
</style>
