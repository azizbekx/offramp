// Owner: agent B (eval engine). Browser-side orchestration of an audit.
// Many short requests (/api/cases, /api/run, /api/score), at most 4 in flight, never one long request.
// Closed keys are sent only with the request that runs the original closed model.
import { HOSTED_KEY, hostedProvider } from "@/lib/hosted";
import type { ScanResult, AuditReport, ClosedKeys, CallSiteReport, CallSite, EvalCase, ModelOutput, CaseScore } from "@/lib/types";
import { DEFAULT_CANDIDATES, getOpenModel } from "@/lib/models";
import { decideReference, buildCallSiteReport, buildSkippedReport, buildAuditReport, summarize } from "@/lib/evals/aggregate";
import { mapLimit } from "@/lib/evals/util";

export interface AuditOptions {
  candidates: string[]; casesPerSite: number; closedKeys?: ClosedKeys; maxCallSites?: number;
  /** User-provided cases per call site id (e.g. from /compare). When present and non-empty, used instead of POST /api/cases. */
  casesBySite?: Record<string, EvalCase[]>;
}
export interface AuditProgress {
  phase: "cases" | "reference" | "candidates" | "scoring" | "done";
  callSiteId?: string; modelId?: string;
  done: number; total: number;          // request batches finished / planned
  message: string;                      // e.g. "Qwen3-30B · Ticket triage · 6/6 cases · 412 ms p50"
  completed: CallSiteReport[];          // call sites fully finished so far (UI renders these live)
}

export const DEFAULT_AUDIT_OPTIONS: AuditOptions = { candidates: DEFAULT_CANDIDATES, casesPerSite: 6 };

const MAX_IN_FLIGHT = 4;
const BATCH = 6;
const SITE_CONCURRENCY = 2; // lets the next call site generate cases while the previous one is being scored

function makeLimiter(max: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    while (active >= max) await new Promise<void>((r) => queue.push(r));
    active++;
    try { return await fn(); } finally { active--; queue.shift()?.(); }
  };
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(70_000),
      });
      const j = await res.json().catch(() => null);
      if (res.ok && j && !j.error) return j as T;
      lastErr = (j && j.error) || "HTTP " + res.status;
      if (![429, 502, 503, 504].includes(res.status)) break;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(lastErr);
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

const shortName = (id: string) => getOpenModel(id)?.name ?? id.split("/").pop() ?? id;

export function skipReason(cs: CallSite): string | null {
  if (cs.usesTools) return "not replayable in this version (uses tools)";
  if (cs.usesVision) return "not replayable in this version (uses vision input)";
  if (cs.taskType === "embedding") return "not replayable in this version (embeddings)";
  return null;
}

