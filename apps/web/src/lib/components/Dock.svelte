<script lang="ts">
  import { appState, onStateChange, setRoute, nextQueueIndex, selectQueueIndex } from "../state.ts";
  import { togglePlayback, playNow, loadMoreQueue } from "../player.ts";
  import { openPlayerAt, onPlayerProgress, registerPlayerOrigin, type PlayerOrigin } from "../transition.ts";
  import { settingsStore, saveSetting } from "../settings.svelte.ts";
  import { readPreferences, subscribePreferences, type DockPrefs } from "../preferences.ts";
  import Icon from "./Icon.svelte";
  import QualityBadge from "./QualityBadge.svelte";
  import AppleDock from "./AppleDock.svelte";

  let { route = "/home", visible = true, playerUp = false, onReopen }: {
    route?: string;
    visible?: boolean;
    playerUp?: boolean;
    onReopen?: () => void;
  } = $props();

  type Pos = "top" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
  type Edge = "left" | "right" | "top" | "bottom";
  interface MiniAnchor { edge: Edge; t: number }
  interface Rect { x: number; y: number; w: number; h: number }

  const MARGIN = 12;
  const DOCK_PADDING = 6;
  const DOCK_GAP = 2;
  const MP = 60;
  const STACK_GAP = 10;
  const AM = { M: 20, H: 62, GAP: 10, MH: 52, MGAP: 8 };
  const ZX = { M: 14, H: 66, R: 33, GAP: 10, SH: 54, SGAP: 8 };
  const COL = 64;
  const AM_BOTTOM = 14;
  const APPLE_SINK = AM_BOTTOM + AM.H + 24;
  const ZX_BOTTOM = 14;
  const ZX_SINK = ZX_BOTTOM + ZX.H + ZX.SGAP + ZX.SH + 24;
  const LAND_RIGHT = 16;
  const LAND_SINK = LAND_RIGHT + COL + 24;
  const BAR_OUT = 180;

  const TABS = [
    { id: "home", path: "/home", icon: "home", label: "Home" },
    { id: "search", path: "/search", icon: "search", label: "Search" },
    { id: "library", path: "/library", icon: "library", label: "Library" },
    { id: "settings", path: "/settings", icon: "settings", label: "Settings" },
  ];
  const PLAYER_ITEM = { id: "player", path: "/player", icon: "music", label: "Player" };

  function clamp(v: number, lo: number, hi: number) {
    return Math.max(lo, Math.min(hi, v));
  }

  function loadPos(): Pos {
    if (typeof localStorage === "undefined") return "bottom";
    const v = localStorage.getItem("divine.dock.position");
    const ok: Pos[] = ["top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"];
    return v && (ok as string[]).includes(v) ? (v as Pos) : "bottom";
  }

  function loadAnchor(): MiniAnchor {
    if (typeof localStorage === "undefined") return { edge: "bottom", t: 0.5 };
    try {
      const raw = localStorage.getItem("divine.mini.anchor");
      if (raw) {
        const p = JSON.parse(raw);
        if (p && ["left", "right", "top", "bottom"].includes(p.edge) && typeof p.t === "number") {
          return { edge: p.edge, t: clamp(p.t, 0, 1) };
        }
      }
    } catch {}
    return { edge: "bottom", t: 0.5 };
  }

  let viewportW = $state(typeof window === "undefined" ? 390 : window.innerWidth);
  let viewportH = $state(typeof window === "undefined" ? 800 : window.innerHeight);
  let track = $state(appState.currentTrack);
  let isPlaying = $state(appState.isPlaying);
  let showMini = $state(appState.showMiniPlayer);
  let isLandscape = $state(appState.isLandscape);
  let dockPrefs = $state<DockPrefs>(readPreferences().dock);
  let reducedMotion = $state(appState.reducedMotion);
  let playerProgress = $state(0);
  let collapsed = $state(false);
  let dockPos = $state<Pos>(loadPos());
  let anchor = $state<MiniAnchor>(loadAnchor());

  let rootEl: HTMLElement | undefined = $state();
  let appleBarEl: HTMLElement | undefined = $state();
  let barDockEl: HTMLElement | undefined = $state();

  let shownIdx = $state(0);
  let landIdx = $state(0);
  let barIdx = $state(0);
  let divineSel = $state(0);
  let stretch = $state(false);
  let suppressClick = false;

  let lensOn = $state(false);
  let lensX = $state(0);
  let lensSX = $state(1);
  let lensSY = $state(1);
  let lensIdx = $state(-1);
  let downState = 0;
  let startX = 0;
  let holdTimer = 0;
  let pressScale = $state(1);

  let miniPress = $state(false);
  let searchPress = $state(false);
  let landMiniPress = $state(false);
  let landSearchPress = $state(false);
  let bubblePress = $state(false);
  let draggingDock = $state(false);
  let dockDrag = $state({ dx: 0, dy: 0 });
  let dockLand = $state<{ dx: number; dy: number } | null>(null);
  let dockTarget = $state<Pos | null>(null);
  let emergeOrigin = $state<{ cx: number; cy: number } | null>(null);
  let playerItemScale = $state(1);

  let dockDragStart = { px: 0, py: 0, cx: 0, cy: 0, w: 0, h: 0 };
  let dockTimer = 0;
  let playerHoldTimer = 0;
  let suppressDockClickUntil = 0;

  const dockMode = $derived(
    settingsStore.value?.dock_mode === "liquid_glass" || settingsStore.value?.dock_mode === "bitchord"
      ? "liquid_glass"
      : settingsStore.value?.dock_mode === "apple"
        ? "apple"
        : "divine",
  );
  const dockLabels = $derived(dockMode === "divine" ? true : dockPrefs.labels);
  const landLabels = $derived(dockMode === "divine" ? dockPrefs.landscapeLabels : dockLabels);
  const dockSize = $derived(dockPrefs.size);
  const dockMiniScale = $derived(dockPrefs.miniSize);
  const dockWidthScale = $derived(dockPrefs.width);
  const dockMerged = $derived(dockMode === "bar" && !!settingsStore.value?.dock_merged && !!track);
  const effPos = $derived<Pos>(isLandscape && dockMode === "bar" ? "right" : dockPos);
  const dockHidden = $derived(route === "/player" || playerUp);
  const floatingHidden = $derived(route === "/player");
  const miniHidden = $derived(route === "/player" || playerUp);

  const activeTabId = $derived.by(() => {
    const t = TABS.find((x) => isTabActive(x.path));
    return t?.id ?? "";
  });

  const barItems = $derived(dockMerged ? [...TABS, PLAYER_ITEM] : TABS);
  const barActiveIndex = $derived(
    dockMerged && route === "/player"
      ? barItems.findIndex((t) => t.id === "player")
      : barItems.findIndex((t) => t.id === activeTabId),
  );
  const landTabs = $derived(TABS.filter((t) => t.id !== "search"));
  const landActiveIndex = $derived(landTabs.findIndex((t) => t.id === activeTabId));
  const appleTabs = $derived(TABS.filter((t) => t.id !== "search"));
  const appleActiveIndex = $derived(appleTabs.findIndex((t) => t.id === activeTabId));
  const divineActiveIndex = $derived(TABS.findIndex((t) => t.id === activeTabId));

  const appleH = $derived(Math.round(AM.H * dockSize));
  const appleSearchSize = $derived(Math.round(AM.H * dockSize));
  const appleMiniH = $derived(Math.round(AM.MH * dockMiniScale));
  const appleMiniArt = $derived(Math.round(36 * dockMiniScale));
  const appleIcon = $derived(Math.round((dockLabels ? 26 : 28) * dockSize));
  const appleSearchIcon = $derived(Math.round(27 * dockSize));
  const appleSpanW = $derived(Math.min(viewportW - 40, Math.round(350 * dockWidthScale)));
  const appleSide = $derived(Math.max(20, (viewportW - appleSpanW) / 2));
  const appleFullW = $derived(appleSpanW - (AM.GAP + appleSearchSize));
  const appleTw = $derived((appleFullW - 8) / Math.max(1, appleTabs.length));
  const appleSqueeze = $derived(1 - (1 - appleH / Math.max(1, appleFullW)) * 0.45);
  const appleColW = $derived(appleSpanW - 2 * (appleSearchSize + AM.GAP));
  const appleCollapsedLeft = $derived(appleSearchSize + AM.GAP);
  const appleShortBottom = $derived(Math.max(0, Math.round((appleH - appleMiniH) / 2)));

  const divineDockH = $derived(Math.round(ZX.H * dockSize));
  const divinePad = $derived(Math.round(6 * dockSize));
  const divineWellH = $derived(divineDockH - divinePad * 2);
  const divineWellR = $derived(Math.round(divineWellH / 2));
  const divineIcon = $derived(Math.round(25 * dockSize));
  const divineMiniH = $derived(Math.round(ZX.SH * dockMiniScale));
  const divineMiniArt = $derived(Math.round(38 * dockMiniScale));
  const bottomDockClearance = $derived.by(() => {
    if (isLandscape) return 20;
    if (dockMode === "apple") return 14 + appleH + (track && showMini ? AM.MGAP + appleMiniH : 0) + 12;
    if (dockMode === "bar") return 20;
    return 14 + divineDockH + (track && showMini ? ZX.SGAP + divineMiniH : 0) + 12;
  });
  const divineSpanW = $derived(Math.min(viewportW - 28, Math.round(362 * dockWidthScale)));
  const divineSide = $derived(Math.max(14, (viewportW - divineSpanW) / 2));
  const divineDockW = $derived(divineSpanW);
  const divineInner = $derived(divineDockW - divinePad * 2);
  const divineWs = $derived(Math.min(Math.round(58 * dockSize), divineInner / (TABS.length + 1.2)));
  const divineWa = $derived(divineInner - divineWs * (TABS.length - 1));

  // Vertical Divine dock (landscape / fullscreen desktop): the portrait pill
  // rotated onto the right edge. Same sliding well and expanding active tab,
  // with the label revealed under the glyph instead of beside it.
  const divineLandThick = $derived(Math.round(ZX.H * dockSize));
  const divineLandPad = $derived(Math.round(6 * dockSize));
  const divineLandInner = $derived(divineLandThick - divineLandPad * 2);
  const divineLandMetrics = $derived.by(() => {
    const avail = viewportH - 28 - (track ? landMiniSize + landGap : 0);
    const pad = divineLandPad;
    const labelExtra = landLabels ? 26 : 0;
    const baseTotal = TABS.length * 58 + labelExtra;
    const desiredInner = baseTotal * dockSize * dockWidthScale;
    const maxInner = Math.max(TABS.length * 30, avail - pad * 2);
    const inner = Math.min(desiredInner, maxInner);
    const ws = Math.max(30, Math.round((inner * 58) / baseTotal));
    const extra = Math.max(0, Math.round(inner - ws * TABS.length));
    const wa = ws + extra;
    const totalH = TABS.length * ws + extra + pad * 2;
    return { ws, wa, totalH };
  });
  const divineLandH = $derived(divineLandMetrics.totalH);
  const divineLandWs = $derived(divineLandMetrics.ws);
  const divineLandWa = $derived(divineLandMetrics.wa);
  const divineLandStackH = $derived(divineLandH + (track ? landMiniSize + landGap : 0));
  const divineLandBase = $derived(Math.max(14, Math.round((viewportH - divineLandStackH) / 2)));
  const divineLandDockBottom = $derived(divineLandBase + (track ? landMiniSize + landGap : 0));

  const landColW = $derived(Math.round(COL * dockSize));
  const landMiniSize = $derived(Math.round(COL * dockMiniScale));
  const landMiniArtSize = $derived(Math.round((landMiniSize * 54) / 64));
  const landSearchSize = $derived(landColW);
  const landGap = 10;
  const landIcon = $derived(Math.round((landLabels ? 25 : 28) * dockSize));
  const landSearchIcon = $derived(Math.round(26 * dockSize));
  const landCellH = $derived.by(() => {
    const room = viewportH - 8 - 14 - (landSearchSize + landGap) - (track ? landMiniSize + landGap : 0) - 8;
    const minH = Math.max(36, Math.round((landLabels ? 48 : 42) * dockSize));
    const target = Math.round((landLabels ? 62 : 56) * dockSize * dockWidthScale);
    return Math.max(minH, Math.min(Math.max(minH, target), Math.floor(room / Math.max(1, landTabs.length))));
  });
  const landColH = $derived(landTabs.length * landCellH + 8);
  const landStackH = $derived((landSearchSize + landGap) + landColH + (track ? landMiniSize + landGap : 0));
  const landBase = $derived(Math.max(14, Math.round((viewportH - landStackH) / 2)));
  const landColBottom = $derived(landBase + (track ? landMiniSize + landGap : 0));
  const landColR = $derived(landColW / 2);
  const landMarkerR = $derived(999);
  const landMiniR = $derived(landMiniSize / 2);
  const landMiniArtR = $derived(Math.round(landMiniArtSize / 2));
  const landSearchR = $derived(landSearchSize / 2);

  const barCount = $derived(barItems.length);
  const barCell = $derived(dockCell(effPos, barCount));
  const barSize = $derived(dockSizeFor(barCount, effPos));
  const barRect = $derived(dockRectFor(effPos, barCount));
  const barRadius = $derived(Math.round((barCell.cross + 12) * 0.36));
  const barMarkerRadius = $derived(Math.max(8, barRadius - 6));
  const barVertical = $derived(effPos !== "top" && effPos !== "bottom");
  const barIcon = $derived(Math.round((dockLabels ? 25 : 27) * dockSize));

  const miniBubbleSize = $derived(Math.round(MP * dockMiniScale));
  const miniRadius = $derived(Math.round(miniBubbleSize * 0.3));
  const miniAnchor = $derived<MiniAnchor>(isLandscape && dockMode === "bar" ? { edge: "bottom", t: 1 } : anchor);
  const miniRect = $derived(resolveMini(miniAnchor, barRect, dockMerged));
  const barSlideVars = $derived(
    `--out-x:${effPos === "left" ? -BAR_OUT : effPos === "right" ? BAR_OUT : 0}px; --out-y:${effPos === "top" ? -BAR_OUT : effPos === "bottom" ? BAR_OUT : 0}px;`,
  );

  function isTabActive(path: string) {
    return route === path || (path === "/library" && route.startsWith("/playlist"));
  }

  function dockCell(pos: Pos, count: number) {
    const vertical = pos !== "top" && pos !== "bottom";
    const base = vertical
      ? (dockLabels ? { main: 56, cross: 68 } : { main: 52, cross: 56 })
      : (dockLabels ? { main: 80, cross: 62 } : { main: 72, cross: 58 });
    const mainBase = Math.round(base.main * dockWidthScale);
    const crossBase = Math.round(base.cross * dockSize);
    const room = (vertical ? viewportH : viewportW) - MARGIN * 2 - DOCK_PADDING * 2 - Math.max(0, count - 1) * DOCK_GAP;
    return { main: Math.max(40, Math.min(mainBase, Math.floor(room / Math.max(1, count)))), cross: crossBase };
  }

  function dockSizeFor(count: number, pos: Pos) {
    const c = dockCell(pos, count);
    const length = count * c.main + (count - 1) * DOCK_GAP + DOCK_PADDING * 2;
    const thick = c.cross + DOCK_PADDING * 2;
    const vertical = pos !== "top" && pos !== "bottom";
    return vertical ? { w: thick, h: length } : { w: length, h: thick };
  }

  function dockRectFor(pos: Pos, count: number): Rect {
    const { w, h } = dockSizeFor(count, pos);
    const L = MARGIN;
    const R = viewportW - MARGIN;
    const T = MARGIN;
    const B = viewportH - MARGIN;
    switch (pos) {
      case "bottom": return { x: (viewportW - w) / 2, y: B - h, w, h };
      case "top": return { x: (viewportW - w) / 2, y: T, w, h };
      case "left": return { x: L, y: (viewportH - h) / 2, w, h };
      case "right": return { x: R - w, y: (viewportH - h) / 2, w, h };
      case "top-left": return { x: L, y: T, w, h };
      case "top-right": return { x: R - w, y: T, w, h };
      case "bottom-left": return { x: L, y: B - h, w, h };
      case "bottom-right": return { x: R - w, y: B - h, w, h };
    }
  }

  function resolveMini(anc: MiniAnchor, dock: Rect, merged: boolean): Rect {
    const gap = STACK_GAP;
    const w = miniBubbleSize;
    const h = miniBubbleSize;
    const L = MARGIN;
    const R = viewportW - MARGIN;
    const T = MARGIN;
    const B = viewportH - MARGIN;
    const half = miniBubbleSize / 2;
    const t = clamp(anc.t, 0, 1);
    const horizontal = anc.edge === "top" || anc.edge === "bottom";
    let x: number;
    let y: number;
    if (horizontal) {
      x = clamp(L + half + t * (R - L - miniBubbleSize) - w / 2, L, Math.max(L, R - w));
      y = anc.edge === "top" ? T : B - h;
    } else {
      y = clamp(T + half + t * (B - T - miniBubbleSize) - h / 2, T, Math.max(T, B - h));
      x = anc.edge === "left" ? L : R - w;
    }
    const rect: Rect = { x, y, w, h };
    if (merged) return rect;
    const hit = rect.x < dock.x + dock.w + gap && rect.x + w + gap > dock.x && rect.y < dock.y + dock.h + gap && rect.y + h + gap > dock.y;
    if (!hit) return rect;
    const fit = (r: Rect): Rect => ({
      ...r,
      x: clamp(r.x, L, Math.max(L, R - r.w)),
      y: clamp(r.y, T, Math.max(T, B - r.h)),
    });
    const dp = effPos;
    if (dp === anc.edge) {
      switch (anc.edge) {
        case "bottom": return fit({ x: dock.x + dock.w / 2 - w / 2, y: dock.y - gap - h, w, h });
        case "top": return fit({ x: dock.x + dock.w / 2 - w / 2, y: dock.y + dock.h + gap, w, h });
        case "left": return fit({ x: dock.x + dock.w + gap, y: dock.y + dock.h / 2 - h / 2, w, h });
        case "right": return fit({ x: dock.x - gap - w, y: dock.y + dock.h / 2 - h / 2, w, h });
      }
    }
    const cornerDock = dp !== "top" && dp !== "bottom" && dp !== "left" && dp !== "right";
    if (cornerDock && horizontal) {
      const onLeft = dp.endsWith("left");
      const onTop = dp.startsWith("top");
      return fit({
        x: onLeft ? dock.x + dock.w + gap : dock.x - gap - w,
        y: onTop ? dock.y : dock.y + dock.h - h,
        w,
        h,
      });
    }
    if (horizontal) {
      const options = [dock.x - gap - w, dock.x + dock.w + gap].filter((c) => c >= L - 0.5 && c <= R - w + 0.5);
      if (options.length) {
        const best = options.reduce((a, b) => (Math.abs(a - rect.x) <= Math.abs(b - rect.x) ? a : b));
        return { ...rect, x: best };
      }
    } else {
      const options = [dock.y - gap - h, dock.y + dock.h + gap].filter((c) => c >= T - 0.5 && c <= B - h + 0.5);
      if (options.length) {
        const best = options.reduce((a, b) => (Math.abs(a - rect.y) <= Math.abs(b - rect.y) ? a : b));
        return { ...rect, y: best };
      }
    }
    switch (anc.edge) {
      case "bottom": return fit({ ...rect, y: dock.y - gap - h });
      case "top": return fit({ ...rect, y: dock.y + dock.h + gap });
      case "left": return fit({ ...rect, x: dock.x + dock.w + gap });
      case "right": return fit({ ...rect, x: dock.x - gap - w });
    }
    return rect;
  }

  function targetAnchor(px: number, py: number, prev?: Edge): MiniAnchor {
    const d: Record<Edge, number> = { left: px, right: viewportW - px, top: py, bottom: viewportH - py };
    let edge = (Object.keys(d) as Edge[]).reduce((a, b) => (d[a] <= d[b] ? a : b));
    if (prev && prev !== edge && d[prev] <= d[edge] + 40) edge = prev;
    const half = miniBubbleSize / 2;
    const L = MARGIN;
    const R = viewportW - MARGIN;
    const T = MARGIN;
    const B = viewportH - MARGIN;
    const [lo, hi, v] = edge === "left" || edge === "right" ? [T + half, B - half, py] : [L + half, R - half, px];
    return { edge, t: hi > lo ? clamp((v - lo) / (hi - lo), 0, 1) : 0.5 };
  }

  function targetPosition(x: number, y: number, w: number, h: number): Pos {
    const col = x < w / 3 ? 0 : x > (w * 2) / 3 ? 2 : 1;
    const row = y < h / 3 ? 0 : y > (h * 2) / 3 ? 2 : 1;
    if (row === 0) return col === 0 ? "top-left" : col === 2 ? "top-right" : "top";
    if (row === 2) return col === 0 ? "bottom-left" : col === 2 ? "bottom-right" : "bottom";
    if (col === 0) return "left";
    if (col === 2) return "right";
    const d = { left: x, right: w - x, top: y, bottom: h - y };
    return (Object.keys(d) as Array<keyof typeof d>).reduce((a, b) => (d[a] <= d[b] ? a : b));
  }

  function mkOrigin(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    ax: number,
    ay: number,
    aw: number,
    ah: number,
    ar: number,
    sized: boolean,
    fade: boolean,
    slab: boolean,
    vinyl: boolean,
  ): PlayerOrigin {
    return {
      x, y, w, h, r,
      ax, ay, aw, ah, ar,
      sized,
      fade,
      slab,
      vinyl,
      vw: viewportW,
      vh: viewportH,
    };
  }

  function originFor(): PlayerOrigin | null {
    if (!track) return null;
    if (isLandscape) {
      if (dockMode === "bar") {
        if (dockMerged) return null;
        const r = miniRect;
        return mkOrigin(r.x, r.y, miniBubbleSize, miniBubbleSize, miniRadius, r.x, r.y, miniBubbleSize, miniBubbleSize, miniRadius, false, false, true, false);
      }
      const x = viewportW - LAND_RIGHT - landMiniSize;
      const y = viewportH - (dockMode === "divine" ? divineLandBase : landBase) - landMiniSize;
      const inset = Math.round((landMiniSize - landMiniArtSize) / 2);
      return mkOrigin(x, y, landMiniSize, landMiniSize, landMiniR, x + inset, y + inset, landMiniArtSize, landMiniArtSize, landMiniArtR, false, false, false, true);
    }
    if (dockMode === "apple") {
      const artPad = Math.round((appleMiniH - appleMiniArt) / 2);
      if (collapsed) {
        const h = appleMiniH;
        const x = appleSide + appleCollapsedLeft;
        const y = viewportH - 14 - appleShortBottom - h;
        return mkOrigin(x, y, appleColW, h, 26, x + 12, y + artPad, appleMiniArt, appleMiniArt, appleMiniArt / 2, appleColW / h > 2.2, true, false, true);
      }
      const h = appleMiniH;
      const x = appleSide;
      const y = viewportH - 14 - (appleH + AM.MGAP) - h;
      return mkOrigin(x, y, appleSpanW, h, 26, x + 12, y + artPad, appleMiniArt, appleMiniArt, appleMiniArt / 2, true, true, false, true);
    }
    if (dockMode === "divine") {
      const h = divineMiniH;
      const w = divineDockW;
      const x = divineSide;
      const y = viewportH - 14 - (divineDockH + ZX.SGAP) - h;
      const artPadY = Math.round((h - divineMiniArt) / 2);
      return mkOrigin(x, y, w, h, 27, x + 7, y + artPadY, divineMiniArt, divineMiniArt, divineMiniArt / 2, w / h > 2.2, true, false, true);
    }
    if (dockMerged) return null;
    const r = miniRect;
    return mkOrigin(r.x, r.y, miniBubbleSize, miniBubbleSize, miniRadius, r.x, r.y, miniBubbleSize, miniBubbleSize, miniRadius, false, false, true, false);
  }

  function openMini() {
    if (miniHidden) return;
    if (playerUp && onReopen) {
      onReopen();
      return;
    }
    const o = originFor();
    if (o) openPlayerAt(o);
  }

  function openBarPlayer(e: Event) {
    if (floatingHidden) return;
    if (Date.now() < suppressDockClickUntil) return;
    if (playerUp && onReopen) {
      onReopen();
      return;
    }
    const el = e.currentTarget as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    openPlayerAt(mkOrigin(r.left, r.top, r.width, r.height, 16, r.left, r.top, r.width, r.height, 16, r.width / r.height > 2.2, true, false, false));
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

  function pickTab(id: string, path: string, withStretch = false) {
    if (withStretch && id !== activeTabId && !reducedMotion) {
      stretch = true;
      window.setTimeout(() => { stretch = false; }, 260);
    }
    if (id === "search" || id === "home" || id === "library" || id === "settings") {
      setRoute(path);
    }
  }

  function openSettings() {
    setRoute("/settings");
  }

  function savePos(p: Pos) {
    dockPos = p;
    if (typeof localStorage !== "undefined") {
      try { localStorage.setItem("divine.dock.position", p); } catch {}
    }
  }

  function setMerged(v: boolean) {
    void saveSetting("dock_merged", v).catch(() => {});
  }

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
      isLandscape = appState.isLandscape;
      reducedMotion = appState.reducedMotion;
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
    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
    };
    onResize();
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const value = `${Math.round(bottomDockClearance)}px`;
    root.style.setProperty("--dock-clearance", value);
    return () => {
      if (root.style.getPropertyValue("--dock-clearance") === value) root.style.removeProperty("--dock-clearance");
    };
  });

  $effect(() => {
    if (appleActiveIndex >= 0) shownIdx = appleActiveIndex;
  });
  $effect(() => {
    if (landActiveIndex >= 0) landIdx = landActiveIndex;
  });
  $effect(() => {
    if (barActiveIndex >= 0) barIdx = barActiveIndex;
  });
  $effect(() => {
    if (divineActiveIndex >= 0) divineSel = divineActiveIndex;
  });

  $effect(() => {
    if (activeTabId === "search") collapsed = false;
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const content = document.querySelector<HTMLElement>(".content");
    if (!content) return;
    let lastY = content.scrollTop;
    const onScroll = () => {
      const y = content.scrollTop;
      const d = y - lastY;
      lastY = y;
      if (dockMode !== "apple" || isLandscape) {
        collapsed = false;
        return;
      }
      if (y < 30) {
        collapsed = false;
        return;
      }
      if (d > 4) collapsed = true;
      else if (d < -6) collapsed = false;
    };
    content.addEventListener("scroll", onScroll, { passive: true });
    return () => content.removeEventListener("scroll", onScroll);
  });

  $effect(() => {
    if (dockMode === "liquid_glass") return;
    const o = originFor();
    registerPlayerOrigin(o);
  });

  $effect(() => {
    return () => {
      registerPlayerOrigin(null);
      if (holdTimer) window.clearTimeout(holdTimer);
      if (dockTimer) window.clearTimeout(dockTimer);
      if (playerHoldTimer) window.clearTimeout(playerHoldTimer);
    };
  });

  function fadeOut(pv: number, end: number): number {
    return 1 - clamp(pv / end, 0, 1);
  }

  function appleBarsStyle() {
    const pv = playerProgress;
    return { opacity: fadeOut(pv, 0.7), transform: `translateY(${pv * APPLE_SINK}px)` };
  }

  function appleMiniOpacity(short: boolean): number {
    const c = collapsed ? 1 : 0;
    const cross = short ? Math.max(0, (c - 0.45) / 0.55) : Math.max(0, 1 - c / 0.55);
    return cross * fadeOut(playerProgress, 0.22);
  }

  function divineDockStyle() {
    const pv = playerProgress;
    return { opacity: fadeOut(pv, 0.7), transform: `translateY(${pv * ZX_SINK}px)` };
  }

  function divineMiniOpacity(): number {
    return fadeOut(playerProgress, 0.12);
  }

  function landDockStyle() {
    const pv = playerProgress;
    return { opacity: fadeOut(pv, 0.7), transform: `translateX(${pv * LAND_SINK}px)` };
  }

  function landMiniStyle() {
    const pv = playerProgress;
    return { opacity: fadeOut(pv, 0.22), transform: `translateX(${pv * LAND_SINK}px)` };
  }

  // ---- Apple portrait lens / drag ----
  function appleBegin(e: PointerEvent) {
    if (collapsed) {
      collapsed = false;
      downState = 2;
      return;
    }
    if (downState === 1) return;
    downState = 1;
    startX = e.clientX;
    lensIdx = -1;
    pressScale = reducedMotion ? 1 : 1.03;
    if (holdTimer) window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      if (downState === 1 && !lensOn) startLens(startX);
    }, 170);
  }

  function appleX(e: PointerEvent): number {
    const r = appleBarEl?.getBoundingClientRect();
    const left = r ? r.left : 20;
    return e.clientX - left - 4;
  }

  function startLens(clientX: number) {
    if (lensOn) return;
    const left = appleBarEl?.getBoundingClientRect().left ?? 20;
    const x = clientX - left - 4;
    lensOn = true;
    lensX = shownIdx * appleTw;
    lensX = clamp(x - appleTw / 2, 0, Math.max(0, (appleTabs.length - 1) * appleTw));
    lensIdx = clamp(Math.floor(x / appleTw), 0, appleTabs.length - 1);
    pressScale = 1;
  }

  function appleMove(e: PointerEvent) {
    if (downState !== 1) return;
    const x = appleX(e);
    if (!lensOn) {
      if (Math.abs(e.clientX - startX) > 6) startLens(e.clientX);
      else return;
    }
    if (!lensOn) return;
    lensX = clamp(x - appleTw / 2, 0, Math.max(0, (appleTabs.length - 1) * appleTw));
    const idx = clamp(Math.floor(x / appleTw), 0, appleTabs.length - 1);
    lensIdx = idx;
    if (!reducedMotion) {
      lensSX = 1.08;
      lensSY = 0.94;
    }
  }

  function appleRelease(e: PointerEvent, tapOk: boolean) {
    if (downState !== 1) return;
    downState = 0;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
    pressScale = 1;
    lensSX = 1;
    lensSY = 1;
    const x = appleX(e);
    if (lensOn) {
      const i = clamp(Math.floor(x / appleTw), 0, appleTabs.length - 1);
      const tab = appleTabs[i];
      shownIdx = i;
      lensOn = false;
      suppressClick = true;
      window.setTimeout(() => { suppressClick = false; }, 0);
      if (tab) pickTab(tab.id, tab.path, false);
      return;
    }
    if (tapOk) {
      const i = clamp(Math.floor(x / appleTw), 0, appleTabs.length - 1);
      const tab = appleTabs[i];
      if (tab) pickTab(tab.id, tab.path, true);
    }
  }

  function appleCancel() {
    downState = 0;
    pressScale = 1;
    lensOn = false;
    lensSX = 1;
    lensSY = 1;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
  }

  function appleClick(e: MouseEvent, tab: { id: string; path: string }) {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    pickTab(tab.id, tab.path, true);
  }

  function appleSearchClick() {
    collapsed = false;
    setRoute("/search");
  }

  // ---- Bar dock drag ----
  function startDockDrag(e: PointerEvent) {
    if (isLandscape) return;
    const r = barDockEl?.getBoundingClientRect();
    if (!r) return;
    dockDragStart = {
      px: e.clientX,
      py: e.clientY,
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      w: r.width,
      h: r.height,
    };
    draggingDock = true;
    dockLand = null;
    dockDrag = { dx: 0, dy: 0 };
    dockTarget = effPos;
  }

  function dockPointerDown(e: PointerEvent) {
    if (isLandscape) return;
    if (e.button !== undefined && e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest(".bar-player")) return;
    if (floatingHidden) return;
    const target = e.target as HTMLElement;
    const startPX = e.clientX;
    const startPY = e.clientY;
    if (dockTimer) window.clearTimeout(dockTimer);
    dockTimer = window.setTimeout(() => {
      startDockDrag({ clientX: startPX, clientY: startPY } as PointerEvent);
    }, 300);
  }

  function dockPointerMove(e: PointerEvent) {
    if (!draggingDock) {
      if (dockTimer && (Math.abs(e.clientX - (barDockEl?.getBoundingClientRect().left ?? 0)) > 0)) {
        // movement before long press cancels the hold
      }
      return;
    }
    const dx = e.clientX - dockDragStart.px;
    const dy = e.clientY - dockDragStart.py;
    dockDrag = { dx, dy };
    dockTarget = targetPosition(dockDragStart.cx + dx, dockDragStart.cy + dy, viewportW, viewportH);
  }

  function dockPointerUp() {
    if (dockTimer) {
      window.clearTimeout(dockTimer);
      dockTimer = 0;
    }
    if (!draggingDock) return;
    draggingDock = false;
    suppressDockClickUntil = Date.now() + 350;
    const dx = dockDrag.dx;
    const dy = dockDrag.dy;
    const t = dockTarget;
    const startX = dockDragStart.cx;
    const startY = dockDragStart.cy;
    dockDrag = { dx: 0, dy: 0 };
    if (t && t !== effPos) {
      savePos(t);
      const nr = dockRectFor(t, barCount);
      dockLand = { dx: startX - (nr.x + nr.w / 2), dy: startY - (nr.y + nr.h / 2) };
      requestAnimationFrame(() => {
        requestAnimationFrame(() => { dockLand = null; });
      });
    }
    dockTarget = null;
  }

  function dockClickGuard(e: MouseEvent) {
    if (Date.now() < suppressDockClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function detachPlayer(e: PointerEvent) {
    e.stopPropagation();
    if (playerHoldTimer) window.clearTimeout(playerHoldTimer);
    const el = e.currentTarget as HTMLElement | null;
    playerHoldTimer = window.setTimeout(() => {
      let origin: { cx: number; cy: number } | null = null;
      if (el) {
        const r = el.getBoundingClientRect();
        origin = { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      }
      bubblePress = false;
      emergeOrigin = origin;
      suppressDockClickUntil = Date.now() + 400;
      if (dockMerged) setMerged(false);
      window.setTimeout(() => { emergeOrigin = null; }, 340);
    }, 350);
  }

  function cancelPlayerHold() {
    if (playerHoldTimer) {
      window.clearTimeout(playerHoldTimer);
      playerHoldTimer = 0;
    }
  }

  function openFromPlayerItem(e: MouseEvent) {
    if (Date.now() < suppressDockClickUntil) return;
    openBarPlayer(e);
  }

  function handlePlayerItemClick(e: MouseEvent) {
    cancelPlayerHold();
    if (Date.now() < suppressDockClickUntil) return;
    openBarPlayer(e);
  }

  function setRouteTab(path: string) {
    if (route === "/player") return;
    setRoute(path);
  }
</script>

{#if visible}
  {#if dockMode === "liquid_glass"}
    <AppleDock {route} {playerUp} {onReopen} />
  {:else if isLandscape}
    {#if dockMode === "bar"}
      {#if track && showMini && !dockMerged}
        <button
          class="mini-bubble bar-bubble chrome"
          class:hidden={miniHidden}
          class:pressed={bubblePress}
          class:emerge={emergeOrigin !== null}
          style="left:{miniRect.x}px; top:{miniRect.y}px; width:{miniBubbleSize}px; height:{miniBubbleSize}px; border-radius:{miniRadius}px; --emerge-dx:{emergeOrigin ? emergeOrigin.cx - (miniRect.x + miniBubbleSize / 2) : 0}px; --emerge-dy:{emergeOrigin ? emergeOrigin.cy - (miniRect.y + miniBubbleSize / 2) : 0}px; opacity:{miniHidden ? 0 : 1}; pointer-events:{miniHidden ? 'none' : 'auto'}; transform: scale({bubblePress ? 0.9 : 1});"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onpointerdown={() => { bubblePress = !reducedMotion; }}
          onpointerup={() => { bubblePress = false; openMini(); }}
          onpointercancel={() => { bubblePress = false; }}
          onpointerleave={() => { bubblePress = false; }}
        >
          <span class="mini-bubble-art" style="width:{miniBubbleSize}px; height:{miniBubbleSize}px; border-radius:{miniRadius}px">
            {#if track.thumbnail}
              <img src={track.thumbnail} alt="" draggable="false" />
            {:else}
              <Icon name="music" size={20} />
            {/if}
          </span>
        </button>
      {/if}
      <div
        class="bar-layer landscape"
        class:hidden={floatingHidden}
        style="left:{barRect.x}px; top:{barRect.y}px; width:{barRect.w}px; height:{barRect.h}px; {barSlideVars}"
        bind:this={barDockEl}
        onpointerdown={dockPointerDown}
        onpointermove={dockPointerMove}
        onpointerup={dockPointerUp}
        onpointercancel={dockPointerUp}
        onclickcapture={dockClickGuard}
      >
        <div
          class="bar-dock chrome"
          class:vertical={barVertical}
          class:lit={draggingDock}
          style="border-radius: {barRadius}px; width:{barSize.w}px; height:{barSize.h}px; transform: translate({dockDrag.dx + (dockLand?.dx ?? 0)}px, {dockDrag.dy + (dockLand?.dy ?? 0)}px);"
        >
          <span
            class="bar-marker"
            style="width:{barVertical ? barCell.cross : barCell.main}px; height:{barVertical ? barCell.main : barCell.cross}px; border-radius:{barMarkerRadius}px; transform: translate({barVertical ? 0 : barIdx * (barCell.main + DOCK_GAP)}px, {barVertical ? barIdx * (barCell.main + DOCK_GAP) : 0}px); opacity:{barActiveIndex < 0 ? 0 : 1}"
          ></span>
          {#each barItems as item (item.id)}
            {#if item.id === "player"}
              <button
                class="bar-tab bar-player"
                class:active={route === "/player"}
                style="width:{barVertical ? barCell.cross : barCell.main}px; height:{barVertical ? barCell.main : barCell.cross}px"
                aria-label="Open player"
                onpointerdown={(e) => { e.stopPropagation(); detachPlayer(e); }}
                onpointerup={cancelPlayerHold}
                onpointerleave={cancelPlayerHold}
                onclick={handlePlayerItemClick}
              >
                <span class="bar-player-ring" class:active={route === "/player"}>
                  <span class="bar-player-cover">
                    {#if track?.thumbnail}
                      <img src={track.thumbnail} alt="" draggable="false" />
                    {:else}
                      <Icon name="music" size={16} />
                    {/if}
                  </span>
                </span>
              </button>
            {:else}
              <button
                class="bar-tab"
                class:active={item.id === activeTabId}
                style="width:{barVertical ? barCell.cross : barCell.main}px; height:{barVertical ? barCell.main : barCell.cross}px"
                aria-label={item.label}
                aria-current={item.id === activeTabId ? "page" : undefined}
                onclick={() => setRouteTab(item.path)}
              >
                <span class="tab-glyph" style="transform: scale({item.id === activeTabId ? 1.16 : 1})">
                  <Icon name={item.icon} size={barIcon} />
                </span>
                {#if dockLabels}
                  <span class="tab-label">{item.label}</span>
                {/if}
              </button>
            {/if}
          {/each}
        </div>
      </div>
    {:else if dockMode === "divine"}
      <div class="land-stack divine-land" class:hidden={dockHidden}>
        {#if track && showMini}
          <button
            class="land-mini chrome"
            style="right:{LAND_RIGHT}px; bottom:{divineLandBase}px; width:{landMiniSize}px; height:{landMiniSize}px; border-radius:{landMiniSize / 2}px; opacity:{landMiniStyle().opacity}; transform:{landMiniStyle().transform} scale({landMiniPress ? 1.08 : 1})"
            aria-label={`Open player: ${track.title} by ${track.artist}`}
            onpointerdown={() => { landMiniPress = !reducedMotion; }}
            onpointerup={() => { landMiniPress = false; openMini(); }}
            onpointercancel={() => { landMiniPress = false; }}
            onpointerleave={() => { landMiniPress = false; }}
          >
            <span
              class="land-mini-art"
              style="width:{landMiniArtSize}px; height:{landMiniArtSize}px; border-radius:{landMiniArtSize / 2}px; opacity:{isPlaying ? 1 : 0.6}"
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
        {/if}

        <nav
          class="divine-dock divine-land-dock chrome"
          aria-label="Tabs"
          style="right:{LAND_RIGHT}px; bottom:{divineLandDockBottom}px; width:{divineLandThick}px; height:{divineLandH}px; border-radius:{Math.round(divineLandThick / 2)}px; opacity:{landDockStyle().opacity}; transform:{landDockStyle().transform}"
        >
          <span
            class="divine-well"
            aria-hidden="true"
            style="left:{divineLandPad}px; top:{divineLandPad}px; width:{divineLandInner}px; height:{divineLandWa}px; border-radius:{Math.round(divineLandInner / 2)}px; transform: translateY({divineSel * divineLandWs}px)"
          ></span>
          {#each TABS as tab, i (tab.id)}
            {@const open = clamp(1 - Math.abs(divineSel - i), 0, 1)}
            <button
              class="divine-tab"
              class:active={tab.id === activeTabId}
              style="left:{divineLandPad}px; top:{divineLandPad}px; width:{divineLandInner}px; height:{divineLandWa}px; border-radius:{Math.round(divineLandInner / 2)}px; transform: translateY({i * divineLandWs + (divineLandWa - divineLandWs) * clamp(i - divineSel, 0, 1)}px)"
              aria-label={tab.label}
              aria-current={tab.id === activeTabId ? "page" : undefined}
              onclick={() => { divineSel = i; setRouteTab(tab.path); }}
            >
              <span class="divine-glyph" style="width:{divineLandInner}px; height:{divineLandWs}px; border-radius:{Math.round(divineLandInner / 2)}px">
                <Icon name={tab.icon} size={divineIcon} />
              </span>
              {#if landLabels}
                <span
                  class="divine-label"
                  style="opacity:{open * open}; transform: translateY({(1 - open) * -8}px)"
                >{tab.label}</span>
              {/if}
            </button>
          {/each}
        </nav>
      </div>
    {:else}
      <div class="land-stack apple-land" class:hidden={dockHidden} style="--land-right:16px">
        {#if track && showMini}
          <button
            class="land-mini chrome"
            style="right:{LAND_RIGHT}px; bottom:{landBase}px; width:{landMiniSize}px; height:{landMiniSize}px; border-radius:{landMiniR}px; opacity:{landMiniStyle().opacity}; transform:{landMiniStyle().transform} scale({landMiniPress ? 1.08 : 1})"
            aria-label={`Open player: ${track.title} by ${track.artist}`}
            onpointerdown={() => { landMiniPress = !reducedMotion; }}
            onpointerup={() => { landMiniPress = false; openMini(); }}
            onpointercancel={() => { landMiniPress = false; }}
            onpointerleave={() => { landMiniPress = false; }}
          >
            <span
              class="land-mini-art"
              style="width:{landMiniArtSize}px; height:{landMiniArtSize}px; border-radius:{landMiniArtR}px; opacity:{isPlaying ? 1 : 0.6}"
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
        {/if}

        <nav
          class="land-col chrome"
          aria-label="Tabs"
          style="right:{LAND_RIGHT}px; bottom:{landColBottom}px; width:{landColW}px; height:{landColH}px; border-radius:{landColR}px; opacity:{landDockStyle().opacity}; transform:{landDockStyle().transform}"
        >
          <span
            class="land-marker"
            style="width:{landColW - 8}px; height:{landCellH}px; border-radius:{landMarkerR}px; transform: translateY({landIdx * landCellH}px); opacity:{landActiveIndex < 0 ? 0 : 1}"
          ></span>
          {#each landTabs as tab (tab.id)}
            <button
              class="land-tab"
              class:active={tab.id === activeTabId}
              style="width:{landColW}px; height:{landCellH}px"
              aria-label={tab.label}
              aria-current={tab.id === activeTabId ? "page" : undefined}
              onclick={() => setRouteTab(tab.path)}
            >
              <span class="tab-glyph">
                <Icon name={tab.icon} size={landIcon} />
              </span>
              {#if landLabels}
                <span class="land-label">{tab.label}</span>
              {/if}
            </button>
          {/each}
        </nav>

        <button
          class="land-search chrome"
          class:active={route === "/search"}
          style="right:{LAND_RIGHT}px; bottom:{landColBottom + landColH + landGap}px; width:{landSearchSize}px; height:{landSearchSize}px; border-radius:{landSearchR}px; opacity:{landDockStyle().opacity}; transform:{landDockStyle().transform} scale({landSearchPress ? 1.12 : 1})"
          aria-label="Search"
          aria-current={route === "/search" ? "page" : undefined}
          onpointerdown={() => { landSearchPress = !reducedMotion; }}
          onpointerup={() => { landSearchPress = false; setRouteTab("/search"); }}
          onpointercancel={() => { landSearchPress = false; }}
          onpointerleave={() => { landSearchPress = false; }}
        >
          <span class="search-inner" class:active={route === "/search"}>
            <Icon name="search" size={landSearchIcon} />
          </span>
        </button>
      </div>
    {/if}
  {:else if dockMode === "apple"}
    <div
      class="apple-layer"
      class:collapsed
      class:hidden={dockHidden}
      style="bottom:14px; height:{appleH + AM.MGAP + appleMiniH + 28}px; --pp:{playerProgress}; --mini-fade:{playerProgress > 0 ? 0 : 320}ms"
      bind:this={rootEl}
    >
      {#if track && showMini}
        <div
          class="mini-pill apple-mini full chrome"
          class:shown={!collapsed}
          class:pressed={miniPress}
          style="left:{appleSide}px; bottom:{appleH + AM.MGAP}px; width:{appleSpanW}px; height:{appleMiniH}px; border-radius:{Math.round(appleMiniH / 2)}px; opacity:{appleMiniOpacity(false)};"
          role="button"
          tabindex="0"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onpointerdown={() => { miniPress = !reducedMotion; }}
          onpointerup={() => { miniPress = false; openMini(); }}
          onpointercancel={() => { miniPress = false; }}
          onpointerleave={() => { miniPress = false; }}
        >
          <span class="mini-art apple-mini-art" style="width:{appleMiniArt}px; height:{appleMiniArt}px">
            <span class="vinyl-stage">
              <span class="vinyl-disc" class:spinning={isPlaying && !reducedMotion}>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" />
                {:else}
                  <Icon name="music" size={18} />
                {/if}
              </span>
            </span>
          </span>
          <span class="mini-text">
            <span class="mini-title-row">
              <span class="mini-title">{track.title}</span>
              <QualityBadge compact />
            </span>
            <span class="mini-artist">{track.artist}</span>
          </span>
          <span class="mini-controls" onpointerdown={(e) => { e.stopPropagation(); miniPress = false; }} onpointerup={(e) => e.stopPropagation()} onclick={(e) => e.stopPropagation()}>
            <button type="button" class="mini-prev" aria-label="Previous track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(-1); }}>
              <Icon name="skip-back" size={24} />
            </button>
            <button type="button" class="mini-play" aria-label={isPlaying ? "Pause" : "Play"} onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); togglePlay(); }}>
              <Icon name={isPlaying ? "pause" : "play"} size={22} />
            </button>
            <button type="button" class="mini-next" aria-label="Next track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(1); }}>
              <Icon name="skip-forward" size={24} />
            </button>
          </span>
        </div>
        <div
          class="mini-pill apple-mini short chrome"
          class:shown={collapsed}
          class:pressed={miniPress}
          style="left:{appleSide + appleCollapsedLeft}px; bottom:{appleShortBottom}px; width:{appleColW}px; height:{appleMiniH}px; border-radius:{Math.round(appleMiniH / 2)}px; opacity:{appleMiniOpacity(true)};"
          role="button"
          tabindex="0"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onpointerdown={() => { miniPress = !reducedMotion; }}
          onpointerup={() => { miniPress = false; openMini(); }}
          onpointercancel={() => { miniPress = false; }}
          onpointerleave={() => { miniPress = false; }}
        >
          <span class="mini-art apple-mini-art" style="width:{appleMiniArt}px; height:{appleMiniArt}px">
            <span class="vinyl-stage">
              <span class="vinyl-disc" class:spinning={isPlaying && !reducedMotion}>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" />
                {:else}
                  <Icon name="music" size={18} />
                {/if}
              </span>
            </span>
          </span>
          <span class="mini-text">
            <span class="mini-title-row">
              <span class="mini-title">{track.title}</span>
              <QualityBadge compact />
            </span>
            <span class="mini-artist">{track.artist}</span>
          </span>
          <span class="mini-controls" onpointerdown={(e) => { e.stopPropagation(); miniPress = false; }} onpointerup={(e) => e.stopPropagation()} onclick={(e) => e.stopPropagation()}>
            <button type="button" class="mini-prev" aria-label="Previous track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(-1); }}>
              <Icon name="skip-back" size={24} />
            </button>
            <button type="button" class="mini-play" aria-label={isPlaying ? "Pause" : "Play"} onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); togglePlay(); }}>
              <Icon name={isPlaying ? "pause" : "play"} size={22} />
            </button>
            <button type="button" class="mini-next" aria-label="Next track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(1); }}>
              <Icon name="skip-forward" size={24} />
            </button>
          </span>
        </div>
      {/if}

      <div
        class="apple-bar-wrap"
        style="left:{appleSide}px; bottom:0; width:{appleFullW}px; height:{appleH}px; opacity:{appleBarsStyle().opacity}; transform:{appleBarsStyle().transform}"
        bind:this={appleBarEl}
      >
        <div class="bar-round chrome" class:shown={collapsed} aria-hidden={!collapsed} style="width:{appleH}px; height:{appleH}px; border-radius:{Math.round(appleH / 2)}px">
          <button class="bar-round-btn" aria-label={appleTabs[shownIdx]?.label ?? "Home"} onclick={() => { collapsed = false; const t = appleTabs[shownIdx]; if (t) pickTab(t.id, t.path); }}>
            <Icon name={appleTabs[shownIdx]?.icon ?? "home"} size={appleIcon} />
          </button>
        </div>
        <div
          class="bar-full chrome"
          class:shown={!collapsed}
          style="border-radius:{Math.round(appleH / 2)}px; transform: scaleX({collapsed ? appleSqueeze : 1}); transform-origin: left center"
          onpointerdown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); appleBegin(e); }}
          onpointermove={appleMove}
          onpointerup={(e) => appleRelease(e, true)}
          onpointercancel={appleCancel}
          onpointerleave={(e) => { if (downState === 1) appleRelease(e, false); }}
        >
          <div class="apple-row" class:faded={collapsed} style="transform: scale({pressScale})">
            {#each appleTabs as tab, i (tab.id)}
              <button
                class="apple-tab"
                class:active={tab.id === activeTabId}
                style="width:{appleTw}px; height:{appleH}px; opacity:{lensOn ? 1 - Math.max(0, 1 - Math.abs(i * appleTw - lensX) / (appleTw * 0.8)) : 1}"
                aria-label={tab.label}
                aria-current={tab.id === activeTabId ? "page" : undefined}
                onclick={(e) => appleClick(e, tab)}
              >
                <span class="tab-glyph"><Icon name={tab.icon} size={appleIcon} /></span>
                {#if dockLabels}
                  <span class="apple-label">{tab.label}</span>
                {/if}
              </button>
            {/each}
          </div>
          <span
            class="apple-pill"
            aria-hidden="true"
            style="left:4px; top:4px; bottom:4px; width:{appleTw}px; transform: translateX({shownIdx * appleTw}px) scaleX({stretch ? 1.22 : 1}); opacity:{appleActiveIndex < 0 ? 0 : 1}"
          ></span>
          {#if lensOn}
            <div
              class="apple-lens"
              style="left:{4 + lensX}px; top:-5px; width:{appleTw + 10}px; height:{appleH + 10}px; transform: scaleX({lensSX}) scaleY({lensSY})"
            >
              <div
                class="apple-lens-row"
                style="width:{appleFullW}px; height:{appleH}px; transform-origin: {4 + lensX + (appleTw + 10) / 2}px {appleH / 2}px; transform: translateX({(appleTw + 10) / 2 - (4 + lensX + (appleTw + 10) / 2)}px) scale({reducedMotion ? 1 : 1.18})"
              >
                {#each appleTabs as tab, i (tab.id)}
                  <span class="apple-tab lens-tab" class:active={tab.id === activeTabId} style="width:{appleTw}px; height:{appleH}px">
                    <span class="tab-glyph"><Icon name={tab.icon} size={appleIcon} /></span>
                    {#if dockLabels}
                      <span class="apple-label">{tab.label}</span>
                    {/if}
                  </span>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      </div>

      <button
        class="apple-search chrome"
        class:active={route === "/search"}
        style="right:{appleSide}px; bottom:0; width:{appleSearchSize}px; height:{appleSearchSize}px; border-radius:{Math.round(appleSearchSize / 2)}px; opacity:{appleBarsStyle().opacity}; transform:{appleBarsStyle().transform} scale({searchPress ? 1.12 : 1})"
        aria-label="Search"
        aria-current={route === "/search" ? "page" : undefined}
        onpointerdown={() => { searchPress = !reducedMotion; }}
        onpointerup={() => { searchPress = false; appleSearchClick(); }}
        onpointercancel={() => { searchPress = false; }}
      >
        <span class="search-inner" class:active={route === "/search"}>
          <Icon name="search" size={appleSearchIcon} />
        </span>
      </button>
    </div>
  {:else if dockMode === "divine"}
    <div class="divine-layer" class:hidden={dockHidden} style="bottom:14px; height:{divineDockH + ZX.SGAP + divineMiniH + 28}px; --pp:{playerProgress}">
      {#if track && showMini}
        <div
          class="mini-pill divine-mini chrome"
          class:pressed={miniPress}
          style="left:{divineSide}px; bottom:{divineDockH + ZX.SGAP}px; width:{divineDockW}px; height:{divineMiniH}px; border-radius:{Math.round(divineMiniH / 2)}px; padding:0 {Math.round(8 * dockMiniScale)}px 0 {Math.round(7 * dockMiniScale)}px; opacity:{divineMiniOpacity()};"
          role="button"
          tabindex="0"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onpointerdown={() => { miniPress = !reducedMotion; }}
          onpointerup={() => { miniPress = false; openMini(); }}
          onpointercancel={() => { miniPress = false; }}
          onpointerleave={() => { miniPress = false; }}
        >
          <span class="mini-art divine-mini-art" style="width:{divineMiniArt}px; height:{divineMiniArt}px">
            <span class="vinyl-stage">
              <span class="vinyl-disc" class:spinning={isPlaying && !reducedMotion}>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" />
                {:else}
                  <Icon name="music" size={18} />
                {/if}
              </span>
            </span>
          </span>
          <span class="mini-text">
            <span class="mini-title-row">
              <span class="mini-title">{track.title}</span>
              <QualityBadge compact />
            </span>
            <span class="mini-artist">{track.artist}</span>
          </span>
          <span class="mini-controls" onpointerdown={(e) => { e.stopPropagation(); miniPress = false; }} onpointerup={(e) => e.stopPropagation()} onclick={(e) => e.stopPropagation()}>
            <button type="button" class="mini-prev" aria-label="Previous track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(-1); }}>
              <Icon name="skip-back" size={24} />
            </button>
            <button type="button" class="mini-play" aria-label={isPlaying ? "Pause" : "Play"} onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); togglePlay(); }}>
              <Icon name={isPlaying ? "pause" : "play"} size={22} />
            </button>
            <button type="button" class="mini-next" aria-label="Next track" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); skipQueue(1); }}>
              <Icon name="skip-forward" size={24} />
            </button>
          </span>
        </div>
      {/if}

      <div
        class="divine-dock chrome"
        style="left:{divineSide}px; bottom:0; width:{divineDockW}px; height:{divineDockH}px; border-radius:{divinePad + divineWellR}px; opacity:{divineDockStyle().opacity}; transform:{divineDockStyle().transform}"
      >
        <span
          class="divine-well"
          aria-hidden="true"
          style="left:{divinePad}px; top:{divinePad}px; width:{divineWa}px; height:{divineWellH}px; border-radius:{divineWellR}px; transform: translateX({divineSel * divineWs}px)"
        ></span>
        {#each TABS as tab, i (tab.id)}
          {@const open = clamp(1 - Math.abs(divineSel - i), 0, 1)}
          <button
            class="divine-tab"
            class:active={tab.id === activeTabId}
            style="left:{divinePad}px; top:{divinePad}px; height:{divineWellH}px; border-radius:{divineWellR}px; width:{divineWa}px; transform: translateX({i * divineWs + (divineWa - divineWs) * clamp(i - divineSel, 0, 1)}px)"
            aria-label={tab.label}
            aria-current={tab.id === activeTabId ? "page" : undefined}
            onclick={() => { divineSel = i; setRouteTab(tab.path); }}
          >
            <span class="divine-glyph" style="width:{divineWs}px"><Icon name={tab.icon} size={divineIcon} /></span>
            <span
              class="divine-label"
              style="opacity:{open * open}; transform: translateX({(1 - open) * -14}px)"
            >{tab.label}</span>
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <div class="bar-layer portrait" style="--pp:{playerProgress}">
      {#if track && !dockMerged}
        <button
          class="mini-bubble bar-bubble portrait chrome"
          class:hidden={miniHidden}
          class:pressed={bubblePress}
          class:emerge={emergeOrigin !== null}
          style="left:{miniRect.x}px; top:{miniRect.y}px; width:{miniBubbleSize}px; height:{miniBubbleSize}px; border-radius:{miniRadius}px; --emerge-dx:{emergeOrigin ? emergeOrigin.cx - (miniRect.x + miniBubbleSize / 2) : 0}px; --emerge-dy:{emergeOrigin ? emergeOrigin.cy - (miniRect.y + miniBubbleSize / 2) : 0}px; opacity:{miniHidden ? 0 : 1}; pointer-events:{miniHidden ? 'none' : 'auto'}; transform: scale({bubblePress ? 0.9 : 1});"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onpointerdown={() => { bubblePress = !reducedMotion; }}
          onpointerup={() => { bubblePress = false; openMini(); }}
          onpointercancel={() => { bubblePress = false; }}
          onpointerleave={() => { bubblePress = false; }}
        >
          <span class="mini-bubble-art" style="width:{miniBubbleSize}px; height:{miniBubbleSize}px; border-radius:{miniRadius}px">
            {#if track.thumbnail}
              <img src={track.thumbnail} alt="" draggable="false" />
            {:else}
              <Icon name="music" size={20} />
            {/if}
          </span>
        </button>
      {/if}

      <div
        class="bar-layer-inner"
        class:hidden={floatingHidden}
        style="left:{barRect.x}px; top:{barRect.y}px; width:{barRect.w}px; height:{barRect.h}px; {barSlideVars}"
        bind:this={barDockEl}
        onpointerdown={dockPointerDown}
        onpointermove={dockPointerMove}
        onpointerup={dockPointerUp}
        onpointercancel={dockPointerUp}
        onclickcapture={dockClickGuard}
      >
        <div
          class="bar-dock chrome"
          class:vertical={barVertical}
          class:lit={draggingDock}
          style="border-radius: {barRadius}px; width:{barSize.w}px; height:{barSize.h}px; transform: translate({dockDrag.dx + (dockLand?.dx ?? 0)}px, {dockDrag.dy + (dockLand?.dy ?? 0)}px);"
        >
          <span
            class="bar-marker"
            style="width:{barCell.main}px; height:{barCell.cross}px; border-radius:{barMarkerRadius}px; transform: translateX({barIdx * (barCell.main + DOCK_GAP)}px); opacity:{barActiveIndex < 0 ? 0 : 1}"
          ></span>
          {#each barItems as item (item.id)}
            {#if item.id === "player"}
              <button
                class="bar-tab bar-player"
                class:active={route === "/player"}
                style="width:{barCell.main}px; height:{barCell.cross}px"
                aria-label="Open player"
                onpointerdown={(e) => { e.stopPropagation(); detachPlayer(e); }}
                onpointerup={cancelPlayerHold}
                onpointerleave={cancelPlayerHold}
                onclick={handlePlayerItemClick}
              >
                <span class="bar-player-ring" class:active={route === "/player"}>
                  <span class="bar-player-cover">
                    {#if track?.thumbnail}
                      <img src={track.thumbnail} alt="" draggable="false" />
                    {:else}
                      <Icon name="music" size={16} />
                    {/if}
                  </span>
                </span>
              </button>
            {:else}
              <button
                class="bar-tab"
                class:active={item.id === activeTabId}
                style="width:{barCell.main}px; height:{barCell.cross}px"
                aria-label={item.label}
                aria-current={item.id === activeTabId ? "page" : undefined}
                onclick={() => setRouteTab(item.path)}
              >
                <span class="tab-glyph" style="transform: scale({item.id === activeTabId ? 1.16 : 1})">
                  <Icon name={item.icon} size={barIcon} />
                </span>
                {#if dockLabels}
                  <span class="tab-label">{item.label}</span>
                {/if}
              </button>
            {/if}
          {/each}
        </div>
      </div>
    </div>
  {/if}
{/if}

<style>
  :global(:root) {
    --dock-chrome: var(--glass-chrome, rgba(28, 28, 28, 0.82));
  }

  button {
    font: inherit;
    color: inherit;
  }

  .chrome {
    background: var(--glass-chrome, rgba(28, 28, 28, 0.82));
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.08));
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
  }

  :global(:root[data-theme="material"]) .chrome {
    background: color-mix(in srgb, var(--surface-float) 72%, transparent);
    border: none;
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
  }

  :global(:root[data-theme="pop"]) .chrome {
    background: color-mix(in srgb, var(--pop-fill, var(--surface)) 78%, transparent);
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    box-shadow: var(--pop-offset) var(--pop-offset) 0 var(--pop-shadow);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
  }

  :global(:root[data-theme="material"]) .chrome.lit {
    box-shadow: 0px 2px 6px rgba(0, 0, 0, 0.16), 0px 8px 20px rgba(0, 0, 0, 0.12);
  }
  :global(:root[data-theme-mode="dark"][data-theme="material"]) .chrome.lit {
    box-shadow: 0px 2px 6px rgba(0, 0, 0, 0.5), 0px 8px 20px rgba(0, 0, 0, 0.4);
  }

  .tab-glyph {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  /* ---------- Mini pill (Apple / Divine portrait) ---------- */
  .mini-pill {
    position: absolute;
    height: 52px;
    border-radius: 26px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 6px 0 12px;
    border: none;
    text-align: left;
    cursor: pointer;
    overflow: hidden;
    transition:
      transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
      left 360ms cubic-bezier(0.22, 1, 0.36, 1),
      bottom 360ms cubic-bezier(0.22, 1, 0.36, 1),
      width 360ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: transform, opacity;
  }

  .apple-mini.pressed {
    transform: scale(1.03);
  }

  .divine-mini.pressed {
    transform: scale(0.93);
  }

  .mini-art {
    position: relative;
    width: 36px;
    height: 36px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg, var(--surface));
    color: rgba(255, 255, 255, 0.85);
  }

  .mini-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .apple-mini-art,
  .divine-mini-art {
    border-radius: 50%;
    background: var(--vinyl-bg, #101010);
  }

  .mini-art .vinyl-stage,
  .land-mini-art .vinyl-stage {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: block;
  }

  .mini-art .vinyl-disc,
  .land-mini-art .vinyl-disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 45%, var(--vinyl-1, #1b1b1b) 0%, var(--vinyl-2, #0c0c0c) 62%, var(--vinyl-3, #050505) 100%);
  }

  .mini-art .vinyl-disc img,
  .land-mini-art .vinyl-disc img {
    width: 78%;
    height: 78%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
    box-shadow: 0 0 0 1.5px var(--vinyl-ring, rgba(0, 0, 0, 0.9));
  }

  .vinyl-disc.spinning {
    animation: mini-vinyl-spin 8s linear infinite;
  }

  @keyframes mini-vinyl-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .divine-mini .mini-art {
    width: 38px;
    height: 38px;
  }

  .mini-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .mini-title-row {
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .mini-title-row .mini-title {
    flex: 0 1 auto;
    min-width: 0;
  }

  .mini-title {
    font-size: 15px;
    font-weight: 600;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-artist {
    font-size: 13px;
    color: var(--text-2);
    line-height: 1.2;
    margin-top: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-controls {
    display: flex;
    align-items: center;
    gap: 0;
    flex-shrink: 0;
  }

  .mini-play,
  .mini-prev,
  .mini-next {
    width: 36px;
    height: 38px;
    border: none;
    padding: 0;
    border-radius: 19px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    background: transparent;
    color: var(--text);
  }

  .mini-play {
    width: 38px;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--shadow-knob);
  }

  :global(:root[data-theme="material"]) .mini-play {
    border-radius: 13px;
    color: var(--on-accent);
  }

  :global(:root[data-theme="material"]) .mini-play svg {
    width: 18px;
    height: 18px;
  }

  :global(:root[data-theme="pop"]) .mini-play {
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    border-radius: 19px;
    box-shadow: calc(var(--pop-offset) * 0.75) calc(var(--pop-offset) * 0.75) 0 var(--pop-shadow);
    color: #111111;
  }

  .mini-next:active,
  .mini-play:active {
    transform: scale(0.92);
  }

  /* ---------- Apple portrait ---------- */
  .apple-layer {
    position: fixed;
    left: 0;
    right: 0;
    height: 142px;
    z-index: 100;
    pointer-events: none;
  }

  .apple-layer > * {
    pointer-events: auto;
  }

  .apple-layer.hidden > *,
  .divine-layer.hidden > *,
  .land-stack.hidden > * {
    pointer-events: none !important;
  }

  .apple-mini {
    position: absolute;
    opacity: 0;
    pointer-events: none;
    transition:
      transform 380ms cubic-bezier(0.22, 1, 0.36, 1),
      left 380ms cubic-bezier(0.22, 1, 0.36, 1),
      bottom 380ms cubic-bezier(0.22, 1, 0.36, 1),
      width 380ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .apple-mini.full {
    transform: translate(0, 0);
  }
  .apple-mini.full:not(.shown) {
    transform: translate(36px, 65px);
  }
  .apple-mini.short {
    transform: translate(0, 0);
  }
  .apple-mini.short:not(.shown) {
    transform: translateY(-65px);
  }
  .apple-mini.shown {
    opacity: 1;
    pointer-events: auto;
  }

  .apple-bar-wrap {
    position: absolute;
    height: 62px;
  }

  .bar-full {
    position: absolute;
    inset: 0;
    border-radius: 31px;
    overflow: hidden;
    transition:
      transform 420ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 300ms linear;
  }

  .bar-full:not(.shown) {
    opacity: 0;
    pointer-events: none;
  }

  .apple-row {
    position: absolute;
    left: 4px;
    top: 0;
    bottom: 0;
    z-index: 2;
    display: flex;
    align-items: stretch;
    transition: opacity 300ms linear, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .apple-row.faded {
    opacity: 0;
    pointer-events: none;
  }

  .apple-tab {
    height: 62px;
    border: none;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    color: var(--text);
    transition: color 180ms linear, opacity 120ms linear;
    position: relative;
    z-index: 2;
  }

  .apple-tab.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="dot"]) .apple-tab.active {
    color: var(--text);
  }

  :global(:root[data-theme="material"]) .apple-tab.active {
    color: var(--on-accent);
  }

  .apple-label {
    font-size: 10px;
    font-weight: 600;
    margin-top: 2px;
    line-height: 1;
  }

  .apple-pill {
    position: absolute;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.065);
    transition:
      transform 420ms cubic-bezier(0.34, 1.28, 0.64, 1),
      opacity 160ms linear;
    pointer-events: none;
    z-index: 1;
  }

  :global(:root[data-theme-mode="dark"]) .apple-pill {
    background: rgba(255, 255, 255, 0.12);
  }

  :global(:root[data-theme="dot"]) .apple-pill,
  :global(:root[data-theme="material"]) .apple-pill {
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  .apple-lens {
    position: absolute;
    border-radius: 999px;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.9);
    box-shadow: 0 5px 10px rgba(0, 0, 0, 0.14);
    z-index: 5;
    transition:
      left 120ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
    background: var(--glass-chrome, rgba(28, 28, 28, 0.82));
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
  }

  :global(:root[data-theme-mode="dark"]) .apple-lens {
    border-color: rgba(255, 255, 255, 0.3);
  }

  :global(:root[data-theme="material"]) .apple-lens {
    background: color-mix(in srgb, var(--surface-float) 72%, transparent);
    border: none;
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
  }

  :global(:root[data-theme="pop"]) .apple-lens {
    background: color-mix(in srgb, var(--pop-fill, var(--surface)) 78%, transparent);
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    box-shadow: var(--pop-offset) var(--pop-offset) 0 var(--pop-shadow);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(150%);
  }

  .apple-lens-row {
    position: absolute;
    left: 0;
    top: 0;
    height: 62px;
    display: flex;
    align-items: stretch;
  }

  .lens-tab {
    cursor: default;
  }

  .bar-round {
    position: absolute;
    left: 0;
    top: 0;
    width: 62px;
    height: 62px;
    border-radius: 31px;
    opacity: 0;
    transform: scale(1.18);
    pointer-events: none;
    transition: opacity 320ms linear, transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .bar-round.shown {
    opacity: 1;
    transform: scale(1);
    pointer-events: auto;
  }

  .bar-round-btn {
    width: 100%;
    height: 100%;
    border: none;
    background: transparent;
    border-radius: 31px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--accent-red);
    cursor: pointer;
  }

  :global(:root[data-theme="material"]) .bar-round-btn {
    color: var(--on-accent);
  }

  .apple-search {
    position: absolute;
    border-radius: 31px;
    padding: 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text);
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .apple-search.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="dot"]) .apple-search.active {
    color: var(--text);
  }

  :global(:root[data-theme="material"]) .apple-search {
    background: var(--surface-tint);
    border: none;
    border-radius: 22px;
    box-shadow: var(--shadow-float);
    backdrop-filter: none;
  }

  :global(:root[data-theme="material"]) .apple-search.active {
    color: var(--on-accent);
  }

  .search-inner {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  :global(:root[data-theme="dot"]) .apple-search .search-inner.active,
  :global(:root[data-theme="material"]) .apple-search .search-inner.active {
    position: absolute;
    inset: 6px;
    width: auto;
    height: auto;
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  :global(:root[data-theme="dot"]) .apple-search .search-inner.active {
    border-radius: 31px;
  }

  :global(:root[data-theme="material"]) .apple-search .search-inner.active {
    border-radius: 16px;
  }

  /* ---------- Divine portrait ---------- */
  .divine-layer {
    position: fixed;
    left: 0;
    right: 0;
    height: 140px;
    z-index: 100;
    pointer-events: none;
  }

  .divine-layer > * {
    pointer-events: auto;
  }

  .divine-dock {
    position: absolute;
    border-radius: 33px;
  }

  .divine-mini {
    border-radius: 27px;
    height: 54px;
    padding: 0 8px 0 7px;
  }

  .divine-well {
    position: absolute;
    left: 6px;
    top: 6px;
    background: rgba(0, 0, 0, 0.075);
    transition: transform 420ms cubic-bezier(0.34, 1.28, 0.64, 1);
  }

  :global(:root[data-theme-mode="dark"]) .divine-well {
    background: rgba(255, 255, 255, 0.14);
  }

  :global(:root[data-theme="dot"]) .divine-well,
  :global(:root[data-theme="material"]) .divine-well {
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  .divine-tab {
    position: absolute;
    left: 6px;
    top: 6px;
    height: 54px;
    border: none;
    background: transparent;
    padding: 0;
    display: flex;
    align-items: center;
    border-radius: 27px;
    cursor: pointer;
    color: var(--text);
    overflow: hidden;
    transition:
      transform 420ms cubic-bezier(0.34, 1.28, 0.64, 1),
      color 180ms linear;
  }

  .divine-tab.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="material"]) .divine-tab.active {
    color: var(--on-accent);
  }

  .divine-glyph {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .divine-label {
    flex: 1;
    margin-left: -6px;
    padding-right: 12px;
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
    color: var(--accent-red);
    transition: opacity 260ms linear, transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  :global(:root[data-theme="material"]) .divine-label {
    color: var(--on-accent);
  }

  /* Vertical Divine (landscape / fullscreen): portrait pill rotated onto the right edge */
  .divine-land-dock {
    display: block;
    padding: 0;
  }

  .divine-land-dock .divine-tab {
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
  }

  .divine-land-dock .divine-glyph {
    flex-shrink: 0;
  }

  .divine-land-dock .divine-label {
    flex: 1;
    width: 100%;
    margin-left: 0;
    padding: 0 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    line-height: 1;
    letter-spacing: -0.01em;
    text-align: center;
    transition: opacity 220ms linear, transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  /* ---------- Landscape column ---------- */
  .land-stack {
    position: fixed;
    inset: 0;
    z-index: 100;
    pointer-events: none;
  }

  .land-stack > * {
    pointer-events: auto;
    position: absolute;
  }

  .land-mini {
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .land-mini-art {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg, var(--surface));
    color: rgba(255, 255, 255, 0.85);
  }

  .land-mini:not(.square) .land-mini-art {
    border-radius: 50%;
    background: var(--vinyl-bg, #101010);
  }

  .land-mini-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .land-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 0;
  }

  .land-marker {
    position: absolute;
    left: 4px;
    top: 4px;
    background: rgba(0, 0, 0, 0.065);
    transition: transform 420ms cubic-bezier(0.34, 1.28, 0.64, 1), opacity 160ms linear;
    pointer-events: none;
  }

  :global(:root[data-theme-mode="dark"]) .land-marker {
    background: rgba(255, 255, 255, 0.12);
  }

  :global(:root[data-theme="dot"]) .land-marker,
  :global(:root[data-theme="material"]) .land-marker {
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  .land-tab {
    position: relative;
    z-index: 1;
    border: none;
    background: transparent;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: var(--text);
    cursor: pointer;
    transition: color 180ms linear;
  }

  .land-tab.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="dot"]) .land-tab.active {
    color: var(--text);
  }

  :global(:root[data-theme="material"]) .land-tab.active {
    color: var(--on-accent);
  }

  .land-label {
    font-size: 11px;
    font-weight: 600;
    margin-top: 2px;
    line-height: 1;
  }

  .land-search {
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: var(--text);
  }

  .land-search.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="dot"]) .land-search.active {
    color: var(--text);
  }

  :global(:root[data-theme="material"]) .land-search {
    background: var(--surface-tonal);
    border: none;
    box-shadow: var(--shadow-float);
    backdrop-filter: none;
  }

  :global(:root[data-theme="material"]) .land-search.active {
    color: var(--on-accent);
  }

  :global(:root[data-theme="dot"]) .land-search .search-inner.active,
  :global(:root[data-theme="material"]) .land-search .search-inner.active {
    position: absolute;
    inset: 6px;
    width: auto;
    height: auto;
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  :global(:root[data-theme="dot"]) .land-search .search-inner.active {
    border-radius: 31px;
  }

  :global(:root[data-theme="material"]) .land-search .search-inner.active {
    border-radius: 16px;
  }

  /* ---------- Bar dock (floating) ---------- */
  .bar-layer,
  .bar-layer-inner {
    position: fixed;
    z-index: 100;
    pointer-events: none;
    transition: transform 300ms cubic-bezier(0.215, 0.61, 0.355, 1);
  }

  .bar-layer > *,
  .bar-layer-inner > * {
    pointer-events: auto;
  }

  .bar-layer.portrait {
    inset: 0;
  }

  .bar-layer-inner {
    position: absolute;
  }

  .bar-layer.hidden,
  .bar-layer-inner.hidden {
    transform: translate(var(--out-x, 0px), var(--out-y, 0px));
    transition: transform 260ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .bar-layer.hidden *,
  .bar-layer-inner.hidden *,
  .bar-layer.hidden,
  .bar-layer-inner.hidden {
    pointer-events: none !important;
  }

  .bar-dock {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px;
    box-sizing: border-box;
    touch-action: none;
    transition: box-shadow 220ms linear;
  }

  .bar-dock.vertical {
    flex-direction: column;
  }

  .bar-dock.lit {
    box-shadow:
      0 1.8px 3.5px rgba(0, 0, 0, 0.25),
      0 11.2px 29.4px rgba(0, 0, 0, 0.18);
  }

  :global(:root[data-theme-mode="dark"]) .bar-dock.lit {
    box-shadow:
      0 1.8px 3.5px rgba(0, 0, 0, 0.45),
      0 11.2px 29.4px rgba(0, 0, 0, 0.32);
  }

  :global(:root[data-theme="dot"]) .bar-dock.lit,
  :global(:root[data-theme="material"]) .bar-dock.lit {
    box-shadow: var(--shadow-float);
  }

  .bar-marker {
    position: absolute;
    left: 6px;
    top: 6px;
    background: color-mix(in srgb, var(--text) 10%, transparent);
    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms linear;
    pointer-events: none;
  }

  :global(:root[data-theme-mode="dark"]) .bar-marker {
    background: color-mix(in srgb, var(--text) 16%, transparent);
  }

  :global(:root[data-theme="dot"]) .bar-marker,
  :global(:root[data-theme="material"]) .bar-marker {
    background: var(--surface-well);
    box-shadow: var(--shadow-well);
  }

  .bar-tab {
    position: relative;
    z-index: 1;
    border: none;
    background: transparent;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: var(--text);
    cursor: pointer;
    transition: color 180ms linear;
  }

  .bar-tab.active {
    color: var(--accent-red);
  }

  :global(:root[data-theme="dot"]) .bar-tab.active {
    color: var(--text);
  }

  :global(:root[data-theme="material"]) .bar-tab.active {
    color: var(--on-accent);
  }

  .bar-tab .tab-glyph {
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .tab-label {
    font-size: 11px;
    font-weight: 600;
    margin-top: 3px;
    line-height: 1;
  }

  .lens-tab .apple-label {
    font-size: 11px;
  }

  .bar-player-ring {
    width: 56px;
    height: 56px;
    border-radius: 16px;
    border: 2px solid transparent;
    padding: 2px;
    box-sizing: border-box;
    display: flex;
    transition: border-color 180ms linear, transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
    animation: player-item-in 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .bar-player-ring.active {
    border-color: var(--accent);
  }

  .bar-player-cover {
    flex: 1;
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg, var(--surface));
    color: #ffffff;
  }

  .bar-player-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  @keyframes player-item-in {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .mini-bubble.hidden {
    opacity: 0 !important;
    pointer-events: none !important;
  }

  .mini-bubble {
    position: fixed;
    width: 60px;
    height: 60px;
    border-radius: 18px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 101;
    touch-action: none;
    transition:
      transform 280ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 200ms linear,
      box-shadow 200ms linear;
  }

  .bar-bubble.portrait {
    transition:
      transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 200ms linear;
  }

  .bar-bubble.pressed {
    transform: scale(0.9);
  }

  .bar-bubble.emerge {
    animation:
      bubble-emerge 320ms cubic-bezier(0.215, 0.61, 0.355, 1),
      bubble-emerge-fade 160ms cubic-bezier(0.455, 0.03, 0.515, 0.955);
  }

  @keyframes bubble-emerge {
    from {
      transform: translate(var(--emerge-dx, 0px), var(--emerge-dy, 0px)) scale(0.3);
    }
    to {
      transform: translate(0px, 0px) scale(1);
    }
  }

  @keyframes bubble-emerge-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .mini-bubble-art {
    width: 60px;
    height: 60px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg, var(--surface));
    color: rgba(255, 255, 255, 0.85);
  }

  .mini-bubble-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  :global(:root[data-theme="material"]) .mini-bubble,
  :global(:root[data-theme="material"]) .bar-dock {
    background: color-mix(in srgb, var(--surface-float) 72%, transparent);
  }

  :global(:root[data-theme="material"]) .bar-tab.active .tab-glyph,
  :global(:root[data-theme="material"]) .land-tab.active .tab-glyph {
    color: inherit;
  }

  :global(:root[data-theme="pop"]) .bar-tab:active,
  :global(:root[data-theme="pop"]) .land-tab:active {
    transform: translate(var(--pop-offset), var(--pop-offset));
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      transition-duration: 1ms !important;
      animation-duration: 1ms !important;
    }
  }
</style>
