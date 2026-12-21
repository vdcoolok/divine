// Sonora theme system — ported from crates/ui/src/theme.rs, crates/ui/src/visualizer.rs and assets/themes/**/*.json.
// Palette tokens use the exact 31 colour keys from Sonora's bundled theme JSON files.

export interface SonoraPalette {
  background: string;
  foreground: string;
  border: string;
  muted: string;
  overlay: string;
  overlay_foreground: string;
  muted_foreground: string;
  secondary: string;
  secondary_hover: string;
  secondary_active: string;
  primary: string;
  primary_foreground: string;
  primary_hover: string;
  danger: string;
  danger_foreground: string;
  danger_hover: string;
  popover: string;
  popover_foreground: string;
  progress_bar: string;
  selection: string;
  sidebar: string;
  sidebar_accent: string;
  sidebar_border: string;
  title_bar_border: string;
  table_head: string;
  table_head_foreground: string;
  table_row_border: string;
  table_hover: string;
  table_active: string;
  table_active_border: string;
  status_error?: string;
  status_success?: string;
  status_warning?: string;
  status_info?: string;
  [key: string]: string | undefined;
}

export interface SonoraThemeDefinition {
  id: string;
  name: string;
  author: string;
  version: number;
  palette: SonoraPalette;
}

export interface SonoraResolvedTheme {
  palette: SonoraPalette;
  radius: number;
  fontSize: number;
  dark: boolean;
}

export const SONORA_DEFAULT_DARK_PALETTE: SonoraPalette = {
  background: '#0b0b0b',
  foreground: '#fafafa',
  border: '#50505066',
  muted: '#262626',
  overlay: '#0000008c',
  overlay_foreground: '#fafafa',
  muted_foreground: '#919191',
  secondary: '#171717',
  secondary_hover: '#36363666',
  secondary_active: '#4d4d4d66',
  primary: '#fafafa',
  primary_foreground: '#171717',
  primary_hover: '#e5e5e5b3',
  danger: '#7f1d1d',
  danger_foreground: '#fef2f2',
  danger_hover: '#8b2020b3',
  popover: '#141414',
  popover_foreground: '#fafafa',
  progress_bar: '#f5f5f5',
  selection: '#1d4ed8',
  sidebar: '#070707',
  sidebar_accent: '#50505066',
  sidebar_border: '#181818',
  title_bar_border: '#262626',
  table_head: '#171717cc',
  table_head_foreground: '#8a8a8a',
  table_row_border: '#262626b3',
  table_hover: '#50505033',
  table_active: '#1e40af33',
  table_active_border: '#1d4ed8',
  status_error: '#ff6369',
  status_success: '#4ade80',
  status_warning: '#fbbf24',
  status_info: '#60a5fa',
};

export const SONORA_DEFAULT_LIGHT_PALETTE: SonoraPalette = {
  background: '#fafafa',
  foreground: '#171717',
  border: '#9b9b9b66',
  muted: '#e5e5e5',
  overlay: '#0000008c',
  overlay_foreground: '#fafafa',
  muted_foreground: '#5e5e5e',
  secondary: '#f5f5f5',
  secondary_hover: '#d5d5d566',
  secondary_active: '#b7b7b766',
  primary: '#171717',
  primary_foreground: '#fafafa',
  primary_hover: '#262626b3',
  danger: '#b91c1c',
  danger_foreground: '#fef2f2',
  danger_hover: '#991b1bc1',
  popover: '#ffffff',
  popover_foreground: '#171717',
  progress_bar: '#262626',
  selection: '#2563eb',
  sidebar: '#ededed',
  sidebar_accent: '#cdcdcd66',
  sidebar_border: '#e4e4e4',
  title_bar_border: '#d4d4d4',
  table_head: '#f5f5f5e6',
  table_head_foreground: '#666666',
  table_row_border: '#d4d4d4b3',
  table_hover: '#cdcdcd33',
  table_active: '#2563eb1f',
  table_active_border: '#2563eb',
  status_error: '#dc2626',
  status_success: '#16a34a',
  status_warning: '#d97706',
  status_info: '#2563eb',
};

export const SONORA_DEFAULT_THEME_ID = 'dark';
export const SONORA_DEFAULT_RADIUS = 6;
export const SONORA_DEFAULT_FONT_SIZE = 14;

