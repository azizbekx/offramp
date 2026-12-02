// Code review with open models. Types for /api/review and the /review page.
// Kept here (not in src/lib/types.ts, which is the shared contract).

export type Severity = "high" | "medium" | "low";
export type FindingCategory = "bug" | "security" | "performance" | "reliability" | "maintainability" | "other";

/** One issue a reviewer model found in the diff. line is a line number in the NEW version of the file. */
export interface ReviewFinding {
  file: string;
  line: number | null;
  severity: Severity;
  category: FindingCategory;
  title: string;
  detail: string;
  suggestion?: string;
}

/** Measured cost and latency of one model call. costUsd is null when the model's price is unknown. */
export interface CallUsage {
  modelId: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number | null;
}

/** One reviewer model's answer in one round of the loop. */
export interface ReviewRun extends CallUsage {
  round: number;
  findings: ReviewFinding[];
  summary: string;
  error?: string;
}

/** A finding from some reviewer in some round, numbered for the verifier. */
export interface Candidate extends ReviewFinding {
  id: number;
  modelId: string;
  round: number;
}

/** The verifier's ruling on a group of candidates that describe the same defect. */
export interface VerifiedFinding extends ReviewFinding {
  candidateIds: number[];
  /** Distinct reviewer models that reported this defect. */
  reviewers: string[];
  /** confirmed: every verifier that answered agreed it is real. disputed: verifiers split. rejected: none confirmed it.
   *  unverified: verification was skipped, failed, or did not rule on these candidates. */
  verdict: "confirmed" | "disputed" | "rejected" | "unverified";
  reason: string;
  /** Verifiers that confirmed / verifiers that ruled on it. */
  votes?: number;
  voters?: number;
  /** The line is not one the pull request added, so the defect was there before this change. */
  preExisting?: boolean;
}

export interface VerifyRun extends CallUsage {
  findings: VerifiedFinding[];
  error?: string;
}

/** A planted issue in the bundled sample diff. */
export interface PlantedIssue {
  id: string;
  file: string;
  line: number;
  title: string;
}
