// Automated Monochrome playback-session acquisition.
//
// Monochrome gates lossless stream URLs behind a Cloudflare Turnstile check
// exchanged for a short-lived session in the Rust store. The check runs in a
// framed challenge so it completes invisibly when Turnstile allows it, surfaces
// a small verification card only when interaction is genuinely required, and
// always times out instead of hanging a playback request.

import {
  getMonochromeSessionStatus as apiGetStatus,
  exchangeMonochromeToken as apiExchangeToken,
  clearMonochromeSession as apiClearSession,
  type MonochromeSessionStatus,
} from "./api.ts";
import { log, logError, errorMessage } from "./logger.ts";
import { settingsStore } from "./settings.svelte.ts";

const CHALLENGE_ORIGIN = "https://monochrome.st";
const TURNSTILE_SITE_KEY = "0x4AAAAAAGmew3RJQYpSCpQZ";
const CHALLENGE_TIMEOUT_MS = 45000;
const FAILURE_BACKOFF_MS = 30000;
const RETRY_DELAY_MS = 800;

export const monochromeSessionState = $state<{
  status: MonochromeSessionStatus | null;
  challengeActive: boolean;
  interactive: boolean;
  verifying: boolean;
  error: string;
}>({
  status: null,
  challengeActive: false,
  interactive: false,
  verifying: false,
  error: "",
});

let pending: Promise<MonochromeSessionStatus | null> | null = null;
let pendingSurface = true;
let activeBox: HTMLDivElement | null = null;
let activeInteractive = false;
let lastFailureAt = 0;
let lastErrorText = "";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isMonochromeSessionFresh(status: MonochromeSessionStatus | null | undefined): boolean {
  return !!status && status.valid && !status.needs_refresh;
}

export function isMonochromeSessionError(error: unknown): boolean {
  const message = errorMessage(error);
  return (
    message.includes("MONOCHROME_SESSION_REQUIRED") ||
    message.includes("MONOCHROME_SESSION_REJECTED")
  );
}

export function isMonochromeTrack(track: { source?: string; id?: string } | null | undefined): boolean {
  if (!track) return false;
  return track.source === "monochrome" || String(track.id ?? "").startsWith("monochrome:");
}

/** Keeps the on-screen verification card hidden until Turnstile asks for a click
 * and an actual playback request is waiting on it. */
function syncChallengeBox(): void {
  monochromeSessionState.interactive = activeInteractive;
  if (!activeBox) return;
  activeBox.style.display = activeInteractive && pendingSurface ? "block" : "none";
}

function createChallengeBox(): { box: HTMLDivElement; host: HTMLDivElement } {
  const box = document.createElement("div");
  box.className = "divine-monochrome-check";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Playback verification");
  box.style.cssText = [
    "position:fixed",
    "left:50%",
    "bottom:calc(110px + env(safe-area-inset-bottom, 0px))",
    "transform:translateX(-50%)",
    "z-index:100000",
    "display:none",
    "padding:12px 14px 10px",
    "border-radius:14px",
    "background:var(--float, var(--surface, #1a1a1a))",
    "border:1px solid var(--border, #262626)",
    "box-shadow:var(--shadow-float, 0 12px 32px rgba(0, 0, 0, 0.55))",
    "color:var(--text, #f2f2ee)",
    "font-family:inherit",
    "font-size:13px",
    "line-height:1.2",
    "text-align:center",
    "max-width:calc(100vw - 32px)",
  ].join(";");
  const label = document.createElement("div");
  label.textContent = "Quick check before playback";
  label.style.cssText = "margin-bottom:8px;font-weight:600;letter-spacing:0.2px;white-space:nowrap;";
  const host = document.createElement("div");
  host.style.cssText = "display:flex;justify-content:center;min-height:65px;";
  box.append(label, host);
  document.body.appendChild(box);
  return { box, host };
}

function removeBox(box: HTMLDivElement | null): void {
  if (activeBox === box) {
    activeBox = null;
    activeInteractive = false;
  }
  try {
    box?.remove();
  } catch {
    /* already detached */
  }
}

function needsFramedChallenge(): boolean {
  return !/^https?:$/.test(window.location.protocol) || window.location.hostname === "tauri.localhost";
}

function loadTurnstile(): Promise<any> {
  const win = window as any;
  if (win.turnstile) return Promise.resolve(win.turnstile);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => (win.turnstile ? resolve(win.turnstile) : reject(new Error("turnstile missing")));
    script.onerror = () => reject(new Error("turnstile failed to load"));
    document.head.appendChild(script);
  });
}

