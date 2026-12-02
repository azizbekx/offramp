// Owner: agent B (eval engine). POST {callSite, cases, referenceOutputs|null, candidateOutputs} -> {scores}
import { z } from "zod";
import { scoreOutputs } from "@/lib/evals/score";
import { callSiteSchema, caseSchema, outputSchema, readJson, badRequest, MAX_CASES_PER_REQUEST } from "@/lib/evals/schemas";
import { errMsg } from "@/lib/evals/util";

export const maxDuration = 60;

const bodySchema = z.object({
  callSite: callSiteSchema,
  cases: z.array(caseSchema).min(1).max(24),
  referenceOutputs: z.array(outputSchema).nullable().default(null),
  candidateOutputs: z.array(outputSchema).min(1).max(MAX_CASES_PER_REQUEST * 2),
});

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  const { callSite, cases, referenceOutputs, candidateOutputs } = parsed.data;
  if (callSite.outputFormat === "text" && candidateOutputs.length > MAX_CASES_PER_REQUEST) {
    return badRequest("at most " + MAX_CASES_PER_REQUEST + " candidate outputs per request for text scoring (two judge calls each)");
  }
  try {
    const scores = await scoreOutputs(callSite, cases, referenceOutputs, candidateOutputs, { deadline: Date.now() + 50_000 });
    return Response.json({ scores });
  } catch (e) {
    return Response.json({ error: "scoring failed: " + errMsg(e) }, { status: 500 });
  }
}
