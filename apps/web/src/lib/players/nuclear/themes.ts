import type { NuclearAdvancedTheme, NuclearThemeVars } from './types';

export interface NuclearBasicTheme {
  id: string;
  name: string;
  palette: [string, string, string, string];
}

export const NUCLEAR_DEFAULT_THEME_ID = 'nuclear:default';

export const NUCLEAR_BASIC_THEMES: NuclearBasicTheme[] = [
  {
    id: 'nuclear:default',
    name: 'Default',
    palette: ['oklch(0.8 0.12 5)', 'oklch(0.92 0.036 7)', 'oklch(0.5 0.1 5)', 'oklch(0.22 0.03 5)'],
  },
  {
    id: 'nuclear:aurora',
    name: 'Aurora',
    palette: ['oklch(0.74 0.15 305)', 'oklch(0.98 0.01 340)', 'oklch(0.62 0.11 305)', 'oklch(0.22 0.03 305)'],
  },
  {
    id: 'nuclear:ember',
    name: 'Ember',
    palette: ['oklch(0.76 0.14 30)', 'oklch(0.97 0.02 70)', 'oklch(0.64 0.1 30)', 'oklch(0.22 0.03 20)'],
  },
  {
    id: 'nuclear:lagoon',
    name: 'Lagoon',
    palette: ['oklch(0.67 0.16 205)', 'oklch(0.985 0.018 210)', 'oklch(0.55 0.12 205)', 'oklch(0.2 0.025 205)'],
  },
  {
    id: 'nuclear:arctic-moss',
    name: 'Arctic Moss',
    palette: ['oklch(0.7 0.12 175)', 'oklch(0.97 0.008 200)', 'oklch(0.58 0.09 175)', 'oklch(0.2 0.02 175)'],
  },
];

export const NUCLEAR_BASIC_THEME_IDS = NUCLEAR_BASIC_THEMES.map((theme) => theme.id);

/** Themeable groups from packages/tailwind-config/global.css and utilities.css. */
export const NUCLEAR_ADVANCED_VAR_GROUPS: Record<string, string[]> = {
  surfaces: [
    'background',
    'foreground',
    'muted',
    'muted-foreground',
    'card',
    'card-foreground',
    'popover',
    'popover-foreground',
    'input',
    'input-foreground',
    'primary',
    'primary-foreground',
    'border',
    'border-width',
    'ring',
    'overlay',
  ],
  accents: [
    'accent-green',
    'accent-yellow',
    'accent-purple',
    'accent-blue',
    'accent-orange',
    'accent-cyan',
    'accent-red',
    'accent-green-foreground',
    'accent-yellow-foreground',
    'accent-purple-foreground',
    'accent-blue-foreground',
    'accent-orange-foreground',
    'accent-cyan-foreground',
    'accent-red-foreground',
  ],
  bars: [
    'topbar',
    'topbar-foreground',
    'topbar-gradient',
    'bottombar',
    'bottombar-foreground',
    'bottombar-gradient',
    'sidebar-left',
    'sidebar-left-foreground',
    'sidebar-left-gradient',
    'sidebar-right',
    'sidebar-right-foreground',
    'sidebar-right-gradient',
  ],
  seekbar: ['seekbar', 'seekbar-foreground', 'seekbar-gradient', 'seekbar-track', 'seekbar-track-foreground', 'seekbar-track-gradient'],
  gradients: [
    'background-gradient',
    'muted-gradient',
    'card-gradient',
    'popover-gradient',
    'input-gradient',
    'primary-gradient',
    'accent-green-gradient',
    'accent-yellow-gradient',
    'accent-purple-gradient',
    'accent-blue-gradient',
    'accent-orange-gradient',
    'accent-cyan-gradient',
    'accent-red-gradient',
  ],
  wallpaper: ['wallpaper'],
  typography: [
    'font-size-base',
    'font-family',
    'default-font-family',
    'font-family-heading',
    'font-family-mono',
    'font-weight-normal',
    'font-weight-bold',
    'font-weight-extra-bold',
  ],
  shape: ['radius-sm', 'radius-md', 'radius-lg', 'shadow-color', 'shadow-x', 'shadow-y', 'shadow-blur'],
};

