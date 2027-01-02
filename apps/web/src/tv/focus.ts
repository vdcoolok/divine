const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([role="tabpanel"])';

const DOCK_SELECTOR = ".tv-nav.tv-dock";
const MINIBAR_SELECTOR = ".tv-minibar";
const MINI_MAIN_SELECTOR = ".tv-mini-main";
const CONTENT_SELECTOR = ".tv-main";

let lastContentFocus: HTMLElement | null = null;
let lastDockFocus: HTMLElement | null = null;

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[inert]")) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
}

function inDock(el: HTMLElement | null): boolean {
  return !!el?.closest(DOCK_SELECTOR);
}

function inMiniBar(el: HTMLElement | null): boolean {
  return !!el?.closest(MINIBAR_SELECTOR);
}

function rememberFocus(el: HTMLElement) {
  if (inDock(el)) {
    lastDockFocus = el;
    return;
  }
  if (inMiniBar(el)) return;
  if (el.closest(CONTENT_SELECTOR)) lastContentFocus = el;
}

export function installFocusWatcher(): () => void {
  const onFocusIn = (event: FocusEvent) => {
    const el = event.target;
    if (!(el instanceof HTMLElement)) return;
    for (const node of Array.from(document.querySelectorAll<HTMLElement>(".tv-focused"))) {
      if (node !== el) node.classList.remove("tv-focused");
    }
    if (el === document.body) return;
    el.classList.add("tv-focused");
    rememberFocus(el);
  };
  document.addEventListener("focusin", onFocusIn, true);
  return () => document.removeEventListener("focusin", onFocusIn, true);
}

export function activeScope(): ParentNode {
  const modals = Array.from(document.querySelectorAll<HTMLElement>("[data-tv-modal]")).filter(isVisible);
  if (modals.length > 0) return modals[modals.length - 1];
  return document.getElementById("tv-root") ?? document.body;
}