export const SONORA_BUNDLED_THEMES: SonoraThemeDefinition[] = [
  {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    author: "Catppuccin",
    version: 1,
    palette: {"background":"#eff1f5","foreground":"#484b64","border":"#acb0be66","muted":"#ced2db","overlay":"#0000008c","overlay_foreground":"#eff1f5","muted_foreground":"#53556d","secondary":"#e6e9ef","secondary_hover":"#ccd0da66","secondary_active":"#bcc0cc66","primary":"#8839ef","primary_foreground":"#eff1f5","primary_hover":"#7430cbd5","danger":"#d20f39","danger_foreground":"#eff1f5","danger_hover":"#b20d30c6","popover":"#eff1f5","popover_foreground":"#484b64","progress_bar":"#8839ef","selection":"#8839ef","sidebar":"#e6e9ef","sidebar_accent":"#bcc0cc66","sidebar_border":"#ccd0da","title_bar_border":"#ccd0da","table_head":"#e6e9efe6","table_head_foreground":"#5c5f77","table_row_border":"#ccd0dab3","table_hover":"#ccd0da66","table_active":"#8839ef33","table_active_border":"#8839ef","status_error":"#d20f39","status_success":"#3f9e2a","status_warning":"#c27b19","status_info":"#1e66f5"} as SonoraPalette,
  },
  {
    id: "catppuccin-frappe",
    name: "Catppuccin Frappé",
    author: "Catppuccin",
    version: 1,
    palette: {"background":"#303446","foreground":"#c6d0f5","border":"#62688066","muted":"#494e63","overlay":"#0000008c","overlay_foreground":"#c6d0f5","muted_foreground":"#b5bfe2","secondary":"#414559","secondary_hover":"#51576d66","secondary_active":"#62688066","primary":"#ca9ee6","primary_foreground":"#232634","primary_hover":"#d7b6ecb3","danger":"#e78284","danger_foreground":"#232634","danger_hover":"#eda1a3b5","popover":"#292c3c","popover_foreground":"#c6d0f5","progress_bar":"#ca9ee6","selection":"#ca9ee6","sidebar":"#292c3c","sidebar_accent":"#62688066","sidebar_border":"#414559","title_bar_border":"#414559","table_head":"#292c3ce6","table_head_foreground":"#949cbb","table_row_border":"#414559b3","table_hover":"#51576d66","table_active":"#ca9ee633","table_active_border":"#ca9ee6"} as SonoraPalette,
  },
  {
    id: "catppuccin-macchiato",
    name: "Catppuccin Macchiato",
    author: "Catppuccin",
    version: 1,
    palette: {"background":"#24273a","foreground":"#cad3f5","border":"#5b607866","muted":"#3f4258","overlay":"#0000008c","overlay_foreground":"#cad3f5","muted_foreground":"#a6afcd","secondary":"#363a4f","secondary_hover":"#494d6466","secondary_active":"#5b607866","primary":"#c6a0f6","primary_foreground":"#181926","primary_hover":"#d4b8f8b3","danger":"#ed8796","danger_foreground":"#181926","danger_hover":"#f2a5b0b3","popover":"#1e2030","popover_foreground":"#cad3f5","progress_bar":"#c6a0f6","selection":"#c6a0f6","sidebar":"#1e2030","sidebar_accent":"#5b607866","sidebar_border":"#363a4f","title_bar_border":"#363a4f","table_head":"#1e2030e6","table_head_foreground":"#939ab7","table_row_border":"#363a4fb3","table_hover":"#494d6466","table_active":"#c6a0f633","table_active_border":"#c6a0f6"} as SonoraPalette,
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    author: "Catppuccin",
    version: 1,
    palette: {"background":"#1e1e2e","foreground":"#cdd6f4","border":"#585b7066","muted":"#3f4153","overlay":"#0000008c","overlay_foreground":"#cdd6f4","muted_foreground":"#a6adc8","secondary":"#313244","secondary_hover":"#45475a66","secondary_active":"#585b7066","primary":"#cba6f7","primary_foreground":"#11111b","primary_hover":"#d8bcf9b3","danger":"#f38ba8","danger_foreground":"#11111b","danger_hover":"#f6a8beb3","popover":"#181825","popover_foreground":"#cdd6f4","progress_bar":"#cba6f7","selection":"#cba6f7","sidebar":"#181825","sidebar_accent":"#585b7066","sidebar_border":"#313244","title_bar_border":"#313244","table_head":"#181825e6","table_head_foreground":"#9399b2","table_row_border":"#313244b3","table_hover":"#45475a66","table_active":"#cba6f733","table_active_border":"#cba6f7"} as SonoraPalette,
  },
  {
    id: "rose-pine-dawn",
    name: "Rosé Pine Dawn",
    author: "Rosé Pine",
    version: 1,
    palette: {"background":"#faf4ed","foreground":"#514c71","border":"#cecacd66","muted":"#dfdad9","overlay":"#0000008c","overlay_foreground":"#faf4ed","muted_foreground":"#5d5976","secondary":"#fffaf3","secondary_hover":"#dfdad966","secondary_active":"#cecacd66","primary":"#82699e","primary_foreground":"#fffaf3","primary_hover":"#675779d9","danger":"#af5971","danger_foreground":"#fffaf3","danger_hover":"#894b5dd9","popover":"#f2e9e1","popover_foreground":"#514c71","progress_bar":"#907aa9","selection":"#907aa9","sidebar":"#f2e9e1","sidebar_accent":"#cecacd66","sidebar_border":"#dfdad9","title_bar_border":"#dfdad9","table_head":"#fffaf3e6","table_head_foreground":"#67637f","table_row_border":"#dfdad9b3","table_hover":"#dfdad966","table_active":"#907aa933","table_active_border":"#907aa9","status_error":"#b4637a","status_success":"#286983","status_warning":"#be7614","status_info":"#538f9a"} as SonoraPalette,
  },
  {
    id: "rose-pine-main",
    name: "Rosé Pine Main",
    author: "Rosé Pine",
    version: 1,
    palette: {"background":"#191724","foreground":"#e0def4","border":"#524f6766","muted":"#383549","overlay":"#0000008c","overlay_foreground":"#e0def4","muted_foreground":"#aeacc3","secondary":"#1f1d2e","secondary_hover":"#403d5266","secondary_active":"#524f6766","primary":"#c4a7e7","primary_foreground":"#191724","primary_hover":"#d3bdedb3","danger":"#eb6f92","danger_foreground":"#191724","danger_hover":"#f093adb3","popover":"#26233a","popover_foreground":"#e0def4","progress_bar":"#c4a7e7","selection":"#c4a7e7","sidebar":"#16141f","sidebar_accent":"#524f6766","sidebar_border":"#403d52","title_bar_border":"#403d52","table_head":"#1f1d2ee6","table_head_foreground":"#908caa","table_row_border":"#403d52b3","table_hover":"#403d5266","table_active":"#c4a7e733","table_active_border":"#c4a7e7"} as SonoraPalette,
  },
  {
    id: "rose-pine-moon",
    name: "Rosé Pine Moon",
    author: "Rosé Pine",
    version: 1,
    palette: {"background":"#232136","foreground":"#eeedf9","border":"#56526e66","muted":"#403d56","overlay":"#0000008c","overlay_foreground":"#e0def4","muted_foreground":"#c4c2d3","secondary":"#2a273f","secondary_hover":"#44415a66","secondary_active":"#56526e66","primary":"#c4a7e7","primary_foreground":"#232136","primary_hover":"#d3bdedb3","danger":"#eb6f92","danger_foreground":"#232136","danger_hover":"#f093adbd","popover":"#393552","popover_foreground":"#eeedf9","progress_bar":"#c4a7e7","selection":"#c4a7e7","sidebar":"#1f1d30","sidebar_accent":"#56526e66","sidebar_border":"#44415a","title_bar_border":"#44415a","table_head":"#2a273fe6","table_head_foreground":"#908caa","table_row_border":"#44415ab3","table_hover":"#44415a66","table_active":"#c4a7e733","table_active_border":"#c4a7e7"} as SonoraPalette,
  },
  {
    id: "gruvbox-light",
    name: "Gruvbox Light",
    author: "Pavel Pertsev",
    version: 1,
    palette: {"background":"#fbf1c7","foreground":"#3c3836","border":"#a8998466","muted":"#ebdbb2","overlay":"#0000008c","overlay_foreground":"#ebdbb2","muted_foreground":"#5b524b","secondary":"#f2e5bc","secondary_hover":"#d5c4a166","secondary_active":"#bdae9366","primary":"#af3a03","primary_foreground":"#fbf1c7","primary_hover":"#953103cc","danger":"#9d0006","danger_foreground":"#fbf1c7","danger_hover":"#850005b3","popover":"#fbf1c7","popover_foreground":"#3c3836","progress_bar":"#af3a03","selection":"#af3a03","sidebar":"#f2e5bc","sidebar_accent":"#bdae9366","sidebar_border":"#d5c4a1","title_bar_border":"#d5c4a1","table_head":"#f2e5bce6","table_head_foreground":"#665c54","table_row_border":"#d5c4a1b3","table_hover":"#d5c4a166","table_active":"#af3a0333","table_active_border":"#af3a03","status_error":"#9d0006","status_success":"#79740e","status_warning":"#b57614","status_info":"#076678"} as SonoraPalette,
  },
  {
    id: "gruvbox-light-hard",
    name: "Gruvbox Light Hard",
    author: "Pavel Pertsev",
    version: 1,
    palette: {"background":"#f9f5d7","foreground":"#3c3836","border":"#a8998466","muted":"#ebdbb2","overlay":"#0000008c","overlay_foreground":"#ebdbb2","muted_foreground":"#5b524c","secondary":"#f2e5bc","secondary_hover":"#d5c4a166","secondary_active":"#bdae9366","primary":"#af3a03","primary_foreground":"#f9f5d7","primary_hover":"#953103c9","danger":"#9d0006","danger_foreground":"#f9f5d7","danger_hover":"#850005b3","popover":"#f9f5d7","popover_foreground":"#3c3836","progress_bar":"#af3a03","selection":"#af3a03","sidebar":"#f2e5bc","sidebar_accent":"#bdae9366","sidebar_border":"#d5c4a1","title_bar_border":"#d5c4a1","table_head":"#f2e5bce6","table_head_foreground":"#665c54","table_row_border":"#d5c4a1b3","table_hover":"#d5c4a166","table_active":"#af3a0333","table_active_border":"#af3a03","status_error":"#9d0006","status_success":"#79740e","status_warning":"#b57614","status_info":"#076678"} as SonoraPalette,
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    author: "Pavel Pertsev",
    version: 1,
    palette: {"background":"#282828","foreground":"#ebdbb2","border":"#665c5466","muted":"#3c3836","overlay":"#0000008c","overlay_foreground":"#ebdbb2","muted_foreground":"#c0b197","secondary":"#32302f","secondary_hover":"#50494566","secondary_active":"#665c5466","primary":"#fe8019","primary_foreground":"#282828","primary_hover":"#fea052b9","danger":"#fb4934","danger_foreground":"#1d2021","danger_hover":"#fc7667cc","popover":"#32302f","popover_foreground":"#ebdbb2","progress_bar":"#fe8019","selection":"#fe8019","sidebar":"#1d2021","sidebar_accent":"#665c5466","sidebar_border":"#3c3836","title_bar_border":"#3c3836","table_head":"#282828e6","table_head_foreground":"#a89984","table_row_border":"#3c3836b3","table_hover":"#50494566","table_active":"#fe801933","table_active_border":"#fe8019"} as SonoraPalette,
  },
  {
    id: "gruvbox-dark-hard",
    name: "Gruvbox Dark Hard",
    author: "Pavel Pertsev",
    version: 1,
    palette: {"background":"#1d2021","foreground":"#ebdbb2","border":"#665c5466","muted":"#3b3735","overlay":"#0000008c","overlay_foreground":"#ebdbb2","muted_foreground":"#b5a893","secondary":"#282828","secondary_hover":"#50494566","secondary_active":"#665c5457","primary":"#fe8019","primary_foreground":"#1d2021","primary_hover":"#fea052b3","danger":"#fb4934","danger_foreground":"#1d2021","danger_hover":"#fc7667cf","popover":"#282828","popover_foreground":"#ebdbb2","progress_bar":"#fe8019","selection":"#fe8019","sidebar":"#141617","sidebar_accent":"#665c5466","sidebar_border":"#3c3836","title_bar_border":"#3c3836","table_head":"#1d2021e6","table_head_foreground":"#a89984","table_row_border":"#3c3836b3","table_hover":"#50494566","table_active":"#fe801933","table_active_border":"#fe8019"} as SonoraPalette,
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    author: "Ethan Schoonover",
    version: 1,
    palette: {"background":"#fdf6e3","foreground":"#405055","border":"#93a1a166","muted":"#dcdacb","overlay":"#0000008c","overlay_foreground":"#fdf6e3","muted_foreground":"#4b5b60","secondary":"#eee8d5","secondary_hover":"#93a1a133","secondary_active":"#83949636","primary":"#2076b2","primary_foreground":"#fdf6e3","primary_hover":"#1b6597df","danger":"#da2825","danger_foreground":"#fdf6e3","danger_hover":"#bb2a28dc","popover":"#fdf6e3","popover_foreground":"#405055","progress_bar":"#268bd2","selection":"#268bd2","sidebar":"#eee8d5","sidebar_accent":"#93a1a155","sidebar_border":"#e4ddc8","title_bar_border":"#eee8d5","table_head":"#eee8d5e6","table_head_foreground":"#55676d","table_row_border":"#eee8d5b3","table_hover":"#93a1a13f","table_active":"#268bd22d","table_active_border":"#268bd2","status_error":"#dc322f","status_success":"#849800","status_warning":"#b48800","status_info":"#268bd2"} as SonoraPalette,
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    author: "Ethan Schoonover",
    version: 1,
    palette: {"background":"#002b36","foreground":"#b2bcbc","border":"#586e7566","muted":"#163f49","overlay":"#0000008c","overlay_foreground":"#eee8d5","muted_foreground":"#a0acac","secondary":"#073642","secondary_hover":"#586e7533","secondary_active":"#657b8333","primary":"#268bd2","primary_foreground":"#00212b","primary_hover":"#5ca8ddc4","danger":"#da2825","danger_foreground":"#fdf6e3","danger_hover":"#e56563b3","popover":"#073642","popover_foreground":"#b2bcbc","progress_bar":"#268bd2","selection":"#268bd2","sidebar":"#00212b","sidebar_accent":"#586e7553","sidebar_border":"#073642","title_bar_border":"#073642","table_head":"#002b36e6","table_head_foreground":"#839496","table_row_border":"#073642b3","table_hover":"#586e753d","table_active":"#268bd22a","table_active_border":"#268bd2"} as SonoraPalette,
  },
  {
    id: "nord",
    name: "Nord",
    author: "Arctic Ice Studio",
    version: 1,
    palette: {"background":"#2e3440","foreground":"#edf0f5","border":"#4c566a66","muted":"#434c5e","overlay":"#0000008c","overlay_foreground":"#eceff4","muted_foreground":"#cbd0d8","secondary":"#3b4252","secondary_hover":"#4c566a66","secondary_active":"#616a7d66","primary":"#88c0d0","primary_foreground":"#2e3440","primary_hover":"#a6d0dcb3","danger":"#bf616a","danger_foreground":"#0b0b0b","danger_hover":"#cf888fb3","popover":"#3b4252","popover_foreground":"#edf0f5","progress_bar":"#88c0d0","selection":"#88c0d0","sidebar":"#272c36","sidebar_accent":"#4c566a66","sidebar_border":"#3b4252","title_bar_border":"#3b4252","table_head":"#2e3440e6","table_head_foreground":"#a0a8b6","table_row_border":"#3b4252b3","table_hover":"#4c566a66","table_active":"#88c0d033","table_active_border":"#88c0d0"} as SonoraPalette,
  },
  {
    id: "dracula",
    name: "Dracula",
    author: "Dracula Theme",
    version: 1,
    palette: {"background":"#282a36","foreground":"#f8f8f2","border":"#6272a466","muted":"#44475a","overlay":"#0000008c","overlay_foreground":"#f8f8f2","muted_foreground":"#b4bccf","secondary":"#343746","secondary_hover":"#44475a66","secondary_active":"#6272a466","primary":"#bd93f9","primary_foreground":"#282a36","primary_hover":"#ceaefab8","danger":"#ff5555","danger_foreground":"#282a36","danger_hover":"#ff8080d7","popover":"#21222c","popover_foreground":"#f8f8f2","progress_bar":"#bd93f9","selection":"#bd93f9","sidebar":"#21222c","sidebar_accent":"#6272a466","sidebar_border":"#343746","title_bar_border":"#343746","table_head":"#21222ce6","table_head_foreground":"#b4bccf","table_row_border":"#343746b3","table_hover":"#44475a66","table_active":"#bd93f933","table_active_border":"#bd93f9"} as SonoraPalette,
  },
];

