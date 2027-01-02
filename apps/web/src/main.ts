// App entry point for Divine.
// Uses Svelte 5 mount() which properly sets up the component effect context.

import { mount } from "svelte";
import App from "./App.svelte";
import TvApp from "./tv/TvApp.svelte";
import { installLogging } from "./lib/logger.ts";
import { applyTheme } from "./lib/theme.ts";
import { getGlassEngine } from "./components/liquid-glass/engine.ts";
import { prewarmSweep } from "./components/liquid-glass/glass-sweep.ts";
import "./fluid.css";
import "./tv/tv.css";

installLogging();
const warmGlass = () => {
  try {
    getGlassEngine()?.prepare();
    prewarmSweep();
  } catch {}
};

try {
  const cached = JSON.parse(localStorage.getItem("divine.theme.cache") || "null");
  if (cached) applyTheme(cached);
  else if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
    const saved = JSON.parse(localStorage.getItem("divine.settings.cache") || "null");
    if (saved) applyTheme(saved);
  }
} catch {}

function detectTvMode(): boolean {
  const params = new URLSearchParams(window.location.search);
  const flag = params.get("tv");
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  try {
    if ((window as any).DivineNative?.isTv?.() === true) return true;
  } catch {}
  const ua = navigator.userAgent || "";
  return /Android TV|GoogleTV|Google TV|Leanback|AFT[A-Z0-9]|BRAVIA|SmartTV|HbbTV|DivineTV/i.test(ua);
}

const isTv = detectTvMode();
const isAndroidNative =
  typeof (window as any).DivineNative === "object" || /Android/i.test(navigator.userAgent);
if (isTv) {
  document.documentElement.classList.add("tv-ui");
} else if (!isAndroidNative) {
  document.documentElement.classList.add("desktop-ui");
}

const target = document.getElementById("app");
if (target) {
  try {
    mount(isTv ? TvApp : App, { target });
    console.log(isTv ? "Divine: TV App mounted successfully" : "Divine: App mounted successfully");
    const splash = document.getElementById("boot-splash");
    if (splash) {
      const shownAt = performance.now();
      const dismiss = () => {
        if (!splash.isConnected) return;
        splash.classList.add("boot-splash-out");
        window.setTimeout(() => splash.remove(), 180);
      };
      const check = () => {
        if (!splash.isConnected) return;
        const ready = isTv
          ? !document.querySelector(".tv-boot") || performance.now() - shownAt > 1500
          : !document.querySelector(".app-boot") ||
            !!document.querySelector(".app-boot .home-loading-card") ||
            performance.now() - shownAt > 1500;
        if (ready) dismiss();
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }
    if (!isTv) window.setTimeout(warmGlass, 0);
  } catch (e) {
    document.getElementById("boot-splash")?.remove();
    console.error("Divine: mount failed:", e);
    const errMsg = e?.message ?? String(e);
    const errStack = e?.stack ? e.stack.split("\n").slice(0, 8).join("<br>") : "";
    target.innerHTML = `
      <div style="color:red;padding:20px;font-family:monospace;background:#2a1a1a;border:1px solid #ff4444;border-radius:8px;max-width:600px">
        <div style="font-weight:bold;margin-bottom:8px">Mount failed</div>
        <div style="margin-bottom:8px">${errMsg}</div>
        ${errStack ? `<div style="font-size:11px;color:#ff9999">${errStack}</div>` : ""}
      </div>
    `;
  }
} else {
  console.error("Divine: #app mount target not found");
}
