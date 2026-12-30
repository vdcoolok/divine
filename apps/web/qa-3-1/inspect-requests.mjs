import fs from "node:fs";
const doc = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const summary = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], "utf8")) : null;
console.log("reqTotal", (doc.requests || []).length, "artHits", doc.artHitsTotal);
console.log("downloadPosts", JSON.stringify(doc.downloads || []));
console.log("offlineReq", JSON.stringify((doc.offlineRequests || []).slice(0, 10)));
console.log("mediaReqCount", (doc.mediaRequests || []).length);
console.log("mockDownloads", JSON.stringify(Object.keys((doc.mock && doc.mock.downloads) || {})));
console.log("mockUnknown", JSON.stringify((doc.mock && doc.mock.unknown) || []));
if (summary) {
  for (const s of summary.scenarios || []) {
    const m = s.metrics || {};
    console.log("---", s.id, "pass=" + s.pass);
    if (s.id === "3-offline-download-play") {
      console.log("  metrics3", JSON.stringify(m).slice(0, 4000));
    }
    if (s.id === "5-lyrics-punctuation") {
      console.log("  pre", JSON.stringify(m.pre));
      console.log("  totalChars", m.totalChars, "maxFully", m.maxFully, "maxWi", m.maxWi, "progressDuration", m.progressDuration, "activeRowIdxs", JSON.stringify(m.activeRowIdxs), "scrollDelta", m.scrollDelta);
    }
    if (s.id === "6-playlist-scroll-restore") {
      console.log("  metrics6", JSON.stringify({ saved: m.savedOffset, after: m.afterScrollTop, delta: m.restoreDelta, restored: m.restored, openMethod: m.openMethod, rowIndex: m.rowIndex, barsMoved: m.barsMoved, barInfo: m.barInfo, overlayStyle: m.overlayStyle }));
    }
    if (!s.pass && s.id !== "3-offline-download-play" && s.id !== "5-lyrics-punctuation" && s.id !== "6-playlist-scroll-restore") {
      console.log("  error/other", JSON.stringify(m).slice(0, 1500));
    }
  }
}
