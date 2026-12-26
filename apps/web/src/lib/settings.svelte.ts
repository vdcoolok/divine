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
let writeQueue: Promise<void> = Promise.resolve();
let writeSeq = 0;

const BROWSER_SETTINGS_KEY = "divine.settings.cache";

// Standalone web has no Tauri backend. Keep the same settings contract in localStorage so
// the site keeps its chosen surface theme, palette, mode and dock across reloads.
const BROWSER_DEFAULTS: Partial<DivineSettings> = {
  theme: "dot",
  theme_mode: "system",
  color_palette: "divine",
  bg_blur: "medium",
  reduced_motion: false,
  show_lyrics: true,
  show_mini_player: true,
  compact_mode: false,
  onboarding_done: false,
  crossfade: 0,
  gapless: true,
  normalize_volume: false,
  default_volume: 80,
  auto_sync: true,
  import_playlists: true,
  download_quality: "High (320kbps)",
  auto_download: false,
  offline_display: "badges",
  last_sync: null,
  material_dark: false,
  material_accent: "green",
  pop_theme: "paper",
  pop_follow_system: true,
  pop_line: "bold",
  pop_shadow: "short",
  pop_shadow_color: "ink",
  pop_pattern: "plain",
  player_theme: "default",
  dock_mode: "divine",
  dock_merged: false,
  glass_low_quality: false,
  glass_quick: false,
  glass_performance: false,
  reduce_dynamic_blur: false,
  liquid_glass: false,
  disable_blend_effects: false,
  progressive_blur: false,
  bit_perfect_mode: "off",
  prefer_usb_dac: false,
  output_pcm_mode: "float_32",
  dac_volume: 100,
  usb_allow_fixed_volume: false,
  convert_for_limited_dac: false,
  sample_rate_policy: "native",
  dsd_enabled: true,
  output_device: "",
  loudness_off_on_speaker: false,
};

function isStandaloneWeb(): boolean {
  return typeof window !== "undefined" && typeof (window as any).__TAURI_INTERNALS__ !== "object";
}

function readBrowserSettings(): DivineSettings {
  let saved: Partial<DivineSettings> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(BROWSER_SETTINGS_KEY) || "null");
    if (parsed && typeof parsed === "object") saved = parsed;
  } catch {}
  return { ...BROWSER_DEFAULTS, ...saved } as DivineSettings;
}

function writeBrowserSettings(settings: DivineSettings): void {
  try {
    localStorage.setItem(BROWSER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

type PendingWrite = {
  seq: number;
  key: string;
  value: unknown;
  prev: unknown;
};

const pendingWrites = new Map<string, PendingWrite>();

function normalizeKey(key: string): string {
  return key.replace(/[_\-\s]/g, "").toLowerCase();
}

function canonicalKey(key: string): string {
  const current = settingsStore.value as Record<string, unknown> | null;
  if (current) {
    const wanted = normalizeKey(key);
    const match = Object.keys(current).find((field) => normalizeKey(field) === wanted);
    if (match) return match;
  }
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function overlayPending(settings: DivineSettings): DivineSettings {
  if (pendingWrites.size === 0) return settings;
  const next = { ...(settings as unknown as Record<string, unknown>) };
  for (const [field, pending] of pendingWrites) {
    next[field] = pending.value;
  }
  return next as unknown as DivineSettings;
}

function patchLocal(key: string, value: unknown): void {
  if (!settingsStore.value) return;
  settingsStore.value = { ...settingsStore.value, [key]: value } as DivineSettings;
}

export function syncSettings(settings: DivineSettings | null | undefined): void {
  if (!settings) return;
  settingsStore.value = overlayPending(settings);
  settingsStore.loaded = true;
  settingsStore.error = "";
}

export async function loadSettings(force = false): Promise<DivineSettings | null> {
  if (!force && settingsStore.loaded) return settingsStore.value;
  if (inflight) return inflight;
  if (isStandaloneWeb()) {
    syncSettings(readBrowserSettings());
    return settingsStore.value;
  }
  settingsStore.loading = true;
  inflight = getSettings()
    .then((next) => {
      syncSettings(next);
      return settingsStore.value;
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
  const field = canonicalKey(key);
  if (isStandaloneWeb()) {
    const base = settingsStore.value ?? readBrowserSettings();
    const next = { ...(base as unknown as Record<string, unknown>), [field]: value } as unknown as DivineSettings;
    writeBrowserSettings(next);
    syncSettings(next);
    return next;
  }
  const seq = ++writeSeq;
  const prev = settingsStore.value ? (settingsStore.value as unknown as Record<string, unknown>)[field] : undefined;
  const pending: PendingWrite = { seq, key, value, prev };
  pendingWrites.set(field, pending);
  patchLocal(field, value);

  let settle: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const previous = writeQueue;
  writeQueue = previous.then(() => gate);

  const run = (async () => {
    await previous;
    try {
      const next = await setSetting(key, value);
      const current = pendingWrites.get(field);
      if (current && current.seq === seq) pendingWrites.delete(field);
      syncSettings(next);
      return settingsStore.value ?? next;
    } catch (error) {
      const current = pendingWrites.get(field);
      if (current && current.seq === seq) {
        pendingWrites.delete(field);
        patchLocal(field, current.prev);
      }
      settingsStore.error = typeof error === "string" ? error : "Could not save setting.";
      throw error;
    } finally {
      settle();
    }
  })();
  return run;
}

export async function saveSettingsBatch(entries: Array<[string, unknown]>): Promise<DivineSettings | null> {
  let last: DivineSettings | null = settingsStore.value;
  const jobs: Promise<DivineSettings>[] = [];
  for (const [key, value] of entries) jobs.push(saveSetting(key, value));
  const results = await Promise.all(jobs);
  for (const result of results) last = result;
  return last;
}

export async function resetAllSettings(): Promise<DivineSettings> {
  if (isStandaloneWeb()) {
    const next = { ...BROWSER_DEFAULTS } as DivineSettings;
    writeBrowserSettings(next);
    syncSettings(next);
    return next;
  }
  const seq = ++writeSeq;
  pendingWrites.clear();
  let settle: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const previous = writeQueue;
  writeQueue = previous.then(() => gate);
  const run = (async () => {
    await previous;
    try {
      const next = await resetSettings();
      if (seq === writeSeq) syncSettings(next);
      return settingsStore.value ?? next;
    } finally {
      settle();
    }
  })();
  return run;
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
