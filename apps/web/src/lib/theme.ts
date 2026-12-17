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
} as const;

const DOT_LOOK_DARK = {
  up: "#1A1A1A",
  upShadow:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 8px 16px rgba(0,0,0,0.7)",
  dn: "#030303",
  dnShadow: "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
  float: "#1C1C1C",
  floatShadow:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 12px 26px rgba(0,0,0,0.8)",
  onImage: "rgba(0,0,0,0.5)",
  panelDark: "#161616",
  knob: "#242424",
  knobShadow: "inset 0px 1px 0px rgba(255,255,255,0.12), 0px 3px 8px rgba(0,0,0,0.7)",
  well: "#030303",
  wellShadow: "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
} as const;

export function applyTheme() {
  if (typeof document === "undefined") return;
  const root = document.documentElement.style;
  root.setProperty("--bg", DOT_DARK.bg);
  root.setProperty("--surface", DOT_DARK.surface);
  root.setProperty("--text", DOT_DARK.text);
  root.setProperty("--text-2", DOT_DARK.textSecondary);
  root.setProperty("--accent", DOT_DARK.accent);
  root.setProperty("--accent-red", DOT_DARK.accentText);
  root.setProperty("--on-accent", DOT_DARK.onAccent);
  root.setProperty("--border", DOT_DARK.border);
  root.setProperty("--recessed", DOT_LOOK_DARK.dn);
  root.setProperty("--float", DOT_LOOK_DARK.float);
  root.setProperty("--knob", DOT_LOOK_DARK.knob);
  root.setProperty("--panel-dark", DOT_LOOK_DARK.panelDark);
  root.setProperty("--shadow-up", DOT_LOOK_DARK.upShadow);
  root.setProperty("--shadow-dn", DOT_LOOK_DARK.dnShadow);
  root.setProperty("--shadow-float", DOT_LOOK_DARK.floatShadow);
  root.setProperty("--shadow-knob", DOT_LOOK_DARK.knobShadow);
  root.setProperty("--shadow-well", DOT_LOOK_DARK.wellShadow);
}
