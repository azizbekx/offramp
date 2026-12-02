// The review loop, run in the browser (each step is one short request, so no step outlives a serverless limit).
//   round 1:  every reviewer reviews the diff on its own
//   round 2+: every reviewer sees what was already found and reports only what is missing; stop when a round adds nothing
//   verify:   two verifiers from other model families merge duplicates and vote on each candidate (they cannot add).
//             Confirmed = all verifiers that answered agree; split votes are shown as disputed, never hidden.
import { mapLimit } from "../evals/util";
import { addedLines } from "./diff";
import { MAX_REVIEWERS, MAX_ROUNDS, MAX_VERIFY_CANDIDATES } from "./models";
import type { Candidate, ReviewFinding, ReviewRun, VerifiedFinding, VerifyRun } from "./types";

export interface LoopTransport {
  review(body: { modelId: string; diff: string; context?: string; round: number; already?: ReviewFinding[]; think?: boolean }): Promise<ReviewRun>;
  verify(body: { modelId: string; diff: string; context?: string; candidates: Candidate[] }): Promise<VerifyRun>;
}

export interface LoopOptions {
  diff: string;
  context?: string;
  reviewers: string[];
  verifiers: string[];       // empty = skip verification (raw candidates, marked unverified)
  rounds: number;            // max rounds, 1..MAX_ROUNDS
  think?: boolean;
}

export interface LoopState {
  phase: "reviewing" | "verifying" | "done";
  round: number;
  runs: ReviewRun[];
  candidates: Candidate[];
  verifies: VerifyRun[];
  /** Why the loop stopped looking. */
  stopReason?: string;
  final: VerifiedFinding[];
  totalCostUsd: number;
  wallMs: number;
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g)?.map((w) => w.slice(0, 5)) ?? []);
/** Same file, nearby line, and the same kind of defect or the same words: a repeat a later round should not count as new. */
function repeatOf(a: ReviewFinding, b: ReviewFinding): boolean {
  if (a.file !== b.file || a.line == null || b.line == null || Math.abs(a.line - b.line) > 3) return false;
  if (a.category === b.category) return true;
  const x = words(a.title + " " + a.detail.slice(0, 120)), y = words(b.title + " " + b.detail.slice(0, 120));
  let shared = 0; x.forEach((w) => { if (y.has(w)) shared++; });
  return shared / Math.max(1, Math.min(x.size, y.size)) >= 0.34;
}

export function unverified(candidates: Candidate[]): VerifiedFinding[] {
  return candidates.map((c) => ({ ...c, candidateIds: [c.id], reviewers: [c.modelId], verdict: "unverified" as const, reason: "" }));
}

/** Combines verifier answers. The first verifier that answered supplies the grouping and wording; each group's
 *  votes count the verifiers that confirmed any candidate in it. Confirmed needs a yes from EVERY selected verifier:
 *  when one failed, a finding the others confirmed is shown as not verified, never as confirmed. */
export function combineVotes(verifies: VerifyRun[], candidates: Candidate[], expected = verifies.length): VerifiedFinding[] {
  const ok = verifies.filter((v) => v.findings.length);
  if (!ok.length) return unverified(candidates);
  const confirmedBy = ok.map((v) => new Set(v.findings.filter((f) => f.verdict === "confirmed").flatMap((f) => f.candidateIds)));
  const primary = ok[0];
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const out: VerifiedFinding[] = primary.findings.map((g) => {
    const votes = confirmedBy.filter((set) => g.candidateIds.some((id) => set.has(id))).length;
    // A verifier that answered but left this group out did not vote on it: that is "not verified", not a split.
    const ruled = ok.filter((v) => v.findings.some((f) => f.candidateIds.some((id) => g.candidateIds.includes(id)))).length;
    const missing = expected - ruled;
    const verdict = votes > 0 && votes < ruled ? "disputed" : votes === 0 ? "rejected" : missing > 0 ? "unverified" : "confirmed";
    const reasons = ok.map((v) => v.findings.find((f) => f.candidateIds.some((id) => g.candidateIds.includes(id)))?.reason).filter(Boolean);
    // Wording: a confirming verifier's statement of the defect; when none confirmed, what the reviewer claimed.
    const confirming = g.verdict === "confirmed" ? g : ok.map((v) => v.findings.find((f) => f.verdict === "confirmed" && f.candidateIds.some((id) => g.candidateIds.includes(id)))).find(Boolean);
    const claim = byId.get(g.candidateIds[0]);
    const words = confirming ?? (claim ? { file: claim.file, line: claim.line, severity: claim.severity, category: claim.category, title: claim.title, detail: claim.detail, suggestion: claim.suggestion } : g);
    const reason = verdict === "confirmed" ? g.reason
      : verdict === "unverified" ? "Only " + ruled + " of " + expected + " verifiers ruled on it; all that did confirmed it. " + g.reason
      : reasons.join(" / ");
    return { ...g, ...pick(words), verdict, votes, voters: expected, reason };
  });
  const ruled = new Set(primary.findings.flatMap((f) => f.candidateIds));
  return [...out, ...unverified(candidates.filter((c) => !ruled.has(c.id)))];
}

