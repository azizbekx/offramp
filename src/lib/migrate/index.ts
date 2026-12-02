// Owner: agent D (migration). generateMigration(callSite, targetModelId) -> MigrationArtifact.
import type { CallSite, MigrationArtifact, Verdict } from "@/lib/types";
import { TOKEN_FACTORY_BASE_URL, getOpenModel } from "@/lib/models";
import { codeWindow, snippetStartLine, toLines, unifiedDiff } from "./diff";
import { rewriteOpenAI, rewriteWithLLM, type RewriteResult } from "./rewrite";
import { closedEndpoint, fallbackYaml } from "./config";

export { buildCombinedConfig, PYTHON_SHIM, TS_SHIM } from "./shim";

/** Extra fields beyond the shared MigrationArtifact contract (all optional for consumers). */
export interface MigrationArtifactExt extends MigrationArtifact {
  method: "deterministic" | "llm" | "manual";
  snippetStartLine: number;
}

function isOpenAISdk(cs: CallSite): boolean {
  return cs.provider === "openai" && /^(openai|@?openai(\/.*)?)$/i.test(cs.sdk.trim());
}

const REASONING_HINT = /nemotron|deepseek|gpt-oss|qwen3(?!.*instruct)|think|r1\b|kimi|glm/i;

export async function generateMigration(
  callSite: CallSite,
  targetModelId: string,
  opts?: { verdict?: Verdict },
): Promise<MigrationArtifactExt> {
  // Only the contiguous code window is patched; appended "referenced definition" blocks are context, not file lines.
  const cs: CallSite = { ...callSite, snippet: codeWindow(callSite.snippet) };
  const verdict = opts?.verdict ?? "migrate";
  const { start, how } = snippetStartLine(cs);
  const nLines = toLines(cs.snippet).length;
  const range = start + "-" + (start + nLines - 1);
  const notes: string[] = [];

  let rw: RewriteResult;
  let method: MigrationArtifactExt["method"];
  if (isOpenAISdk(cs)) {
    rw = rewriteOpenAI(cs, targetModelId);
    method = "deterministic";
    if (rw.code === null && !rw.manual?.length) { rw = await rewriteWithLLM(cs, targetModelId); method = "llm"; }
  } else {
    rw = await rewriteWithLLM(cs, targetModelId);
    method = "llm";
  }

  // Manual steps go first: an applied patch without them can be wrong (e.g. client built outside the snippet).
  if (rw.manual?.length) notes.push(...rw.manual.map((m) => "MANUAL: " + m));
  let patch = "";
  if (rw.code !== null) patch = unifiedDiff(cs.file, cs.snippet, rw.code, start);
  if (!patch) {
    method = "manual";
    notes.push(
      "MANUAL STEPS REQUIRED: no automatic patch could be produced for this call site.",
      "1. Install the OpenAI SDK (Python: pip install openai; JS/TS: npm i openai).",
      "2. Create a client with base URL " + TOKEN_FACTORY_BASE_URL + " and the API key from NEBIUS_API_KEY.",
      "3. Replace the " + cs.sdk + " call with client.chat.completions.create(model=\"" + targetModelId + "\", messages=[system, user], max_tokens=...).",
      "4. Read the answer from choices[0].message.content.",
    );
  } else {
    notes.push(
      "Patch generated from the scanned snippet only (" + cs.file + " lines " + range + "); review it against the full file before merging.",
      "Line numbers: " + how + ".",
    );
    const body = patch.trimEnd().split("\n").slice(3);
    if ((start > 1 && !body[0].startsWith(" ")) || !body[body.length - 1].startsWith(" ")) {
      notes.push("The change touches the first or last line of the scanned snippet, so the hunk has no surrounding context on that side; apply it with `git apply --unidiff-zero` (plain `patch` or `git apply` may refuse it).");
    }
  }
  notes.push(...rw.notes);

  // Behaviour differences to check
  const om = getOpenModel(targetModelId);
  if (!isOpenAISdk(cs)) notes.push("Response handling outside the snippet (e.g. .content[0].text, .text, candidates[...]) must also move to choices[0].message.content.");
  if (cs.outputFormat === "json") notes.push("JSON mode (response_format) is not supported by every open model; keep the prompt asking for JSON and parse tolerantly (strip code fences, extract the first {...}).");
  if (REASONING_HINT.test(targetModelId)) notes.push(targetModelId + " may emit reasoning text (<think>...</think>) before the answer; strip it before parsing or showing the output.");
  else notes.push("If you later switch to a reasoning model, strip <think>...</think> blocks from the output.");
  notes.push("Set max_tokens explicitly: default output limits differ between providers and open models" + (om?.contextK ? "; " + targetModelId + " has a " + om.contextK + "K context window" : "") + ".");
  if (cs.usesTools) notes.push("This call uses tools: check that " + targetModelId + " supports OpenAI-style tool calls and returns tool_calls in the same shape.");
  if (cs.usesVision) notes.push("This call sends images: check that " + targetModelId + " accepts image inputs; many open text models do not.");
  if (cs.streaming) notes.push("Streaming: Token Factory streams OpenAI-style SSE chunks (choices[0].delta.content); update any provider-specific stream handling.");
  if (cs.provider === "anthropic") notes.push("Anthropic's top-level system parameter becomes a {role: \"system\"} message; stop_sequences becomes stop.");
  if (cs.sensitivity?.level && cs.sensitivity.level !== "none") notes.push("This call may send personal or confidential data (" + cs.sensitivity.reasons.join("; ") + "): confirm Token Factory's data terms and region" + (om?.region ? " (" + om.region + ")" : "") + " are acceptable.");
  notes.push("Fallback: wire this call through the downloadable llm router (offramp_router.py / offramp-router.ts) with the fallback config to fail over automatically.");

  const closed = closedEndpoint(cs.provider);
  const envChanges = [
    "NEBIUS_API_KEY=<your Nebius Token Factory API key>  (new, required)",
    "keep " + closed.keyEnv + " while the closed model is configured as the fallback in offramp.fallback.yaml",
    "remove " + closed.keyEnv + " only once no fallback uses it and nothing else in the codebase reads it",
  ];

  return {
    callSiteId: cs.id,
    targetModelId,
    patch,
    envChanges,
    notes,
    fallbackConfig: fallbackYaml(cs, targetModelId, verdict),
    method,
    snippetStartLine: start,
  };
}
