// Owner: agent D (migration). POST {callSite, targetModelId, verdict?} -> MigrationArtifact | {error}
import { z } from "zod";
import type { CallSite } from "@/lib/types";
import { generateMigration } from "@/lib/migrate";

export const maxDuration = 60;

const Body = z.object({
  callSite: z.object({
    id: z.string(),
    file: z.string(),
    line: z.number(),
    language: z.string(),
    provider: z.string(),
    sdk: z.string(),
    snippet: z.string(),
  }),
  targetModelId: z.string().min(1),
  verdict: z.enum(["migrate", "migrate_with_review", "keep_closed"]).optional(),
});

export async function POST(request: Request) {
  let raw: unknown;
  try { raw = await request.json(); } catch { return Response.json({ error: "Body must be JSON" }, { status: 400 }); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid body: " + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ") }, { status: 400 });
  }
  try {
    // zod checked the fields the generator relies on; the rest of the CallSite is passed through untouched.
    const callSite = (raw as { callSite: CallSite }).callSite;
    const artifact = await generateMigration(callSite, parsed.data.targetModelId, { verdict: parsed.data.verdict });
    return Response.json(artifact);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
