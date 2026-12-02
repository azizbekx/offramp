// Owner: agent B (eval engine). Request validation for /api/cases, /api/run, /api/score.
import { z } from "zod";
import type { CallSite, EvalCase, ModelOutput } from "@/lib/types";

export const callSiteSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().default(""),
  purpose: z.string().default(""),
  provider: z.string(),
  model: z.string().nullable(),
  taskType: z.string().default("other"),
  systemPrompt: z.string().nullable().default(null),
  userPromptTemplate: z.string().nullable().default(null),
  inputVariables: z.array(z.string()).default([]),
  outputFormat: z.enum(["label", "json", "text"]),
  labels: z.array(z.string()).optional(),
  jsonFields: z.array(z.string()).optional(),
}).transform((x) => x as unknown as CallSite);

export const caseSchema = z.looseObject({
  id: z.string().min(1),
  callSiteId: z.string(),
  input: z.record(z.string(), z.string()),
  gold: z.string().optional(),
  source: z.enum(["gold", "synthetic"]),
}).transform((x) => x as unknown as EvalCase);

export const outputSchema = z.looseObject({
  caseId: z.string(),
  modelId: z.string(),
  output: z.string(),
  latencyMs: z.number(),
  promptTokens: z.number(),
  completionTokens: z.number(),
  costUsd: z.number(),
  error: z.string().optional(),
}).transform((x) => x as unknown as ModelOutput);

export const closedKeysSchema = z.object({
  openai: z.string().optional(), anthropic: z.string().optional(), google: z.string().optional(),
}).optional();

export const MAX_CASES_PER_REQUEST = 6;

export async function readJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return undefined; }
}

export function badRequest(err: z.ZodError | string): Response {
  const msg = typeof err === "string" ? err : err.issues.slice(0, 3).map((i) => (i.path.join(".") || "body") + ": " + i.message).join("; ");
  return Response.json({ error: "invalid request: " + msg }, { status: 400 });
}
