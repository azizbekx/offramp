// Owner: agent A (scanner). Keep these exported signatures: other modules import them.
import type { ScanResult, RepoRef } from "@/lib/types";
import { SAMPLE_REPO_FILES, SAMPLE_REPO_REF } from "@/data/sample-repo";
import { fetchRepoFiles, GithubError } from "@/lib/github/fetch";
import { detectAll, type Hit } from "./detect";
import { structureHits, informativeness, MAX_STRUCTURED } from "./structure";
import { ROLE_MODELS } from "@/lib/models";

export { GithubError };

/** Total budget for one scan, so the API route finishes well under 60 s. */
const SCAN_BUDGET_MS = 45_000;

export async function scanRepo(input: { repoUrl?: string; token?: string; sample?: boolean }): Promise<ScanResult> {
  const started = Date.now();
  if (input.sample) return scanFiles(SAMPLE_REPO_FILES, SAMPLE_REPO_REF, true, { startedAt: started });
  if (!input.repoUrl) throw new GithubError(400, "Provide a GitHub repository URL or choose the sample repository.");
  const fetched = await fetchRepoFiles(input.repoUrl, input.token);
  const res = await scanFiles(fetched.files, fetched.repo, false, { startedAt: started });
  res.warnings.unshift(...fetched.warnings);
  return res;
}

export async function scanFiles(
  files: Record<string, string>, repo: RepoRef, sample: boolean,
  opts: { startedAt?: number; budgetMs?: number } = {},
): Promise<ScanResult> {
  const deadline = (opts.startedAt ?? Date.now()) + (opts.budgetMs ?? SCAN_BUDGET_MS);
  const warnings: string[] = [];
  const filesScanned = Object.keys(files).length;
  if (sample && filesScanned === 0) warnings.push("The bundled sample repository is empty.");
  const { hits, filesWithHits } = detectAll(files);
  // most informative first, stable by file/line
  const ranked: Hit[] = hits
    .map((h, i) => ({ h, i, s: informativeness(h) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.h);
  const chosen = ranked.slice(0, MAX_STRUCTURED);
  const omitted = ranked.slice(MAX_STRUCTURED);
  if (omitted.length) {
    warnings.push(
      "Found " + hits.length + " closed-model call sites; analysed the " + MAX_STRUCTURED + " most informative (literal model, prompt in code, non-test code first). Not analysed: " +
      omitted.slice(0, 15).map((h) => h.file + ":" + h.line).join(", ") + (omitted.length > 15 ? ", and " + (omitted.length - 15) + " more" : "") + ".",
    );
  }
  const { callSites, fallbacks, fallbackReasons } = chosen.length
    ? await structureHits(chosen, { deadline, concurrency: 4 })
    : { callSites: [], fallbacks: 0, fallbackReasons: {} as Record<string, number> };
  if (fallbacks) {
    const why = Object.entries(fallbackReasons).map(([k, n]) => n + " " + (k === "timeout" ? "out of time" : k === "error" ? "API error" : "unusable answer")).join(", ");
    warnings.push(fallbacks + " call site(s) could not be structured by " + ROLE_MODELS.scanner + " (" + why + "); they use a heuristic description from static analysis.");
  }
  // present in file order
  callSites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  if (!sample && hits.length === 0) warnings.push("No closed-model API calls (OpenAI, Anthropic, Google, Azure OpenAI, LangChain, LiteLLM, Vercel AI SDK, raw HTTP) were found in " + filesScanned + " source files.");
  return {
    repo, scannedAt: new Date().toISOString(), filesScanned, filesWithHits,
    callSites, warnings, sample,
  };
}
