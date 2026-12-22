import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type LogLevel = "error" | "warn" | "info" | "debug";

export interface LogEntry {
  id: number;
  ts: number;
  level: LogLevel;
  source: string;
  message: string;
  detail?: string;
  native?: boolean;
  nativeId?: number;
}

interface NativeLogEntry {
  id: number;
  ts: number;
  level: string;
  source: string;
  message: string;
}

const MAX_ENTRIES = 2500;
const STORAGE_KEY = "divine.logs.v1";
let entries: LogEntry[] = [];
const listeners = new Set<() => void>();
let nextLocalId = 1;
let installed = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const nativeSeen = new Set<string>();

function nativeKey(id: number, ts: number): string {
  return `${id}:${ts}`;
}

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function saveLogsNow(): void {
  if (typeof window === "undefined") return;
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  try {
    if (entries.length === 0) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    let list = entries;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        return;
      } catch {
        if (list.length <= 1) break;
        list = list.slice(Math.max(1, Math.floor(list.length / 4)));
      }
    }
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

function scheduleSave(): void {
  if (typeof window === "undefined") return;
  if (saveTimer !== undefined) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    saveLogsNow();
  }, 250);
}

function loadPersistedLogs(): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const loaded: LogEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const ts = typeof item.ts === "number" && Number.isFinite(item.ts) ? item.ts : Date.now();
      const level = normalizeLevel(typeof item.level === "string" ? item.level : "info");
      const source = typeof item.source === "string" ? item.source : "App";
      const message = typeof item.message === "string" ? item.message : "(empty)";
      const detail = typeof item.detail === "string" && item.detail ? item.detail : undefined;
      const native = item.native === true;
      const nativeId =
        typeof item.nativeId === "number" && Number.isFinite(item.nativeId) ? item.nativeId : undefined;
      if (nativeId !== undefined) nativeSeen.add(nativeKey(nativeId, ts));
      loaded.push({
        id: typeof item.id === "number" && Number.isFinite(item.id) ? item.id : 0,
        ts,
        level,
        source,
        message,
        detail,
        native: native || undefined,
        nativeId,
      });
    }
    loaded.sort((a, b) => a.ts - b.ts || a.id - b.id);
    const used = new Set<number>();
    let maxId = 0;
    for (const entry of loaded) {
      if (!Number.isFinite(entry.id) || entry.id <= 0 || used.has(entry.id)) {
        entry.id = maxId + 1;
      }
      used.add(entry.id);
      if (entry.id > maxId) maxId = entry.id;
    }
    entries = loaded.slice(-MAX_ENTRIES);
    nextLocalId = maxId + 1;
  } catch {}
}

