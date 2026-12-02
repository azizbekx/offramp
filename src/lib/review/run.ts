// Server-side only: one reviewer call and one verifier call on Token Factory.
import { chat } from "../llm/tokenfactory";
import { getOpenModel } from "../models";
import { parseReview, parseVerify, reviewMessages, verifyMessages } from "./prompt";
import type { Candidate, ReviewFinding, ReviewRun, VerifyRun } from "./types";

const usage = (r: { modelId: string; latencyMs: number; promptTokens: number; completionTokens: number; costUsd: number }) => ({
  modelId: r.modelId, latencyMs: r.latencyMs, promptTokens: r.promptTokens, completionTokens: r.completionTokens,
  costUsd: getOpenModel(r.modelId) ? r.costUsd : null,
});

export async function reviewOnce(opts: {
  modelId: string; diff: string; context?: string; round: number; already?: ReviewFinding[]; think?: boolean; timeoutMs?: number;
}): Promise<ReviewRun> {
  const r = await chat({
    model: opts.modelId, messages: reviewMessages(opts.diff, opts.context, opts.already ?? []),
    maxTokens: opts.think ? 10_000 : 8000, timeoutMs: opts.timeoutMs ?? 80_000, disableThinking: !opts.think,
  });
  const parsed = parseReview(r.text);
  const base = { ...usage(r), round: opts.round };
  if (!parsed) {
    return { ...base, findings: [], summary: "", error: r.truncated ? "answer cut off at the token limit before any finding" : "answer was not readable JSON" };
  }
  return { ...base, ...parsed, ...(r.truncated && !parsed.findings.length ? { error: "answer cut off at the token limit" } : {}) };
}

export async function verifyOnce(opts: {
  modelId: string; diff: string; context?: string; candidates: Candidate[]; timeoutMs?: number;
}): Promise<VerifyRun> {
  const r = await chat({
    model: opts.modelId, messages: verifyMessages(opts.diff, opts.context, opts.candidates),
    maxTokens: 12_000, timeoutMs: opts.timeoutMs ?? 80_000, disableThinking: true,
  });
  const parsed = parseVerify(r.text, opts.candidates);
  if (!parsed) return { ...usage(r), findings: [], error: r.truncated ? "verifier answer cut off at the token limit" : "verifier answer was not readable JSON" };
  return { ...usage(r), findings: parsed.findings, ...(parsed.skipped.length ? { error: parsed.skipped.length + " candidate(s) were not ruled on" } : {}) };
}
