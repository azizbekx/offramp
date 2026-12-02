// Re-score the free-text call sites of a saved audit with the current judges. Saved model outputs are reused; only judge calls are made.
//   npx tsx --env-file=.env.local scripts/rescore-text.mts public/demo/audit.json
import { readFileSync, writeFileSync } from "node:fs";
import { scoreOutputs } from "../src/lib/evals/score";
import { buildCallSiteReport, buildAuditReport } from "../src/lib/evals/aggregate";
import { ROLE_MODELS } from "../src/lib/models";
import type { AuditReport, CaseScore } from "../src/lib/types";
const path = process.argv[2];
const a = JSON.parse(readFileSync(path, "utf8")) as AuditReport;
console.log("judges:", ROLE_MODELS.judges.join(" + "));
const sites = [];
for (const s of a.callSites) {
  if (s.callSite.outputFormat !== "text" || !s.results.length) { sites.push(s); continue; }
  const ids = [...new Set(s.outputs.map((o) => o.modelId))];
  let scores: CaseScore[] = [];
  for (const id of ids) {
    const part = await scoreOutputs(s.callSite, s.cases, s.referenceOutputs, s.outputs.filter((o) => o.modelId === id), { deadline: Date.now() + 5 * 60_000 } as never);
    scores = scores.concat(part);
    console.log("  " + s.callSite.name + " · " + id + ": " + part.filter((x) => x.pass).length + "/" + part.length + " pass");
  }
  sites.push(buildCallSiteReport({ callSite: s.callSite, cases: s.cases, reference: s.reference, referenceOutputs: s.referenceOutputs, outputs: s.outputs, scores }));
}
const rebuilt = buildAuditReport({ scan: a.scan, callSites: sites, sample: a.sample });
writeFileSync(path, JSON.stringify({ ...rebuilt, id: a.id, createdAt: a.createdAt, origin: "precomputed" }));
for (const s of rebuilt.callSites) if (s.callSite.outputFormat === "text" && s.results.length) console.log("- " + s.callSite.name + " => " + s.recommendation.verdict + " " + s.recommendation.modelId + "\n    " + s.recommendation.reason + "\n    " + s.results.map((r) => r.modelId.split("/").pop() + " " + Math.round(r.passRate * 100) + "% agree=" + Math.round((r.judgeAgreement ?? 0) * 100) + "%").join(" | "));
console.log(JSON.stringify(rebuilt.totals));
