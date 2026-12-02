// Code review with open models on Token Factory. One model call per request; the browser runs the loop (src/lib/review/loop.ts).
//   POST {mode:"review", modelId, diff, context?, round, already?, think?} -> ReviewRun
//   POST {mode:"verify", modelId, diff, context?, candidates}               -> VerifyRun
import { z } from "zod";
import { getOpenModel } from "@/lib/models";
import { MAX_DIFF_CHARS } from "@/lib/review/diff";
import { reviewOnce, verifyOnce } from "@/lib/review/run";
import { MAX_ROUNDS } from "@/lib/review/models";
import type { Candidate, ReviewFinding } from "@/lib/review/types";
import { readJson, badRequest } from "@/lib/evals/schemas";
import { errMsg } from "@/lib/evals/util";

export const maxDuration = 300;

const finding = z.looseObject({
  file: z.string().max(300), line: z.number().int().nullable(), severity: z.enum(["high", "medium", "low"]),
  category: z.string().max(40), title: z.string().max(300), detail: z.string().max(1200).default(""),
});
const common = {
  modelId: z.string().min(1).refine((id) => !!getOpenModel(id), "modelId must be a Token Factory catalogue model"),
  diff: z.string().min(1).max(MAX_DIFF_CHARS, "diff is larger than " + MAX_DIFF_CHARS + " characters"),
  context: z.string().max(12_000).optional(),
};
const body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("review"), ...common, round: z.number().int().min(1).max(MAX_ROUNDS), already: z.array(finding).max(80).optional(), think: z.boolean().optional() }),
  z.object({ mode: z.literal("verify"), ...common, candidates: z.array(finding.extend({ id: z.number().int(), modelId: z.string(), round: z.number().int() })).min(1).max(80) }),
]);

export async function POST(req: Request) {
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  const b = parsed.data;
  try {
    if (b.mode === "review") {
      return Response.json(await reviewOnce({ modelId: b.modelId, diff: b.diff, context: b.context, round: b.round, already: b.already as ReviewFinding[] | undefined, think: b.think }));
    }
    return Response.json(await verifyOnce({ modelId: b.modelId, diff: b.diff, context: b.context, candidates: b.candidates as unknown as Candidate[] }));
  } catch (e) {
    return Response.json({ error: "review failed: " + errMsg(e) }, { status: 502 });
  }
}