function pick(f: ReviewFinding): ReviewFinding {
  return { file: f.file, line: f.line, severity: f.severity, category: f.category, title: f.title, detail: f.detail, ...(f.suggestion ? { suggestion: f.suggestion } : {}) };
}

const SEV = { high: 0, medium: 1, low: 2 } as const;
function bySeverity<T extends ReviewFinding>(xs: T[]): T[] {
  return [...xs].sort((a, b) => SEV[a.severity] - SEV[b.severity]);
}

const ORDER = { confirmed: 0, disputed: 1, unverified: 2, rejected: 3 } as const;

export async function runReviewLoop(t: LoopTransport, o: LoopOptions, onUpdate: (s: LoopState) => void): Promise<LoopState> {
  const t0 = Date.now();
  const s: LoopState = { phase: "reviewing", round: 1, runs: [], candidates: [], verifies: [], final: [], totalCostUsd: 0, wallMs: 0 };
  const emit = () => {
    s.totalCostUsd = [...s.runs, ...s.verifies].reduce((a, r) => a + (r.costUsd ?? 0), 0);
    s.wallMs = Date.now() - t0;
    onUpdate({ ...s, runs: [...s.runs], candidates: [...s.candidates], verifies: [...s.verifies], final: [...s.final] });
  };
  const rounds = Math.max(1, Math.min(MAX_ROUNDS, o.rounds));
  const reviewers = o.reviewers.slice(0, MAX_REVIEWERS);
  let nextId = 1;

  for (let round = 1; round <= rounds; round++) {
    s.round = round; emit();
    const already: ReviewFinding[] = bySeverity(s.candidates).slice(0, 60).map(({ file, line, severity, category, title, detail }) => ({ file, line, severity, category, title, detail: detail.slice(0, 300) }));
    let added = 0;
    await mapLimit(reviewers, 4, async (modelId) => {
      let run: ReviewRun;
      try { run = await t.review({ modelId, diff: o.diff, context: o.context, round, already, think: o.think }); }
      catch (e) { run = { modelId, round, findings: [], summary: "", latencyMs: 0, promptTokens: 0, completionTokens: 0, costUsd: null, error: e instanceof Error ? e.message : String(e) }; }
      s.runs.push(run);
      for (const f of run.findings) {
        if (round > 1 && s.candidates.some((c) => c.round < round && repeatOf(c, f))) continue;
        s.candidates.push({ ...f, id: nextId++, modelId, round });
        added++;
      }
      emit();
    });
    if (round > 1 && added === 0) { s.stopReason = "Round " + round + " found nothing new, so the loop stopped."; break; }
    if (round === rounds) s.stopReason = rounds === 1 ? "Single round (loop off)." : "Reached the limit of " + rounds + " rounds.";
  }

  if (o.verifiers.length && s.candidates.length) {
    s.phase = "verifying"; emit();
    const toVerify = bySeverity(s.candidates).slice(0, MAX_VERIFY_CANDIDATES);
    s.verifies = await Promise.all(o.verifiers.map(async (modelId) => {
      try { return await t.verify({ modelId, diff: o.diff, context: o.context, candidates: toVerify }); }
      catch (e) { return { modelId, findings: [], latencyMs: 0, promptTokens: 0, completionTokens: 0, costUsd: null, error: e instanceof Error ? e.message : String(e) }; }
    }));
    s.final = combineVotes(s.verifies, s.candidates, o.verifiers.length);
  } else {
    s.final = unverified(s.candidates);
  }
  // Pre-existing: the cited line (give or take one, models are often off by one) is not a line this change added.
  const added = addedLines(o.diff);
  for (const f of s.final) {
    const lines = added.get(f.file) ?? [...added.entries()].find(([k]) => k.endsWith(f.file) || f.file.endsWith(k))?.[1];
    if (lines && f.line != null && lines.size && ![f.line - 1, f.line, f.line + 1].some((n) => lines.has(n))) f.preExisting = true;
  }
  s.final.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || SEV[a.severity] - SEV[b.severity] || b.reviewers.length - a.reviewers.length);
  s.phase = "done"; emit();
  return s;
}
