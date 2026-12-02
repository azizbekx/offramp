// Owner: agent B (eval engine). Server-side only.
import type { CallSite, EvalCase } from "@/lib/types";
import { getGoldCases } from "@/data/sample-cases";
import { ROLE_MODELS } from "@/lib/models";
import { chat, parseJsonLoose } from "@/lib/llm/tokenfactory";
import { withDeadline } from "./util";

/** Gold cases if the call site belongs to the sample repo, otherwise n synthetic inputs written by ROLE_MODELS.caseWriter. */
export async function generateCases(callSite: CallSite, n: number, opts?: { deadline?: number }): Promise<EvalCase[]> {
  n = Math.max(1, Math.min(12, Math.floor(n) || 6));
  const gold = getGoldCases(callSite);
  if (gold.length) return gold.slice(0, n);

  const vars = callSite.inputVariables.length ? callSite.inputVariables : ["input"];
  const deadline = opts?.deadline ?? Date.now() + 50_000;
  const prompt = [
    "You write realistic test inputs for an LLM call found in a codebase.",
    "Call site: " + callSite.name + " - " + callSite.purpose,
    "Task type: " + callSite.taskType + "; output format: " + callSite.outputFormat +
      (callSite.labels?.length ? "; labels: " + callSite.labels.join(", ") : "") +
      (callSite.jsonFields?.length ? "; JSON fields: " + callSite.jsonFields.join(", ") : ""),
    callSite.systemPrompt ? "System prompt:\n" + callSite.systemPrompt.slice(0, 2000) : "",
    callSite.userPromptTemplate ? "User prompt template:\n" + callSite.userPromptTemplate.slice(0, 2000) : "",
    "",
    "Write " + n + " varied, realistic inputs a production system would really send: mix easy and hard cases, edge cases, different lengths and tones." +
      (callSite.labels?.length ? " Cover different expected labels." : ""),
    "Each input is an object with exactly these string keys: " + vars.join(", ") + ".",
    "Answer with only a JSON array of " + n + " objects. No prose.",
  ].filter(Boolean).join("\n");

  const res = await withDeadline(
    () => chat({ model: ROLE_MODELS.caseWriter, messages: [{ role: "user", content: prompt }], maxTokens: 4000, temperature: 0.7, timeoutMs: 45_000, disableThinking: true }),
    deadline, "case writer",
  );
  let arr = parseJsonLoose<unknown>(res.text);
  if (arr && !Array.isArray(arr) && typeof arr === "object") {
    const firstArr = Object.values(arr as Record<string, unknown>).find(Array.isArray);
    arr = firstArr ?? null;
  }
  if (!Array.isArray(arr)) throw new Error("case writer returned no parseable JSON array");

  const cases: EvalCase[] = [];
  for (const item of arr) {
    if (cases.length >= n) break;
    if (!item || typeof item !== "object") {
      if (typeof item === "string" && vars.length === 1) cases.push(mk(callSite, cases.length, { [vars[0]]: item }));
      continue;
    }
    const rec = item as Record<string, unknown>;
    const input: Record<string, string> = {};
    for (const v of vars) {
      const val = rec[v];
      input[v] = val == null ? "" : typeof val === "string" ? val : JSON.stringify(val);
    }
    if (Object.values(input).every((x) => !x.trim())) continue;
    cases.push(mk(callSite, cases.length, input));
  }
  if (!cases.length) throw new Error("case writer returned no usable inputs");
  return cases;
}

function mk(callSite: CallSite, i: number, input: Record<string, string>): EvalCase {
  return { id: callSite.id + "_s" + (i + 1), callSiteId: callSite.id, input, source: "synthetic" };
}