export function getFocusables(scope: ParentNode = activeScope()): HTMLElement[] {
  const root = scope as HTMLElement;
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter(isVisible)
    .sort((a, b) => {
      if (a === b) return 0;
      const pos = a.compareDocumentPosition(b);
      return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
}

export function focusElement(el: HTMLElement | null | undefined, options?: { scroll?: boolean }) {
  if (!el) return false;
  for (const node of Array.from(document.querySelectorAll<HTMLElement>(".tv-focused"))) {
    if (node !== el) node.classList.remove("tv-focused");
  }
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  const focused = document.activeElement === el;
  if (focused) {
    el.classList.add("tv-focused");
    rememberFocus(el);
  }
  const scroll = options?.scroll !== false;
  if (scroll) {
    try {
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
    } catch {}
  }
  return focused;
}

export function focusDefault(scope: ParentNode = activeScope()) {
  const container = scope as HTMLElement;
  if (container.matches?.("[data-tv-default]") && isVisible(container)) {
    focusElement(container);
    return;
  }
  const mainMarked = container.querySelector<HTMLElement>(".tv-main [data-tv-default]");
  if (mainMarked && isVisible(mainMarked)) {
    focusElement(mainMarked);
    return;
  }
  const marked = container.querySelector<HTMLElement>("[data-tv-default]");
  if (marked && isVisible(marked)) {
    focusElement(marked);
    return;
  }
  const main = container.matches?.(CONTENT_SELECTOR)
    ? container
    : container.querySelector<HTMLElement>(CONTENT_SELECTOR);
  if (main) {
    const mainItems = getFocusables(main);
    if (mainItems.length > 0) {
      focusElement(mainItems[0]);
      return;
    }
  }
  const items = getFocusables(scope);
  focusElement(items[0] ?? null);
}

export function restoreFocus(el: HTMLElement | null | undefined) {
  if (el && el.isConnected && isVisible(el)) {
    focusElement(el);
    return true;
  }
  return false;
}

export type NavDir = "up" | "down" | "left" | "right";

function overlap1d(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function pickInBand(
  current: HTMLElement,
  pool: HTMLElement[],
  dir: NavDir,
  banded: boolean,
): HTMLElement | null {
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const item of pool) {
    const rect = item.getBoundingClientRect();
    const ix = rect.left + rect.width / 2;
    const iy = rect.top + rect.height / 2;
    const dx = ix - cx;
    const dy = iy - cy;
    const primary = horizontal ? dx : dy;
    if (primary * sign <= 2) continue;

    const perpendicular = horizontal ? dy : dx;
    const overlap = horizontal
      ? overlap1d(cr.top, cr.bottom, rect.top, rect.bottom)
      : overlap1d(cr.left, cr.right, rect.left, rect.right);
    const minSide = Math.max(
      1,
      horizontal ? Math.min(cr.height, rect.height) : Math.min(cr.width, rect.width),
    );
    const overlapRatio = Math.min(1, overlap / minSide);

    if (banded) {
      const sameBand = overlapRatio >= 0.18 || Math.abs(perpendicular) <= minSide * 0.5;
      if (!sameBand) continue;
    }

    const score =
      Math.abs(primary) +
      Math.abs(perpendicular) * (banded ? (overlapRatio > 0 ? 0.45 : 2.2) : 1.15) -
      overlapRatio * Math.min(140, Math.abs(primary) * 0.2);
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

function contentFallback(scope: ParentNode, items: HTMLElement[]): HTMLElement | null {
  if (
    lastContentFocus &&
    lastContentFocus.isConnected &&
    scope.contains(lastContentFocus) &&
    isVisible(lastContentFocus) &&
    !inDock(lastContentFocus) &&
    !inMiniBar(lastContentFocus)
  ) {
    return lastContentFocus;
  }
  const content = items.filter(
    (el) => !inDock(el) && !inMiniBar(el) && (el.closest(CONTENT_SELECTOR) || !el.closest(DOCK_SELECTOR)),
  );
  if (content.length > 0) return content[0];
  return null;
}

export function moveFocus(dir: NavDir, options?: { scope?: ParentNode; from?: HTMLElement | null }) {
  const scope = options?.scope ?? activeScope();
  const items = getFocusables(scope);
  if (items.length === 0) return false;
  const current =
    options?.from ??
    (document.activeElement instanceof HTMLElement && items.includes(document.activeElement)
      ? document.activeElement
      : null);
  if (!current) {
    focusElement(items[0]);
    return true;
  }

  const dockItems = items.filter((el) => inDock(el));
  const miniItems = items.filter((el) => inMiniBar(el));
  const miniMain = miniItems.find((el) => el.matches(MINI_MAIN_SELECTOR)) ?? miniItems[0] ?? null;

  if (inDock(current)) {
    if (dir === "up" || dir === "down") {
      const idx = dockItems.indexOf(current);
      if (idx < 0) return false;
      const nextIdx = dir === "down" ? Math.min(dockItems.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (nextIdx === idx) return false;
      return focusElement(dockItems[nextIdx], { scroll: false });
    }
    if (dir === "left") {
      const target = contentFallback(scope, items);
      if (target) return focusElement(target);
      return false;
    }
    return false;
  }

  if (inMiniBar(current)) {
    if (dir === "left" || dir === "right") {
      const idx = miniItems.indexOf(current);
      if (idx < 0) return false;
      const nextIdx = dir === "right" ? Math.min(miniItems.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (nextIdx === idx) return false;
      return focusElement(miniItems[nextIdx], { scroll: false });
    }
    if (dir === "up") {
      const target = contentFallback(scope, items);
      if (target) return focusElement(target);
      return false;
    }
    return false;
  }

  const pool = items.filter((el) => el !== current && !inDock(el) && !inMiniBar(el));
  const banded = pickInBand(current, pool, dir, true);
  if (banded) return focusElement(banded);

  if (dir === "right" && dockItems.length > 0) {
    const preferred =
      lastDockFocus && dockItems.includes(lastDockFocus)
        ? lastDockFocus
        : dockItems.find((el) => el.classList.contains("active")) ?? dockItems[0];
    return focusElement(preferred, { scroll: false });
  }

  if (dir === "down" && miniMain) {
    return focusElement(miniMain, { scroll: false });
  }

  if (dir === "up" || dir === "down") {
    const loose = pickInBand(current, pool, dir, false);
    if (loose) return focusElement(loose);
  }

  return false;
}

export function focusByData(attr: string, scope: ParentNode = activeScope()): boolean {
  const container = scope as HTMLElement;
  const el = container.querySelector<HTMLElement>(`[${attr}]`);
  if (!el || !isVisible(el)) return false;
  return focusElement(el);
}