function normalizeLevel(raw: string): LogLevel {
  const value = String(raw || "").toLowerCase();
  if (value === "error" || value === "err" || value === "fatal") return "error";
  if (value === "warn" || value === "warning") return "warn";
  if (value === "debug" || value === "trace" || value === "verbose") return "debug";
  return "info";
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…`;
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "undefined") return "undefined";
  if (value === null) return "null";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function") return `[Function ${(value as Function).name || "anonymous"}]`;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === "object") {
    try {
      const seen = new WeakSet<object>();
      return JSON.stringify(value, (_key, item) => {
        if (typeof item === "object" && item !== null) {
          if (seen.has(item)) return "[Circular]";
          seen.add(item);
        }
        if (typeof item === "bigint") return item.toString();
        return item;
      });
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message || error.name;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return stringifyValue(error);
}

export function errorDetail(error: unknown): string {
  if (error instanceof Error) return error.stack || `${error.name}: ${error.message}`;
  return stringifyValue(error);
}

function describeArgs(args: unknown[]): { message: string; detail?: string } {
  if (args.length === 0) return { message: "" };
  const first = args[0];
  const detailParts: string[] = [];
  let message: string;
  if (typeof first === "string") {
    message = first;
  } else if (first instanceof Error) {
    message = `${first.name}: ${first.message}`;
    if (first.stack) detailParts.push(first.stack);
  } else {
    message = stringifyValue(first);
  }
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg instanceof Error) {
      detailParts.push(arg.stack || `${arg.name}: ${arg.message}`);
    } else if (typeof arg === "string") {
      detailParts.push(arg);
    } else {
      detailParts.push(stringifyValue(arg));
    }
  }
  return {
    message: truncate(message, 2400),
    detail: detailParts.length ? truncate(detailParts.join("\n"), 8000) : undefined,
  };
}

function addEntry(
  input: {
    ts?: number;
    level: LogLevel;
    source: string;
    message: string;
    detail?: string;
    native?: boolean;
    nativeId?: number;
  },
  silent = false,
): void {
  const entry: LogEntry = {
    id: nextLocalId++,
    ts: input.ts ?? Date.now(),
    level: input.level,
    source: input.source || "App",
    message: input.message || "(empty)",
    detail: input.detail || undefined,
    native: input.native,
    nativeId: input.nativeId,
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) {
    entries.splice(0, entries.length - MAX_ENTRIES);
  }
  if (!silent) {
    notify();
    scheduleSave();
  }
}

export function log(level: LogLevel, source: string, message: string, detail?: string): void {
  addEntry({ level, source, message, detail });
}

export function logError(source: string, message: string, error?: unknown): void {
  addEntry({
    level: "error",
    source,
    message,
    detail: error === undefined ? undefined : errorDetail(error),
  });
}

function acceptNative(raw: NativeLogEntry, silent = false): boolean {
  if (!raw || typeof raw.id !== "number") return false;
  const ts = typeof raw.ts === "number" ? raw.ts : Date.now();
  const key = nativeKey(raw.id, ts);
  if (nativeSeen.has(key)) return false;
  nativeSeen.add(key);
  addEntry(
    {
      ts,
      level: normalizeLevel(raw.level),
      source: raw.source || "Native",
      message: raw.message || "(empty)",
      native: true,
      nativeId: raw.id,
    },
    silent,
  );
  return true;
}

function mediaProbe(): string[] {
  try {
    const probe = document.createElement("audio");
    const types = [
      'audio/mp4; codecs="mp4a.40.2"',
      'audio/webm; codecs="opus"',
      'audio/mpeg',
      'audio/aac',
      'audio/ogg; codecs="opus"',
    ];
    return types.map((type) => `${type} = ${probe.canPlayType(type) || "no"}`);
  } catch {
    return [];
  }
}

function logEnvironment(): void {
  try {
    const info = [
      `platform=${navigator.platform || "unknown"}`,
      `language=${navigator.language || "unknown"}`,
      `screen=${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}x`,
      `viewport=${window.innerWidth}x${window.innerHeight}`,
      `userAgent=${navigator.userAgent}`,
      `tauri=${typeof (window as any).__TAURI_INTERNALS__ === "object"}`,
      `nativeBridge=${typeof (window as any).DivineNative === "object"}`,
      ...mediaProbe(),
    ];
    addEntry({ level: "info", source: "Environment", message: "Runtime environment", detail: info.join("\n") });
  } catch (err) {
    addEntry({ level: "warn", source: "Environment", message: "Could not read environment", detail: errorDetail(err) });
  }
}

export function installLogging(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  loadPersistedLogs();
  window.addEventListener("pagehide", saveLogsNow);
  window.addEventListener("beforeunload", saveLogsNow);

  const methods: Array<[string, LogLevel]> = [
    ["debug", "debug"],
    ["info", "info"],
    ["log", "info"],
    ["warn", "warn"],
    ["error", "error"],
  ];
  for (const [method, level] of methods) {
    const original = (console as any)[method];
    if (typeof original !== "function") continue;
    const bound = original.bind(console);
    (console as any)[method] = (...args: unknown[]) => {
      bound(...args);
      try {
        const { message, detail } = describeArgs(args);
        if (!message && !detail) return;
        addEntry({
          level,
          source: "Console",
          message: message || "(empty)",
          detail: message ? detail : undefined,
        });
      } catch {}
    };
  }

  window.addEventListener(
    "error",
    (event) => {
      try {
        if (event.error) {
          const detailParts: string[] = [];
          if (event.filename) detailParts.push(`${event.filename}:${event.lineno}:${event.colno}`);
          if (event.error instanceof Error && event.error.stack) detailParts.push(event.error.stack);
          addEntry({
            level: "error",
            source: "Window",
            message: event.message || errorMessage(event.error),
            detail: detailParts.join("\n") || undefined,
          });
          return;
        }
        const target = event.target as (HTMLElement & { src?: string; href?: string }) | null;
        if (!target || target === (window as any)) return;
        const tag = target.tagName?.toLowerCase() || "resource";
        if (tag === "audio") return;
        const ref = target.src || target.href || "";
        addEntry({
          level: "error",
          source: "Resource",
          message: `Failed to load ${tag}`,
          detail: ref,
        });
      } catch {}
    },
    true,
  );

  window.addEventListener("unhandledrejection", (event) => {
    try {
      const reason = event.reason;
      addEntry({
        level: "error",
        source: "Promise",
        message: errorMessage(reason),
        detail: reason instanceof Error ? reason.stack || errorDetail(reason) : errorDetail(reason),
      });
    } catch {}
  });

  try {
    const tauri = (window as any).__TAURI_INTERNALS__;
    if (tauri && typeof tauri.invoke === "function" && !tauri.__divineLogWrapped) {
      const originalInvoke = tauri.invoke.bind(tauri);
      tauri.invoke = async (cmd: string, args?: unknown, options?: unknown) => {
        try {
          return await originalInvoke(cmd, args, options);
        } catch (err) {
          if (cmd !== "get_native_logs" && cmd !== "clear_native_logs") {
            addEntry({
              level: "error",
              source: "Tauri",
              message: `Command failed: ${cmd}`,
              detail: errorDetail(err),
            });
          }
          throw err;
        }
      };
      tauri.__divineLogWrapped = true;
    }
  } catch {}

  logEnvironment();

  void (async () => {
    try {
      if (typeof (window as any).__TAURI_INTERNALS__ !== "object") return;
      await listen<NativeLogEntry>("divine-log", (event) => {
        try {
          acceptNative(event.payload);
        } catch {}
      });
      const snapshot = await invoke<NativeLogEntry[]>("get_native_logs");
      if (!Array.isArray(snapshot) || snapshot.length === 0) return;
      let added = false;
      for (const raw of snapshot) {
        if (acceptNative(raw, true)) added = true;
      }
      if (added) {
        entries.sort((a, b) => a.ts - b.ts || a.id - b.id);
        notify();
        scheduleSave();
      }
    } catch (err) {
      addEntry({
        level: "warn",
        source: "Logger",
        message: "Native log bridge unavailable",
        detail: errorDetail(err),
      });
    }
  })();
}

export function getLogEntries(): LogEntry[] {
  return entries.slice();
}

export function subscribeLogs(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function clearAllLogs(): Promise<void> {
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  entries = [];
  nativeSeen.clear();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  notify();
  try {
    if (typeof (window as any).__TAURI_INTERNALS__ === "object") {
      await invoke("clear_native_logs");
    }
  } catch {}
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

export function formatLogTime(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "--:--:--.---";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

export function formatLogText(list: LogEntry[] = entries): string {
  return list
    .map((entry) => {
      const date = new Date(entry.ts);
      const stamp = Number.isNaN(date.getTime())
        ? "unknown"
        : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatLogTime(entry.ts)}`;
      const line = `${stamp} [${entry.level.toUpperCase()}] [${entry.source}] ${entry.message}`;
      if (!entry.detail) return line;
      return `${line}\n${entry.detail.split("\n").map((part) => `    ${part}`).join("\n")}`;
    })
    .join("\n");
}
