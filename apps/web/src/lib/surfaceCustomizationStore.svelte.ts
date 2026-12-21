import type { PlayerSurfaceCustomizationOption } from "./playerSurfaces.ts";

const STORAGE_PREFIX = "divine:player-surface-customization:v1:";

function setDeep(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let cursor = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    const next = cursor[key];
    if (!next || typeof next !== "object" || Array.isArray(next)) cursor[key] = {};
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

export function expandCustomizationValues(
  flat: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(flat)) setDeep(out, id, value);
  return out;
}

export function customizationDefaults(
  options: readonly PlayerSurfaceCustomizationOption[] | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const option of options ?? []) {
    if (option.type === "action") continue;
    out[option.id] = option.default;
  }
  return out;
}

function readStored(surfaceId: string): Record<string, unknown> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(STORAGE_PREFIX + surfaceId);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeStored(surfaceId: string, values: Record<string, unknown>): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_PREFIX + surfaceId, JSON.stringify(values));
  } catch {
    /* storage unavailable: in-memory state still drives the player */
  }
}

class SurfaceCustomizationStore {
  private overrides = $state<Record<string, Record<string, unknown>>>({});

  private merged(
    surfaceId: string,
    options?: readonly PlayerSurfaceCustomizationOption[],
  ): Record<string, unknown> {
    return {
      ...customizationDefaults(options),
      ...readStored(surfaceId),
      ...(this.overrides[surfaceId] ?? {}),
    };
  }

  /** Reactive flat map for one surface. */
  get(
    surfaceId: string,
    options?: readonly PlayerSurfaceCustomizationOption[],
  ): Record<string, unknown> {
    return this.merged(surfaceId, options);
  }

  /** Reactive nested map for surfaces with dotted ids (overlay.enabled, romanize.cyrillic). */
  getExpanded(
    surfaceId: string,
    options?: readonly PlayerSurfaceCustomizationOption[],
  ): Record<string, unknown> {
    return expandCustomizationValues(this.merged(surfaceId, options));
  }

  set(
    surfaceId: string,
    optionId: string,
    value: unknown,
    options?: readonly PlayerSurfaceCustomizationOption[],
  ): void {
    const next = { ...this.merged(surfaceId, options), [optionId]: value };
    this.overrides = { ...this.overrides, [surfaceId]: next };
    writeStored(surfaceId, next);
  }

  reset(
    surfaceId: string,
    options?: readonly PlayerSurfaceCustomizationOption[],
  ): void {
    const next = customizationDefaults(options);
    this.overrides = { ...this.overrides, [surfaceId]: next };
    writeStored(surfaceId, next);
  }
}

export const surfaceCustomizations = new SurfaceCustomizationStore();
