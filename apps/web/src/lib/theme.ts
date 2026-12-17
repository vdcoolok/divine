//! Theme engine for Divine: CSS custom properties + JSON theme definitions.

const browser = typeof window !== "undefined";

export type ThemeId = "dot" | "pop" | "material" | "dark" | "light";
export type BlurLevel = "none" | "light" | "medium" | "heavy";

export interface Theme {
  id: ThemeId;
  name: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  pattern: "dots" | "grid" | "none";
}

export const THEMES: Record<ThemeId, Theme> = {
  dot: {
    id: "dot",
    name: "Dotted",
    accent: "#6366f1",
    bg: "#0f172a",
    surface: "#1e293b",
    text: "#f8fafc",
    textMuted: "#94a3b8",
    border: "#334155",
    pattern: "dots",
  },
  pop: {
    id: "pop",
    name: "Pop",
    accent: "#ef4444",
    bg: "#ffffff",
    surface: "#f8fafc",
    text: "#0f172a",
    textMuted: "#64748b",
    border: "#e2e8f0",
    pattern: "grid",
  },
  material: {
    id: "material",
    name: "Material",
    accent: "#3b82f6",
    bg: "#fafafa",
    surface: "#ffffff",
    text: "#1a1a1a",
    textMuted: "#666666",
    border: "#e0e0e0",
    pattern: "none",
  },
  dark: {
    id: "dark",
    name: "Dark",
    accent: "#8b5cf6",
    bg: "#0a0a0a",
    surface: "#1a1a1a",
    text: "#ffffff",
    textMuted: "#a0a0a0",
    border: "#333333",
    pattern: "dots",
  },
  light: {
    id: "light",
    name: "Light",
    accent: "#2563eb",
    bg: "#ffffff",
    surface: "#f5f5f5",
    text: "#000000",
    textMuted: "#666666",
    border: "#dddddd",
    pattern: "grid",
  },
};

export const BLUR_RADIUS: Record<BlurLevel, number> = {
  none: 0,
  light: 30,
  medium: 60,
  heavy: 100,
};

export function applyTheme(theme: Theme, blur: BlurLevel) {
  if (!browser) return;
  const root = document.documentElement;
  root.style.setProperty("--theme-accent", theme.accent);
  root.style.setProperty("--theme-bg", theme.bg);
  root.style.setProperty("--theme-surface", theme.surface);
  root.style.setProperty("--theme-text", theme.text);
  root.style.setProperty("--theme-text-muted", theme.textMuted);
  root.style.setProperty("--theme-border", theme.border);
  root.style.setProperty("--theme-pattern", theme.pattern);
  root.style.setProperty("--theme-blur-radius", BLUR_RADIUS[blur].toString());
  root.style.setProperty("--theme-blur", blur === "none" ? "none" : "blur");
}
