// Owner: agent B (eval engine). POST {callSite, n} -> {cases}
import { z } from "zod";
import { generateCases } from "@/lib/evals/cases";
import { callSiteSchema, readJson, badRequest } from "@/lib/evals/schemas";
import { errMsg } from "@/lib/evals/util";

export const maxDuration = 60;

const bodySchema = z.object({ callSite: callSiteSchema, n: z.number().int().min(1).max(12).default(6) });

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  try {
    const cases = await generateCases(parsed.data.callSite, parsed.data.n, { deadline: Date.now() + 50_000 });
    return Response.json({ cases });
  } catch (e) {
    return Response.json({ error: "could not generate test cases: " + errMsg(e) }, { status: 502 });
  }
}
