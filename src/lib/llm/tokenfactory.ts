// Lead-owned. Shared Token Factory client (OpenAI-compatible). Server-side only.
import { TOKEN_FACTORY_BASE_URL, getOpenModel } from "../models";

export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
export interface ChatResult {
  text: string;            // final answer, <think> blocks stripped
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  modelId: string;
  /** true when the model hit max_tokens (finish_reason "length"); the text is then incomplete and may be raw reasoning. */
  truncated?: boolean;
}

/** Reasoning models wrap thoughts in <think>…</think>; scoring that text gives false failures. */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "").trim();
}

/** Parse JSON from a model answer that may be wrapped in prose or code fences. Returns null if none. */
export function parseJsonLoose<T = unknown>(text: string): T | null {
  const t = stripThink(text).replace(/```(?:json)?/gi, "").trim();
  try { return JSON.parse(t) as T; } catch { /* fall through */ }
  const start = t.search(/[\[{]/);
  if (start < 0) return null;
  const open = t[start]; const close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) { try { return JSON.parse(t.slice(start, i + 1)) as T; } catch { return null; } } }
  }
  return null;
}

export function costFor(modelId: string, promptTokens: number, completionTokens: number): number {
  const m = getOpenModel(modelId);
  if (!m) return 0;
  return (promptTokens * m.inputPricePerM + completionTokens * m.outputPricePerM) / 1_000_000;
}

export async function chat(opts: {
  model: string; messages: ChatMessage[]; maxTokens?: number; temperature?: number; timeoutMs?: number;
  /** Ask reasoning models to answer directly (chat_template_kwargs.enable_thinking=false). Falls back automatically if rejected. */
  disableThinking?: boolean;
}): Promise<ChatResult> {
  const key = process.env.NEBIUS_API_KEY;
  if (!key) throw new Error("NEBIUS_API_KEY is not set on the server");
  let noThink = !!opts.disableThinking;
  const makeBody = () => JSON.stringify({
    model: opts.model, messages: opts.messages,
    max_tokens: opts.maxTokens ?? 1500, temperature: opts.temperature ?? 0,
    ...(noThink ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  });
  let lastErr = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const t0 = Date.now();
    try {
      const res = await fetch(TOKEN_FACTORY_BASE_URL + "/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: makeBody(), signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      });
      if (noThink && (res.status === 400 || res.status === 422)) { noThink = false; attempt--; continue; }
      if (res.status === 429 || res.status >= 500) {
        lastErr = "HTTP " + res.status;
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1) ** 2));
        continue;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "HTTP " + res.status);
      const latencyMs = Date.now() - t0;
      const msg = json.choices?.[0]?.message ?? {};
      const promptTokens = json.usage?.prompt_tokens ?? 0;
      const completionTokens = json.usage?.completion_tokens ?? 0;
      return {
        text: stripThink(String(msg.content ?? "")), latencyMs, promptTokens, completionTokens,
        costUsd: costFor(opts.model, promptTokens, completionTokens), modelId: opts.model,
        ...(json.choices?.[0]?.finish_reason === "length" ? { truncated: true } : {}),
      };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      if (/does not exist|invalid_request/i.test(lastErr)) break;
    }
  }
  throw new Error("Token Factory call failed (" + opts.model + "): " + lastErr);
}