export const NUCLEAR_ALL_ADVANCED_VARS = Object.values(NUCLEAR_ADVANCED_VAR_GROUPS).flat();

const VAR_KEY_RE = /^[a-z0-9][a-z0-9-]*$/;
const VAR_VALUE_RE = /^[^{};]+$/;

function sanitizeVars(input: unknown, label: string): NuclearThemeVars {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`${label} must be an object of CSS variable names to values.`);
  }
  const out: NuclearThemeVars = {};
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const key = rawKey.startsWith('--') ? rawKey.slice(2) : rawKey;
    if (!VAR_KEY_RE.test(key)) {
      throw new Error(`Invalid variable name "${rawKey}". Use lowercase CSS custom property names without leading --.`);
    }
    if (typeof rawValue !== 'string' || rawValue.length === 0 || !VAR_VALUE_RE.test(rawValue)) {
      throw new Error(`Invalid value for "${rawKey}". Values must be non-empty strings without {, }, or ;.`);
    }
    out[key] = rawValue;
  }
  return out;
}

export function normalizeAdvancedTheme(input: unknown): NuclearAdvancedTheme {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Advanced theme must be a JSON object.');
  }
  const raw = input as Record<string, unknown>;
  if (raw.version !== 2) throw new Error('Advanced theme version must be 2.');
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    throw new Error('Advanced theme requires a non-empty name.');
  }
  let palette: [string, string, string, string] | undefined;
  if (raw.palette !== undefined) {
    if (!Array.isArray(raw.palette) || raw.palette.length !== 4 || raw.palette.some((entry) => typeof entry !== 'string')) {
      throw new Error('palette must be a tuple of four colour strings.');
    }
    palette = raw.palette as [string, string, string, string];
  }
  return {
    version: 2,
    name: raw.name,
    author: typeof raw.author === 'string' ? raw.author : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((entry): entry is string => typeof entry === 'string') : undefined,
    palette,
    vars: Object.keys(sanitizeVars(raw.vars, 'vars')).length > 0 ? sanitizeVars(raw.vars, 'vars') : undefined,
    dark: Object.keys(sanitizeVars(raw.dark, 'dark')).length > 0 ? sanitizeVars(raw.dark, 'dark') : undefined,
  };
}

export function parseAdvancedThemeJson(text: string): NuclearAdvancedTheme {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return normalizeAdvancedTheme(parsed);
}

export function advancedThemeVars(theme: NuclearAdvancedTheme | null | undefined, dark: boolean): NuclearThemeVars {
  if (!theme) return {};
  return {
    ...(theme.vars ?? {}),
    ...(dark ? theme.dark ?? {} : {}),
  };
}

export function varsToStyle(vars: NuclearThemeVars): string {
  return Object.entries(vars)
    .filter(([key, value]) => VAR_KEY_RE.test(key.replace(/^--/, '')) && typeof value === 'string' && value.length > 0)
    .map(([key, value]) => `${key.startsWith('--') ? key : `--${key}`}: ${value}`)
    .join('; ');
}

export function advancedThemeJsonTemplate(): string {
  return JSON.stringify(
    {
      version: 2,
      name: 'My Theme',
      author: 'You',
      description: 'Nuclear advanced theme',
      palette: ['oklch(0.8 0.12 5)', 'oklch(0.92 0.036 7)', 'oklch(0.5 0.1 5)', 'oklch(0.22 0.03 5)'],
      vars: {
        background: 'oklch(0.96 0.02 70)',
        primary: 'oklch(0.76 0.14 30)',
      },
      dark: {
        background: 'oklch(0.22 0.03 20)',
        primary: 'oklch(0.64 0.1 30)',
      },
    },
    null,
    2,
  );
}
