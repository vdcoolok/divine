// Shared reactive mirror of the backend settings store. Components read
// `settingsStore.value` and update through `saveSetting` so every listener
// (playlist offline indicators, auto-download, settings page) stays in sync.

import {
  getSettings,
  resetSettings,
  setSetting,
  type DivineSettings,
  type OfflineDisplayMode,
} from "./api.ts";

export const settingsStore = $state<{
  value: DivineSettings | null;
  loaded: boolean;
  loading: boolean;
  error: string;
}>({
  value: null,
  loaded: false,
  loading: false,
  error: "",
});

let inflight: Promise<DivineSettings | null> | null = null;

export function syncSettings(settings: DivineSettings | null | undefined): void {
  if (!settings) return;
  settingsStore.value = settings;
  settingsStore.loaded = true;
  settingsStore.error = "";
}

export async function loadSettings(force = false): Promise<DivineSettings | null> {
  if (!force && settingsStore.loaded) return settingsStore.value;
  if (inflight) return inflight;
  settingsStore.loading = true;
  inflight = getSettings()
    .then((next) => {
      syncSettings(next);
      return next;
    })
    .catch((error) => {
      settingsStore.error = typeof error === "string" ? error : "Could not load settings.";
      return settingsStore.value;
    })
    .finally(() => {
      settingsStore.loading = false;
      inflight = null;
    });
  return inflight;
}

export async function saveSetting(key: string, value: unknown): Promise<DivineSettings> {
  const next = await setSetting(key, value);
  syncSettings(next);
  return next;
}

export async function resetAllSettings(): Promise<DivineSettings> {
  const next = await resetSettings();
  syncSettings(next);
  return next;
}

export function offlineDisplayMode(): OfflineDisplayMode {
  const raw = settingsStore.value?.offline_display;
  return raw === "subtle" || raw === "hidden" ? raw : "badges";
}

if (typeof window !== "undefined") {
  window.addEventListener("divine:settings-changed", (event) => {
    syncSettings((event as CustomEvent<DivineSettings>).detail);
  });
}