export const SONORA_THEME_IDS = ['dark', 'light', ...SONORA_BUNDLED_THEMES.map((theme) => theme.id)];

export function findSonoraBundledTheme(id: string): SonoraThemeDefinition | undefined {
  return SONORA_BUNDLED_THEMES.find((theme) => theme.id === id);
}

export const SONORA_ROUNDING_RADII: Record<string, number> = {
  square: 0,
  subtle: 6,
  rounded: 10,
  round: 20,
};

// Adaptive tint constants (crates/ui/src/theme.rs).
export const SONORA_ADAPTIVE = {
  SURFACE_TINT: 0.5,
  BORDER_TINT: 0.4,
  TEXT_TINT: 0.12,
  MAX_WASH_SATURATION: 0.7,
  MIN_ACCENT_SATURATION: 0.6,
  MAX_ACCENT_SATURATION: 0.85,
  READABLE: 4.5,
  LEGIBLE_DISTANCE: 0.34,
  NEUTRAL_PIVOT: 0.5,
} as const;

// See-through floors (crates/ui/src/theme.rs).
export const SONORA_SEE_THROUGH = {
  SURFACE_FLOOR: 0.2,
  HEADER_FLOOR: 0.15,
  EDGE_FLOOR: 0.2,
  SURFACE_WEIGHT: 0.68,
  HEADER_WEIGHT: 0.5,
  CLEAR_RAMP: 0.1,
  MAX_TRANSPARENCY: 1,
  BACKDROP_TRANSPARENCY: 0.15,
} as const;

