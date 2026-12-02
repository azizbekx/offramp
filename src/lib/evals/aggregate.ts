// Owner: agent B (eval engine). Pure functions: safe to import in the browser (no server-only imports).
import type { CallSite, EvalCase, ModelOutput, CaseScore, ModelResult, ReferenceInfo, Recommendation, CallSiteReport, AuditReport, ScanResult, ClosedKeys, AuditTotals } from "@/lib/types";
import { ROLE_MODELS, CATALOGUE_SNAPSHOT_DATE, getOpenModel } from "@/lib/models";
import { getClosedModel } from "@/lib/closed-models";
import { percentile } from "./util";

/** ReferenceInfo plus two flags types.ts cannot express (extra fields; structurally still a ReferenceInfo):
 *  costMeasured    false when the closed model ran but its price is not in CLOSED_MODELS (cost shown as unknown, never 0).
 *  qualityMeasured false when the closed model ran but there was no gold to score it against (its pass rate is meaningless). */
export type ReferenceInfoExt = ReferenceInfo & { costMeasured?: boolean; qualityMeasured?: boolean };

/** AuditTotals plus how many call sites the monthly figures cover. */
export type AuditTotalsExt = AuditTotals & { monthlyCostCallSitesCovered?: number };

export const MIGRATE_MIN = 0.9;
export const REVIEW_MIN = 0.75;
export const NEAR_BEST = 0.03;

function closedProvider(p: string): "openai" | "anthropic" | "google" | null {
  return p === "openai" || p === "anthropic" || p === "google" ? p : null;
}

/** Reference rule. Closed key for the provider (and a literal model id) -> run the original closed model.
 *  Otherwise gold when the cases have gold, else the open reference model (labelled as such). */
export function decideReference(callSite: CallSite, cases: EvalCase[], closedKeys?: ClosedKeys): ReferenceInfoExt {
  const prov = closedProvider(callSite.provider);
  const hasGold = cases.some((c) => c.gold != null && c.gold !== "");
  if (prov && closedKeys?.[prov] && callSite.model && !getOpenModel(callSite.model)) {
    return { kind: "closed", modelId: callSite.model, measured: true, costMeasured: !!getClosedModel(callSite.model), qualityMeasured: hasGold };
  }
  if (hasGold) return { kind: "gold", modelId: null, measured: false };
  return { kind: "open_reference", modelId: ROLE_MODELS.openReference, measured: false };
}

export function summarize(callSiteId: string, modelId: string, outputs: ModelOutput[], scores: CaseScore[]): ModelResult {
  const own = outputs.filter((o) => o.modelId === modelId);
  const sc = scores.filter((s) => s.modelId === modelId);
  const ok = own.filter((o) => !o.error);
  const n = sc.length;
  const lat = ok.map((o) => o.latencyMs);
  const res: ModelResult = {
    modelId, callSiteId, n,
    passRate: n ? sc.filter((s) => s.pass).length / n : 0,
    meanScore: n ? sc.reduce((a, s) => a + s.score, 0) / n : 0,
    p50LatencyMs: Math.round(percentile(lat, 50)),
    p95LatencyMs: Math.round(percentile(lat, 95)),
    costPer1kUsd: ok.length ? (ok.reduce((a, o) => a + o.costUsd, 0) / ok.length) * 1000 : 0,
    errors: own.length - ok.length,
  };
  const judged = sc.filter((s) => s.method === "two_judges" && s.judgeVotes && s.judgeVotes.length >= 2);
  if (judged.length) res.judgeAgreement = judged.filter((s) => s.judgeVotes![0].equivalent === s.judgeVotes![1].equivalent).length / judged.length;
  return res;
}

const pct = (x: number) => Math.round(x * 100) + "%";
const shortName = (id: string) => getOpenModel(id)?.name ?? id.split("/").pop() ?? id;

function targetPhrase(ref: ReferenceInfoExt): string {
  if (ref.kind === "closed") return ref.qualityMeasured ? "gold labels" : "the original " + ref.modelId + " answers";
  if (ref.kind === "gold") return "gold labels";
  return "the open reference model " + shortName(ref.modelId ?? "") + " (no gold labels and no closed key, so this is not a comparison with the original model)";
}

/**
 * Verdict rules (quality first, then cost):
 *  1. Quality bar: pass rate >= 90% and within 3 points of the original's own pass rate when that was measured
 *     (otherwise within 3 points of the best open model).
 *  2. Among models over the bar, pick the cheapest. If the original's cost was measured and every model over the bar
 *     costs MORE than the original, the verdict is keep_closed: there is no cost case, and the open model is reported
 *     as a tested fallback instead.
 *  3. Nothing over the bar: a cheaper model at >= 75% gives migrate_with_review; otherwise keep_closed.
 *  4. Caps: free-text answers (scored by two model judges, not known answers) and comparisons against an open
 *     reference model (no closed key, no gold) never get better than migrate_with_review.
 */
