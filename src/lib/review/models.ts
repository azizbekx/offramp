// Model roles for code review. All ids are Token Factory catalogue models (checked against GET /v1/models on 2026-12-02).
// Choices measured with scripts/review-check.mts on the sample diff (2026-12-02).

/** Reviewers that run in every round of the loop: three families, so their blind spots differ.
 *  GLM-5.3 Flash caught 5/5 alone but took 50-70 s per round and hit the token limit in later rounds, so it is opt-in. */
export const DEFAULT_REVIEWERS: string[] = [
  "deepseek-ai/DeepSeek-V4.1-Flash-1017",
  "openai/gpt-oss-120b",
  "nvidia/nemotron-3-super-120b-a12b",
];

/** Two verifiers from families that are not reviewers. Each sees only the diff and the candidates and can only remove.
 *  A finding is confirmed only when both agree (same rule as the two judges in the audit). Reasoning is off:
 *  on the sample it made them 3-5x slower with the same verdicts. */
export const DEFAULT_VERIFIERS: string[] = ["moonshotai/Kimi-K3.1-Pro", "MiniMaxAI/MiniMax-M3"];

/** Per run: keeps the candidate lists sent to later rounds and to the verifiers within the API caps. */
export const MAX_REVIEWERS = 6;
/** Most candidates one verifier call rules on (most severe first); the rest are shown as not verified. */
export const MAX_VERIFY_CANDIDATES = 80;

/** Upper bound on loop rounds (round 1 = independent review, later rounds = "what is still missing"). */
export const MAX_ROUNDS = 3;
