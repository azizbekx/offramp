// Owner: agent B (eval engine). Server-side only.
import type { CallSite, EvalCase, ModelOutput, ClosedKeys } from "@/lib/types";
import { getOpenModel } from "@/lib/models";
import { chat, type ChatMessage, type ChatResult } from "@/lib/llm/tokenfactory";
import { closedChat, closedProviderOf } from "@/lib/llm/closed";
import { mapLimit, withDeadline, errMsg } from "./util";

const CONCURRENCY = 4;

/** Fill {var} / {{var}} placeholders. Missing template -> "var: value" lines. */
export function buildMessages(callSite: CallSite, input: Record<string, string>): ChatMessage[] {
  const vars = Object.keys(input);
  let user: string;
  if (callSite.userPromptTemplate) {
    user = callSite.userPromptTemplate.replace(/\{\{?\s*([A-Za-z_][\w.]*)\s*\}?\}/g, (m, name: string) =>
      Object.prototype.hasOwnProperty.call(input, name) ? input[name] : m);
    // Variables the template never mentions still need to reach the model.
    const unused = vars.filter((v) => input[v] && !user.includes(input[v]));
    if (unused.length) user += "\n\n" + unused.map((v) => v + ": " + input[v]).join("\n");
  } else {
    user = vars.length === 1 ? input[vars[0]] : vars.map((v) => v + ": " + input[v]).join("\n");
  }

  let instruction = "";
  if (callSite.outputFormat === "label") {
    instruction = callSite.labels?.length
      ? "Answer with only the label, exactly one of: " + callSite.labels.join(", ") + ". No other text."
      : "Answer with only the label. No other text.";
  } else if (callSite.outputFormat === "json") {
    instruction = "Answer with only a JSON object" + (callSite.jsonFields?.length ? " with the fields: " + callSite.jsonFields.join(", ") : "") +
      ". No prose, no code fences.";
  }
  const system = [callSite.systemPrompt ?? "", instruction].filter(Boolean).join("\n\n");
  const msgs: ChatMessage[] = [];
  if (system) msgs.push({ role: "system", content: system });
  msgs.push({ role: "user", content: user });
  return msgs;
}

/** Is this model id the call site's original closed model (as opposed to an open Token Factory model)? */
export function isClosedOriginal(callSite: CallSite, modelId: string): boolean {
  return !getOpenModel(modelId) && !!callSite.model && modelId === callSite.model && !!closedProviderOf(callSite.provider);
}

/** Run one model (open on Token Factory, or the call site's original closed model) over the cases. Never throws per case: failures become ModelOutput.error. */
export async function runModel(callSite: CallSite, cases: EvalCase[], modelId: string, opts?: { closedKeys?: ClosedKeys; deadline?: number }): Promise<ModelOutput[]> {
  const deadline = opts?.deadline ?? Date.now() + 50_000;
  const open = !!getOpenModel(modelId);
  const closed = !open && isClosedOriginal(callSite, modelId);
  const provider = closedProviderOf(callSite.provider);
  const maxTokens = callSite.outputFormat === "text" ? 3000 : 2000;

  return mapLimit(cases, CONCURRENCY, async (c): Promise<ModelOutput> => {
    const base = { caseId: c.id, modelId, output: "", latencyMs: 0, promptTokens: 0, completionTokens: 0, costUsd: 0 };
    try {
      let call: () => Promise<ChatResult>;
      const messages = buildMessages(callSite, c.input);
      if (open) {
        // Candidates answer directly (reasoning off): that is how a classification/extraction call would run in production.
        call = () => chat({ model: modelId, messages, maxTokens, temperature: 0, timeoutMs: 40_000, disableThinking: true });
      } else if (closed && provider) {
        if (!opts?.closedKeys?.[provider]) throw new Error("no " + provider + " key supplied for the original model");
        const keys = opts.closedKeys;
        call = () => closedChat({ provider, model: modelId, messages, keys, maxTokens: 4000, timeoutMs: 40_000 });
      } else {
        throw new Error("unknown model id: not in the Token Factory catalogue and not this call site's original model");
      }
      const r = await withDeadline(call, deadline, modelId);
      if (r.truncated) return { ...base, latencyMs: r.latencyMs, promptTokens: r.promptTokens, completionTokens: r.completionTokens, costUsd: r.costUsd, error: "answer cut off at the token limit" };
      if (!r.text.trim()) return { ...base, latencyMs: r.latencyMs, promptTokens: r.promptTokens, completionTokens: r.completionTokens, costUsd: r.costUsd, error: "empty answer" };
      return { ...base, output: r.text, latencyMs: r.latencyMs, promptTokens: r.promptTokens, completionTokens: r.completionTokens, costUsd: r.costUsd };
    } catch (e) {
      return { ...base, error: errMsg(e) };
    }
  });
}
