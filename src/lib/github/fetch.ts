// Owner: agent A (GitHub connector). Fetches a whole repository as one zip archive and unzips it in memory.
// The optional token is used for the single archive request only; it is never stored or logged.
import { unzipSync, strFromU8 } from "fflate";
import type { RepoRef } from "@/lib/types";

export const SOURCE_EXTS = [".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".go", ".java", ".rb", ".ipynb"];
const SKIP_DIRS = new Set(["node_modules", "vendor", "dist", "build", ".git", ".next", "out", "__pycache__", ".venv", "venv", "site-packages", "coverage", ".turbo", ".cache"]);
const LOCKFILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "poetry.lock", "Pipfile.lock", "Gemfile.lock", "go.sum", "bun.lockb", "uv.lock", "Cargo.lock"]);
export const MAX_ARCHIVE_BYTES = 30 * 1024 * 1024;
export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_FILES = 3000;

/** Error carrying an HTTP status and a message that is safe to show to the user. */
export class GithubError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; this.name = "GithubError"; }
}

/** Accepts https://github.com/owner/repo[.git][/tree/<ref>], github.com/owner/repo, or owner/repo. */
export function parseGithubUrl(input: string): RepoRef {
  const raw = (input || "").trim();
  if (!raw) throw new GithubError(400, "Enter a GitHub repository URL, e.g. https://github.com/owner/repo");
  let path: string;
  if (/^[\w.-]+\/[\w.-]+$/.test(raw)) path = raw;
  else {
    let u: URL;
    try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); }
    catch { throw new GithubError(400, "That does not look like a URL: " + raw.slice(0, 100)); }
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) throw new GithubError(400, "Only github.com repository URLs are supported.");
    path = u.pathname.replace(/^\/+|\/+$/g, "");
  }
  const parts = path.split("/");
  if (parts.length < 2 || !parts[0] || !parts[1]) throw new GithubError(400, "The URL must name an owner and a repository, e.g. https://github.com/owner/repo");
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) throw new GithubError(400, "Invalid owner or repository name in URL.");
  let ref: string | undefined;
  if ((parts[2] === "tree" || parts[2] === "commit") && parts.length > 3) ref = decodeURIComponent(parts.slice(3).join("/"));
  return { owner, repo, ref, url: "https://github.com/" + owner + "/" + repo + (ref ? "/tree/" + ref : "") };
}

function isSourcePath(p: string): boolean {
  const segs = p.split("/");
  const name = segs[segs.length - 1];
  if (LOCKFILES.has(name)) return false;
  if (segs.slice(0, -1).some((s) => SKIP_DIRS.has(s))) return false;
  if (/\.min\.js$|\.bundle\.js$|\.d\.ts$/.test(name)) return false;
  const dot = name.lastIndexOf(".");
  return dot >= 0 && SOURCE_EXTS.includes(name.slice(dot).toLowerCase());
}

/** Notebook -> python source of its code cells (line numbers then refer to this extracted text). */
function notebookToPython(text: string): string | null {
  try {
    const nb = JSON.parse(text) as { cells?: { cell_type?: string; source?: string | string[] }[] };
    if (!Array.isArray(nb.cells)) return null;
    const out: string[] = [];
    nb.cells.forEach((c, i) => {
      if (c.cell_type !== "code") return;
      const src = Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "");
      out.push("# --- notebook cell " + (i + 1) + " ---", src);
    });
    return out.join("\n");
  } catch { return null; }
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_ARCHIVE_BYTES) throw new GithubError(413, "Repository archive is " + (len / 1048576).toFixed(1) + " MB; the limit is 30 MB. Try a smaller repository or a subproject.");
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ARCHIVE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new GithubError(413, "Repository archive is larger than 30 MB; try a smaller repository or a subproject.");
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return buf;
}

export interface FetchedRepo { repo: RepoRef; files: Record<string, string>; warnings: string[]; archiveBytes: number }

export async function fetchRepoFiles(repoUrl: string, token?: string): Promise<FetchedRepo> {
  const repo = parseGithubUrl(repoUrl);
  const tok = token?.trim();
  const ref = repo.ref || "HEAD";
  const refPath = encodeURIComponent(ref).replace(/%2F/g, "/");
  const url = tok
    ? "https://api.github.com/repos/" + repo.owner + "/" + repo.repo + "/zipball/" + refPath
    : "https://codeload.github.com/" + repo.owner + "/" + repo.repo + "/zip/" + refPath;
  const headers: Record<string, string> = { "User-Agent": "offramp-scanner", Accept: "application/vnd.github+json" };
  if (tok) headers.Authorization = "Bearer " + tok;
  let res: Response;
  try {
    res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(25_000) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new GithubError(504, /timeout|abort/i.test(msg) ? "Downloading the repository from GitHub timed out (25 s)." : "Could not reach GitHub: " + msg);
  }
  if (!res.ok) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const where = repo.owner + "/" + repo.repo + (repo.ref ? " @ " + repo.ref : "");
    if (res.status === 429 || (res.status === 403 && remaining === "0")) throw new GithubError(429, "GitHub rate limit reached. Wait a few minutes or provide a GitHub token.");
    if (res.status === 404) throw new GithubError(404, tok
      ? "Repository or ref not found, or the token cannot read it: " + where
      : "Repository not found or private: " + where + ". For a private repository, provide a GitHub token with read access.");
    if (res.status === 401) throw new GithubError(401, "GitHub rejected the token (401). Check that it is valid and has read access to the repository.");
    if (res.status === 403) throw new GithubError(403, "GitHub refused access (403). The token may lack permission for this repository.");
    throw new GithubError(502, "GitHub returned HTTP " + res.status + " for the repository archive.");
  }
  const zip = await readCapped(res);
  const warnings: string[] = [];
  let skippedLarge = 0, eligible = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip, {
      filter: (f) => {
        const p = f.name.replace(/^[^/]+\//, "");
        if (!p || f.name.endsWith("/") || !isSourcePath(p)) return false;
        if (f.originalSize > MAX_FILE_BYTES) { skippedLarge++; return false; }
        eligible++;
        return eligible <= MAX_FILES;
      },
    });
  } catch (e) {
    throw new GithubError(502, "Could not unzip the repository archive: " + (e instanceof Error ? e.message : String(e)));
  }
  const files: Record<string, string> = {};
  let notebooks = 0;
  for (const [name, data] of Object.entries(entries)) {
    const p = name.replace(/^[^/]+\//, "");
    let text = strFromU8(data);
    if (text.includes("\x00")) continue; // binary
    if (p.toLowerCase().endsWith(".ipynb")) { const py = notebookToPython(text); if (py == null) continue; text = py; notebooks++; }
    files[p] = text;
  }
  if (skippedLarge) warnings.push(skippedLarge + " source file(s) larger than 200 KB were skipped.");
  if (eligible > MAX_FILES) warnings.push("Repository has " + eligible + " source files; only the first " + MAX_FILES + " were scanned.");
  if (notebooks) warnings.push("Notebook (.ipynb) line numbers refer to the extracted code cells, not the raw JSON.");
  return { repo, files, warnings, archiveBytes: zip.byteLength };
}
