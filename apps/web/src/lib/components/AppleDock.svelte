<script lang="ts">
  import { tick, untrack } from "svelte";
  import { appState, onStateChange, setRoute, nextQueueIndex, selectQueueIndex } from "../state.ts";
  import { togglePlayback, playNow, loadMoreQueue } from "../player.ts";
  import { openPlayerAt, onPlayerProgress, registerPlayerOrigin, type PlayerOrigin } from "../transition.ts";
  import { settingsStore } from "../settings.svelte.ts";
  import { readPreferences, subscribePreferences, type DockPrefs } from "../preferences.ts";
  import { GlassPillMotion, pullLiftValue, type PillSnapshot } from "../glassPill.ts";
  import {
    LIQUID_GLASS_DEFAULTS,
    LiquidGlassRenderer,
    buildDockBackdrop,
    captureDockForeground,
    compositeDockForeground,
    paintDockSurface,
    prepareDockBackdrop,
    resolveGlassBackground,
    sampleDockBackdrop,
    supportsWebglGlass,
    tintBubbleGlass,
    type GlassBackdropOptions,
    type GlassRect,
  } from "../liquidGlass.ts";
  import { renderDockBackdropSnapshot, renderDockRawSnapshot, type RawBackdropSnapshot } from "../domBackdrop.ts";
  import { getPagePicture, subscribePagePicture } from "../../components/liquid-glass/page-picture";
  import Icon from "./Icon.svelte";
  import BitChordIcon from "./BitChordIcon.svelte";

  let { route = "/home", playerUp = false, onReopen }: {
    route?: string;
    playerUp?: boolean;
    onReopen?: () => void;
  } = $props();

  type TabIcon = "home" | "library" | "settings" | "search";
  const TABS: { id: string; path: string; icon: TabIcon; label: string }[] = [
    { id: "home", path: "/home", icon: "home", label: "Home" },
    { id: "library", path: "/library", icon: "library", label: "Library" },
    { id: "settings", path: "/settings", icon: "settings", label: "Settings" },
    { id: "search", path: "/search", icon: "search", label: "Search" },
  ];
  const SEARCH_INDEX = TABS.length - 1;
  const PILL_GROW_HEIGHT = 9;
  const COMPONENT_SPACING = 8;
  const TRACK_SWIPE_THRESHOLD = 72;
  const PULL_BIAS = 1.5;
  const PULL_LIFT_EASE = 72;
  const PULL_OPEN_DISTANCE = 64;
  const PULL_FLING_VELOCITY = 400;
  const TOUCH_SLOP = 8;
  const SCROLL_TOP_MS = 550;
  const LAND_RIGHT = 16;
  const LAND_COL = 64;
  const LAND_DOCK_COL = 80;
  const LAND_GAP = 10;
  const LAND_PAD = 4;
  const LAND_SINK = LAND_RIGHT + LAND_DOCK_COL + 24;
  const PILL_BLEED = 32;
  const LAND_PILL_INSET = 6;

  let track = $state(appState.currentTrack);
  let isPlaying = $state(appState.isPlaying);
  let showMini = $state(appState.showMiniPlayer);
  let reducedMotion = $state(appState.reducedMotion);
  let isLandscape = $state(appState.isLandscape);
  let viewportW = $state(typeof window === "undefined" ? 390 : window.innerWidth);
  let viewportH = $state(typeof window === "undefined" ? 800 : window.innerHeight);
  let dockPrefs = $state<DockPrefs>(readPreferences().dock);
  let playerProgress = $state(0);
  let inline = $state(false);
  let lastNonSearchIndex = $state(0);

  let rowW = $state(0);
  let rowH = $state(0);
  let barW = $state(0);
  let barH = $state(0);
  const BUBBLE_BLUR_RATIO = 0.8;
  const BUBBLE_BLUR_FALLBACK_CSS = 6.4;
  const DOCK_BLUR_FALLBACK_CSS = 8;
  const DOCK_BLUR_BLEED = 16;
  const CONTENT_REFRESH_DEBOUNCE_MS = 200;
  const CONTENT_REFRESH_MAX_WAIT_MS = 1200;
  const TAB_SWITCH_COOLDOWN_MS = 220;
  const BACKDROP_FALLBACK =
    typeof navigator !== "undefined" &&
    /Linux/.test(navigator.userAgent || "") &&
    /AppleWebKit/.test(navigator.userAgent || "") &&
    !/Android|Chrome|Chromium|Edg\//.test(navigator.userAgent || "");
  interface BackdropTexture {
    rectKey: string;
    canvas: HTMLCanvasElement;
  }
  let refreshTimer = 0;
  let refreshDueAt = 0;
  let lastRefreshAt = 0;
  let lastGlassInteraction = 0;
  let lastTabSwitchAt = -Infinity;
  let backdropEpoch = 0;
  let backdropVersion = 0;
  let backdropCache: {
    epoch: number;
    key: string;
    rect: GlassRect;
    raw: HTMLCanvasElement;
    painted: number;
  } | null = null;
  let foregroundCache: {
    key: string;
    canvas: HTMLCanvasElement;
  } | null = null;
  let lastRefreshCost = 0;
  const targetPaintKeys = new WeakMap<HTMLCanvasElement, string>();
  // Reused scratch canvases: making a canvas (and its context) per refresh is the
  // costliest part of a scroll capture on WebKitGTK, where every new context can stall.
  const canvasContexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  const targetPrepared = new WeakMap<HTMLCanvasElement, { base: HTMLCanvasElement; prepared: HTMLCanvasElement }>();
  let rawSnapshotCanvas: HTMLCanvasElement | null = null;
  let bubbleCropCanvas: HTMLCanvasElement | null = null;
  let bubblePreparedCanvas: HTMLCanvasElement | null = null;
  let bubbleTexCanvas: HTMLCanvasElement | null = null;
  let bubbleForegroundCanvas: HTMLCanvasElement | null = null;
  let pillTexture: BackdropTexture | null = null;
  let pillBaseCanvas: HTMLCanvasElement | null = null;
  let bubbleLayerBox: GlassRect | null = null;
  let lastPillContentAt = 0;
  let routeRefreshTimers: number[] = [];
  let renderedGlassSceneKey = "";
  let renderedGlassRoute = "";
  let renderedLowGlass: boolean | null = null;
  let glassWasVisible = false;
  let frameEl: HTMLElement | undefined = $state();
  let artEl: HTMLElement | undefined = $state();
  let landMiniEl: HTMLElement | undefined = $state();
  let landMiniArtEl: HTMLElement | undefined = $state();
  let dockEl: HTMLElement | undefined = $state();
  let originRev = $state(0);
  let glassCanvas = $state<HTMLCanvasElement | null>(null);
  let tabBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let miniBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let inlineTabBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let inlineSearchBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let landMiniBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let landSearchBlurCanvas = $state<HTMLCanvasElement | null>(null);
  let glassRenderer: LiquidGlassRenderer | null = null;
  let glassReady = $state(false);
  let glassFailed = $state(false);
  let glassEpoch = $state(0);
  let glassLossTimer = 0;
  let glassLossCount = 0;
  let bubbleGlassReady = $state(false);
  let bubbleDark = $state(glassThemeMode() === "dark");
  let appliedBubbleDark: boolean | null = null;
  let webglGlass = $state(false);

  let pressed = $state(false);
  let pull = $state(0);
  let pullSettling = $state(false);
  let settleTimer = 0;
  let scrollRaf = 0;
  let suppressTabClick = false;

  const ds = $derived(dockPrefs.size);
  const ms = $derived(dockPrefs.miniSize);
  const ws = $derived(dockPrefs.width);
  const labels = $derived(dockPrefs.labels);
  const reduceBlur = $derived(settingsStore.value?.reduce_dynamic_blur === true);
  const glassPerf = $derived(settingsStore.value?.glass_performance === true);
  const lowGlass = $derived(settingsStore.value?.glass_low_quality === true);
  const glassPillEnabled = $derived(!reduceBlur);
  const hidden = $derived(route === "/player" || playerUp);
  const hasAccessory = $derived(!!(track && showMini));
  const iconPx = $derived(Math.max(12, Math.round(28 * ds)));
  const playIconPx = $derived(Math.max(10, Math.round((inline ? 24 : 29) * ms)));
  const nextIconPx = $derived(Math.max(10, Math.round(25 * ms)));
  const lift = $derived(pullLiftValue(pull, PULL_LIFT_EASE));

  const activeTabId = $derived.by(() => {
    if (route === "/home") return "home";
    if (route === "/library" || route.startsWith("/playlist")) return "library";
    if (route === "/settings") return "settings";
    if (route === "/search") return "search";
    return "";
  });
  const expandedIndex = $derived(TABS.findIndex((t) => t.id === activeTabId));
  const inlineTabIndex = $derived(
    lastNonSearchIndex >= 0 && lastNonSearchIndex < SEARCH_INDEX ? lastNonSearchIndex : 0,
  );
  const inlineTab = $derived(TABS[inlineTabIndex] ?? TABS[0]);

  const landTabs = $derived(TABS.filter((t) => t.id !== "search"));
  const landActiveIndex = $derived(landTabs.findIndex((t) => t.id === activeTabId));
  const landThick = $derived(Math.max(56, Math.round(LAND_DOCK_COL * ds)));
  const landPad = $derived(Math.round(LAND_PAD * ds));
  const landMiniSize = $derived(Math.round(LAND_COL * ms));
  const landMiniArt = $derived(Math.round((landMiniSize * 54) / 64));
  const landSearchSize = $derived(Math.max(48, Math.round(LAND_COL * ds)));
  const landSearchIcon = $derived(Math.max(12, Math.round(26 * ds)));
  const landCircleRight = $derived(LAND_RIGHT + (landThick - landSearchSize) / 2);
  const landMiniRight = $derived(LAND_RIGHT + (landThick - landMiniSize) / 2);
  const landRoom = $derived(
    viewportH - 28 - (landSearchSize + LAND_GAP) - (hasAccessory ? landMiniSize + LAND_GAP : 0),
  );
  const landCellTarget = $derived(Math.round((labels ? 62 : 54) * ds * ws));
  const landCellMin = $derived(Math.round((labels ? 48 : 42) * ds));
  const landCellH = $derived(
    Math.max(
      landCellMin,
      Math.min(landCellTarget, Math.floor(landRoom / Math.max(1, landTabs.length))),
    ),
  );
  const landDockH = $derived(landTabs.length * landCellH + landPad * 2);
  const landStackH = $derived(
    landSearchSize + LAND_GAP + landDockH + (hasAccessory ? landMiniSize + LAND_GAP : 0),
  );
  const landBase = $derived(Math.max(14, Math.round((viewportH - landStackH) / 2)));
  const landDockBottom = $derived(landBase + (hasAccessory ? landMiniSize + LAND_GAP : 0));
  const landSearchBottom = $derived(landDockBottom + landDockH + LAND_GAP);

  const vertical = $derived(isLandscape);
  const pillInset = $derived(4 * ds);
  const landPillInset = $derived(vertical ? Math.round(LAND_PILL_INSET * ds) : 0);
  const pillLeft = $derived(pillInset + landPillInset);
  const baseW = $derived(
    vertical ? Math.max(0, rowW - landPillInset * 2) : rowW > 0 ? rowW / TABS.length : 0,
  );
  const baseH = $derived(vertical ? (rowH > 0 ? rowH / Math.max(1, landTabs.length) : 0) : rowH);
  const liftedW = $derived.by(() => {
    if (baseW <= 0 || baseH <= 0) return 0;
    if (vertical) return baseW + pillInset * 2 + PILL_GROW_HEIGHT * ds;
    const lh = baseH + pillInset * 2 + PILL_GROW_HEIGHT * ds;
    return (lh * baseW) / baseH;
  });
  const liftedH = $derived.by(() => {
    if (baseW <= 0 || baseH <= 0) return 0;
    if (vertical) {
      const lw = baseW + pillInset * 2 + PILL_GROW_HEIGHT * ds;
      return (lw * baseH) / baseW;
    }
    return baseH + pillInset * 2 + PILL_GROW_HEIGHT * ds;
  });
  const pillIndex = $derived(vertical ? landActiveIndex : expandedIndex);
  const showPill = $derived(!inline && pillIndex >= 0 && rowW > 0 && rowH > 0);

  let pillSnap = $state<PillSnapshot>({
    position: 0,
    liftX: 0,
    liftY: 0,
    material: 0,
    deviation: 0,
    glassPresence: 0,
    isFlat: true,
    bubbleActive: false,
  });
  const pill = new GlassPillMotion(0, (snapshot) => {
    pillSnap = snapshot;
  });
  const pillBubble = $derived(pillSnap.bubbleActive);
  let expandedReady = false;
  let pillOrient: boolean | null = null;

  const liveW = $derived(
    (baseW + (liftedW - baseW) * pillSnap.liftX) *
      (1 + (vertical ? -pillSnap.deviation : pillSnap.deviation)),
  );
  const liveH = $derived(
    (baseH + (liftedH - baseH) * pillSnap.liftY) *
      (1 + (vertical ? pillSnap.deviation : -pillSnap.deviation)),
  );
  const pillTransform = $derived.by(() => {
    if (baseW <= 0 || baseH <= 0) return "none";
    const sx = Math.max(0.01, liveW / baseW);
    const sy = Math.max(0.01, liveH / baseH);
    return vertical
      ? `translateY(${(pillSnap.position * baseH).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      : `translateX(${(pillSnap.position * baseW).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  });
  const pillBoxStyle = $derived(
    `left:${pillLeft.toFixed(2)}px;top:${pillInset.toFixed(2)}px;width:${baseW.toFixed(2)}px;height:${baseH.toFixed(2)}px;transform:${pillTransform};`,
  );
  const webglExpected = $derived(
    glassPillEnabled && !glassPerf && webglGlass && !reduceBlur && !glassFailed,
  );
  const flatStyle = $derived(
    `${pillBoxStyle}opacity:${webglExpected && bubbleGlassReady ? 0 : 1};`,
  );
  const pillTintStyle = $derived(
    `${pillBoxStyle}opacity:${webglExpected ? 1 : 0};`,
  );
  const glassLayerOpacity = $derived(
    webglExpected && showPill && bubbleGlassReady ? 1 : 0,
  );

  function clamp(v: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, v));
  }

  function haptic(): void {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(6);
    } catch {}
  }

  function fadeOut(pv: number, end: number): number {
    return 1 - clamp(pv / end, 0, 1);
  }

  function togglePlay() {
    if (!track) return;
    togglePlayback().catch(() => {});
  }

  function skipQueue(dir: 1 | -1) {
    const n = appState.queue.length;
    if (n === 0) return;
    let idx: number | null;
    if (appState.queueIndex < 0) idx = dir === 1 ? 0 : n - 1;
    else if (dir === 1 && appState.repeat === "one") idx = appState.queueIndex;
    else idx = nextQueueIndex(dir);
    if (idx === null) {
      if (dir === 1 && appState.queueSource?.hasMore) {
        void loadMoreQueue().then((added) => {
          if (added > 0) skipQueue(1);
        });
      }
      return;
    }
    if (idx < 0 || idx >= n) return;
    const next = appState.queue[idx];
    if (!next) return;
    if (appState.queueIndex !== idx) selectQueueIndex(idx);
    playNow(next, appState.queue.slice(), idx, appState.queueSource ?? undefined).catch(() => {});
  }

  function scrollToTop() {
    const content = document.querySelector<HTMLElement>(".content");
    if (!content) return;
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    const from = content.scrollTop;
    if (from <= 0) return;
    if (reducedMotion) {
      content.scrollTop = 0;
      return;
    }
    const start = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / SCROLL_TOP_MS);
      content.scrollTop = from * (1 - ease(p));
      if (p < 1) scrollRaf = requestAnimationFrame(step);
      else scrollRaf = 0;
    };
    scrollRaf = requestAnimationFrame(step);
  }

  // ---- Inline/expanded fold morph ----
  interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  interface DockSnapshot {
    acc: Box | null;
    activeIcon: Box | null;
    searchIcon: Box | null;
    inlineTabIcon: Box | null;
    inlineSearchIcon: Box | null;
  }

  let morphAnims: Animation[] = [];

  function boxOf(el: Element | null | undefined): Box | null {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function captureDock(): DockSnapshot {
    const root = dockEl;
    if (!root) return { acc: null, activeIcon: null, searchIcon: null, inlineTabIcon: null, inlineSearchIcon: null };
    return {
      acc: boxOf(root.querySelector(".acc-outer")),
      activeIcon: boxOf(root.querySelector(`.tab-btn[data-tab="${TABS[inlineTabIndex].id}"] .bc-icon`)),
      searchIcon: boxOf(root.querySelector(`.tab-btn[data-tab="search"] .bc-icon`)),
      inlineTabIcon: boxOf(root.querySelector(".inline-tab .bc-icon")),
      inlineSearchIcon: boxOf(root.querySelector(".inline-search .bc-icon")),
    };
  }

  function makeGhost(leavingInline: boolean): HTMLElement | null {
    const root = dockEl;
    if (!root) return null;
    const src = root.querySelector<HTMLElement>(leavingInline ? ".inline-row" : ".tab-shell");
    const box = boxOf(src);
    if (!src || !box) return null;
    const ghost = src.cloneNode(true) as HTMLElement;
    ghost.classList.add("dock-ghost");
    ghost.setAttribute("aria-hidden", "true");
    if (leavingInline) ghost.querySelector(".acc-outer")?.remove();
    ghost.style.left = `${box.left}px`;
    ghost.style.top = `${box.top}px`;
    ghost.style.width = `${box.width}px`;
    ghost.style.height = `${box.height}px`;
    root.appendChild(ghost);
    return ghost;
  }

  function clearMorph() {
    for (const a of morphAnims) {
      try {
        a.cancel();
      } catch {}
    }
    morphAnims = [];
    dockEl?.querySelectorAll(".dock-ghost").forEach((n) => n.remove());
  }

  function trackAnim(a: Animation | null) {
    if (!a) return;
    morphAnims.push(a);
  }

  function fadeGhost(ghost: HTMLElement | null) {
    if (!ghost) return;
    const a = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    a.addEventListener("finish", () => ghost.remove());
    a.addEventListener("cancel", () => ghost.remove());
    trackAnim(a);
  }

  function flipFrom(
    el: HTMLElement | null | undefined,
    from: Box | null,
    duration = 320,
  ): Animation | null {
    if (!el || !from) return null;
    const to = boxOf(el);
    if (!to) return null;
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const sx = from.width / to.width;
    const sy = from.height / to.height;
    if (
      Math.abs(dx) < 0.5 &&
      Math.abs(dy) < 0.5 &&
      Math.abs(sx - 1) < 0.01 &&
      Math.abs(sy - 1) < 0.01
    ) {
      return null;
    }
    const prevOrigin = el.style.transformOrigin;
    el.style.transformOrigin = "top left";
    const a = el.animate(
      [
        { transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` },
        { transform: "translate(0px, 0px) scale(1, 1)" },
      ],
      { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    a.addEventListener("finish", () => {
      el.style.transformOrigin = prevOrigin;
    });
    a.addEventListener("cancel", () => {
      el.style.transformOrigin = prevOrigin;
    });
    trackAnim(a);
    return a;
  }

  async function setInline(next: boolean) {
    if (inline === next) return;
    if (reducedMotion || !dockEl) {
      clearMorph();
      inline = next;
      return;
    }
    clearMorph();
    const before = captureDock();
    const ghost = makeGhost(inline);
    inline = next;
    await tick();
    if (!dockEl || inline !== next) {
      ghost?.remove();
      return;
    }
    const root = dockEl;
    fadeGhost(ghost);
    flipFrom(root.querySelector<HTMLElement>(".acc-outer"), before.acc, 340);
    if (next) {
      flipFrom(root.querySelector<HTMLElement>(".inline-tab .bc-icon"), before.activeIcon, 320);
      flipFrom(root.querySelector<HTMLElement>(".inline-search .bc-icon"), before.searchIcon, 320);
      for (const sel of [".inline-tab", ".inline-search"]) {
        const el = root.querySelector<HTMLElement>(sel);
        if (!el) continue;
        trackAnim(
          el.animate(
            [
              { transform: "scale(0.9)" },
              { transform: "scale(1)" },
            ],
            { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          ),
        );
      }
    } else {
      const tabId = TABS[inlineTabIndex].id;
      flipFrom(root.querySelector<HTMLElement>(`.tab-btn[data-tab="${tabId}"] .bc-icon`), before.inlineTabIcon, 320);
      flipFrom(root.querySelector<HTMLElement>(`.tab-btn[data-tab="search"] .bc-icon`), before.inlineSearchIcon, 320);
    }
  }

  function markGlassInteraction(): void {
    lastGlassInteraction = typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  function nowMs(): number {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  function canSwitchTab(): boolean {
    return nowMs() - lastTabSwitchAt >= TAB_SWITCH_COOLDOWN_MS;
  }

  function selectTab(index: number): boolean {
    const tab = TABS[index];
    if (!tab) return false;
    const active = activeTabId === tab.id;
    const now = nowMs();
    if (!active && now - lastTabSwitchAt < TAB_SWITCH_COOLDOWN_MS) return false;
    markGlassInteraction();
    if (active) {
      if (tab.id !== "search") scrollToTop();
    } else {
      lastTabSwitchAt = now;
      haptic();
    }
    if (tab.id === "search") void setInline(false);
    setRoute(tab.path);
    return true;
  }

  function inlineTabClick() {
    void setInline(false);
    selectTab(inlineTabIndex);
  }

  function onTabButtonClick(e: MouseEvent, index: number) {
    if (suppressTabClick) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const tab = TABS[index];
    if (!tab) return;
    const switching = activeTabId !== tab.id;
    if (switching && !canSwitchTab()) return;
    if (!inline && switching) {
      const current = vertical ? landActiveIndex : expandedIndex;
      if (current >= 0 && current !== index && pill.index !== index) pill.animateTo(index);
    }
    selectTab(index);
  }

  // ---- Now-playing accessory geometry / transition origin ----
  function originFor(): PlayerOrigin | null {
    if (!track) return null;
    if (isLandscape) {
      if (!landMiniEl || !landMiniArtEl) return null;
      const fr = landMiniEl.getBoundingClientRect();
      const ar = landMiniArtEl.getBoundingClientRect();
      if (fr.width <= 0 || fr.height <= 0 || ar.width <= 0 || ar.height <= 0) return null;
      return {
        x: fr.left,
        y: fr.top,
        w: fr.width,
        h: fr.height,
        r: fr.width / 2,
        ax: ar.left,
        ay: ar.top,
        aw: ar.width,
        ah: ar.height,
        ar: ar.width / 2,
        sized: false,
        fade: false,
        slab: false,
        vinyl: true,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    }
    if (!frameEl || !artEl) return null;
    const fr = frameEl.getBoundingClientRect();
    const ar = artEl.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0 || ar.width <= 0 || ar.height <= 0) return null;
    const frameStyle = getComputedStyle(frameEl);
    const artStyle = getComputedStyle(artEl);
    const frameRadius = parseFloat(frameStyle.borderTopLeftRadius) || fr.height / 2;
    const artRadius = parseFloat(artStyle.borderTopLeftRadius) || ar.height * 0.1875;
    return {
      x: fr.left,
      y: fr.top,
      w: fr.width,
      h: fr.height,
      r: frameRadius,
      ax: ar.left,
      ay: ar.top,
      aw: ar.width,
      ah: ar.height,
      ar: artRadius,
      sized: fr.width / fr.height > 2.2,
      fade: false,
      slab: false,
      vinyl: true,
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  }

  function openAccessory() {
    if (hidden) {
      if (playerUp && onReopen) onReopen();
      return;
    }
    const o = originFor();
    if (pull > 0) settlePull();
    else {
      pull = 0;
      pullSettling = false;
    }
    if (o) openPlayerAt(o);
  }

  function onPlayClick(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    haptic();
    togglePlay();
  }

  function onNextClick(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    haptic();
    skipQueue(1);
  }

  // ---- Accessory gestures: tap open, swipe skip, pull up ----
  interface AccGest {
    pointerId: number;
    downX: number;
    downY: number;
    lastY: number;
    lastT: number;
    downT: number;
    axis: "none" | "h" | "v" | "abort";
    draggedX: number;
    pulled: number;
    velY: number;
  }
  let gest: AccGest | null = null;

  function accDown(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as Element | null)?.closest("[data-accessory-btn]")) return;
    if (gest) return;
    markGlassInteraction();
    const el = e.currentTarget as HTMLElement;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    const now = performance.now();
    gest = {
      pointerId: e.pointerId,
      downX: e.clientX,
      downY: e.clientY,
      lastY: e.clientY,
      lastT: now,
      downT: now,
      axis: "none",
      draggedX: 0,
      pulled: 0,
      velY: 0,
    };
    pressed = true;
    pullSettling = false;
  }

  function accMove(e: PointerEvent) {
    const g = gest;
    if (!g || e.pointerId !== g.pointerId) return;
    const x = e.clientX;
    const y = e.clientY;
    if (g.axis === "none") {
      const dx = x - g.downX;
      const dy = y - g.downY;
      if (Math.hypot(dx, dy) < TOUCH_SLOP) return;
      const vertical = dy < 0 && Math.abs(dx) < -dy * PULL_BIAS;
      if (!vertical && Math.abs(dx) < Math.abs(dy)) {
        g.axis = "abort";
        pressed = false;
        return;
      }
      const now = performance.now();
      g.lastY = y;
      g.lastT = now;
      g.velY = 0;
      if (vertical) {
        g.axis = "v";
        g.pulled = 0;
        pull = 0;
      } else {
        g.axis = "h";
        g.draggedX = dx;
      }
      pressed = false;
      return;
    }
    if (g.axis === "h") {
      g.draggedX = x - g.downX;
      return;
    }
    if (g.axis === "v") {
      const now = performance.now();
      const dy = y - g.lastY;
      const dt = Math.max(0.001, (now - g.lastT) / 1000);
      g.velY = dy / dt;
      g.pulled = Math.max(0, g.pulled - dy);
      g.lastY = y;
      g.lastT = now;
      pull = reducedMotion ? 0 : g.pulled;
      if (e.cancelable) e.preventDefault();
    }
  }

  function settlePull() {
    pull = 0;
    pullSettling = true;
    if (settleTimer) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      pullSettling = false;
    }, 420);
  }

  function endGest(e: PointerEvent) {
    try {
      (e.currentTarget as HTMLElement | null)?.releasePointerCapture(e.pointerId);
    } catch {}
  }

  function accUp(e: PointerEvent) {
    const g = gest;
    if (!g || e.pointerId !== g.pointerId) return;
    gest = null;
    pressed = false;
    endGest(e);
    if (g.axis === "none") {
      openAccessory();
      return;
    }
    if (g.axis === "h") {
      if (g.draggedX <= -TRACK_SWIPE_THRESHOLD) {
        haptic();
        skipQueue(1);
      } else if (g.draggedX >= TRACK_SWIPE_THRESHOLD) {
        haptic();
        skipQueue(-1);
      }
      return;
    }
    if (g.axis === "v") {
      const now = performance.now();
      const avg = g.pulled / Math.max(0.001, (now - g.downT) / 1000);
      const speedUp = Math.max(avg, -g.velY);
      const open = g.pulled >= PULL_OPEN_DISTANCE || speedUp >= PULL_FLING_VELOCITY;
      if (open) {
        openAccessory();
      } else {
        settlePull();
      }
    }
  }

  function accCancel(e: PointerEvent) {
    const g = gest;
    if (!g || e.pointerId !== g.pointerId) return;
    gest = null;
    pressed = false;
    endGest(e);
    if (g.axis === "v") settlePull();
  }

  // ---- Expanded tab drag ----
  interface TabDrag {
    pointerId: number;
    downX: number;
    downY: number;
    startIndex: number;
    dragging: boolean;
    abs: number;
    total: number;
    lastTick: number;
  }
  let tabDrag: TabDrag | null = null;

  function removeTabListeners() {
    window.removeEventListener("pointermove", tabRowMove);
    window.removeEventListener("pointerup", tabRowUp);
    window.removeEventListener("pointercancel", tabRowCancel);
  }

  function tabRowDown(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    markGlassInteraction();
    const startIndex = vertical ? landActiveIndex : expandedIndex;
    if (inline || rowW <= 0 || startIndex < 0) return;
    removeTabListeners();
    tabDrag = {
      pointerId: e.pointerId,
      downX: e.clientX,
      downY: e.clientY,
      startIndex,
      dragging: false,
      abs: startIndex,
      total: 0,
      lastTick: startIndex,
    };
    window.addEventListener("pointermove", tabRowMove);
    window.addEventListener("pointerup", tabRowUp);
    window.addEventListener("pointercancel", tabRowCancel);
  }

  function tabRowMove(e: PointerEvent) {
    const d = tabDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.downX;
    const dy = e.clientY - d.downY;
    if (!d.dragging) {
      if (Math.hypot(dx, dy) < TOUCH_SLOP) return;
      const crossAxis = vertical ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > Math.abs(dx);
      if (crossAxis) {
        tabDrag = null;
        removeTabListeners();
        return;
      }
      d.dragging = true;
      suppressTabClick = true;
      pill.startDrag();
      refreshGlassNow();
    }
    const count = vertical ? landTabs.length : TABS.length;
    const step = Math.max(1, vertical ? rowH / Math.max(1, count) : rowW / count);
    const last = count - 1;
    d.total = vertical ? dy : dx;
    d.abs = clamp(d.startIndex + d.total / step, 0, last);
    pill.dragTo(d.abs);
    const rounded = Math.round(d.abs);
    if (rounded !== d.lastTick) {
      d.lastTick = rounded;
      haptic();
    }
  }

  function tabRowUp(e: PointerEvent) {
    const d = tabDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const wasDrag = d.dragging;
    const abs = d.abs;
    tabDrag = null;
    removeTabListeners();
    if (!wasDrag) return;
    const index = clamp(Math.round(abs), 0, TABS.length - 1);
    const accepted = index === expandedIndex || selectTab(index);
    pill.release(accepted ? index : expandedIndex);
    window.setTimeout(() => {
      suppressTabClick = false;
    }, 0);
  }

  function tabRowCancel(e: PointerEvent) {
    const d = tabDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const wasDrag = d.dragging;
    tabDrag = null;
    removeTabListeners();
    if (wasDrag) {
      pill.release(expandedIndex);
      window.setTimeout(() => {
        suppressTabClick = false;
      }, 0);
    }
  }

  // ---- State mirrors ----
  $effect(() => {
    dockPrefs = readPreferences().dock;
    return subscribePreferences((next) => {
      dockPrefs = next.dock;
    });
  });

  $effect(() => {
    const sync = () => {
      track = appState.currentTrack;
      isPlaying = appState.isPlaying;
      showMini = appState.showMiniPlayer;
      reducedMotion = appState.reducedMotion;
      isLandscape = appState.isLandscape;
      if (typeof window !== "undefined") {
        viewportW = window.innerWidth;
        viewportH = window.innerHeight;
      }
    };
    sync();
    return onStateChange(sync);
  });

  $effect(() => {
    return onPlayerProgress((pv) => {
      playerProgress = pv;
    });
  });

  $effect(() => {
    pill.reduceMotion = reducedMotion;
  });

  $effect(() => {
    if (activeTabId === "search" && !reducedMotion) void setInline(false);
    else if (activeTabId === "search") inline = false;
  });

  $effect(() => {
    if (expandedIndex >= 0 && expandedIndex < SEARCH_INDEX) lastNonSearchIndex = expandedIndex;
  });

  // Building the dock's glass (context, programs, first backdrop picture) is work the boot
  // overlay covers up. Keep it off the loading screen and out of the sweep's frames: set up
  // once both are gone.
  function glassHeld(): boolean {
    return (
      typeof document !== "undefined" &&
      (!!document.querySelector(".app-boot") || document.documentElement.hasAttribute("data-sweep"))
    );
  }

  $effect(() => {
    let timer = 0;
    const check = () => {
      if (!glassHeld()) {
        webglGlass = supportsWebglGlass();
        return;
      }
      timer = window.setTimeout(check, 120);
    };
    check();
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  });

  $effect(() => {
    const canvas = glassCanvas;
    if (!canvas || !webglGlass) {
      glassReady = false;
      return;
    }
    const epoch = glassEpoch;
    if (glassHeld()) {
      glassReady = false;
      let timer = 0;
      const retry = () => {
        timer = window.setTimeout(() => {
          timer = 0;
          if (glassHeld()) retry();
          else if (glassCanvas === canvas) glassEpoch++;
        }, 120);
      };
      retry();
      return () => {
        if (timer) window.clearTimeout(timer);
      };
    }
    let renderer: LiquidGlassRenderer | null = null;
    try {
      renderer = new LiquidGlassRenderer(canvas, {}, {
        onContextLost: () => {
          if (glassRenderer !== renderer) return;
          glassReady = false;
          glassFailed = true;
          bubbleGlassReady = false;
          pillTexture = null;
          pillBaseCanvas = null;
          bubbleLayerBox = null;
          // A phone takes contexts back once WebGL is full. Move to a fresh canvas instead of
          // sitting on the flat fallback until the dock is folded away and shown again.
          if (glassLossTimer) window.clearTimeout(glassLossTimer);
          const delay = Math.min(4000, 140 * 2 ** Math.min(5, glassLossCount++));
          glassLossTimer = window.setTimeout(() => {
            glassLossTimer = 0;
            if (glassRenderer !== renderer) return;
            glassEpoch++;
          }, delay);
        },
        onContextRestored: () => {
          if (glassRenderer !== renderer) return;
          if (glassLossTimer) {
            window.clearTimeout(glassLossTimer);
            glassLossTimer = 0;
          }
          glassFailed = false;
          glassReady = true;
          untrack(() => paintPillBackdrop());
        },
      });
      glassRenderer = renderer;
      glassReady = true;
      glassFailed = false;
      bubbleGlassReady = false;
      appliedBubbleDark = null;
      pillBaseCanvas = null;
      bubbleLayerBox = null;
      untrack(() => refreshPillTexture());
    } catch {
      glassRenderer = null;
      glassReady = false;
      glassFailed = true;
      if (glassLossCount < 8) {
        if (glassLossTimer) window.clearTimeout(glassLossTimer);
        const delay = Math.min(4000, 140 * 2 ** glassLossCount++);
        glassLossTimer = window.setTimeout(() => {
          glassLossTimer = 0;
          if (glassEpoch !== epoch || !glassCanvas) return;
          glassEpoch++;
        }, delay);
      }
    }
    return () => {
      glassReady = false;
      bubbleGlassReady = false;
      appliedBubbleDark = null;
      pillBaseCanvas = null;
      bubbleLayerBox = null;
      if (glassLossTimer) {
        window.clearTimeout(glassLossTimer);
        glassLossTimer = 0;
      }
      if (glassRenderer === renderer) glassRenderer = null;
      renderer?.destroy();
    };
  });

  $effect(() => {
    const renderer = glassRenderer;
    const ready = glassReady;
    const low = lowGlass;
    if (!renderer || !ready || renderer.isDestroyed) return;
    const changed = renderedLowGlass !== null && renderedLowGlass !== low;
    renderedLowGlass = low;
    renderer.setLowQuality(low);
    if (changed) {
      untrack(() => refreshGlassNow());
    }
  });

  function glassThemeMode(): string {
    const modeAttr = typeof document === "undefined" ? "" : document.documentElement.dataset.themeMode ?? "";
    const s = settingsStore.value;
    return modeAttr === "light" || modeAttr === "dark"
      ? modeAttr
      : s?.theme_mode === "light"
        ? "light"
        : "dark";
  }

  function glassSceneKey(): string {
    const mode = glassThemeMode();
    if (typeof document === "undefined") return mode;
    const data = document.documentElement.dataset;
    return [
      mode,
      data.theme ?? "",
      data.colorPalette ?? "",
      data.materialAccent ?? "",
      data.popTheme ?? "",
      data.popLine ?? "",
      data.popShadow ?? "",
      data.popShadowColor ?? "",
      data.popPattern ?? "",
      data.bgBlur ?? "",
      data.compact ?? "",
    ].join("|");
  }

  function layerRectKey(rect: DOMRect): string {
    const dpr = typeof window === "undefined" ? 1 : Math.max(1, window.devicePixelRatio || 1);
    return `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)},${dpr}`;
  }

  function glassLayerRect(): DOMRect | null {
    const canvas = glassCanvas;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    return rect;
  }

  function bubbleBlurCss(): number {
    const host = dockEl ?? document.querySelector<HTMLElement>(".apple-dock");
    if (!host) return BUBBLE_BLUR_FALLBACK_CSS;
    const px = parseFloat(getComputedStyle(host).getPropertyValue("--ag-blur"));
    return Number.isFinite(px) && px > 0 ? px * BUBBLE_BLUR_RATIO : BUBBLE_BLUR_FALLBACK_CSS;
  }

  function pillRectInLayer(): GlassRect | null {
    if (baseW <= 0 || baseH <= 0 || barW <= 0 || barH <= 0) return null;
    const pos = pillSnap.position;
    const cx = PILL_BLEED + pillLeft + baseW * ((vertical ? 0 : pos) + 0.5);
    const cy = PILL_BLEED + pillInset + baseH * ((vertical ? pos : 0) + 0.5);
    return {
      x: cx - liveW / 2,
      y: cy - liveH / 2,
      width: Math.max(1, liveW),
      height: Math.max(1, liveH),
    };
  }

  function dockBlurCss(): number {
    const host = dockEl ?? document.querySelector<HTMLElement>(".apple-dock");
    if (!host) return DOCK_BLUR_FALLBACK_CSS;
    const px = parseFloat(getComputedStyle(host).getPropertyValue("--ag-blur"));
    return Number.isFinite(px) && px > 0 ? px : DOCK_BLUR_FALLBACK_CSS;
  }

  function backdropOpts(dockSurface: boolean, blurCss = bubbleBlurCss()): GlassBackdropOptions {
    const themeMode = glassThemeMode();
    return {
      themeMode,
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
      background: getComputedStyle(document.body).backgroundColor,
      blurCss,
      lowQuality: lowGlass,
      dockSurface,
    };
  }

  const onBackdropImageReady = () => scheduleGlassRefresh(0);

  interface CapturedBackdrop {
    canvas: HTMLCanvasElement;
    painted: number;
  }

  function capturePageBackdrop(
    rect: GlassRect,
    opts: GlassBackdropOptions,
  ): RawBackdropSnapshot | null {
    const picture = getPagePicture();
    if (!picture) return null;
    const scale = opts.lowQuality
      ? 1
      : typeof window === "undefined"
        ? 1
        : Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const w = Math.max(2, Math.round(rect.width * scale));
    const h = Math.max(2, Math.round(rect.height * scale));
    const raw = fitted(rawSnapshotCanvas, w, h);
    rawSnapshotCanvas = raw;
    const ctx = context2d(raw);
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = resolveGlassBackground(opts.themeMode);
    ctx.fillRect(0, 0, w, h);
    const scroller = picture.scroller;
    const cr = scroller.getBoundingClientRect();
    const s = picture.scale;
    const source = picture.canvas;
    const sx = (rect.x - cr.left + scroller.scrollLeft) * s;
    const sy = (rect.y - cr.top + scroller.scrollTop) * s;
    const sw = rect.width * s;
    const sh = rect.height * s;
    const x0 = Math.max(0, sx);
    const y0 = Math.max(0, sy);
    const x1 = Math.min(source.width, sx + sw);
    const y1 = Math.min(source.height, sy + sh);
    if (x1 > x0 && y1 > y0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        source,
        x0,
        y0,
        x1 - x0,
        y1 - y0,
        ((x0 - sx) / sw) * w,
        ((y0 - sy) / sh) * h,
        ((x1 - x0) / sw) * w,
        ((y1 - y0) / sh) * h,
      );
    }
    if (opts.dockSurface !== false) {
      paintDockSurface(raw, rect, w / rect.width, opts.themeMode ?? "dark");
    }
    return { canvas: raw, painted: 1, scale, rect: { ...rect } };
  }

  function captureBackdrop(rect: GlassRect, opts: GlassBackdropOptions): CapturedBackdrop {
    try {
      const page = capturePageBackdrop(rect, opts);
      if (page) {
        return { canvas: prepareDockBackdrop(page.canvas, opts), painted: page.painted };
      }
    } catch {}
    try {
      const snap = renderDockBackdropSnapshot(rect, opts, onBackdropImageReady);
      if (snap) return { canvas: snap.canvas, painted: snap.painted };
    } catch {}
    try {
      const sampled = sampleDockBackdrop(rect, opts);
      if (sampled) return { canvas: sampled, painted: 1 };
    } catch {}
    const dpr = lowGlass
      ? 1
      : typeof window === "undefined"
        ? 1
        : Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    return {
      canvas: buildDockBackdrop(rect.width * dpr, rect.height * dpr, opts),
      painted: 0,
    };
  }

  function acceptBackdrop(snap: CapturedBackdrop): boolean {
    if (snap.painted > 0) {
      lastPillContentAt = performance.now();
      return true;
    }
    if (!pillTexture) return true;
    return performance.now() - lastPillContentAt > 1400;
  }

  function glassRectKey(rect: GlassRect): string {
    const dpr = typeof window === "undefined" ? 1 : Math.max(1, window.devicePixelRatio || 1);
    return `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)},${dpr}`;
  }

  function expandRect(rect: GlassRect, pad: number): GlassRect {
    return {
      x: rect.x - pad,
      y: rect.y - pad,
      width: Math.max(2, rect.width + pad * 2),
      height: Math.max(2, rect.height + pad * 2),
    };
  }

  function unionRect(a: GlassRect, b: GlassRect): GlassRect {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const right = Math.max(a.x + a.width, b.x + b.width);
    const bottom = Math.max(a.y + a.height, b.y + b.height);
    return { x, y, width: Math.max(2, right - x), height: Math.max(2, bottom - y) };
  }

  function rectFromElement(rect: DOMRect): GlassRect {
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }

  function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
    let ctx = canvasContexts.get(canvas);
    if (ctx) return ctx;
    ctx = canvas.getContext("2d") ?? undefined;
    if (ctx) canvasContexts.set(canvas, ctx);
    return ctx ?? null;
  }

  function fitted(current: HTMLCanvasElement | null, width: number, height: number): HTMLCanvasElement {
    const canvas = current ?? document.createElement("canvas");
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    return canvas;
  }

  /** Crops `rect` out of a snapshot into a reusable canvas (`dest` is kept when its size has not changed). */
  function cropInto(
    dest: HTMLCanvasElement | null,
    source: HTMLCanvasElement,
    sourceRect: GlassRect,
    rect: GlassRect,
  ): HTMLCanvasElement | null {
    const scaleX = source.width / sourceRect.width;
    const scaleY = source.height / sourceRect.height;
    if (!(scaleX > 0 && scaleY > 0)) return null;
    const sx = (rect.x - sourceRect.x) * scaleX;
    const sy = (rect.y - sourceRect.y) * scaleY;
    const sw = Math.max(1, rect.width * scaleX);
    const sh = Math.max(1, rect.height * scaleY);
    const out = fitted(dest, sw, sh);
    const ctx = context2d(out);
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, out.width, out.height);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out;
  }

  function paintDockBlurCanvas(canvas: HTMLCanvasElement, source: HTMLCanvasElement): void {
    if (canvas.width !== source.width) canvas.width = source.width;
    if (canvas.height !== source.height) canvas.height = source.height;
    const ctx = context2d(canvas);
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, source.width, source.height, 0, 0, canvas.width, canvas.height);
  }

  interface DockBlurTarget {
    canvas: HTMLCanvasElement;
    rect: GlassRect;
    blurCss: number;
  }

  function collectDockBlurTargets(dockBlur: number): DockBlurTarget[] {
    if (!BACKDROP_FALLBACK) return [];
    const out: DockBlurTarget[] = [];
    for (const canvas of [
      tabBlurCanvas,
      miniBlurCanvas,
      inlineTabBlurCanvas,
      inlineSearchBlurCanvas,
      landMiniBlurCanvas,
      landSearchBlurCanvas,
    ]) {
      if (!canvas) continue;
      const host = canvas.parentElement;
      if (!host) continue;
      const r = host.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (
        r.bottom < -DOCK_BLUR_BLEED ||
        r.top > window.innerHeight + DOCK_BLUR_BLEED ||
        r.right < -DOCK_BLUR_BLEED ||
        r.left > window.innerWidth + DOCK_BLUR_BLEED
      ) {
        continue;
      }
      out.push({ canvas, rect: rectFromElement(r), blurCss: dockBlur });
    }
    return out;
  }

  function paintPillBackdrop(): void {
    const renderer = glassRenderer;
    if (!renderer || renderer.isDestroyed) return;
    const rect = glassLayerRect();
    if (!rect) return;
    const key = layerRectKey(rect);
    let tex = pillTexture;
    if (!tex || tex.rectKey !== key) {
      const opts = backdropOpts(false);
      const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      const snap = captureBackdrop(box, opts);
      if (!acceptBackdrop(snap)) return;
      const base = snap.canvas;
      const tinted = cloneCanvas(base, bubbleTexCanvas);
      bubbleTexCanvas = tinted;
      tintBubbleGlass(tinted, bubbleDark);
      const foreground = captureDockForeground(box, tinted.width, tinted.height, !bubbleDark);
      if (foreground) compositeDockForeground(tinted, foreground);
      pillBaseCanvas = base;
      bubbleLayerBox = box;
      tex = { rectKey: key, canvas: tinted };
      pillTexture = tex;
    }
    applyBubbleRendererTone();
    renderer.setBackdrop(tex.canvas);
    bubbleGlassReady = true;
    glassLossCount = 0;
  }

  function refreshPillTexture(): void {
    paintPillBackdrop();
  }

  function cloneCanvas(source: HTMLCanvasElement, into?: HTMLCanvasElement | null): HTMLCanvasElement {
    const out = fitted(into ?? null, source.width, source.height);
    const ctx = context2d(out);
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, out.width, out.height);
      ctx.drawImage(source, 0, 0, source.width, source.height, 0, 0, out.width, out.height);
    }
    return out;
  }

  function applyBubbleRendererTone(): void {
    const renderer = glassRenderer;
    if (!renderer || renderer.isDestroyed) return;
    if (appliedBubbleDark === bubbleDark) return;
    appliedBubbleDark = bubbleDark;
    renderer.setParams(
      bubbleDark
        ? {
            ...LIQUID_GLASS_DEFAULTS,
            highlightIntensity: 0.22,
            dispersion: 0.42,
            distort: 1.75,
          }
        : LIQUID_GLASS_DEFAULTS,
    );
  }

  function recolorBubbleInk(): void {
    const renderer = glassRenderer;
    const box = bubbleLayerBox;
    const base = pillBaseCanvas;
    if (!renderer || renderer.isDestroyed || !box || !base) return;
    const canvas = cloneCanvas(base, bubbleTexCanvas);
    bubbleTexCanvas = canvas;
    tintBubbleGlass(canvas, bubbleDark);
    const foreground = captureDockForeground(box, canvas.width, canvas.height, !bubbleDark);
    if (foreground) compositeDockForeground(canvas, foreground);
    pillTexture = { rectKey: glassRectKey(box), canvas };
    renderer.setBackdrop(canvas);
  }

  function syncBubbleTheme(): void {
    const nextDark = glassThemeMode() === "dark";
    if (nextDark === bubbleDark) return;
    bubbleDark = nextDark;
    applyBubbleRendererTone();
    recolorBubbleInk();
    scheduleGlassRefresh(0);
  }

  function invalidateBackdropCache(): void {
    backdropEpoch++;
  }

  function rectContains(outer: GlassRect, inner: GlassRect, pad = 0): boolean {
    return (
      inner.x >= outer.x - pad &&
      inner.y >= outer.y - pad &&
      inner.x + inner.width <= outer.x + outer.width + pad &&
      inner.y + inner.height <= outer.y + outer.height + pad
    );
  }

  function getBubbleForeground(
    cache: NonNullable<typeof backdropCache>,
    darkInk: boolean,
    box: GlassRect,
  ): HTMLCanvasElement | null {
    const key = [
      Math.round(cache.rect.x),
      Math.round(cache.rect.y),
      Math.round(cache.rect.width),
      Math.round(cache.rect.height),
      cache.raw.width,
      cache.raw.height,
      darkInk ? "1" : "0",
      bubbleDark ? "1" : "0",
      labels ? "1" : "0",
      ds.toFixed(2),
      ms.toFixed(2),
      glassSceneKey(),
    ].join("|");
    let full = foregroundCache && foregroundCache.key === key ? foregroundCache.canvas : null;
    if (!full) {
      full = captureDockForeground(cache.rect, cache.raw.width, cache.raw.height, darkInk);
      if (full) foregroundCache = { key, canvas: full };
    }
    if (!full) return null;
    const cropped = cropInto(bubbleForegroundCanvas, full, cache.rect, box);
    if (cropped) bubbleForegroundCanvas = cropped;
    return cropped;
  }

  function refreshGlassSurfaces(): void {
    if (glassHeld()) return;
    const renderer = glassRenderer;
    const bubbleRect = renderer && !renderer.isDestroyed ? glassLayerRect() : null;
    const bubbleBox: GlassRect | null = bubbleRect ? rectFromElement(bubbleRect) : null;
    const dockBlur = dockBlurCss();
    const bubbleBlur = bubbleBlurCss();
    const dockTargets = collectDockBlurTargets(dockBlur);
    const bubbleOpts = backdropOpts(false, bubbleBlur);

    let union: GlassRect | null = null;
    if (bubbleBox) union = bubbleBox;
    for (const target of dockTargets) {
      const expanded = expandRect(target.rect, DOCK_BLUR_BLEED);
      union = union ? unionRect(union, expanded) : expanded;
    }
    if (union) union = expandRect(union, 2);

    const baseOpts = backdropOpts(false, dockBlur);
    const cacheKey = union
      ? [
          dockBlur.toFixed(3),
          bubbleBlur.toFixed(3),
          lowGlass ? "1" : "0",
          baseOpts.themeMode ?? "",
          baseOpts.background ?? "",
          baseOpts.accent ?? "",
        ].join("|")
      : "";

    let cache = backdropCache;
    if (
      !cache ||
      !union ||
      cache.epoch !== backdropEpoch ||
      cache.key !== cacheKey ||
      !rectContains(cache.rect, union, 1)
    ) {
      cache = null;
      if (union) {
        let raw: RawBackdropSnapshot | null = null;
        try {
          raw = capturePageBackdrop(union, baseOpts);
          if (!raw) raw = renderDockRawSnapshot(union, baseOpts, onBackdropImageReady, rawSnapshotCanvas);
        } catch {
          raw = null;
        }
        if (raw) {
          rawSnapshotCanvas = raw.canvas;
          cache = {
            epoch: backdropEpoch,
            key: cacheKey,
            rect: raw.rect,
            raw: raw.canvas,
            painted: raw.painted,
          };
          backdropVersion++;
          backdropCache = cache;
        }
      }
    }

    if (bubbleBox && renderer && !renderer.isDestroyed) {
      let texCanvas: HTMLCanvasElement | null = null;
      let baseCanvas: HTMLCanvasElement | null = null;
      let painted = 0;
      if (cache) {
        // Only the bubble's own crop is blurred: preparing the whole dock-width strip twice
        // and cropping afterwards was most of the cost of a scroll capture.
        const cropped = cropInto(bubbleCropCanvas, cache.raw, cache.rect, bubbleBox);
        if (cropped) {
          bubbleCropCanvas = cropped;
          const prepared = prepareDockBackdrop(cropped, bubbleOpts, bubblePreparedCanvas ?? undefined);
          bubblePreparedCanvas = prepared;
          baseCanvas = prepared;
          texCanvas = cloneCanvas(prepared, bubbleTexCanvas);
          bubbleTexCanvas = texCanvas;
          tintBubbleGlass(texCanvas, bubbleDark);
          painted = cache.painted;
        }
      }
      if (!texCanvas) {
        const fallback = captureBackdrop(bubbleBox, bubbleOpts);
        baseCanvas = fallback.canvas;
        texCanvas = cloneCanvas(baseCanvas, bubbleTexCanvas);
        bubbleTexCanvas = texCanvas;
        tintBubbleGlass(texCanvas, bubbleDark);
        painted = fallback.painted;
      }
      if (texCanvas && baseCanvas && acceptBackdrop({ canvas: texCanvas, painted })) {
        const foreground = cache
          ? getBubbleForeground(cache, !bubbleDark, bubbleBox)
          : captureDockForeground(bubbleBox, texCanvas.width, texCanvas.height, !bubbleDark);
        if (foreground) compositeDockForeground(texCanvas, foreground);
        pillTexture = { rectKey: glassRectKey(bubbleBox), canvas: texCanvas };
        pillBaseCanvas = baseCanvas;
        bubbleLayerBox = bubbleBox;
        applyBubbleRendererTone();
        renderer.setBackdrop(texCanvas);
        bubbleGlassReady = true;
        glassLossCount = 0;
      }
    }

    for (const target of dockTargets) {
      const capRect = expandRect(target.rect, DOCK_BLUR_BLEED);
      const key = `${Math.round(target.rect.x)},${Math.round(target.rect.y)},${Math.round(target.rect.width)},${Math.round(target.rect.height)},${target.blurCss.toFixed(2)},${backdropVersion}`;
      if (targetPaintKeys.get(target.canvas) === key) continue;
      if (cache) {
        let pair = targetPrepared.get(target.canvas);
        if (!pair) {
          pair = { base: document.createElement("canvas"), prepared: document.createElement("canvas") };
          targetPrepared.set(target.canvas, pair);
        }
        const cropped = cropInto(pair.base, cache.raw, cache.rect, capRect);
        if (!cropped) continue;
        pair.base = cropped;
        const prepared = prepareDockBackdrop(cropped, backdropOpts(false, target.blurCss), pair.prepared);
        pair.prepared = prepared;
        paintDockBlurCanvas(target.canvas, prepared);
        targetPaintKeys.set(target.canvas, key);
        continue;
      }
      const opts = backdropOpts(false, target.blurCss);
      const prepared = captureBackdrop(capRect, opts).canvas;
      paintDockBlurCanvas(target.canvas, prepared);
    }
  }

  function runGlassRefresh(): void {
    refreshTimer = 0;
    refreshDueAt = 0;
    const started = performance.now();
    lastRefreshAt = started;
    refreshGlassSurfaces();
    lastRefreshCost = performance.now() - started;
  }

  function scheduleGlassRefresh(delay = 0, force = false): void {
    if (typeof window === "undefined") return;
    const now = performance.now();
    const minInterval = Math.max(33, Math.min(90, lastRefreshCost * 1.5 + 12));
    const minWait = force ? 0 : Math.max(0, minInterval - (now - lastRefreshAt));
    const due = now + Math.max(delay, minWait);
    if (refreshTimer) {
      if (due >= refreshDueAt - 1) return;
      window.clearTimeout(refreshTimer);
      refreshTimer = 0;
    }
    refreshDueAt = due;
    refreshTimer = window.setTimeout(runGlassRefresh, Math.max(0, due - now));
  }

  function refreshGlassNow(): void {
    if (typeof window !== "undefined" && refreshTimer) {
      window.clearTimeout(refreshTimer);
      refreshTimer = 0;
      refreshDueAt = 0;
    }
    const started = performance.now();
    lastRefreshAt = started;
    refreshGlassSurfaces();
    lastRefreshCost = performance.now() - started;
  }

  function clearRouteRefreshTimers(): void {
    for (const t of routeRefreshTimers) window.clearTimeout(t);
    routeRefreshTimers = [];
  }

  let routeChangedAt = 0;
  function bumpRouteRefresh(): void {
    clearRouteRefreshTimers();
    invalidateBackdropCache();
    routeChangedAt = performance.now();
    // Snapshot the new view right away so the dock/mini-player blur never stays on
    // the previous page; the content observer repaints again once the view settles.
    scheduleGlassRefresh(0, true);
    routeRefreshTimers.push(
      window.setTimeout(() => {
        if (!glassWasVisible || !glassRenderer || glassRenderer.isDestroyed) return;
        if (lastRefreshAt >= routeChangedAt) return;
        scheduleGlassRefresh(0);
      }, 500),
    );
  }

  $effect(() => {
    const renderer = glassRenderer;
    const ready = glassReady;
    const bw = barW;
    const bh = barH;
    const w = liveW;
    const h = liveH;
    const pos = pillSnap.position;
    const vert = vertical;
    const left = pillLeft;
    if (!renderer || !ready || !webglGlass || bw <= 0 || bh <= 0 || w <= 0 || h <= 0) return;
    const layerW = bw + PILL_BLEED * 2;
    const layerH = bh + PILL_BLEED * 2;
    renderer.resize(layerW, layerH);
    const cx = PILL_BLEED + left + baseW * ((vert ? 0 : pos) + 0.5);
    const cy = PILL_BLEED + pillInset + baseH * ((vert ? pos : 0) + 0.5);
    renderer.setGeometry({
      layerWidth: layerW,
      layerHeight: layerH,
      pillCenterX: cx,
      pillCenterY: cy,
      pillWidth: w,
      pillHeight: h,
    });
  });

  $effect(() => {
    const renderer = glassRenderer;
    const ready = glassReady;
    const bw = barW;
    const bh = barH;
    const visible = showPill && glassPillEnabled && !glassPerf && webglGlass && !hidden;
    const sceneKey = glassSceneKey();
    const currentRoute = route;
    void settingsStore.value;
    if (!renderer || !ready || bw <= 0 || bh <= 0) return;
    if (!visible) {
      glassWasVisible = false;
      return;
    }
    const wasVisible = glassWasVisible;
    glassWasVisible = true;
    const first = renderedGlassSceneKey === "";
    const sceneChanged = !first && renderedGlassSceneKey !== sceneKey;
    renderedGlassSceneKey = sceneKey;
    const routeChanged = renderedGlassRoute !== "" && renderedGlassRoute !== currentRoute;
    renderedGlassRoute = currentRoute;
    if (first || sceneChanged || routeChanged || !wasVisible) {
      untrack(() => bumpRouteRefresh());
    }
  });

  $effect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    let queued = false;
    const applyThemeChange = () => {
      queued = false;
      const nextDark = glassThemeMode() === "dark";
      const themeChanged = nextDark !== bubbleDark;
      if (themeChanged) bubbleDark = nextDark;
      const renderer = glassRenderer;
      if (themeChanged) {
        applyBubbleRendererTone();
        recolorBubbleInk();
      }
      if (!renderer || renderer.isDestroyed || !glassWasVisible) return;
      const key = glassSceneKey();
      if (key === renderedGlassSceneKey && !themeChanged) return;
      renderedGlassSceneKey = key;
      invalidateBackdropCache();
      untrack(() => refreshGlassNow());
    };
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(applyThemeChange);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "data-theme-mode",
        "data-theme",
        "data-color-palette",
        "data-material-accent",
        "data-pop-theme",
        "data-pop-line",
        "data-pop-shadow",
        "data-pop-shadow-color",
        "data-pop-pattern",
        "data-bg-blur",
        "data-compact",
      ],
    });
    return () => observer.disconnect();
  });

  $effect(() => {
    const renderer = glassRenderer;
    const ready = glassReady;
    if (!renderer || !ready || renderer.isDestroyed) return;
    if (!glassPillEnabled || glassPerf || !webglGlass || reduceBlur) return;
    void bubbleGlassReady;
    void pillSnap.position;
    void pillSnap.liftX;
    void pillSnap.liftY;
    void pillSnap.deviation;
    void vertical;
    void baseW;
    void baseH;
    void liveW;
    void liveH;
    untrack(() => syncBubbleTheme());
  });

  $effect(() => {
    const renderer = glassRenderer;
    const ready = glassReady;
    if (!renderer || !ready || renderer.isDestroyed) return;
    if (!glassPillEnabled || glassPerf || !webglGlass || reduceBlur) return;
    void viewportW;
    void viewportH;
    void isLandscape;
    void inline;
    void hasAccessory;
    void labels;
    void ds;
    void ms;
    void ws;
    void showPill;
    invalidateBackdropCache();
    untrack(() => scheduleGlassRefresh(0));
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const bump = () => {
      lastGlassInteraction = performance.now();
    };
    const opts = { passive: true, capture: true } as AddEventListenerOptions;
    window.addEventListener("pointerdown", bump, opts);
    window.addEventListener("touchstart", bump, opts);
    window.addEventListener("keydown", bump, opts);
    window.addEventListener("wheel", bump, opts);
    return () => {
      window.removeEventListener("pointerdown", bump, opts);
      window.removeEventListener("touchstart", bump, opts);
      window.removeEventListener("keydown", bump, opts);
      window.removeEventListener("wheel", bump, opts);
    };
  });

  $effect(() => {
    return subscribePagePicture(() => {
      if (!glassWasVisible) return;
      invalidateBackdropCache();
      scheduleGlassRefresh(0);
    });
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const content = document.querySelector<HTMLElement>(".content");
    if (!content) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!glassWasVisible) return;
        invalidateBackdropCache();
        scheduleGlassRefresh(0);
      });
    };
    content.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      content.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    let timer = 0;
    const onLoad = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (!(target.closest(".app") || target.classList.contains("dyn-fallback"))) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        if (!glassWasVisible) return;
        invalidateBackdropCache();
        scheduleGlassRefresh(0);
      }, CONTENT_REFRESH_DEBOUNCE_MS);
    };
    document.addEventListener("load", onLoad, true);
    return () => {
      document.removeEventListener("load", onLoad, true);
      if (timer) window.clearTimeout(timer);
    };
  });

  $effect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const content = document.querySelector<HTMLElement>(".content");
    if (!content) return;
    let timer = 0;
    let firstQueuedAt = 0;
    const queue = () => {
      if (!glassWasVisible) return;
      const now = performance.now();
      if (!timer) firstQueuedAt = now;
      else window.clearTimeout(timer);
      const wait = now - firstQueuedAt > CONTENT_REFRESH_MAX_WAIT_MS ? 0 : CONTENT_REFRESH_DEBOUNCE_MS;
      timer = window.setTimeout(() => {
        timer = 0;
        firstQueuedAt = 0;
        if (!glassWasVisible) return;
        invalidateBackdropCache();
        scheduleGlassRefresh(0);
      }, wait);
    };
    const observer = new MutationObserver(queue);
    observer.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "style", "class"],
    });
    return () => {
      observer.disconnect();
      if (timer) window.clearTimeout(timer);
    };
  });

  $effect(() => {
    if (baseW > 0) pill.stepDp = vertical ? baseH : baseW;
  });

  $effect(() => {
    const idx = pillIndex;
    const orient = vertical;
    if (!vertical && inline) {
      expandedReady = false;
      return;
    }
    if (idx < 0) {
      expandedReady = false;
      pillOrient = null;
      return;
    }
    if (!expandedReady || pillOrient !== orient) {
      expandedReady = true;
      pillOrient = orient;
      pillSnap = pill.snapshot();
      pill.snapTo(idx);
      pillSnap = pill.snapshot();
    } else if (pill.index !== idx) {
      pill.animateTo(idx);
    }
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const bump = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      originRev++;
    };
    window.addEventListener("resize", bump);
    window.visualViewport?.addEventListener("resize", bump);
    return () => {
      window.removeEventListener("resize", bump);
      window.visualViewport?.removeEventListener("resize", bump);
    };
  });

  $effect(() => {
    void track;
    void showMini;
    void inline;
    void expandedIndex;
    void labels;
    void ds;
    void ms;
    void ws;
    void isLandscape;
    void originRev;
    void route;
    registerPlayerOrigin(originFor());
  });

  $effect(() => {
    return () => {
      if (settleTimer) window.clearTimeout(settleTimer);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (glassLossTimer) window.clearTimeout(glassLossTimer);
      clearRouteRefreshTimers();
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      removeTabListeners();
      clearMorph();
      registerPlayerOrigin(null);
    };
  });
</script>

{#snippet accessory(inlineMode: boolean)}
  {#if track}
    <div class="acc-outer" class:settling={pullSettling} style="transform:translateY({-lift}px)">
      {#if BACKDROP_FALLBACK}
        <canvas class="dock-blur-canvas mini-blur" bind:this={miniBlurCanvas} aria-hidden="true"></canvas>
      {/if}
      <div
        class="acc-glass glass"
        class:inline-mode={inlineMode}
        class:pressed={pressed && !reducedMotion}
        style="transform:scale({pressed && !reducedMotion ? 1.04 : 1})"
        bind:this={frameEl}
        role="button"
        tabindex="0"
        aria-label={`Open player: ${track.title} by ${track.artist}`}
        onpointerdown={accDown}
        onpointermove={accMove}
        onpointerup={accUp}
        onpointercancel={accCancel}
        onlostpointercapture={accCancel}
        onkeydown={(e) => {
          if ((e.target as Element | null)?.closest("[data-accessory-btn]")) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openAccessory();
          }
        }}
      >
        <span
          class="acc-art"
          bind:this={artEl}
          data-mini-origin
          style="width:calc(30.4px * var(--ms));height:calc(30.4px * var(--ms));"
        >
          <span class="vinyl-stage">
            <span class="vinyl-disc" class:spinning={isPlaying && !reducedMotion}>
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" draggable="false" />
              {:else}
                <Icon name="music" size={16} />
              {/if}
            </span>
          </span>
        </span>
        <span class="acc-text">
          <span class="acc-title">{track.title}</span>
          <span class="acc-artist">{track.artist}</span>
        </span>
        <button
          type="button"
          class="acc-btn acc-play"
          data-accessory-btn
          aria-label={isPlaying ? "Pause" : "Play"}
          onclick={onPlayClick}
        >
          <BitChordIcon name={isPlaying ? "pause" : "play"} size={playIconPx} />
        </button>
        {#if !inlineMode}
          <span class="acc-next-gap" aria-hidden="true"></span>
          <button
            type="button"
            class="acc-btn acc-next"
            data-accessory-btn
            aria-label="Next track"
            onclick={onNextClick}
          >
            <span class="next-glyph" style="width:{nextIconPx}px;height:{nextIconPx}px">
              <BitChordIcon name="next" size={nextIconPx} />
            </span>
          </button>
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

<div
  class="apple-dock"
  role="navigation"
  aria-label="Dock"
  class:backdrop-fallback={BACKDROP_FALLBACK}
  class:landscape={isLandscape}
  class:hidden
  class:reduce-blur={reduceBlur}
  class:glass-perf={glassPerf}
  class:reduced={reducedMotion}
  style="--ag-width:{ws};--ds:{ds};--ms:{ms};"
  bind:this={dockEl}
>
  {#if isLandscape}
    <div class="liquid-land" class:hidden={hidden}>
      {#if track && showMini}
        <span
          class="land-circle"
          style="right:{landMiniRight}px;bottom:{landBase}px;width:{landMiniSize}px;height:{landMiniSize}px;"
        >
          {#if BACKDROP_FALLBACK}
            <canvas class="dock-blur-canvas land-blur-mini" bind:this={landMiniBlurCanvas} aria-hidden="true"></canvas>
          {/if}
          <button
            type="button"
            class="liquid-land-mini glass"
            bind:this={landMiniEl}
            aria-label={`Open player: ${track.title} by ${track.artist}`}
            onclick={openAccessory}
          >
            <span
              class="vinyl-land"
              bind:this={landMiniArtEl}
              style="width:{landMiniArt}px;height:{landMiniArt}px;opacity:{isPlaying ? 1 : 0.65};"
            >
              <span class="vinyl-stage">
                <span class="vinyl-disc" class:spinning={isPlaying && !reducedMotion}>
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" draggable="false" />
                  {:else}
                    <Icon name="music" size={20} />
                  {/if}
                </span>
              </span>
            </span>
          </button>
        </span>
      {/if}
      <div
        class="liquid-land-dock"
        style="right:{LAND_RIGHT}px;bottom:{landDockBottom}px;width:{landThick}px;height:{landDockH}px;"
      >
        <div class="tab-shell vertical" style="--ag-ink-rgb:{bubbleDark ? '255, 255, 255' : '0, 0, 0'};">
          {#if BACKDROP_FALLBACK}
            <canvas class="dock-blur-canvas dock-blur-tab" bind:this={tabBlurCanvas} aria-hidden="true"></canvas>
          {/if}
          <div
            class="tab-bar glass vertical"
            bind:clientWidth={barW}
            bind:clientHeight={barH}
            style="padding:{landPad}px;border-radius:{Math.round(landThick / 2)}px;"
          >
            {#if showPill}
              <div class="pill-flat" class:bubble={pillBubble} aria-hidden="true" style={flatStyle}></div>
            {/if}
            {#if showPill && webglExpected}
              <div class="pill-tint" class:bubble={pillBubble} class:dark={bubbleDark} aria-hidden="true" style={pillTintStyle}></div>
            {/if}
            <div
              class="tab-row vertical"
              role="tablist"
              tabindex="-1"
              bind:clientWidth={rowW}
              bind:clientHeight={rowH}
              onpointerdown={tabRowDown}
            >
              {#each landTabs as tab, i (tab.id)}
                <button
                  type="button"
                  class="tab-btn vertical"
                  data-tab={tab.id}
                  class:active={landActiveIndex === i}
                  aria-label={tab.label}
                  aria-current={landActiveIndex === i ? "page" : undefined}
                  onclick={(e) => onTabButtonClick(e, i)}
                >
                  <span class="tab-icon-wrap">
                    <BitChordIcon name={tab.icon} size={iconPx} />
                  </span>
                  {#if labels}
                    <span class="tab-label">{tab.label}</span>
                  {/if}
                </button>
              {/each}
            </div>
            {#if showPill && !glassPerf && !reduceBlur}
              {#key glassEpoch}
                <div class="pill-glass-layer" class:bubble={pillBubble} class:bubble-ready={bubbleGlassReady} aria-hidden="true" style="opacity:{glassLayerOpacity}">
                  <canvas class="pill-glass-canvas" bind:this={glassCanvas}></canvas>
                </div>
              {/key}
            {/if}
          </div>
        </div>
      </div>
      <span
        class="land-circle"
        style="right:{landCircleRight}px;bottom:{landSearchBottom}px;width:{landSearchSize}px;height:{landSearchSize}px;"
      >
        {#if BACKDROP_FALLBACK}
          <canvas class="dock-blur-canvas land-blur-search" bind:this={landSearchBlurCanvas} aria-hidden="true"></canvas>
        {/if}
        <button
          type="button"
          class="liquid-land-search glass"
          class:active={route === "/search"}
          aria-label="Search"
          aria-current={route === "/search" ? "page" : undefined}
          onclick={() => selectTab(SEARCH_INDEX)}
        >
          <BitChordIcon name="search" size={landSearchIcon} />
        </button>
      </span>
    </div>
  {:else}
  <div
    class="apple-dock-inner"
    style="opacity:{hidden ? 0 : fadeOut(playerProgress, 0.7)};transform:translateY({hidden ? 0 : playerProgress * 60}px);"
  >
    {#if inline}
      <div class="inline-row" class:no-accessory={!hasAccessory}>
        <span class="inline-item">
          {#if BACKDROP_FALLBACK}
            <canvas class="dock-blur-canvas" bind:this={inlineTabBlurCanvas} aria-hidden="true"></canvas>
          {/if}
          <button
            type="button"
            class="inline-tab glass"
            class:active={activeTabId === inlineTab.id}
            aria-label={inlineTab.label}
            aria-current={activeTabId === inlineTab.id ? "page" : undefined}
            onclick={inlineTabClick}
          >
            <BitChordIcon name={inlineTab.icon} size={iconPx} />
          </button>
        </span>
        {#if hasAccessory}
          {@render accessory(true)}
        {/if}
        <span class="inline-item">
          {#if BACKDROP_FALLBACK}
            <canvas class="dock-blur-canvas" bind:this={inlineSearchBlurCanvas} aria-hidden="true"></canvas>
          {/if}
          <button
            type="button"
            class="inline-search glass"
            class:active={activeTabId === "search"}
            aria-label="Search"
            aria-current={activeTabId === "search" ? "page" : undefined}
            onclick={() => selectTab(SEARCH_INDEX)}
          >
            <BitChordIcon name="search" size={iconPx} />
          </button>
        </span>
      </div>
    {:else}
      <div class="expanded" style="gap:calc({COMPONENT_SPACING}px * var(--ds))">
        {#if hasAccessory}
          {@render accessory(false)}
        {/if}
        <div class="tab-shell" style="--ag-ink-rgb:{bubbleDark ? '255, 255, 255' : '0, 0, 0'};">
          {#if BACKDROP_FALLBACK}
            <canvas class="dock-blur-canvas dock-blur-tab" bind:this={tabBlurCanvas} aria-hidden="true"></canvas>
          {/if}
          <div class="tab-bar glass" bind:clientWidth={barW} bind:clientHeight={barH}>
            {#if showPill}
              <div class="pill-flat" class:bubble={pillBubble} aria-hidden="true" style={flatStyle}></div>
            {/if}
            {#if showPill && webglExpected}
              <div class="pill-tint" class:bubble={pillBubble} class:dark={bubbleDark} aria-hidden="true" style={pillTintStyle}></div>
            {/if}
            <div
              class="tab-row"
              role="tablist"
              tabindex="-1"
              bind:clientWidth={rowW}
              bind:clientHeight={rowH}
              onpointerdown={tabRowDown}
            >
              {#each TABS as tab, i (tab.id)}
                <button
                  type="button"
                  class="tab-btn"
                  data-tab={tab.id}
                  class:active={expandedIndex === i}
                  aria-label={tab.label}
                  aria-current={expandedIndex === i ? "page" : undefined}
                  onclick={(e) => onTabButtonClick(e, i)}
                >
                  <span class="tab-icon-wrap">
                    <BitChordIcon name={tab.icon} size={iconPx} />
                  </span>
                  {#if labels}
                    <span class="tab-label">{tab.label}</span>
                  {/if}
                </button>
              {/each}
            </div>
            {#if showPill && !glassPerf && !reduceBlur}
              {#key glassEpoch}
                <div class="pill-glass-layer" class:bubble={pillBubble} class:bubble-ready={bubbleGlassReady} aria-hidden="true" style="opacity:{glassLayerOpacity}">
                  <canvas class="pill-glass-canvas" bind:this={glassCanvas}></canvas>
                </div>
              {/key}
            {/if}
          </div>
        </div>
      </div>
    {/if}
  </div>
  {/if}
</div>

<style>
  .apple-dock {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 100;
    display: flex;
    justify-content: center;
    padding: 0 19px calc(6px + env(safe-area-inset-bottom, 0px));
    pointer-events: none;
    --ag-ink-rgb: 0, 0, 0;
    --ag-glass-bg: rgba(250, 250, 250, 0.34);
    --ag-indicator: rgba(255, 255, 255, 0.42);
    --ag-pill-hi: rgba(255, 255, 255, 0.3);
    --ag-hi: rgba(255, 255, 255, 0.55);
    --ag-lo: rgba(255, 255, 255, 0.16);
    --ag-edge: rgba(255, 255, 255, 0.16);
    --ag-shadow: rgba(0, 0, 0, 0.13);
    --ag-blur: 8px;
    --ag-bubble-blur: 6.4px;
    font-family: inherit;
  }

  :global(:root[data-theme-mode="dark"]) .apple-dock {
    --ag-ink-rgb: 255, 255, 255;
    --ag-glass-bg: rgba(20, 20, 22, 0.42);
    --ag-indicator: rgba(255, 255, 255, 0.14);
    --ag-pill-hi: rgba(255, 255, 255, 0.14);
    --ag-hi: rgba(255, 255, 255, 0.3);
    --ag-lo: rgba(255, 255, 255, 0.08);
    --ag-edge: rgba(255, 255, 255, 0.09);
    --ag-shadow: rgba(0, 0, 0, 0.38);
  }

  .apple-dock.landscape {
    inset: 0;
    bottom: auto;
    padding: 0;
    display: block;
  }

  .apple-dock.glass-perf {
    --ag-blur: 16px;
    --ag-bubble-blur: 12.8px;
  }

  .apple-dock.hidden {
    pointer-events: none;
  }

  .apple-dock.hidden * {
    pointer-events: none !important;
  }

  .apple-dock-inner {
    position: relative;
    z-index: 2;
    width: 100%;
    min-width: 0;
    max-width: calc(440px * var(--ag-width) - 38px);
    pointer-events: none;
  }

  :global(.dock-ghost) {
    position: fixed !important;
    z-index: 1;
    margin: 0 !important;
    pointer-events: none !important;
    animation: none !important;
  }

  :global(.dock-ghost),
  :global(.dock-ghost *) {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }

  .apple-dock-inner > * {
    pointer-events: auto;
  }

  .glass {
    background:
      linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.36) 0%,
        rgba(255, 255, 255, 0.1) 32%,
        rgba(255, 255, 255, 0.03) 58%,
        rgba(255, 255, 255, 0.12) 100%
      ),
      var(--ag-glass-bg);
    -webkit-backdrop-filter: blur(var(--ag-blur)) saturate(1.65) brightness(1.04);
    backdrop-filter: blur(var(--ag-blur)) saturate(1.65) brightness(1.04);
    box-shadow:
      inset 0 0.5px 0 var(--ag-hi),
      inset 0 -0.5px 0 var(--ag-lo),
      inset 0 0 0 0.5px var(--ag-edge),
      0 6px 24px var(--ag-shadow),
      0 1px 3px rgba(0, 0, 0, 0.06);
    box-sizing: border-box;
  }

  :global(:root[data-theme-mode="dark"]) .glass {
    background:
      linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.16) 0%,
        rgba(255, 255, 255, 0.05) 32%,
        rgba(255, 255, 255, 0.015) 58%,
        rgba(255, 255, 255, 0.07) 100%
      ),
      var(--ag-glass-bg);
  }

  .glass::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    z-index: 5;
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.3) 0%,
      rgba(255, 255, 255, 0.08) 32%,
      rgba(255, 255, 255, 0.02) 58%,
      rgba(255, 255, 255, 0.1) 100%
    );
    box-shadow:
      inset 0 0.5px 0 var(--ag-hi),
      inset 0 -0.5px 0 var(--ag-lo),
      inset 0 0 0 0.5px var(--ag-edge);
  }

  :global(:root[data-theme-mode="dark"]) .glass::after {
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.15) 0%,
      rgba(255, 255, 255, 0.04) 32%,
      rgba(255, 255, 255, 0.012) 58%,
      rgba(255, 255, 255, 0.06) 100%
    );
  }

  .reduce-blur .glass,
  :global(:root[data-theme-mode="dark"]) .reduce-blur .glass {
    background: var(--surface, #f4f4f5);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    box-shadow:
      inset 0 0.5px 0 var(--ag-hi),
      inset 0 -0.5px 0 var(--ag-lo),
      0 6px 24px var(--ag-shadow);
  }

  .reduce-blur .glass::after {
    display: none;
  }

  /* ---------- Inline (collapsed) ---------- */
  .inline-item {
    position: relative;
    display: inline-flex;
    flex: none;
  }

  .inline-row {
    display: flex;
    align-items: center;
    gap: calc(14px * var(--ds));
    padding: 0 calc(9px * var(--ds)) calc(7px * var(--ds));
    width: 100%;
  }

  .inline-row.no-accessory {
    justify-content: center;
  }

  .inline-tab,
  .inline-search {
    position: relative;
    z-index: 1;
    width: calc(48px * var(--ds));
    height: calc(48px * var(--ds));
    flex: none;
    padding: 0;
    border: none;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgb(var(--ag-ink-rgb));
    cursor: pointer;
    pointer-events: auto;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .inline-tab:active,
  .inline-search:active {
    transform: scale(0.96);
  }

  .inline-tab,
  .inline-search {
    color: rgba(var(--ag-ink-rgb), 0.65);
  }

  .inline-tab.active,
  .inline-search.active {
    color: rgb(var(--ag-ink-rgb));
  }

  /* ---------- Expanded ---------- */
  .expanded {
    display: flex;
    flex-direction: column;
    width: 100%;
    pointer-events: none;
  }

  .expanded > * {
    pointer-events: auto;
  }

  .tab-shell {
    position: relative;
    width: 100%;
    touch-action: pan-y;
  }

  /* The canvas underlay on WebKitGTK already carries the blurred page snapshot;
     a second CSS backdrop-filter is redundant and expensive to composite per frame. */
  .apple-dock.backdrop-fallback .glass,
  .apple-dock.backdrop-fallback .pill-flat {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  .dock-blur-canvas {
    position: absolute;
    inset: -16px;
    width: calc(100% + 32px);
    height: calc(100% + 32px);
    display: block;
    pointer-events: none;
    z-index: 0;
    border-radius: 999px;
    clip-path: inset(16px round 999px);
  }

  .acc-outer {
    position: relative;
  }

  .acc-glass {
    z-index: 1;
  }

  .tab-bar {
    position: relative;
    z-index: 1;
    border-radius: 999px;
    padding: calc(4px * var(--ds));
    overflow: visible;
  }

  .tab-row {
    position: relative;
    z-index: 3;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    width: 100%;
    user-select: none;
    -webkit-user-select: none;
    touch-action: pan-y;
  }

  .tab-btn {
    position: relative;
    border: none;
    background: transparent;
    padding: calc(6.5px * var(--ds)) 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: calc(1px * var(--ds));
    min-width: 0;
    border-radius: 999px;
    color: rgba(var(--ag-ink-rgb), 0.65);
    cursor: pointer;
    touch-action: pan-y;
  }

  .tab-btn.active {
    color: rgb(var(--ag-ink-rgb));
  }

  .tab-icon-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    width: calc(28px * var(--ds));
    height: calc(28px * var(--ds));
    flex: none;
    transition: transform 300ms cubic-bezier(0.34, 1.35, 0.64, 1);
  }

  .tab-btn.active .tab-icon-wrap {
    transform: scale(1.08);
  }

  .tab-label {
    display: block;
    max-width: 100%;
    font-size: calc(10px * var(--ds));
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: calc(0.5px * var(--ds));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: center;
  }

  .pill-flat {
    position: absolute;
    border-radius: 999px;
    box-sizing: border-box;
    transform-origin: center;
    pointer-events: none;
    z-index: 1;
    background:
      linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.1) 0%,
        rgba(255, 255, 255, 0.02) 42%,
        rgba(255, 255, 255, 0.05) 100%
      ),
      var(--ag-indicator);
    box-shadow:
      inset 0 0.5px 0 rgba(255, 255, 255, 0.28),
      inset 0 -0.5px 0 rgba(255, 255, 255, 0.08);
    -webkit-backdrop-filter: blur(var(--ag-bubble-blur)) saturate(1.5) brightness(1.04);
    backdrop-filter: blur(var(--ag-bubble-blur)) saturate(1.5) brightness(1.04);
  }

  .pill-tint {
    position: absolute;
    box-sizing: border-box;
    border-radius: 999px;
    transform-origin: center;
    pointer-events: none;
    z-index: 6;
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.09) 0%,
      rgba(255, 255, 255, 0.01) 44%,
      rgba(255, 255, 255, 0.04) 100%
    );
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.55),
      0 4px 14px rgba(0, 0, 0, 0.3);
  }

  .pill-tint.bubble {
    z-index: 6;
  }

  .pill-tint.dark {
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.07) 0%,
      rgba(255, 255, 255, 0.01) 44%,
      rgba(255, 255, 255, 0.03) 100%
    );
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.26),
      inset 0 1px 0 rgba(255, 255, 255, 0.48),
      0 5px 16px rgba(0, 0, 0, 0.36);
  }

  .pill-glass-layer {
    position: absolute;
    inset: -32px;
    z-index: 4;
    pointer-events: none;
    will-change: opacity;
  }

  .pill-glass-canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* ---------- Liquid Glass landscape / vertical ---------- */
  .liquid-land {
    position: fixed;
    inset: 0;
    z-index: 100;
    pointer-events: none;
    transition: opacity 220ms ease-out;
  }

  .liquid-land.hidden {
    opacity: 0;
    pointer-events: none;
  }

  .liquid-land > * {
    position: absolute;
    pointer-events: auto;
  }

  .land-circle {
    display: block;
  }

  .liquid-land-mini,
  .liquid-land-search {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: none;
    cursor: pointer;
    color: rgb(var(--ag-ink-rgb));
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .liquid-land-mini:active,
  .liquid-land-search:active {
    transform: scale(0.94);
  }

  .liquid-land-search {
    color: rgba(var(--ag-ink-rgb), 0.72);
  }

  .liquid-land-search.active {
    color: rgb(var(--ag-ink-rgb));
  }

  .vinyl-land {
    position: relative;
    display: block;
    flex: none;
    border-radius: 50%;
    overflow: hidden;
    background: radial-gradient(circle at 50% 45%, var(--vinyl-1, #1b1b1b) 0%, var(--vinyl-2, #0c0c0c) 62%, var(--vinyl-3, #050505) 100%);
    color: rgba(255, 255, 255, 0.85);
  }

  .vinyl-land .vinyl-stage {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: block;
  }

  .vinyl-land .vinyl-disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 45%, var(--vinyl-1, #1b1b1b) 0%, var(--vinyl-2, #0c0c0c) 62%, var(--vinyl-3, #050505) 100%);
  }

  .vinyl-land .vinyl-disc img {
    width: 78%;
    height: 78%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
    box-shadow: 0 0 0 1.5px var(--vinyl-ring, rgba(0, 0, 0, 0.9));
  }

  .vinyl-land .vinyl-disc.spinning {
    animation: bc-vinyl-spin 8s linear infinite;
  }

  @keyframes bc-vinyl-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .liquid-land-dock {
    position: absolute;
  }

  .tab-shell.vertical {
    width: 100%;
    height: 100%;
  }

  .tab-bar.vertical {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
  }

  .tab-row.vertical {
    grid-template-columns: 1fr;
    grid-template-rows: repeat(3, minmax(0, 1fr));
    width: 100%;
    height: 100%;
    touch-action: manipulation;
  }

  .tab-btn.vertical {
    height: 100%;
    padding: calc(4px * var(--ds)) 0;
    gap: calc(2px * var(--ds));
    touch-action: manipulation;
  }

  .reduce-blur .pill-glass-layer {
    display: none;
  }

  .reduce-blur .pill-flat {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  /* ---------- Now-playing accessory ---------- */
  .acc-outer {
    pointer-events: auto;
    min-width: 0;
    will-change: transform;
  }

  .acc-outer.settling {
    transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .acc-glass {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    min-width: 0;
    border-radius: 999px;
    box-sizing: border-box;
    cursor: pointer;
    touch-action: none;
    color: rgb(var(--ag-ink-rgb));
    transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
    -webkit-user-select: none;
    user-select: none;
  }

  .acc-glass.inline-mode {
    padding: 0 calc(8px * var(--ms)) 0 calc(16px * var(--ms));
    height: calc(48px * var(--ms));
  }

  .acc-glass:not(.inline-mode) {
    padding: 0 calc(12px * var(--ms)) 0 calc(16px * var(--ms));
    height: calc(48px * var(--ms));
  }

  .acc-outer:not(:has(.inline-mode)),
  .acc-glass:not(.inline-mode) {
    width: 100%;
  }

  .inline-row .acc-outer {
    flex: 1 1 0%;
    min-width: 0;
  }

  .acc-art {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    border-radius: 50%;
    overflow: hidden;
    background: var(--vinyl-bg, #101010);
    color: rgba(255, 255, 255, 0.85);
  }

  .acc-art .vinyl-stage {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: block;
  }

  .acc-art .vinyl-disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 45%, var(--vinyl-1, #1b1b1b) 0%, var(--vinyl-2, #0c0c0c) 62%, var(--vinyl-3, #050505) 100%);
  }

  .acc-art .vinyl-disc img {
    width: 78%;
    height: 78%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
    box-shadow: 0 0 0 1.5px var(--vinyl-ring, rgba(0, 0, 0, 0.9));
  }

  .acc-art .vinyl-disc.spinning {
    animation: bc-vinyl-spin 8s linear infinite;
  }

  .acc-text {
    display: flex;
    flex-direction: column;
    justify-content: center;
    flex: 1 1 auto;
    min-width: 0;
    margin-left: calc(8px * var(--ms));
  }

  .acc-glass:not(.inline-mode) .acc-text {
    margin-left: calc(9px * var(--ms));
  }

  .acc-title,
  .acc-artist {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    -webkit-mask-image: linear-gradient(to right, #000 88%, transparent 100%);
    mask-image: linear-gradient(to right, #000 88%, transparent 100%);
  }

  .acc-title {
    font-size: calc(13px * var(--ms));
    font-weight: 700;
    letter-spacing: calc(0.15px * var(--ms));
    line-height: 1.2;
    color: rgb(var(--ag-ink-rgb));
  }

  .acc-artist {
    font-size: calc(12px * var(--ms));
    font-weight: 400;
    letter-spacing: calc(0.35px * var(--ms));
    line-height: 1.2;
    margin-top: 1px;
    color: rgba(var(--ag-ink-rgb), 0.7);
  }

  .acc-btn {
    border: none;
    background: transparent;
    padding: 0;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgb(var(--ag-ink-rgb));
    cursor: pointer;
    pointer-events: auto;
  }

  .acc-play {
    width: calc(32px * var(--ms));
    height: calc(32px * var(--ms));
  }

  .acc-glass:not(.inline-mode) .acc-play,
  .acc-glass:not(.inline-mode) .acc-next {
    width: calc(40px * var(--ms));
    height: calc(40px * var(--ms));
  }

  .acc-next-gap {
    width: calc(4px * var(--ms));
    flex: none;
  }

  .next-glyph {
    display: flex;
    align-items: center;
    justify-content: center;
    transform: scaleY(0.85);
  }

  .acc-outer {
    transform-origin: top left;
  }

  .acc-btn:active {
    opacity: 0.65;
  }

  .reduced .tab-icon-wrap,
  .reduced .acc-glass,
  .reduced .inline-tab,
  .reduced .inline-search {
    transition: none;
  }

  .reduced .inline-row,
  .reduced .expanded {
    animation: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .tab-icon-wrap,
    .acc-glass,
    .inline-tab,
    .inline-search {
      transition: none;
    }

    .inline-row,
    .expanded {
      animation: none;
    }
  }
</style>
