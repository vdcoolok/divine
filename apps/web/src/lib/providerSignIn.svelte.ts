// Reactive state for desktop browser sign-in (Windows/Linux). The provider auth
// page opens in the default browser while Divine shows a waiting card; polling
// reads the browser's cookie store and completes the existing login payload flow.

import { invoke } from "@tauri-apps/api/core";

export type SignInProvider = "google" | "spotify" | "apple_music";

export const browserSignIn = $state<{
  active: boolean;
  provider: SignInProvider | null;
  reopening: boolean;
  error: string;
}>({
  active: false,
  provider: null,
  reopening: false,
  error: "",
});

let runCounter = 0;
let activeRun = 0;
let cancelCurrent: (() => void) | null = null;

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
  const run = ++runCounter;
  activeRun = run;
  browserSignIn.active = true;
  browserSignIn.provider = provider;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  return run;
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
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  cancelCurrent = null;
}

export function setBrowserSignInError(message: string): void {
  if (!browserSignIn.active) return;
  if (browserSignIn.error !== message) browserSignIn.error = message;
}

export function finishBrowserSignIn(run: number): void {
  if (activeRun !== run) return;
  activeRun = 0;
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  cancelCurrent = null;
}

export function cancelBrowserSignIn(): void {
  const cancel = cancelCurrent;
  activeRun = 0;
  cancelCurrent = null;
  browserSignIn.active = false;
  browserSignIn.provider = null;
  browserSignIn.reopening = false;
  browserSignIn.error = "";
  cancel?.();
}

export async function reopenBrowserSignIn(): Promise<void> {
  const provider = browserSignIn.provider;
  if (!provider || !browserSignIn.active || browserSignIn.reopening) return;
  browserSignIn.reopening = true;
  browserSignIn.error = "";
  try {
    await invoke("open_provider_login", { provider });
  } catch (e: any) {
    browserSignIn.error =
      typeof e === "string" ? e : e?.message ?? "Could not open your browser again.";
  } finally {
    browserSignIn.reopening = false;
  }
}