export function recommend(callSite: CallSite, reference: ReferenceInfo, results: ModelResult[]): Recommendation {
  const ref = reference as ReferenceInfoExt;
  const scored = results.filter((r) => r.n > 0 && Number.isFinite(r.passRate));
  if (!scored.length) {
    return { verdict: "keep_closed", modelId: null, reason: "Not measured: no candidate output could be scored for " + callSite.name + ", so there is no evidence to migrate." };
  }
  const usd = (x: number) => "$" + (x >= 1 ? x.toFixed(2) : x >= 0.1 ? x.toFixed(3) : x.toFixed(4));
  const cheapest = (list: ModelResult[]) => [...list].sort((a, b) => a.costPer1kUsd - b.costPer1kUsd || b.passRate - a.passRate)[0] as ModelResult | undefined;
  const refRes = ref.kind === "closed" && ref.measured ? ref.result : undefined;
  const refCost = refRes && ref.costMeasured !== false && refRes.costPer1kUsd > 0 ? refRes.costPer1kUsd : undefined;
  const refPass = refRes && ref.qualityMeasured && refRes.n > 0 ? refRes.passRate : undefined;
  const best = Math.max(...scored.map((r) => r.passRate));
  const bestModel = cheapest(scored.filter((r) => r.passRate === best))!;
  const vs = targetPhrase(ref);
  const judged = callSite.outputFormat === "text";
  const orig = callSite.model ?? "the original model";

  const anchor = refPass !== undefined ? Math.min(refPass, best) : best;
  const overBar = scored.filter((r) => r.passRate >= MIGRATE_MIN - 1e-9 && r.passRate >= anchor - NEAR_BEST - 1e-9);
  const cheaperThanRef = (r: ModelResult) => refCost === undefined || r.costPer1kUsd < refCost;

  let verdict: Recommendation["verdict"];
  let pick: ModelResult | undefined;
  let fallback: ModelResult | undefined;
  let reason: string;

  const describe = (r: ModelResult) => shortName(r.modelId) + " matched " + vs + " on " + pct(r.passRate) + " of " + r.n + " cases";
  const origQuality = refPass !== undefined ? " The original scored " + pct(refPass) + " on the same cases." : "";

  if (overBar.length) {
    pick = cheapest(overBar.filter(cheaperThanRef));
    if (pick) {
      verdict = "migrate";
      reason = describe(pick) + "." + origQuality;
    } else {
      // Quality is there, the cost case is not.
      fallback = cheapest(overBar)!;
      verdict = "keep_closed";
      reason = describe(fallback) + ", but it costs more per request than " + orig + " (" + usd(fallback.costPer1kUsd) + " against " + usd(refCost!) + " per 1,000 requests, both measured)." + origQuality +
        " No cost case to migrate. Keep " + orig + " and use " + shortName(fallback.modelId) + " as a tested fallback if the provider cuts you off.";
    }
  } else {
    const reviewBar = scored.filter((r) => r.passRate >= REVIEW_MIN - 1e-9 && cheaperThanRef(r));
    pick = reviewBar.length ? [...reviewBar].sort((a, b) => b.passRate - a.passRate || a.costPer1kUsd - b.costPer1kUsd)[0] : undefined;
    if (pick) {
      verdict = "migrate_with_review";
      reason = describe(pick) + ", below the " + pct(MIGRATE_MIN) + " bar for an unattended switch." + origQuality + " Review its misses before moving traffic.";
    } else {
      verdict = "keep_closed";
      reason = "Best open candidate " + describe(bestModel) + ", below the " + pct(REVIEW_MIN) + " bar." + origQuality + " Keep " + orig + ".";
    }
  }

  // Caps: evidence that is weaker than known answers never yields an unattended "migrate".
  if (verdict === "migrate" && ref.kind === "open_reference") {
    verdict = "migrate_with_review";
    reason += " Caution: this only shows agreement with another open model, not with " + orig + ". Add your " + callSite.provider + " key or expected answers to compare with the original.";
  } else if (verdict === "migrate" && judged) {
    verdict = "migrate_with_review";
    reason += " Free-text answers were judged by two models from different families, not checked against known answers, so review a sample before switching.";
  }

  let costSavingPct: number | undefined;
  let speedup: number | undefined;
  if (pick && refRes) {
    if (refCost !== undefined) costSavingPct = Math.round((1 - pick.costPer1kUsd / refCost) * 1000) / 10;
    if (refRes.p50LatencyMs > 0 && pick.p50LatencyMs > 0) speedup = Math.round((refRes.p50LatencyMs / pick.p50LatencyMs) * 100) / 100;
    if (costSavingPct !== undefined) reason += " Measured cost: " + usd(pick.costPer1kUsd) + " against " + usd(refCost!) + " per 1,000 requests (" + costSavingPct + "% lower).";
    else if (ref.costMeasured === false) reason += " The original model's price is unknown, so no saving is claimed.";
    if (speedup !== undefined) reason += " Median latency " + pick.p50LatencyMs + " ms against " + refRes.p50LatencyMs + " ms.";
  }
  if (callSite.sensitivity?.level === "likely") reason += " This call likely sends personal or confidential data to " + (callSite.provider === "other" ? "a closed API" : callSite.provider) + ".";
  return {
    verdict, modelId: pick?.modelId ?? null, reason,
    ...(costSavingPct !== undefined ? { costSavingPct } : {}), ...(speedup !== undefined ? { speedup } : {}),
    ...(fallback ? { fallbackModelId: fallback.modelId } : {}),
  };
}