export const SONORA_LIMITS = {
  MIN_FONT: 10,
  MAX_FONT: 24,
  MIN_INTERFACE_SCALE: 0.5,
  MAX_INTERFACE_SCALE: 2,
  SCALE_STEP: 0.1,
  MIN_LYRICS_SCALE: 0.6,
  MAX_LYRICS_SCALE: 2,
  DEFAULT_LYRICS_SCALE: 1,
} as const;

// Breakpoints (crates/ui/src/layout.rs).
export const SONORA_BREAKPOINTS = {
  snug: 420,
  roomy: 620,
  wide: 740,
  vast: 1180,
  grand: 1440,
} as const;

/** Convert #rrggbb / #rrggbbaa to [r,g,b,a] with 0..1 channels. */
export function parseHexColor(value: string): [number, number, number, number] | null {
  const hex = value.trim().replace(/^#/, '');
  if (hex.length !== 6 && hex.length !== 8) return null;
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return [r, g, b, a];
}

export function toHexColor(r: number, g: number, b: number, a = 1): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  const base = `#${c(r)}${c(g)}${c(b)}`;
  return a < 0.999 ? `${base}${c(a)}` : base;
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  if (!ca || !cb) return a;
  const k = Math.min(1, Math.max(0, t));
  return toHexColor(
    ca[0] + (cb[0] - ca[0]) * k,
    ca[1] + (cb[1] - ca[1]) * k,
    ca[2] + (cb[2] - ca[2]) * k,
    ca[3] + (cb[3] - ca[3]) * k,
  );
}

