// Minimal CDP helper for the QA 3.1 harness (Node 26 global WebSocket).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launchChromium({
  width,
  height,
  dpr = 1,
  mobile = false,
  userAgent,
  profileDir,
  extraArgs = [],
}) {
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--hide-scrollbars",
    "--autoplay-policy=no-user-gesture-required",
    "--mute-audio",
    "--disable-features=TranslateUI",
    "--no-first-run",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    ...extraArgs,
    "about:blank",
  ];
  const proc = spawn("/usr/bin/chromium", args, { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => {
      reject(new Error("chromium devtools timeout: " + buf.slice(-600)));
    }, 30000);
    proc.stderr.on("data", (d) => {
      buf += d.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("chromium exited " + code + ": " + buf.slice(-600)));
    });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", (e) => rej(new Error("ws error " + (e?.message || ""))), {
      once: true,
    });
  });

  let nextId = 1;
  const pending = new Map();
  const eventHandlers = new Set();
  const events = [];
  const consoleErrors = [];
  const exceptions = [];

  ws.addEventListener("message", (ev) => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
    } catch {
      return;
    }
    if (msg.id != null) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params?.exceptionDetails;
      exceptions.push({
        text: d?.exception?.description || d?.text || "exception",
        url: d?.url || "",
        line: d?.lineNumber,
      });
    }
    if (msg.method === "Runtime.consoleAPICalled") {
      const type = msg.params?.type;
      if (type === "error") {
        const text = (msg.params?.args || [])
          .map((a) => a.value ?? a.description ?? a.unserializableValue ?? "")
          .join(" ");
        consoleErrors.push({ type, text: String(text).slice(0, 500) });
      }
    }
    for (const h of eventHandlers) {
      try {
        h(msg);
      } catch {
        /* listener errors must not break the CDP loop */
      }
    }
  });

  function send(method, params = {}, sessionId) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, method });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      try {
        ws.send(JSON.stringify(payload));
      } catch (e) {
        pending.delete(id);
        reject(e);
      }
    });
  }

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });

  const ssend = (method, params) => send(method, params, sessionId);

  await ssend("Page.enable");
  await ssend("Runtime.enable");
  await ssend("Network.enable");
  try {
    await ssend("Log.enable");
  } catch {
    /* Log domain is optional */
  }
  await ssend("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile,
    screenWidth: width,
    screenHeight: height,
  });
  if (userAgent) {
    await ssend("Emulation.setUserAgentOverride", {
      userAgent,
      platform: mobile ? "Linux armv8l" : "Linux x86_64",
      acceptLanguage: "en-US,en;q=0.9",
    });
  }

  const page = {
    events,
    consoleErrors,
    exceptions,
    send: ssend,
    onEvent(fn) {
      eventHandlers.add(fn);
      return () => eventHandlers.delete(fn);
    },
    async addInitScript(source) {
      await ssend("Page.addScriptToEvaluateOnNewDocument", { source });
    },
    async setBlockedURLs(urls) {
      await ssend("Network.setBlockedURLs", { urls });
    },
    async evaluate(expression, { awaitPromise = true, timeout = 30000 } = {}) {
      const res = await Promise.race([
        ssend("Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise,
          userGesture: true,
          timeout,
        }),
        sleep(timeout + 2000).then(() => {
          throw new Error("evaluate timeout: " + expression.slice(0, 120));
        }),
      ]);
      if (res?.exceptionDetails) {
        const d = res.exceptionDetails;
        throw new Error(
          "evaluate exception: " + (d.exception?.description || d.text || JSON.stringify(d)),
        );
      }
      return res?.result?.value;
    },
    async navigate(url, { timeout = 30000, settle = 700 } = {}) {
      await ssend("Page.navigate", { url });
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          const state = await ssend("Runtime.evaluate", {
            expression: "document.readyState",
            returnByValue: true,
          });
          if (state?.result?.value === "complete") break;
        } catch {
          /* navigation in progress */
        }
        await sleep(150);
      }
      await sleep(settle);
    },
    async screenshot(filePath) {
      const res = await ssend("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, Buffer.from(res.data, "base64"));
      return filePath;
    },
    async clickAt(x, y) {
      await ssend("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await ssend("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        buttons: 1,
        clickCount: 1,
      });
      await ssend("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
    },
    async close() {
      try {
        await send("Target.closeTarget", { targetId });
      } catch {
        /* target may already be gone */
      }
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      try {
        proc.kill("SIGKILL");
      } catch {
        /* process already gone */
      }
    },
  };

  return page;
}
