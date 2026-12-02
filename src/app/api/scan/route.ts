// Owner: agent A. POST {repoUrl?, token?, sample?} -> ScanResult | {error}
import { scanRepo, GithubError } from "@/lib/scanner";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { repoUrl?: unknown; token?: unknown; sample?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Request body must be JSON: {repoUrl, token?, sample?}" }, { status: 400 }); }
  const repoUrl = typeof body.repoUrl === "string" ? body.repoUrl : undefined;
  const token = typeof body.token === "string" && body.token.trim() ? body.token.trim() : undefined;
  const sample = body.sample === true;
  if (!sample && !repoUrl) return Response.json({ error: "Provide a GitHub repository URL or set sample: true." }, { status: 400 });
  try {
    const result = await scanRepo({ repoUrl, token, sample });
    return Response.json(result);
  } catch (e) {
    if (e instanceof GithubError) return Response.json({ error: e.message }, { status: e.status });
    const msg = e instanceof Error ? e.message : String(e);
    // never echo the token back
    const safe = token ? msg.split(token).join("[token]") : msg;
    return Response.json({ error: "Scan failed: " + safe.slice(0, 300) }, { status: 500 });
  }
}