async function solveFramedChallenge(timeoutMs: number): Promise<string> {
  const { box, host } = createChallengeBox();
  activeBox = box;
  activeInteractive = false;
  monochromeSessionState.challengeActive = true;
  syncChallengeBox();

  const frame = document.createElement("iframe");
  frame.src = `${CHALLENGE_ORIGIN}/challenge`;
  frame.title = "Playback check";
  frame.setAttribute("allow", "clipboard-write");
  frame.style.cssText = "display:block;width:300px;height:65px;border:0;background:transparent;";
  host.appendChild(frame);

  let onMessage: ((event: MessageEvent) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const started = Date.now();
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`challenge timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      onMessage = (event: MessageEvent) => {
        if (event.origin !== CHALLENGE_ORIGIN) return;
        const data = event.data;
        if (!data || data.type !== "monochrome-challenge") return;
        if (data.state === "interactive") {
          activeInteractive = true;
          syncChallengeBox();
          log("info", "Monochrome", "playback check requires interaction");
        } else if (data.state === "idle") {
          activeInteractive = false;
          syncChallengeBox();
        } else if (data.state === "done" && typeof data.token === "string" && data.token.trim()) {
          log("info", "Monochrome", "playback check completed", `elapsed=${Date.now() - started}ms`);
          resolve(data.token.trim());
        } else if (data.state === "error") {
          reject(new Error("challenge error"));
        }
      };
      window.addEventListener("message", onMessage);
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onMessage) window.removeEventListener("message", onMessage);
    removeBox(box);
    monochromeSessionState.challengeActive = false;
    monochromeSessionState.interactive = false;
  }
}

async function solveDirectChallenge(timeoutMs: number): Promise<string> {
  const turnstile = await loadTurnstile();
  const { box, host } = createChallengeBox();
  activeBox = box;
  activeInteractive = false;
  monochromeSessionState.challengeActive = true;
  syncChallengeBox();

  let widgetId: string | number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const started = Date.now();
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`challenge timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      widgetId = turnstile.render(host, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: "interaction-only",
        "before-interactive-callback": () => {
          activeInteractive = true;
          syncChallengeBox();
          log("info", "Monochrome", "playback check requires interaction");
        },
        "after-interactive-callback": () => {
          activeInteractive = false;
          syncChallengeBox();
        },
        callback: (token: string) => {
          if (typeof token === "string" && token.trim()) {
            log("info", "Monochrome", "playback check completed", `elapsed=${Date.now() - started}ms`);
            resolve(token.trim());
          } else {
            reject(new Error("empty challenge token"));
          }
        },
        "error-callback": () => reject(new Error("challenge error")),
        "timeout-callback": () => {
          if (widgetId !== undefined) {
            try {
              turnstile.reset(widgetId);
            } catch {
              /* widget already gone */
            }
          }
        },
      });
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    try {
      if (widgetId !== undefined) turnstile.remove(widgetId);
    } catch {
      /* already removed */
    }
    removeBox(box);
    monochromeSessionState.challengeActive = false;
    monochromeSessionState.interactive = false;
  }
}

async function solveChallenge(timeoutMs: number): Promise<string> {
  if (needsFramedChallenge()) return solveFramedChallenge(timeoutMs);
  return solveDirectChallenge(timeoutMs);
}

async function exchangeWithRetry(token: string): Promise<MonochromeSessionStatus> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const status = await apiExchangeToken(token);
      monochromeSessionState.status = status;
      return status;
    } catch (error) {
      lastError = error;
      logError("Monochrome", `session exchange failed (attempt ${attempt + 1})`, error);
      if (attempt === 0) await sleep(RETRY_DELAY_MS);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(errorMessage(lastError));
}

export interface EnsureMonochromeOptions {
  /** False for background warm-up so an interactive check does not pop up unprompted. */
  surface?: boolean;
  timeoutMs?: number;
  /** Background callers skip re-prompting for 30s after a failure. */
  respectBackoff?: boolean;
  reason?: string;
}

/** Ensures a fresh Monochrome playback session exists, solving the challenge
 * automatically when needed. Never hangs past timeoutMs. */
