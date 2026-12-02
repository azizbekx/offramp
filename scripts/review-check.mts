// Runs the whole review loop on the bundled sample diff, calling Token Factory directly, and prints what it catches.
// Usage: pnpm tsx --env-file=.env.local scripts/review-check.mts [verifierId ...]
import { reviewOnce, verifyOnce } from "../src/lib/review/run";
import { runReviewLoop } from "../src/lib/review/loop";
import { DEFAULT_REVIEWERS, DEFAULT_VERIFIERS } from "../src/lib/review/models";
import { SAMPLE_REVIEW_DIFF, SAMPLE_REVIEW_CONTEXT, SAMPLE_CLEAN_DIFF, SAMPLE_CLEAN_CONTEXT, SAMPLE_PLANTED, plantedCaught, plantedMatches } from "../src/lib/review/sample";
const clean = process.argv.includes("clean");

const args = process.argv.slice(2).filter((a) => a !== "clean");
const verifiers = args.length ? args : DEFAULT_VERIFIERS;
const transport = { review: reviewOnce, verify: verifyOnce };
{
  const s = await runReviewLoop(transport, { diff: clean ? SAMPLE_CLEAN_DIFF : SAMPLE_REVIEW_DIFF, context: clean ? SAMPLE_CLEAN_CONTEXT : SAMPLE_REVIEW_CONTEXT, reviewers: DEFAULT_REVIEWERS, verifiers, rounds: 2 }, () => {});
  const confirmed = s.final.filter((f) => f.verdict === "confirmed");
  const caught = plantedCaught(confirmed);
  console.log(JSON.stringify({
    verifiers, wallMs: s.wallMs, cost: +s.totalCostUsd.toFixed(5), stop: s.stopReason,
    runs: s.runs.map((r) => r.round + " " + r.modelId.split("/")[1] + " " + r.findings.length + " found " + r.latencyMs + "ms" + (r.error ? " ERR " + r.error : "")),
    perReviewerRound1: Object.fromEntries(s.runs.filter((r) => r.round === 1).map((r) => [r.modelId.split("/")[1], [...plantedCaught(r.findings)].length + "/5"])),
    candidates: s.candidates.length,
    verify: s.verifies.map((v) => ({ m: v.modelId, ms: v.latencyMs, cost: v.costUsd, n: v.findings.length, err: v.error })),
    sample: clean ? "clean (every confirmed finding is a false alarm)" : "planted", confirmed: confirmed.length,
    caughtFinal: [...caught].length + "/5", creditedBy: Object.fromEntries(plantedMatches(confirmed)), missed: SAMPLE_PLANTED.filter((p) => !caught.has(p.id)).map((p) => p.id),
    final: s.final.map((f) => f.verdict + (f.votes != null ? " " + f.votes + "/" + f.voters : "") + (f.preExisting ? " PRE" : "") + " " + f.line + " [" + f.severity + "] x" + f.reviewers.length + " " + f.title + (f.verdict !== "confirmed" ? "  -- " + f.reason : "")),
  }, null, 1));
}
