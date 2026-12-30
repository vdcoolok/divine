import fs from "node:fs";

const file = process.argv[2] || "apps/web/qa-3-1/out-debug/mobile/summary.json";
const summary = JSON.parse(fs.readFileSync(file, "utf8"));
const s = summary.scenarios.find((x) => x.id.startsWith("6-"));
if (!s) {
  console.log("no scenario 6");
  process.exit(0);
}
const m = s.metrics;
console.log("pass", s.pass, "saved", m.savedOffset, "after", m.afterScrollTop, "delta", m.restoreDelta, "tol", m.restoreTolerance, "set", m.restoreSetTarget, "setDelta", m.restoreSetDelta, "shift", m.layoutShiftAfterRestore);
console.log("before", JSON.stringify(m.probeBeforeOpen));
console.log("openEvents", JSON.stringify(m.openEvents || []));
console.log("scrollEvents", JSON.stringify(m.scrollEvents || []));
console.log("scrollSets", JSON.stringify(m.scrollSets || []));
for (const r of m.closeTrace || []) {
  console.log(
    [
      r.ms,
      r.path,
      "top=" + r.top,
      "sh=" + r.sh,
      "pv=" + r.playerVisible,
      "hero=" + r.heroH,
      "info=" + r.infoH,
      "title=" + r.titleH,
      "desc=" + r.descH,
      "act=" + r.actionsH,
      "cover=" + r.coverH,
      "meta=" + r.metaH,
      "pills=" + r.pills,
      "r0top=" + r.row0Top,
    ].join(" "),
  );
}