export async function ensureMonochromeSession(
  options: EnsureMonochromeOptions = {},
): Promise<MonochromeSessionStatus | null> {
  const surface = options.surface !== false;
  const timeoutMs = Math.max(5000, options.timeoutMs ?? CHALLENGE_TIMEOUT_MS);
  const reason = options.reason ?? "playback";

  if (isMonochromeSessionFresh(monochromeSessionState.status)) {
    return monochromeSessionState.status;
  }
  if (options.respectBackoff && Date.now() - lastFailureAt < FAILURE_BACKOFF_MS) {
    return monochromeSessionState.status;
  }
  if (pending) {
    if (surface) {
      pendingSurface = true;
      syncChallengeBox();
    }
    return pending;
  }

  pendingSurface = surface;
  pending = (async (): Promise<MonochromeSessionStatus | null> => {
    let status: MonochromeSessionStatus | null = monochromeSessionState.status;
    try {
      status = await apiGetStatus();
      monochromeSessionState.status = status;
    } catch (error) {
      logError("Monochrome", "session status lookup failed", error);
    }
    if (isMonochromeSessionFresh(status)) {
      monochromeSessionState.error = "";
      return status;
    }

    monochromeSessionState.verifying = true;
    monochromeSessionState.error = "";
    const started = Date.now();
    log("info", "Monochrome", `playback check started (${reason}, surface=${pendingSurface})`);
    try {
      const token = await solveChallenge(timeoutMs);
      const next = await exchangeWithRetry(token);
      lastFailureAt = 0;
      lastErrorText = "";
      monochromeSessionState.error = "";
      log(
        "info",
        "Monochrome",
        "playback session ready",
        `elapsed=${Date.now() - started}ms expires=${next.expires} enforced=${next.has_session}`,
      );
      return next;
    } catch (error) {
      lastFailureAt = Date.now();
      lastErrorText = errorMessage(error);
      monochromeSessionState.error = lastErrorText;
      logError(
        "Monochrome",
        `playback check failed after ${Date.now() - started}ms`,
        error,
      );
      return monochromeSessionState.status;
    } finally {
      monochromeSessionState.verifying = false;
      monochromeSessionState.challengeActive = false;
      monochromeSessionState.interactive = false;
    }
  })().finally(() => {
    pending = null;
    pendingSurface = false;
  });
  return pending;
}

export function lastMonochromeError(): string {
  return lastErrorText || monochromeSessionState.error;
}

/** Clears the stored session and acquires a fresh one (used after a 401). */
export async function renewMonochromeSession(reason = "retry"): Promise<MonochromeSessionStatus | null> {
  try {
    const status = await apiClearSession();
    monochromeSessionState.status = status;
  } catch (error) {
    logError("Monochrome", "session clear failed", error);
    monochromeSessionState.status = null;
  }
  return ensureMonochromeSession({ surface: true, reason });
}

/** Background warm-up: solves silently when Turnstile allows it and leaves any
 * interactive prompt for the next actual playback request. */
export function warmMonochromeSession(): void {
  if (isMonochromeSessionFresh(monochromeSessionState.status)) return;
  void ensureMonochromeSession({
    surface: false,
    respectBackoff: true,
    reason: "startup",
  }).catch(() => {});
}

/** Runs a backend stream call for a Monochrome track with one automatic
 * session renewal if the backend reports the session missing or rejected. */
function monochromeStreamingEnabled(): boolean {
  // Backend defaults the setting to true; a missing store value mirrors that.
  return settingsStore.value?.monochrome_streaming !== false;
}

function isAndroidClient(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as any).DivineNative === "object" || /Android/i.test(navigator.userAgent);
}

export async function withMonochromeSession<T>(
  track: { source?: string; id?: string } | null | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const monochromeTrack = isMonochromeTrack(track);
  if (monochromeTrack && !isAndroidClient()) {
    await ensureMonochromeSession({ surface: true, reason: "playback" }).catch(() => {});
  }
  try {
    return await run();
  } catch (error) {
    if (!isMonochromeSessionError(error)) throw error;
    if (!monochromeTrack && !monochromeStreamingEnabled()) throw error;
    log("warn", "Monochrome", "stream requires a fresh session, renewing", errorMessage(error));
    if (!isAndroidClient()) {
      await renewMonochromeSession("playback-retry");
      if (!isMonochromeSessionFresh(monochromeSessionState.status)) {
        log(
          "warn",
          "Monochrome",
          "session unavailable, retrying with provider fallback",
          lastMonochromeError(),
        );
        return await run();
      }
    }
    return await run();
  }
}
