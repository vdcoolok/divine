const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([role="tabpanel"])';

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[inert]")) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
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
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  const scroll = options?.scroll !== false;
  if (scroll) {
    try {
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
    } catch {}
  }
  return document.activeElement === el;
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
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const item of items) {
    if (item === current) continue;
    const rect = item.getBoundingClientRect();
    const ix = rect.left + rect.width / 2;
    const iy = rect.top + rect.height / 2;
    const dx = ix - cx;
    const dy = iy - cy;
    const primary = horizontal ? dx : dy;
    if (primary * sign <= 2) continue;

    const perpendicular = horizontal ? dy : dx;
    let overlap = 0;
    if (horizontal) {
      const top = Math.max(cr.top, rect.top);
      const bottom = Math.min(cr.bottom, rect.bottom);
      overlap = Math.max(0, bottom - top);
    } else {
      const left = Math.max(cr.left, rect.left);
      const right = Math.min(cr.right, rect.right);
      overlap = Math.max(0, right - left);
    }

    const axisSize = horizontal ? cr.height : cr.width;
    const overlapRatio = axisSize > 0 ? Math.min(1, overlap / Math.max(1, Math.min(axisSize, horizontal ? rect.height : rect.width))) : 0;

    // Strongly prefer candidates aligned with the current item. Without overlap, penalize
    // lateral drift so D-pad right stays inside the current row instead of jumping to a
    // far-away control in another column.
    const score =
      Math.abs(primary) +
      Math.abs(perpendicular) * (overlapRatio > 0 ? 2.2 : 5.5) -
      overlapRatio * 90;

    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best) return false;
  focusElement(best);
  return true;
}

export function focusByData(attr: string, scope: ParentNode = activeScope()): boolean {
  const container = scope as HTMLElement;
  const el = container.querySelector<HTMLElement>(`[${attr}]`);
  if (!el || !isVisible(el)) return false;
  return focusElement(el);
}
