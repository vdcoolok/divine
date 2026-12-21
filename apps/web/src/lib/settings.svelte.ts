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
