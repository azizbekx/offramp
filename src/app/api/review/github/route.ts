// POST {input: repo or pull request URL, token?} -> {pulls} for a repository, or {pr, diff, skipped, guide} for one pull request.
// The token is used for these GitHub requests only: never stored, never logged.
import { z } from "zod";
import { readJson, badRequest } from "@/lib/evals/schemas";
import { GhError, getPull, listOpenPulls, parsePrInput } from "@/lib/review/github";

export const maxDuration = 60;

const body = z.object({ input: z.string().min(1).max(300), token: z.string().max(400).optional() });

export async function POST(req: Request) {
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  const token = parsed.data.token?.trim() || undefined;
  try {
    const ref = parsePrInput(parsed.data.input);
    if (ref.number) {
      const out = await getPull({ ...ref, number: ref.number }, token);
      if (!out.diff.trim()) return Response.json({ error: "Nothing to review: the diff is empty or every file is over the size limit (" + out.skipped.length + " skipped)." }, { status: 422 });
      return Response.json({ repo: ref.owner + "/" + ref.repo, ...out });
    }
    return Response.json({ repo: ref.owner + "/" + ref.repo, pulls: await listOpenPulls(ref, token) });
  } catch (e) {
    if (e instanceof GhError) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Could not reach GitHub." }, { status: 502 });
  }
}
