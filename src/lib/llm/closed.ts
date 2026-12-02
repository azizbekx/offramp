// Owner: agent B (eval engine). Server-side only.
// Calls a call site's ORIGINAL closed model with a key the user supplied for this request.
// Keys are used once, never stored, never logged, and never echoed in error messages.
// Plain fetch on purpose: no provider SDKs are installed (and the app must not add deps).
// Endpoints checked on 2026-12-02 against the providers' docs:
//   Anthropic  POST https://api.anthropic.com/v1/messages  (x-api-key, anthropic-version 2026-10-21; no temperature)
//   OpenAI     POST https://api.openai.com/v1/chat/completions (max_completion_tokens; max_tokens is deprecated)
//   Google     POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent (x-goog-api-key header)
// No refusal fallbacks are configured: a fallback would silently measure a different model than the call site's.
import type { ClosedKeys } from "../types";
import type { ChatMessage, ChatResult } from "./tokenfactory";
import { stripThink } from "./tokenfactory";
import { closedCostFor } from "../closed-models";

export type ClosedProvider = "openai" | "anthropic" | "google";

export function closedProviderOf(provider: string): ClosedProvider | null {
  return provider === "openai" || provider === "anthropic" || provider === "google" ? provider : null;
}

function redact(msg: string, key: string): string {
  let out = msg;
  if (key) out = out.split(key).join("[key]");
  return out
    .replace(/\b(sk-[\w*.-]{3,}|sk-ant-[\w*.-]{3,}|AIza[\w*.-]{3,})/g, "[redacted]")
    .replace(/[\w.-]*\*{3,}[\w.-]*/g, "[redacted]") // masked key fragments, e.g. "abc****1234"
    .slice(0, 300);
}

async function readError(res: Response, key: string): Promise<string> {
  let detail = "";
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.error?.type || j?.message || "";
  } catch { /* not json */ }
  return redact("HTTP " + res.status + (detail ? ": " + String(detail) : ""), key);
}

export async function closedChat(opts: {
  provider: ClosedProvider; model: string; messages: ChatMessage[]; keys: ClosedKeys;
  maxTokens?: number; timeoutMs?: number;
}): Promise<ChatResult> {
  const key = opts.keys[opts.provider];
  if (!key) throw new Error("no " + opts.provider + " key supplied");
  const maxTokens = opts.maxTokens ?? 4000;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 40_000);
  const system = opts.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const turns = opts.messages.filter((m) => m.role !== "system");
  const t0 = Date.now();
  let text = "", promptTokens = 0, completionTokens = 0;

  try {
    if (opts.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal,
        headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21" },
        body: JSON.stringify({
          model: opts.model, max_tokens: maxTokens,
          ...(system ? { system } : {}),
          messages: turns.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) throw new Error(await readError(res, key));
      const j = await res.json();
      if (j.stop_reason === "refusal") throw new Error("model refused" + (j.stop_details?.category ? " (" + j.stop_details.category + ")" : ""));
      text = (j.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
      promptTokens = (j.usage?.input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.cache_creation_input_tokens ?? 0);
      completionTokens = j.usage?.output_tokens ?? 0;
      if (!text.trim() && j.stop_reason === "max_tokens") throw new Error("hit max_tokens before answering");
    } else if (opts.provider === "openai") {
      const reasoningStyle = /^(o\d|gpt-[5-9])/.test(opts.model);
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({
          model: opts.model, max_completion_tokens: maxTokens,
          messages: opts.messages.map((m) => ({ role: m.role === "system" && reasoningStyle ? "developer" : m.role, content: m.content })),
        }),
      });
      if (!res.ok) throw new Error(await readError(res, key));
      const j = await res.json();
      const choice = j.choices?.[0];
      if (choice?.message?.refusal) throw new Error("model refused");
      text = String(choice?.message?.content ?? "");
      promptTokens = j.usage?.prompt_tokens ?? 0;
      completionTokens = j.usage?.completion_tokens ?? 0;
      if (!text.trim() && choice?.finish_reason === "length") throw new Error("hit max_completion_tokens before answering");
    } else {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(opts.model) + ":generateContent";
      const res = await fetch(url, {
        method: "POST", signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents: turns.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
          generationConfig: { maxOutputTokens: maxTokens },
        }),
      });
      if (!res.ok) throw new Error(await readError(res, key));
      const j = await res.json();
      const cand = j.candidates?.[0];
      text = (cand?.content?.parts ?? []).filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === "string").map((p: { text: string }) => p.text).join("");
      promptTokens = j.usageMetadata?.promptTokenCount ?? 0;
      // Output is billed including thinking tokens.
      completionTokens = (j.usageMetadata?.candidatesTokenCount ?? 0) + (j.usageMetadata?.thoughtsTokenCount ?? 0);
      if (!text.trim()) throw new Error("empty answer" + (cand?.finishReason ? " (" + cand.finishReason + ")" : ""));
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(opts.provider + " call failed (" + opts.model + "): " + redact(msg, key));
  }

  return {
    text: stripThink(text), latencyMs: Date.now() - t0, promptTokens, completionTokens,
    costUsd: closedCostFor(opts.model, promptTokens, completionTokens), modelId: opts.model,
  };
}