export function buildCallSiteReport(args: { callSite: CallSite; cases: EvalCase[]; reference: ReferenceInfo; referenceOutputs: ModelOutput[]; outputs: ModelOutput[]; scores: CaseScore[] }): CallSiteReport {
  const { callSite, cases, referenceOutputs, outputs, scores } = args;
  const reference: ReferenceInfoExt = { ...(args.reference as ReferenceInfoExt) };
  const refId = reference.modelId;
  let refProblem = "";
  if (reference.kind === "closed" && refId) {
    const ok = referenceOutputs.filter((o) => !o.error);
    if (ok.length) reference.result = summarize(callSite.id, refId, referenceOutputs, scores.filter((s) => s.modelId === refId));
    else {
      // Every call to the original failed (e.g. a wrong key): nothing about it was measured.
      reference.measured = false;
      reference.costMeasured = false;
      delete reference.result;
      refProblem = " The original model " + refId + " could not be run" + (referenceOutputs[0]?.error ? ": " + referenceOutputs[0].error : "") + ".";
    }
  }
  const ids = [...new Set(outputs.map((o) => o.modelId))].filter((id) => id !== refId || reference.kind !== "closed");
  const results = ids.map((id) => summarize(callSite.id, id, outputs, scores));
  const recommendation = recommend(callSite, reference, results);
  if (refProblem) recommendation.reason += refProblem;
  return { callSite, cases, reference, referenceOutputs, results, outputs, scores, recommendation };
}

/** Report for a call site that was not replayed (tools / vision / embeddings, or a failure before any run). */
export function buildSkippedReport(callSite: CallSite, reason: string, cases: EvalCase[] = []): CallSiteReport {
  return {
    callSite, cases, reference: { kind: "gold", modelId: null, measured: false }, referenceOutputs: [], results: [], outputs: [], scores: [],
    recommendation: { verdict: "keep_closed", modelId: null, reason },
  };
}

export function buildAuditReport(args: { scan: ScanResult; callSites: CallSiteReport[]; sample: boolean }): AuditReport {
  const { scan, callSites, sample } = args;
  let refMonthly = 0, afterMonthly = 0, covered = 0, requestsRun = 0, evalCostUsd = 0;
  for (const r of callSites) {
    const ref = r.reference as ReferenceInfoExt;
    requestsRun += r.outputs.length + r.referenceOutputs.length + r.scores.reduce((a, s) => a + (s.judgeVotes?.length ?? 0), 0);
    evalCostUsd += r.outputs.reduce((a, o) => a + o.costUsd, 0);
    if (ref.kind === "open_reference") evalCostUsd += r.referenceOutputs.reduce((a, o) => a + o.costUsd, 0); // closed reference is billed by the provider, not Token Factory
    evalCostUsd += r.scores.reduce((a, s) => a + ((s as CaseScore & { judgeCostUsd?: number }).judgeCostUsd ?? 0), 0);
    if (ref.kind === "closed" && ref.measured && ref.costMeasured !== false && ref.result && ref.result.costPer1kUsd > 0) {
      const calls = r.callSite.estMonthlyCalls ?? 100_000;
      const refCost = (ref.result.costPer1kUsd / 1000) * calls;
      const pick = r.recommendation.verdict !== "keep_closed" ? r.results.find((x) => x.modelId === r.recommendation.modelId) : undefined;
      refMonthly += refCost;
      afterMonthly += pick ? (pick.costPer1kUsd / 1000) * calls : refCost;
      covered++;
    }
  }
  const totals: AuditTotalsExt = {
    callSites: callSites.length,
    migrate: callSites.filter((r) => r.recommendation.verdict === "migrate").length,
    migrateWithReview: callSites.filter((r) => r.recommendation.verdict === "migrate_with_review").length,
    keepClosed: callSites.filter((r) => r.recommendation.verdict === "keep_closed").length,
    sensitiveCallSites: callSites.filter((r) => r.callSite.sensitivity && r.callSite.sensitivity.level !== "none").length,
    requestsRun,
    evalCostUsd: Math.round(evalCostUsd * 1e6) / 1e6,
    ...(covered ? { monthlyCostReferenceUsd: Math.round(refMonthly * 100) / 100, monthlyCostAfterUsd: Math.round(afterMonthly * 100) / 100, monthlyCostCallSitesCovered: covered } : {}),
  };
  return {
    id: "audit_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    createdAt: new Date().toISOString(), sample, scan, callSites, totals, catalogueSnapshotDate: CATALOGUE_SNAPSHOT_DATE,
  };
}
