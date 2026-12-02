// Owner: agent B (eval engine). POST {callSite, cases (max 6), modelId, closedKeys?} -> {outputs}
// Closed keys are used for this request only: never stored, never logged.
import { z } from "zod";
import { runModel, isClosedOriginal } from "@/lib/evals/run";
import { getOpenModel } from "@/lib/models";
import { callSiteSchema, caseSchema, closedKeysSchema, readJson, badRequest, MAX_CASES_PER_REQUEST } from "@/lib/evals/schemas";
import { errMsg } from "@/lib/evals/util";
import { HOSTED_KEY, HOSTED_PROVIDERS, hostedProvider } from "@/lib/hosted";

export const maxDuration = 60;

const bodySchema = z.object({
  callSite: callSiteSchema,
  cases: z.array(caseSchema).min(1).max(MAX_CASES_PER_REQUEST),
  modelId: z.string().min(1),
  closedKeys: closedKeysSchema,
});

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  const { callSite, cases, modelId } = parsed.data;
  let closedKeys = parsed.data.closedKeys;
  // Demo keys: only for the listed models, and only when the request is for this call site's original model.
  for (const p of HOSTED_PROVIDERS) {
    if (closedKeys?.[p] !== HOSTED_KEY) continue;
    const k = p === "openai" ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
    closedKeys = { ...closedKeys, [p]: k && hostedProvider(callSite.provider, modelId) === p && modelId === callSite.model ? k : undefined };
  }
  if (!getOpenModel(modelId) && !isClosedOriginal(callSite, modelId)) {
    return badRequest("modelId must be a Token Factory catalogue model or this call site's original closed model");
  }
  try {
    const outputs = await runModel(callSite, cases, modelId, { closedKeys, deadline: Date.now() + 50_000 });
    return Response.json({ outputs });
  } catch (e) {
    return Response.json({ error: "run failed: " + errMsg(e) }, { status: 500 });
  }
}
