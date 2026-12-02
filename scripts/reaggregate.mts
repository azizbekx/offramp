// Recompute verdicts and totals for a saved audit with the current rules. No API calls: measurements are untouched.
//   npx tsx scripts/reaggregate.mts public/demo/audit.new.json public/demo/audit.json
import { readFileSync, writeFileSync } from "node:fs";
import { recommend, buildAuditReport } from "../src/lib/evals/aggregate";
import type { AuditReport } from "../src/lib/types";
const [src, out] = process.argv.slice(2);
const a = JSON.parse(readFileSync(src, "utf8")) as AuditReport;
const sites = a.callSites.map((s) => (s.results.length ? { ...s, recommendation: recommend(s.callSite, s.reference, s.results) } : s));
const rebuilt = buildAuditReport({ scan: a.scan, callSites: sites, sample: a.sample });
const final: AuditReport = { ...rebuilt, id: a.id, createdAt: a.createdAt, origin: "precomputed" };
writeFileSync(out, JSON.stringify(final));
for (const s of final.callSites) console.log("- " + s.callSite.name + " [" + s.callSite.model + "] => " + s.recommendation.verdict + " " + (s.recommendation.modelId ?? "(fallback " + (s.recommendation.fallbackModelId ?? "none") + ")") + "\n    " + s.recommendation.reason);
console.log(JSON.stringify(final.totals));