export function withAlpha(color: string, alpha: number): string {
  const c = parseHexColor(color);
  if (!c) return color;
  return toHexColor(c[0], c[1], c[2], Math.min(1, Math.max(0, alpha)));
}

function relativeLuminance(hex: string): number {
  const c = parseHexColor(hex);
  if (!c) return 0;
  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

/** Raise a tint to the adaptive accent saturation window while keeping its hue. */
export function readableAccentFromTint(tintHex: string): string {
  const c = parseHexColor(tintHex);
  if (!c) return tintHex;
  const [h, s, l] = rgbToHsl(c[0], c[1], c[2]);
  const clampedS = Math.min(SONORA_ADAPTIVE.MAX_ACCENT_SATURATION, Math.max(SONORA_ADAPTIVE.MIN_ACCENT_SATURATION, s || SONORA_ADAPTIVE.MIN_ACCENT_SATURATION));
  void h;
  void l;
  return toHexColor(...hslToRgb(h, clampedS, l), c[3]);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [r + m, g + m, b + m];
}

const WASHED_FIELDS: Array<keyof SonoraPalette> = [
  'background',
  'secondary',
  'secondary_hover',
  'secondary_active',
  'muted',
  'popover',
  'sidebar',
  'sidebar_accent',
  'table_head',
  'table_hover',
];

/** Port of Theme::tinted: wash surfaces toward the cover tint and clamp accent saturation. */
export function tintSonoraPalette(palette: SonoraPalette, tintHex: string): SonoraPalette {
  const out: SonoraPalette = { ...palette };
  for (const field of WASHED_FIELDS) {
    const current = palette[field];
    if (typeof current === 'string') {
      out[field] = mixHex(current, tintHex, SONORA_ADAPTIVE.SURFACE_TINT * 0.35);
    }
  }
  const accent = readableAccentFromTint(tintHex);
  out.primary = accent;
  out.progress_bar = accent;
  out.table_active_border = accent;
  out.selection = accent;
  return out;
}

export function resolveSonoraTheme(
  themeId: string,
  dark: boolean,
  rounding = 'rounded',
  fontSize = SONORA_DEFAULT_FONT_SIZE,
): SonoraResolvedTheme {
  let palette: SonoraPalette;
  if (themeId === 'dark') palette = SONORA_DEFAULT_DARK_PALETTE;
  else if (themeId === 'light') palette = SONORA_DEFAULT_LIGHT_PALETTE;
  else {
    const bundled = findSonoraBundledTheme(themeId);
    palette = bundled ? bundled.palette : dark ? SONORA_DEFAULT_DARK_PALETTE : SONORA_DEFAULT_LIGHT_PALETTE;
  }
  const radius = SONORA_ROUNDING_RADII[rounding] ?? SONORA_DEFAULT_RADIUS;
  return { palette, radius, fontSize, dark };
}

export function sonoraPaletteCssVars(theme: SonoraResolvedTheme): Record<string, string> {
  const p = theme.palette;
  return {
    '--sonora-bg': p.background,
    '--sonora-fg': p.foreground,
    '--sonora-border': p.border,
    '--sonora-muted': p.muted,
    '--sonora-overlay': p.overlay,
    '--sonora-overlay-fg': p.overlay_foreground,
    '--sonora-muted-fg': p.muted_foreground,
    '--sonora-secondary': p.secondary,
    '--sonora-secondary-hover': p.secondary_hover,
    '--sonora-secondary-active': p.secondary_active,
    '--sonora-primary': p.primary,
    '--sonora-primary-fg': p.primary_foreground,
    '--sonora-primary-hover': p.primary_hover,
    '--sonora-danger': p.danger,
    '--sonora-danger-fg': p.danger_foreground,
    '--sonora-danger-hover': p.danger_hover,
    '--sonora-popover': p.popover,
    '--sonora-popover-fg': p.popover_foreground,
    '--sonora-progress': p.progress_bar,
    '--sonora-selection': p.selection,
    '--sonora-sidebar': p.sidebar,
    '--sonora-sidebar-accent': p.sidebar_accent,
    '--sonora-sidebar-border': p.sidebar_border,
    '--sonora-titlebar-border': p.title_bar_border,
    '--sonora-table-head': p.table_head,
    '--sonora-table-head-fg': p.table_head_foreground,
    '--sonora-table-row-border': p.table_row_border,
    '--sonora-table-hover': p.table_hover,
    '--sonora-table-active': p.table_active,
    '--sonora-table-active-border': p.table_active_border,
    '--sonora-status-error': p.status_error ?? '#ff6369',
    '--sonora-status-success': p.status_success ?? '#4ade80',
    '--sonora-status-warning': p.status_warning ?? '#fbbf24',
    '--sonora-status-info': p.status_info ?? '#60a5fa',
    '--sonora-radius': `${theme.radius}px`,
    '--sonora-font-size': `${theme.fontSize}px`,
  };
}

export function sonoraCssVarString(theme: SonoraResolvedTheme): string {
  return Object.entries(sonoraPaletteCssVars(theme))
    .map(([key, value]) => `${key}: ${value}`)
    .join('; ');
}

export function sonoraSeeThroughOpacity(transparent: boolean, weight = SONORA_SEE_THROUGH.SURFACE_WEIGHT): number {
  if (!transparent) return 1;
  return Math.max(SONORA_SEE_THROUGH.SURFACE_FLOOR, weight);
}