/** Browser-side orchestrator: many short API calls (/api/cases, /api/run, /api/score), never one long request. */
export async function runAudit(scan: ScanResult, opts: AuditOptions, onProgress: (p: AuditProgress) => void): Promise<AuditReport> {
  const candidates = opts.candidates?.length ? opts.candidates : DEFAULT_CANDIDATES;
  const n = Math.max(1, Math.min(12, opts.casesPerSite || 6));
  // Where no key was typed in, use the server's demo key if it covers the call's provider and model.
  let hosted: { openai?: boolean; anthropic?: boolean } = {};
  if (!opts.closedKeys?.openai || !opts.closedKeys?.anthropic) { try { hosted = (await fetch("/api/keys").then((r) => r.json())) as typeof hosted; } catch { /* no demo keys */ } }
  const keysFor = (cs: CallSite): ClosedKeys | undefined => {
    const p = hostedProvider(cs.provider, cs.model);
    return p && hosted?.[p] && !opts.closedKeys?.[p] ? { ...opts.closedKeys, [p]: HOSTED_KEY } : opts.closedKeys;
  };
  const sites = scan.callSites.slice(0, opts.maxCallSites ?? scan.callSites.length);
  const limit = makeLimiter(MAX_IN_FLIGHT);
  const completed: CallSiteReport[] = [];
  const batches = Math.ceil(n / BATCH);
  let done = 0;
  let total = 0;

  const emit = (phase: AuditProgress["phase"], message: string, callSiteId?: string, modelId?: string) => {
    try { onProgress({ phase, callSiteId, modelId, done, total: Math.max(total, done), message, completed: [...completed] }); } catch { /* UI errors never stop the audit */ }
  };

  // Initial plan; refined once each site's cases (and so its reference kind) are known.
  for (const cs of sites) if (!skipReason(cs)) total += 1 + 2 * candidates.length * batches;

  const call = <T,>(path: string, body: unknown) => limit(() => postJson<T>(path, body));

  async function auditSite(cs: CallSite): Promise<CallSiteReport> {
    const skip = skipReason(cs);
    if (skip) return buildSkippedReport(cs, skip);
    const keys = keysFor(cs);

    let cases: EvalCase[];
    try {
      const given = opts.casesBySite?.[cs.id];
      cases = given?.length ? given.slice(0, n) : (await call<{ cases: EvalCase[] }>("/api/cases", { callSite: cs, n })).cases;
      if (!cases?.length) throw new Error("no cases returned");
    } catch (e) {
      done++;
      total -= 2 * candidates.length * batches;
      emit("cases", cs.name + " · could not generate test cases", cs.id);
      return buildSkippedReport(cs, "Not measured: could not generate test cases (" + (e instanceof Error ? e.message : String(e)) + ").");
    }
    done++;
    const caseBatches = chunk(cases, BATCH);
    const hasGold = cases.some((c) => c.gold != null && c.gold !== "");
    const reference = decideReference(cs, cases, keys);
    const runRef = reference.kind !== "gold" && !!reference.modelId;
    const scoreRef = reference.kind === "closed" && hasGold;
    total += (caseBatches.length - batches) * 2 * candidates.length + (runRef ? caseBatches.length : 0) + (scoreRef ? caseBatches.length : 0);
    emit("cases", cs.name + " · " + cases.length + " " + (hasGold ? "gold" : "synthetic") + " cases", cs.id);

    const runBatch = async (modelId: string, b: EvalCase[], withKeys: boolean, phase: AuditProgress["phase"]): Promise<ModelOutput[]> => {
      try {
        const r = await call<{ outputs: ModelOutput[] }>("/api/run", { callSite: cs, cases: b, modelId, ...(withKeys && keys ? { closedKeys: keys } : {}) });
        return r.outputs;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return b.map((c) => ({ caseId: c.id, modelId, output: "", latencyMs: 0, promptTokens: 0, completionTokens: 0, costUsd: 0, error: "request failed: " + msg }));
      } finally {
        done++;
        emit(phase, shortName(modelId) + " · " + cs.name + " · ran " + b.length + " cases", cs.id, modelId);
      }
    };
    const runAll = async (modelId: string, withKeys: boolean, phase: AuditProgress["phase"]) =>
      (await Promise.all(caseBatches.map((b) => runBatch(modelId, b, withKeys, phase)))).flat();

    const scoreAll = async (modelId: string, outs: ModelOutput[], refOuts: ModelOutput[] | null): Promise<CaseScore[]> => {
      const parts = await Promise.all(caseBatches.map(async (b) => {
        const ids = new Set(b.map((c) => c.id));
        const cand = outs.filter((o) => ids.has(o.caseId));
        if (!cand.length) { done++; return []; }
        try {
          const r = await call<{ scores: CaseScore[] }>("/api/score", {
            callSite: cs, cases: b, referenceOutputs: refOuts ? refOuts.filter((o) => ids.has(o.caseId)) : null, candidateOutputs: cand,
          });
          return r.scores;
        } catch {
          return []; // unscored cases are left out (n shrinks) rather than counted as pass or fail
        } finally {
          done++;
        }
      }));
      return parts.flat();
    };

    const refOutputsP = runRef ? runAll(reference.modelId!, reference.kind === "closed", "reference") : Promise.resolve([] as ModelOutput[]);
    const refScoresP = scoreRef ? refOutputsP.then((ro) => scoreAll(reference.modelId!, ro, null)) : Promise.resolve([] as CaseScore[]);

    const perCandidate = await Promise.all(candidates.map(async (m) => {
      const outs = await runAll(m, false, "candidates");
      const refOuts = hasGold ? null : await refOutputsP;
      const scores = await scoreAll(m, outs, refOuts);
      const r = summarize(cs.id, m, outs, scores);
      emit("scoring", shortName(m) + " · " + cs.name + " · " + scores.filter((s) => s.pass).length + "/" + r.n + " pass · " + r.p50LatencyMs + " ms p50", cs.id, m);
      return { outs, scores };
    }));

    const referenceOutputs = await refOutputsP;
    const refScores = await refScoresP;
    return buildCallSiteReport({
      callSite: cs, cases, reference, referenceOutputs,
      outputs: perCandidate.flatMap((p) => p.outs),
      scores: [...refScores, ...perCandidate.flatMap((p) => p.scores)],
    });
  }

  emit("cases", "Starting audit of " + sites.length + " call sites");
  const reports = await mapLimit(sites, SITE_CONCURRENCY, async (cs) => {
    let rep: CallSiteReport;
    try { rep = await auditSite(cs); }
    catch (e) { rep = buildSkippedReport(cs, "Not measured: audit failed (" + (e instanceof Error ? e.message : String(e)) + ")."); }
    completed.push(rep);
    emit("candidates", cs.name + " · " + rep.recommendation.verdict.replace(/_/g, " "), cs.id);
    return rep;
  });

  const report = buildAuditReport({ scan, callSites: reports, sample: scan.sample });
  done = Math.max(done, total);
  emit("done", "Audit finished: " + report.totals.migrate + " migrate, " + report.totals.migrateWithReview + " with review, " + report.totals.keepClosed + " keep closed");
  return report;
}
