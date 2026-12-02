// Owner: agent E. Runs the whole Offramp pipeline offline (library calls, no HTTP) on the bundled sample repo.
//   npx tsx --env-file=.env.local scripts/run-audit.ts [--cases 12] [--models a,b] [--out public/demo/audit.json] [--only <file substring>]
// Reference per call site: the original closed model if its provider key is set (OPENAI_API_KEY / ANTHROPIC_API_KEY /
// GEMINI_API_KEY), else the gold labels, else ROLE_MODELS.openReference. Nothing unmeasured is printed as a number.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { scanRepo } from "@/lib/scanner";
import { generateCases } from "@/lib/evals/cases";
import { runModel } from "@/lib/evals/run";
import { scoreOutputs } from "@/lib/evals/score";
import { summarize, buildCallSiteReport, buildAuditReport } from "@/lib/evals/aggregate";
import { DEFAULT_CANDIDATES, ROLE_MODELS } from "@/lib/models";
import type { CallSite, CallSiteReport, ClosedKeys, ModelOutput, ModelResult, ReferenceInfo, CaseScore, EvalCase } from "@/lib/types";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const N_CASES = Math.max(1, Number(arg("cases") ?? 12) || 12);
const MODELS = (arg("models") ?? DEFAULT_CANDIDATES.join(",")).split(",").map((s) => s.trim()).filter(Boolean);
const OUT = resolve(arg("out") ?? "public/demo/audit.json");
const ONLY = arg("only");

// Offline runs are not bound by the 60 s route limit: give each model run a generous time budget.
const longRun = () => ({ deadline: Date.now() + 5 * 60_000 });

const closedKeys: ClosedKeys = {
  openai: process.env.OPENAI_API_KEY || undefined,
  anthropic: process.env.ANTHROPIC_API_KEY || undefined,
  google: process.env.GEMINI_API_KEY || undefined,
};
function hasClosedKey(cs: CallSite): boolean {
  if (!cs.model) return false;
  if (cs.provider === "openai") return !!closedKeys.openai;
  if (cs.provider === "anthropic") return !!closedKeys.anthropic;
  if (cs.provider === "google") return !!closedKeys.google;
  return false;
}

const pct = (x: number | undefined) => (x === undefined || Number.isNaN(x) ? "n/a" : (x * 100).toFixed(0) + "%");
const ms = (x: number | undefined) => (x === undefined || !x ? "n/a" : Math.round(x) + " ms");
// costFor() returns 0 for models outside the open catalogue, so 0 is shown as n/a rather than as free.
const usd = (x: number | undefined) => (x === undefined || !x ? "n/a" : "$" + (x < 1 ? x.toFixed(4) : x.toFixed(2)));
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function auditCallSite(cs: CallSite): Promise<CallSiteReport> {
  const replayable = !cs.usesTools && cs.taskType !== "agent_tools" && cs.taskType !== "embedding";
  let cases: EvalCase[] = [];
  if (replayable) {
    try { cases = (await generateCases(cs, N_CASES)).slice(0, N_CASES); }
    catch (e) { console.error("  generateCases failed: " + errMsg(e)); }
  }
  if (!replayable || cases.length === 0) {
    const reference: ReferenceInfo = { kind: "gold", modelId: null, measured: false };
    console.log("  skipped replay: " + (replayable ? "no cases" : "uses tool calling, not replayable"));
    return buildCallSiteReport({ callSite: cs, cases, reference, referenceOutputs: [], outputs: [], scores: [] });
  }

  const hasGold = cases.some((c) => c.gold !== undefined);
  let reference: ReferenceInfo;
  let referenceOutputs: ModelOutput[] = [];
  if (hasClosedKey(cs)) {
    const refOpts = { closedKeys, ...longRun() };
    referenceOutputs = await runModel(cs, cases, cs.model!, refOpts);
    reference = { kind: "closed", modelId: cs.model, measured: true };
  } else if (hasGold) {
    reference = { kind: "gold", modelId: null, measured: false };
  } else {
    referenceOutputs = await runModel(cs, cases, ROLE_MODELS.openReference, longRun());
    reference = { kind: "open_reference", modelId: ROLE_MODELS.openReference, measured: true };
  }
  if (reference.modelId && referenceOutputs.length) {
    // The reference model's own quality is only measurable against gold; otherwise keep cost/latency with no quality score.
    let refScores: CaseScore[] = [];
    if (hasGold) {
      try { refScores = await scoreOutputs(cs, cases, null, referenceOutputs, longRun()); } catch (e) { console.error("  reference scoring failed: " + errMsg(e)); }
    }
    try { reference.result = summarize(cs.id, reference.modelId, referenceOutputs, refScores); } catch (e) { console.error("  reference summary failed: " + errMsg(e)); }
  }

  const outputs: ModelOutput[] = [];
  const scores: CaseScore[] = [];
  // Models run one after another; runModel owns per-model concurrency (rate limit about 60 req/min per model).
  for (const modelId of MODELS) {
    const t0 = Date.now();
    try {
      const out = await runModel(cs, cases, modelId, longRun());
      outputs.push(...out);
      const sc = await scoreOutputs(cs, cases, referenceOutputs.length ? referenceOutputs : null, out, longRun());
      scores.push(...sc);
      const errs = out.filter((o) => o.error).length;
      console.log("  " + modelId + ": " + out.length + " outputs, " + errs + " errors, " + sc.filter((s) => s.pass).length + "/" + sc.length + " pass (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)");
    } catch (e) {
      console.error("  " + modelId + " failed: " + errMsg(e));
    }
  }
  return buildCallSiteReport({ callSite: cs, cases, reference, referenceOutputs, outputs, scores });
}

