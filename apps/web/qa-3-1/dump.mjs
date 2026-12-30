// Small debug helper: print compact metrics for failing scenarios.
import fs from "node:fs";
const file = process.argv[2];
const summary = JSON.parse(fs.readFileSync(file, "utf8"));
for (const s of summary.scenarios) {
  if (s.pass) continue;
  console.log(`\n=== ${s.id} pass=${s.pass} ===`);
  const m = s.metrics || {};
  if (m.error) {
    console.log("ERROR:", String(m.error).slice(0, 2000));
    continue;
  }
  console.log(JSON.stringify(m, null, 1).slice(0, 5000));
}
console.log("\nconsoleErrors:", JSON.stringify((summary.consoleErrors || []).slice(-8), null, 1).slice(0, 2500));
console.log("exceptions:", JSON.stringify((summary.exceptions || []).slice(-5), null, 1).slice(0, 1500));
console.log("unknown:", JSON.stringify((summary.mock && summary.mock.unknown) || []));
