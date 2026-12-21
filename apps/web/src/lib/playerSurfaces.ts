import type { Component } from "svelte";
import PlayerView from "./components/PlayerView.svelte";
import { ARCHIVETUNE_SURFACE } from "./players/archivetune/index.ts";
import { BITCHORD_SURFACE } from "./players/bitchord/index.ts";
import { LINER_SURFACE } from "./players/liner/index.ts";
import { METROLIST_SURFACE } from "./players/metrolist/index.ts";
import { MOCHY_SURFACE } from "./players/mochy/index.ts";
import { NUCLEAR_SURFACE } from "./players/nuclear/index.ts";
import { NUVO_SURFACE } from "./players/nuvo/index.ts";
import { RECHORD_SURFACE } from "./players/rechord/index.ts";
import { RIFF_SURFACE } from "./players/riff/index.ts";
import { SONORA_SURFACE } from "./players/sonora/index.ts";

export interface PlayerSurfaceCustomizationOption {
  id: string;
  label?: string;
  group?: string;
  type?: string;
  default?: unknown;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export interface PlayerSurfaceExtra {
  id: string;
  name: string;
  description?: string;
  component?: string;
  sourcePaths?: readonly string[] | string[];
  props?: readonly string[] | string[];
}

export interface PlayerSurfaceDefinition {
  id: string;
  name: string;
  description: string;
  /** Source repository URL (or "Divine" for the built-in surface). */
  source: string;
  sourceRepo?: string;
  sourcePath?: string;
  license?: string;
  logo?: string;
  attribution: string;
  supportedModes?: string[];
  supportedThemes?: string[];
  customizations?: readonly PlayerSurfaceCustomizationOption[];
  defaults?: Record<string, unknown>;
  defaultCustomizations?: Record<string, unknown>;
  extras?: readonly PlayerSurfaceExtra[];
  component: Component<any>;
}

export const DEFAULT_PLAYER_SURFACE_ID = "divine";

const LEGACY_PLAYER_SURFACE_IDS = new Set(["default", "legacy", "simple"]);

const PLAYER_SURFACE_LOGOS: Record<string, string> = {
  divine: "/player-logos/divine.png",
  archivetune: "/player-logos/archivetune.png",
  bitchord: "/player-logos/bitchord.svg",
  liner: "/player-logos/liner.svg",
  metrolist: "/player-logos/metrolist.svg",
  mochy: "/player-logos/mochy.png",
  nuclear: "/player-logos/nuclear.svg",
  nuvo: "/player-logos/nuvo.png",
  rechord: "/player-logos/rechord.svg",
  riff: "/player-logos/riff.png",
  sonora: "/player-logos/sonora.svg",
};

function normalizePortSurface(surface: {
  id: string;
  name: string;
  description: string;
  sourceRepo?: string;
  source?: string;
  sourcePath?: string;
  license?: string;
  logo?: string;
  attribution: string;
  supportedModes?: string[];
  supportedThemes?: string[];
  customizations?: readonly PlayerSurfaceCustomizationOption[];
  defaults?: Record<string, unknown>;
  defaultCustomizations?: Record<string, unknown>;
  extras?: readonly PlayerSurfaceExtra[];
  component: Component<any>;
}): PlayerSurfaceDefinition {
  const source = surface.sourceRepo ?? surface.source ?? "";
  return {
    id: surface.id,
    name: surface.name,
    description: surface.description,
    source,
    sourceRepo: source,
    sourcePath: surface.sourcePath,
    license: surface.license,
    logo: surface.logo ?? PLAYER_SURFACE_LOGOS[surface.id],
    attribution: surface.attribution,
    supportedModes: surface.supportedModes,
    supportedThemes: surface.supportedThemes,
    customizations: surface.customizations,
    defaults: surface.defaults ?? surface.defaultCustomizations,
    defaultCustomizations: surface.defaultCustomizations ?? surface.defaults,
    extras: surface.extras,
    component: surface.component,
  };
}

const DIVINE_SURFACE: PlayerSurfaceDefinition = {
  id: DEFAULT_PLAYER_SURFACE_ID,
  name: "Divine",
  description: "The default Divine full-screen player with the circular disc, arc scrubber and integrated lyrics panel.",
  source: "Divine",
  sourceRepo: "Divine",
  license: "Divine",
  logo: PLAYER_SURFACE_LOGOS.divine,
  attribution: "Divine · built-in player",
  supportedModes: ["portrait", "landscape", "desktop"],
  supportedThemes: ["all Surface Theme palettes", "Light", "Dark", "System"],
  component: PlayerView,
};

export const PLAYER_SURFACES: PlayerSurfaceDefinition[] = [
  DIVINE_SURFACE,
  normalizePortSurface(ARCHIVETUNE_SURFACE),
  normalizePortSurface(BITCHORD_SURFACE),
  normalizePortSurface(LINER_SURFACE as any),
  normalizePortSurface(METROLIST_SURFACE),
  normalizePortSurface(MOCHY_SURFACE as any),
  normalizePortSurface(NUCLEAR_SURFACE),
  normalizePortSurface(NUVO_SURFACE as any),
  normalizePortSurface(RECHORD_SURFACE),
  normalizePortSurface(RIFF_SURFACE),
  normalizePortSurface(SONORA_SURFACE),
];

export function registerPlayerSurface(surface: PlayerSurfaceDefinition): void {
  const index = PLAYER_SURFACES.findIndex((entry) => entry.id === surface.id);
  if (index >= 0) PLAYER_SURFACES[index] = surface;
  else PLAYER_SURFACES.push(surface);
}

export function normalizePlayerSurfaceId(id: string | undefined | null): string {
  const key = (id ?? "").trim().toLowerCase();
  if (!key || LEGACY_PLAYER_SURFACE_IDS.has(key)) return DEFAULT_PLAYER_SURFACE_ID;
  return PLAYER_SURFACES.some((surface) => surface.id === key) ? key : DEFAULT_PLAYER_SURFACE_ID;
}

export function getPlayerSurface(id: string | undefined | null): PlayerSurfaceDefinition {
  const normalized = normalizePlayerSurfaceId(id);
  return PLAYER_SURFACES.find((surface) => surface.id === normalized) ?? PLAYER_SURFACES[0];
}
