// Owner: agent B (eval engine). Server-side only.
import type { CallSite, EvalCase, ModelOutput, CaseScore, JudgeVote } from "@/lib/types";
import { ROLE_MODELS } from "@/lib/models";
import { chat, parseJsonLoose, stripThink } from "@/lib/llm/tokenfactory";
import { mapLimit, withDeadline, errMsg } from "./util";

/** CaseScore plus what the judges cost on Token Factory (two_judges only). Extra field; structurally a CaseScore. */
export type ScoredCase = CaseScore & { judgeCostUsd?: number };

export const JSON_PASS_THRESHOLD = 0.9;

export function normalizeLabel(s: string): string {
  const line = stripThink(s).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line
    .toLowerCase()
    .replace(/^(label|answer|category|class|output)\s*[:=-]\s*/, "")
    .replace(/[`*"'“”‘’]/g, "")
    .replace(/[.,;:!?]+$/g, "")
    .replace(/[-_\s]+/g, " ")
    .trim();
}

function normValue(v: unknown): unknown {
  if (v == null) return null;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase().replace(/\s+/g, " ");
    if (t !== "" && !isNaN(Number(t))) return Number(t);
    if (t === "true" || t === "false") return t === "true";
    if (t === "" || t === "null" || t === "none" || t === "n/a") return null;
    return t;
  }
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.map(normValue).map((x) => JSON.stringify(x)).sort();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.keys(o).sort().reduce<Record<string, unknown>>((acc, k) => { acc[k.toLowerCase()] = normValue(o[k]); return acc; }, {});
  }
  return String(v);
}
const same = (a: unknown, b: unknown) => JSON.stringify(normValue(a)) === JSON.stringify(normValue(b));

export function scoreJson(target: string, candidate: string): { score: number; detail: string } | null {
  const t = parseJsonLoose<unknown>(target);
  if (t == null) return null; // target unusable: case cannot be scored
  const c = parseJsonLoose<unknown>(candidate);
  if (c == null) return { score: 0, detail: "candidate output is not parseable JSON" };
  if (typeof t !== "object" || Array.isArray(t)) {
    const ok = same(t, c);
    return { score: ok ? 1 : 0, detail: ok ? "JSON value matches" : "JSON value differs" };
  }
  const tObj = t as Record<string, unknown>;
  const cObj = (c && typeof c === "object" && !Array.isArray(c) ? c : {}) as Record<string, unknown>;
  const cKeys = new Map(Object.keys(cObj).map((k) => [k.toLowerCase(), k]));
  const fields = Object.keys(tObj);
  if (!fields.length) return null;
  const missed: string[] = [];
  let hits = 0;
  for (const f of fields) {
    const ck = cKeys.get(f.toLowerCase());
    if (ck !== undefined && same(tObj[f], cObj[ck])) hits++;
    else missed.push(f);
  }
  const score = hits / fields.length;
  return { score, detail: hits + "/" + fields.length + " fields match" + (missed.length ? "; differ: " + missed.slice(0, 6).join(", ") : "") };
}

/** vote null = the judge gave no usable vote (error, timeout, unparseable). Such a case is left unscored, never counted as a fail. */
async function judge(model: string, callSite: CallSite, c: EvalCase, target: string, candidate: string, deadline: number): Promise<{ vote: JudgeVote | null; cost: number; problem?: string }> {
  const prompt = [
    "You compare two answers produced for the same request in a production system.",
    "Task: " + callSite.name + " - " + callSite.purpose,
    callSite.systemPrompt ? "System prompt given to the model:\n" + callSite.systemPrompt.slice(0, 1500) : "",
    "Input:\n" + Object.entries(c.input).map(([k, v]) => k + ": " + v).join("\n").slice(0, 4000),
    "Reference answer:\n" + target.slice(0, 4000),
    "Candidate answer:\n" + candidate.slice(0, 4000),
    "",
    "Would the candidate answer serve the same purpose for this task as the reference? Wording and style may differ; facts, decisions and required content must not. Missing key information, wrong facts, or a wrong decision means not equivalent.",
    'Answer with only JSON: {"equivalent": true or false, "reason": "one short sentence"}',
  ].filter(Boolean).join("\n\n");
  try {
    const r = await withDeadline(() => chat({ model, messages: [{ role: "user", content: prompt }], maxTokens: 1500, temperature: 0, timeoutMs: 40_000, disableThinking: true }), deadline, "judge " + model);
    const j = parseJsonLoose<{ equivalent?: unknown; reason?: unknown }>(r.text);
    let eq: boolean | null = null;
    if (j && typeof j === "object" && "equivalent" in j) eq = j.equivalent === true || String(j.equivalent).toLowerCase() === "true";
    else {
      const m = /"?equivalent"?\s*[:=]\s*"?(true|false)/i.exec(r.text);
      if (m) eq = m[1].toLowerCase() === "true";
    }
    if (eq === null) return { vote: null, cost: r.costUsd, problem: "unparseable answer from " + model };
    return { vote: { judgeModel: model, equivalent: eq, reason: String(j?.reason ?? "").slice(0, 300) }, cost: r.costUsd };
  } catch (e) {
    return { vote: null, cost: 0, problem: model + " failed: " + errMsg(e) };
  }
}

/** Score candidate outputs. Uses case.gold when present, otherwise the reference output for that case.
 *  Cases with no usable target (no gold and the reference failed) are left out rather than scored. */
export async function scoreOutputs(callSite: CallSite, cases: EvalCase[], referenceOutputs: ModelOutput[] | null, candidateOutputs: ModelOutput[], opts?: { deadline?: number }): Promise<ScoredCase[]> {
  const deadline = opts?.deadline ?? Date.now() + 50_000;
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const refByCase = new Map((referenceOutputs ?? []).filter((o) => !o.error && o.output.trim()).map((o) => [o.caseId, o.output]));
  const fmt = callSite.outputFormat;
  const method: CaseScore["method"] = fmt === "label" ? "exact_label" : fmt === "json" ? "json_fields" : "two_judges";

  // Text judging makes 2 calls per case; 2 cases at a time keeps 4 calls in flight.
  const results = await mapLimit(candidateOutputs, fmt === "text" ? 2 : 8, async (o): Promise<ScoredCase | null> => {
    const c = caseById.get(o.caseId);
    if (!c) return null;
    const target = c.gold ?? refByCase.get(o.caseId);
    if (target == null || target === "") return null;
    const base = { caseId: o.caseId, modelId: o.modelId, method };
    if (o.error || !o.output.trim()) return { ...base, pass: false, score: 0, detail: "no answer: " + (o.error ?? "empty output") };
    try {
      if (fmt === "label") {
        const ok = normalizeLabel(o.output) === normalizeLabel(target);
        return { ...base, pass: ok, score: ok ? 1 : 0, detail: ok ? "label matches" : "got \"" + normalizeLabel(o.output).slice(0, 60) + "\", expected \"" + normalizeLabel(target) + "\"" };
      }
      if (fmt === "json") {
        const s = scoreJson(target, o.output);
        if (!s) return null;
        return { ...base, pass: s.score >= JSON_PASS_THRESHOLD, score: s.score, detail: s.detail };
      }
      const [a, b] = await Promise.all(ROLE_MODELS.judges.map((m) => judge(m, callSite, c, target, o.output, deadline)));
      if (!a.vote || !b.vote) return null; // a judge gave no vote: not measured, so not scored
      const votes = [a.vote, b.vote];
      const yes = votes.filter((v) => v.equivalent).length;
      return { ...base, pass: yes === 2, score: yes / 2, detail: yes === 2 ? "both judges: equivalent" : yes === 1 ? "judges disagree" : "both judges: not equivalent", judgeVotes: votes, judgeCostUsd: a.cost + b.cost };
    } catch (e) {
      return { ...base, pass: false, score: 0, detail: "scoring error: " + errMsg(e) };
    }
  });
  return results.filter((x): x is ScoredCase => x !== null);
}
