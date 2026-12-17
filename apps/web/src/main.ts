// Visible test: if this renders, JS is working at all
const testDiv = document.createElement("div");
testDiv.textContent = "Divine JS is running";
testDiv.style.cssText = "position:fixed;top:0;left:0;color:lime;font-family:monospace;z-index:99999;padding:10px;background:#000;";
document.body.appendChild(testDiv);

window.addEventListener("error", (e) => {
  console.error("Divine JS Error:", e.message, e.filename, e.lineno);
  const el = document.getElementById("app");
  if (el) el.innerHTML = `<div style="color:red;padding:20px;font-family:monospace">JS Error: ${e.message}</div>`;
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("Divine Unhandled Rejection:", e.reason);
  const el = document.getElementById("app");
  if (el) el.innerHTML = `<div style="color:red;padding:20px;font-family:monospace">Unhandled: ${String(e.reason)}</div>`;
});

// Load App dynamically so errors in App.svelte don't prevent this test from showing
(async () => {
  try {
    const mod = await import("./App.svelte");
    const App = mod.default;
    const target = document.getElementById("app");
    if (target) {
      App({ target });
      console.log("Divine: App mounted successfully");
      testDiv.textContent = "Divine JS + App mounted OK";
    }
  } catch (e) {
    console.error("Divine: failed to load App.svelte:", e);
    const target = document.getElementById("app");
    if (target) {
      target.innerHTML = `<div style="color:red;padding:20px;font-family:monospace">App load failed: ${String(e)}</div>`;
    }
    testDiv.textContent = "Divine JS OK, App load FAILED";
  }
})();
