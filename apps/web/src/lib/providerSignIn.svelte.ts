// Reactive state for desktop browser sign-in (Windows/Linux). The provider auth
// page opens in the default browser while Divine shows a waiting card; polling
// reads the browser's cookie store and completes the existing login payload flow.

import { invoke } from "@tauri-apps/api/core";

export type SignInProvider = "google" | "spotify" | "apple_music";

export interface InstalledBrowser {
  id: string;
  name: string;
  family: string;
  recommended: boolean;
}

export const browserSignIn = $state<{
  active: boolean;
  provider: SignInProvider | null;
  reopening: boolean;
  error: string;
  choosing: boolean;
  browsers: InstalledBrowser[];
  warning: string;
  selectedBrowser: string | null;
}>({
  active: false,
  provider: null,
  reopening: false,
  error: "",
  choosing: false,
  browsers: [],
  warning: "",
  selectedBrowser: null,
});

let runCounter = 0;
let activeRun = 0;
let cancelCurrent: (() => void) | null = null;
let pendingChoice: ((browser: string | null) => void) | null = null;

/** True only for the Windows/Linux desktop shell that opens auth in the system browser. */
export function usesBrowserSignIn(): boolean {
  if (typeof window === "undefined") return false;
  const host = window as any;
  if (typeof host.__TAURI_INTERNALS__ !== "object") return false;
  if (host.DivineNative) return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile|Macintosh|Mac OS X/i.test(ua)) return false;
  if ((navigator as any).userAgentData?.mobile) return false;
  const platform = navigator.platform || "";
  if (/Mac|iPhone|iPad|iPod/i.test(platform)) return false;
  return /Windows|Linux/i.test(ua) || /Win|Linux/i.test(platform);
}

export function beginBrowserSignIn(provider: SignInProvider): number {
  const previousCancel = cancelCurrent;
  cancelCurrent = null;
  previousCancel?.();
  pendingChoice?.(null);
  pendingChoice = null;
  const run = ++runCounter;
  activeRun = run;
  browserSignIn.active = true;
  browserSignIn.provider = provider;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  browserSignIn.choosing = false;
  browserSignIn.browsers = [];
  browserSignIn.warning = "";
  browserSignIn.selectedBrowser = null;
  return run;
}

export async function prepareBrowserSelection(run: number): Promise<string | null | undefined> {
  let browsers: InstalledBrowser[] = [];
  try {
    browsers = await invoke<InstalledBrowser[]>("list_signin_browsers");
  } catch {
    browsers = [];
  }
  if (activeRun !== run) return undefined;
  const firefox = browsers.filter((browser) => browser.family === "firefox");
  if (firefox.length === 1) {
    browserSignIn.selectedBrowser = firefox[0].id;
    return firefox[0].id;
  }
  if (firefox.length === 0 && browsers.length === 0) {
    browserSignIn.selectedBrowser = "default";
    browserSignIn.warning =
      "No Firefox-based browser found. Install Firefox if sign-in does not complete with your default browser.";
    return "default";
  }
  browserSignIn.choosing = true;
  browserSignIn.browsers = firefox.length > 1 ? firefox : browsers;
  browserSignIn.warning =
    firefox.length === 0
      ? "No Firefox-based browser found. Chrome, Edge, and other Chromium browsers may block Divine from reading the sign-in session on Windows. Install Firefox for reliable sign-in."
      : "";
  return await new Promise<string | null>((resolve) => {
    pendingChoice = (choice) => {
      pendingChoice = null;
      if (activeRun !== run) {
        resolve(null);
        return;
      }
      const selected = choice ?? "default";
      browserSignIn.choosing = false;
      browserSignIn.warning = "";
      browserSignIn.selectedBrowser = selected;
      resolve(selected);
    };
  });
}

export function chooseBrowser(browser: string | null): void {
  pendingChoice?.(browser);
}

export function isBrowserSignInCurrent(run: number): boolean {
  return run > 0 && activeRun === run;
}

export function setBrowserSignInCancel(run: number, cancel: () => void): void {
  if (activeRun === run) cancelCurrent = cancel;
}

/** Hide the card as soon as the payload is captured, before the login handler runs. */
export function hideBrowserSignIn(run: number): void {
  if (activeRun !== run) return;
  pendingChoice?.(null);
  pendingChoice = null;
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  browserSignIn.choosing = false;
  browserSignIn.browsers = [];
  browserSignIn.warning = "";
  browserSignIn.selectedBrowser = null;
  cancelCurrent = null;
}

export function setBrowserSignInError(message: string): void {
  if (!browserSignIn.active) return;
  if (browserSignIn.error !== message) browserSignIn.error = message;
}

export function finishBrowserSignIn(run: number): void {
  if (activeRun !== run) return;
  activeRun = 0;
  pendingChoice?.(null);
  pendingChoice = null;
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  browserSignIn.choosing = false;
  browserSignIn.browsers = [];
  browserSignIn.warning = "";
  browserSignIn.selectedBrowser = null;
  cancelCurrent = null;
}

export function cancelBrowserSignIn(): void {
  const cancel = cancelCurrent;
  activeRun = 0;
  cancelCurrent = null;
  cancel?.();
  pendingChoice?.(null);
  pendingChoice = null;
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  browserSignIn.choosing = false;
  browserSignIn.browsers = [];
  browserSignIn.warning = "";
  browserSignIn.selectedBrowser = null;
}

export async function reopenBrowserSignIn(): Promise<void> {
  const provider = browserSignIn.provider;
  if (!provider || !browserSignIn.active || browserSignIn.reopening) return;
  if (browserSignIn.choosing) return;
  browserSignIn.reopening = true;
  browserSignIn.error = "";
  try {
    await invoke("open_provider_login", { provider, browser: browserSignIn.selectedBrowser });
  } catch (e: any) {
    browserSignIn.error =
      typeof e === "string" ? e : e?.message ?? "Could not open your browser again.";
  } finally {
    browserSignIn.reopening = false;
  }
}