function table(r: CallSiteReport): string {
  const rows: string[] = [
    "| model | pass rate | p50 latency | cost / 1,000 req |",
    "|---|---|---|---|",
  ];
  const ref = r.reference;
  if (ref.kind === "gold") rows.push("| reference: gold labels (hand-written) | - | - | - |");
  else {
    const rr: ModelResult | undefined = ref.result;
    const label = (ref.kind === "closed" ? "reference (closed, measured): " : "reference (open model, not the original): ") + ref.modelId;
    rows.push("| " + label + " | " + (rr && rr.n && r.cases.some((c) => c.gold !== undefined) ? pct(rr.passRate) : "-") + " | " + ms(rr?.p50LatencyMs) + " | " + usd(rr?.costPer1kUsd) + " |");
  }
  for (const m of r.results) rows.push("| " + m.modelId + " | " + pct(m.passRate) + " | " + ms(m.p50LatencyMs) + " | " + usd(m.costPer1kUsd) + " |");
  return rows.join("\n");
}

async function main() {
  console.log("Offramp offline audit: sample repo, " + N_CASES + " cases, candidates: " + MODELS.join(", "));
  console.log("Closed reference keys: " + ((["openai", "anthropic", "google"] as const).filter((k) => closedKeys[k]).join(", ") || "none"));
  const t0 = Date.now();
  const scan = await scanRepo({ sample: true });
  let sites = scan.callSites;
  if (ONLY) sites = sites.filter((c) => c.file.includes(ONLY));
  console.log("Scan: " + scan.filesScanned + " files, " + scan.callSites.length + " call sites" + (ONLY ? " (" + sites.length + " selected)" : ""));

  const reports: CallSiteReport[] = [];
  for (const cs of sites) {
    console.log("\n> " + cs.file + ":" + cs.line + "  " + cs.name + "  [" + cs.provider + " " + (cs.model ?? "dynamic") + ", " + cs.outputFormat + "]");
    try { reports.push(await auditCallSite(cs)); }
    catch (e) { console.error("  call site failed: " + errMsg(e)); }
  }

  const report = buildAuditReport({ scan: ONLY ? { ...scan, callSites: sites } : scan, callSites: reports, sample: true });
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2));

  console.log("\n# Offramp audit: " + scan.repo.repo + " (sample repository; numbers below were measured in this run)\n");
  for (const r of reports) {
    console.log("## " + r.callSite.name + " (" + r.callSite.file + ":" + r.callSite.line + ")");
    console.log("Verdict: " + r.recommendation.verdict + (r.recommendation.modelId ? " -> " + r.recommendation.modelId : "") + ". " + r.recommendation.reason);
    if (r.callSite.sensitivity.level !== "none") console.log("Sensitivity: " + r.callSite.sensitivity.level + " (" + r.callSite.sensitivity.reasons.join("; ") + ")");
    console.log("\n" + table(r) + "\n");
  }
  const t = report.totals;
  console.log("## Totals");
  console.log("| call sites | migrate | migrate with review | keep closed | sensitive | requests run | eval cost |");
  console.log("|---|---|---|---|---|---|---|");
  console.log("| " + [t.callSites, t.migrate, t.migrateWithReview, t.keepClosed, t.sensitiveCallSites, t.requestsRun, usd(t.evalCostUsd)].join(" | ") + " |");
  if (t.monthlyCostReferenceUsd !== undefined) console.log("Monthly cost, reference: " + usd(t.monthlyCostReferenceUsd) + "; after migration: " + usd(t.monthlyCostAfterUsd));
  else console.log("Monthly closed-model cost: not measured (no closed API key), so no savings figure is shown.");
  console.log("\nWrote " + OUT + " in " + ((Date.now() - t0) / 1000).toFixed(0) + " s");
}

main().catch((e) => { console.error(errMsg(e)); process.exit(1); });
