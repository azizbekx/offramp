// Server-side only. Reads pull requests from GitHub for code review.
// The optional token is used for these requests only; it is never stored or logged.
import { capDiff, MAX_DIFF_CHARS } from "./diff";

export class GhError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export interface PrRef { owner: string; repo: string; number?: number }
export interface PrSummary { number: number; title: string; author: string; updatedAt: string; url: string; draft: boolean; additions?: number; deletions?: number }
export interface PrDetail extends PrSummary { body: string; base: string; baseSha: string; head: string; headSha: string; changedFiles: number }

/** Accepts https://github.com/o/r, https://github.com/o/r/pull/12, o/r, o/r#12. Only github.com. */
export function parsePrInput(input: string): PrRef {
  const raw = (input || "").trim();
  const short = /^([\w.-]+)\/([\w.-]+?)(?:#(\d+))?$/.exec(raw);
  if (short) return { owner: short[1], repo: short[2].replace(/\.git$/, ""), ...(short[3] ? { number: Number(short[3]) } : {}) };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch { throw new GhError(400, "Enter a GitHub repository or pull request URL."); }
  if (!/^(www\.)?github\.com$/i.test(u.hostname)) throw new GhError(400, "Only github.com URLs are supported.");
  const p = u.pathname.replace(/^\/+|\/+$/g, "").split("/");
  if (p.length < 2 || !/^[\w.-]+$/.test(p[0]) || !/^[\w.-]+$/.test(p[1])) throw new GhError(400, "The URL must name an owner and a repository.");
  const ref: PrRef = { owner: p[0], repo: p[1].replace(/\.git$/, "") };
  if (p[2] === "pull" && /^\d+$/.test(p[3] ?? "")) ref.number = Number(p[3]);
  return ref;
}

async function gh(path: string, token: string | undefined, accept = "application/vnd.github+json"): Promise<Response> {
  const res = await fetch("https://api.github.com" + path, {
    headers: { Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "offramp-review", ...(token ? { Authorization: "Bearer " + token } : {}) },
    signal: AbortSignal.timeout(20_000), cache: "no-store",
  });
  if (res.ok) return res;
  if (res.status === 404) throw new GhError(404, "Not found. The repository or pull request does not exist, or it is private and needs a token with read access.");
  if (res.status === 401) throw new GhError(401, "GitHub rejected the token.");
  if (res.status === 403 || res.status === 429) {
    const left = res.headers.get("x-ratelimit-remaining");
    throw new GhError(429, left === "0" ? "GitHub rate limit reached for unauthenticated requests. Add a token to continue." : "GitHub refused the request (403). The token may lack access.");
  }
  throw new GhError(502, "GitHub answered HTTP " + res.status + ".");
}

type RawPr = { number: number; title: string; user?: { login?: string }; updated_at: string; html_url: string; draft?: boolean; body?: string | null;
  base?: { ref?: string; sha?: string }; head?: { ref?: string; sha?: string }; changed_files?: number; additions?: number; deletions?: number };
const summary = (p: RawPr): PrSummary => ({ number: p.number, title: p.title, author: p.user?.login ?? "", updatedAt: p.updated_at, url: p.html_url, draft: !!p.draft,
  ...(p.additions != null ? { additions: p.additions, deletions: p.deletions } : {}) });

export async function listOpenPulls(ref: PrRef, token?: string): Promise<PrSummary[]> {
  const res = await gh("/repos/" + ref.owner + "/" + ref.repo + "/pulls?state=open&sort=updated&direction=desc&per_page=30", token);
  return ((await res.json()) as RawPr[]).map(summary);
}

/** Repo-owned review guidance (REVIEW.md first, then AGENTS.md / CLAUDE.md), read at the BASE commit:
 *  the pull request under review must not be able to rewrite the rules it is reviewed by. */
async function reviewGuide(ref: PrRef, sha: string, token?: string): Promise<{ file: string; text: string } | null> {
  for (const f of ["REVIEW.md", ".github/REVIEW.md", "AGENTS.md", "CLAUDE.md"]) {
    try {
      const res = await gh("/repos/" + ref.owner + "/" + ref.repo + "/contents/" + f + "?ref=" + encodeURIComponent(sha), token, "application/vnd.github.raw+json");
      const text = (await res.text()).trim();
      if (text) return { file: f, text: text.slice(0, 6000) };
    } catch { /* not present */ }
  }
  return null;
}

export async function getPull(ref: PrRef & { number: number }, token?: string): Promise<{ pr: PrDetail; diff: string; skipped: string[]; guide: { file: string; text: string } | null }> {
  const base = "/repos/" + ref.owner + "/" + ref.repo + "/pulls/" + ref.number;
  const [meta, diffRes] = await Promise.all([gh(base, token), gh(base, token, "application/vnd.github.diff")]);
  const p = (await meta.json()) as RawPr;
  const rawDiff = await diffRes.text();
  const { diff, skipped } = capDiff(rawDiff, MAX_DIFF_CHARS);
  const pr: PrDetail = { ...summary(p), body: (p.body ?? "").slice(0, 4000), base: p.base?.ref ?? "", baseSha: p.base?.sha ?? "", head: p.head?.ref ?? "", headSha: p.head?.sha ?? "", changedFiles: p.changed_files ?? 0 };
  const guide = pr.baseSha ? await reviewGuide(ref, pr.baseSha, token) : null;
  return { pr, diff, skipped, guide };
}
