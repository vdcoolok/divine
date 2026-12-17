import App from "./App.svelte";

// Visible test: if this renders, JS is working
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

const target = document.getElementById("app");
console.log("Divine: mounting App, target found:", !!target);
if (target) {
  try {
    App({ target });
    console.log("Divine: App mounted successfully");
  } catch (e) {
    console.error("Divine: mount failed:", e);
    target.innerHTML = `<div style="color:red;padding:20px;font-family:monospace">Mount failed: ${String(e)}</div>`;
  }
} else {
  console.error("Divine: #app mount target not found");
}
