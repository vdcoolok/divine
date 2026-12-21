const DOT_DARK = {
  bg: "#0A0A0A",
  surface: "#1A1A1A",
  card: "#1A1A1A",
  text: "#F2F2EE",
  textSecondary: "#8C8C87",
  accent: "#F2F2EE",
  accentText: "#FF453A",
  onAccent: "#0A0A0A",
  border: "#262626",
  skeleton: "rgba(242,242,238,0.08)",
  switchOff: "#030303",
  recessed: "#030303",
  float: "#1C1C1C",
  knob: "#242424",
  panelDark: "#161616",
  shadowUp:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 8px 16px rgba(0,0,0,0.7)",
  shadowDn:
    "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
  shadowFloat:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 12px 26px rgba(0,0,0,0.8)",
  shadowKnob:
    "inset 0px 1px 0px rgba(255,255,255,0.12), 0px 3px 8px rgba(0,0,0,0.7)",
  shadowWell:
    "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
};

const DOT_LIGHT = {
  bg: "#F4F3EE",
  surface: "#FFFFFF",
  card: "#FFFFFF",
  text: "#141412",
  textSecondary: "#6D6C67",
  accent: "#141412",
  accentText: "#E5342A",
  onAccent: "#FFFFFF",
  border: "#D9D7CF",
  skeleton: "rgba(20,20,18,0.08)",
  switchOff: "#D7D5CD",
  recessed: "#E8E6DF",
  float: "#FFFFFF",
  knob: "#F7F6F2",
  panelDark: "#EFEEE8",
  shadowUp:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px rgba(20,20,18,0.10), 0px 8px 16px rgba(20,20,18,0.10)",
  shadowDn:
    "inset 0px 2px 5px rgba(20,20,18,0.13), inset 0px -1px 0px rgba(255,255,255,0.8)",
  shadowFloat:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px rgba(20,20,18,0.10), 0px 12px 26px rgba(20,20,18,0.16)",
  shadowKnob:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 3px 8px rgba(20,20,18,0.18)",
  shadowWell:
    "inset 0px 2px 5px rgba(20,20,18,0.16), inset 0px -1px 0px rgba(255,255,255,0.7)",
};

export interface ThemeSettings {
  theme?: string;
  theme_mode?: string;
  player_theme?: string;
  bg_blur?: string;
  compact_mode?: boolean;
}

export function resolveThemeMode(mode: string | undefined, theme: string | undefined): "dark" | "light" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  if (theme === "dot-light") return "light";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

export function applyTheme(settings?: ThemeSettings | null) {
  if (typeof document === "undefined") return;
  const rootEl = document.documentElement;
  const root = rootEl.style;
  const resolved = resolveThemeMode(settings?.theme_mode, settings?.theme);
  const palette = resolved === "light" ? DOT_LIGHT : DOT_DARK;
  root.setProperty("--bg", palette.bg);
  root.setProperty("--surface", palette.surface);
  root.setProperty("--text", palette.text);
  root.setProperty("--text-2", palette.textSecondary);
  root.setProperty("--accent", palette.accent);
  root.setProperty("--accent-red", palette.accentText);
  root.setProperty("--on-accent", palette.onAccent);
  root.setProperty("--border", palette.border);
  root.setProperty("--recessed", palette.recessed);
  root.setProperty("--float", palette.float);
  root.setProperty("--knob", palette.knob);
  root.setProperty("--panel-dark", palette.panelDark);
  root.setProperty("--shadow-up", palette.shadowUp);
  root.setProperty("--shadow-dn", palette.shadowDn);
  root.setProperty("--shadow-float", palette.shadowFloat);
  root.setProperty("--shadow-knob", palette.shadowKnob);
  root.setProperty("--shadow-well", palette.shadowWell);
  rootEl.dataset.themeMode = resolved;
  rootEl.dataset.theme = settings?.theme || "dot";
  rootEl.dataset.playerTheme = settings?.player_theme || "default";
  rootEl.dataset.bgBlur = settings?.bg_blur || "medium";
  rootEl.dataset.compact = settings?.compact_mode ? "on" : "off";
  rootEl.style.colorScheme = resolved;
}
