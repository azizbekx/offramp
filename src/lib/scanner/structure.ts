// Owner: agent A (scanner). Structures each detected hit into a CallSite with ROLE_MODELS.scanner (Nemotron).
import type { CallSite, TaskType, OutputFormat } from "@/lib/types";
import { callSiteId } from "@/lib/types";
import { ROLE_MODELS, TOKEN_FACTORY_BASE_URL } from "@/lib/models";
import { chat, parseJsonLoose, stripThink, costFor } from "@/lib/llm/tokenfactory";
import type { Hit } from "./detect";

export const MAX_STRUCTURED = 12;
const TASK_TYPES: TaskType[] = ["classification", "extraction", "summarization", "generation", "rag_qa", "code", "agent_tools", "embedding", "other"];
const FORMATS: OutputFormat[] = ["label", "json", "text"];

/** Higher = more useful to replay: literal model, prompt text nearby, production code, chat not embedding. */
export function informativeness(h: Hit): number {
  return (h.model ? 2 : 0) + (h.hasPromptContext ? 2 : 0) + (h.isTest ? 0 : 3) + (h.isEmbedding ? 0 : 2) + (h.provider === "other" ? 0 : 1) + (h.sdk === "langchain" ? 0 : 0.5);
}

function baseName(file: string): string {
  const b = file.split("/").pop() || file;
  return b.replace(/\.[^.]+$/, "");
}

function firstString(re: RegExp, text: string): string | null {
  const m = text.match(re);
  const g = m ? m.slice(1).find((x) => typeof x === "string") : undefined;
  return g ? g.trim().slice(0, 4000) : null;
}

const SENSITIVE: [RegExp, string][] = [
  [/\bemail|e-mail\b/i, "email addresses"],
  [/\b(patient|diagnos|medical|health|symptom|prescription)/i, "health data"],
  [/\b(credit.?card|payment|iban|billing|invoice)/i, "payment or billing data"],
  [/\b(ssn|social security|passport|date of birth|dob)\b/i, "government identifiers"],
  [/\b(customer|ticket|support|complaint|user_message|chat history)/i, "customer messages"],
  [/\b(phone|address|full_name|first_name|last_name)\b/i, "personal contact details"],
  [/\b(resume|cv|salary|employee)\b/i, "HR data"],
  [/\b(contract|legal|confidential)\b/i, "confidential documents"],
];

/** Heuristic CallSite used when the model answer is unusable (or not requested). */
export function heuristicCallSite(h: Hit): CallSite {
  const s = h.snippet;
  const r = h.region;
  let taskType: TaskType = "generation";
  if (h.isEmbedding) taskType = "embedding";
  else if (/\btools\s*[:=]|functions\s*[:=]|bind_tools|tool_choice/.test(r)) taskType = "agent_tools";
  else if (/classif|categor|label|triage|sentiment|intent/i.test(s)) taskType = "classification";
  else if (/extract|json_schema|response_format|generateObject|schema|parse/i.test(s)) taskType = "extraction";
  else if (/summar|tl;?dr/i.test(s)) taskType = "summarization";
  else if (/context|retriev|document|chunks/i.test(s)) taskType = "rag_qa";
  else if (/\bcode\b|refactor|unit test|sql/i.test(s)) taskType = "code";
  const outputFormat: OutputFormat = taskType === "classification" ? "label" : taskType === "extraction" || /json_object|json_schema|JSON/.test(r) ? "json" : "text";
  const systemPrompt =
    firstString(/["']?role["']?\s*:\s*["']system["']\s*,\s*["']?content["']?\s*:\s*(?:f?"""([\s\S]*?)"""|f?"((?:[^"\\]|\\.)*)"|\x60([\s\S]*?)\x60)/, s) ??
    firstString(/\bsystem\s*[:=]\s*(?:f?"""([\s\S]*?)"""|"((?:[^"\\]|\\.)*)"|\x60([\s\S]*?)\x60)/, s) ??
    firstString(/(?:SYSTEM|system)_?(?:PROMPT|prompt|Prompt)\s*(?::[^=]+)?=\s*(?:f?"""([\s\S]*?)"""|"((?:[^"\\]|\\.)*)"|\x60([\s\S]*?)\x60)/, s);
  const reasons = SENSITIVE.filter(([re]) => re.test(s)).map(([, why]) => why);
  return {
    id: callSiteId(h.file, h.line), file: h.file, line: h.line, endLine: h.endLine, language: h.language,
    provider: h.provider, sdk: h.sdk, model: h.model, snippet: h.snippet,
    name: baseName(h.file) + " (" + h.callKind + ")",
    purpose: "Calls " + (h.model ?? "a " + h.provider + " model") + " via " + h.sdk + " at " + h.file + ":" + h.line + ". (Heuristic description: not structured by the model.)",
    taskType, systemPrompt: systemPrompt || null, userPromptTemplate: null, inputVariables: [],
    outputFormat, usesTools: taskType === "agent_tools",
    usesVision: /image_url|inline_data|input_image|type["']?\s*:\s*["']image|\bimage\b.*base64/i.test(r),
    streaming: /stream\s*[:=]\s*(true|True)|streamText|streamObject|\.stream\(|astream|generateContentStream/.test(r),
    sensitivity: { level: reasons.length ? "possible" : "none", reasons: reasons.length ? reasons.concat(["keyword match only (heuristic)"]) : [] },
  };
}

export const SYSTEM = [
  "You read one code snippet that calls a closed LLM API and describe the call site as JSON.",
  "Reply with ONE JSON object and nothing else. Keys:",
  '{"name": short human name (2-4 words, e.g. "Ticket triage"),',
  ' "purpose": one sentence on what this LLM call does for the product,',
  ' "taskType": one of classification|extraction|summarization|generation|rag_qa|code|agent_tools|embedding|other,',
  ' "systemPrompt": the system prompt text copied verbatim from the code (resolve constants shown in the snippet) or null,',
  ' "userPromptTemplate": the user message as a template with {variable} placeholders for runtime values (copy literal text verbatim) or null,',
  ' "inputVariables": names of the {variables} in userPromptTemplate (and systemPrompt),',
  ' "outputFormat": "label" if the answer is one label from a fixed set, "json" if structured JSON, else "text",',
  ' "labels": the allowed labels for classification (else []),',
  ' "jsonFields": the expected top-level JSON keys for extraction (else []),',
  ' "usesTools": true if tools/functions are passed, "usesVision": true if images are sent, "streaming": true if the response is streamed,',
  ' "sensitivity": {"level": "none"|"possible"|"likely", "reasons": [short strings]} - does the prompt carry personal or confidential data (names, emails, health, payment, customer messages, internal documents)?}',
  "Only describe what the code shows. Do not invent prompts that are not in the code; use null when unknown.",
].join("\n");

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim() && !/^(null|none|n\/a|unknown)$/i.test(v.trim())) return v;
  return null;
}
function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim()).slice(0, 50) : [];
}
function bool(v: unknown, d: boolean): boolean {
  return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : d;
}

/** Merge a model answer onto the heuristic CallSite; returns null if the answer is unusable. */
export function mergeAnswer(h: Hit, ans: Record<string, unknown> | null): CallSite | null {
  if (!ans || typeof ans !== "object" || Array.isArray(ans)) return null;
  const base = heuristicCallSite(h);
  const name = str(ans.name);
  const purpose = str(ans.purpose);
  if (!name && !purpose) return null;
  const taskType = TASK_TYPES.includes(ans.taskType as TaskType) ? (ans.taskType as TaskType) : base.taskType;
  const outputFormat = FORMATS.includes(ans.outputFormat as OutputFormat) ? (ans.outputFormat as OutputFormat) : base.outputFormat;
  const tpl = str(ans.userPromptTemplate);
  let inputVariables = strArr(ans.inputVariables).map((v) => v.replace(/[{}]/g, ""));
  const inTpl = [...new Set(((tpl ?? "") + " " + (str(ans.systemPrompt) ?? "")).match(/\{(\w+)\}/g)?.map((x) => x.slice(1, -1)) ?? [])];
  if (inTpl.length) inputVariables = [...new Set([...inTpl, ...inputVariables.filter((v) => inTpl.includes(v))])];
  const sens = (ans.sensitivity ?? {}) as Record<string, unknown>;
  const level = ["none", "possible", "likely"].includes(sens.level as string) ? (sens.level as "none" | "possible" | "likely") : base.sensitivity.level;
  const labels = strArr(ans.labels);
  const jsonFields = strArr(ans.jsonFields);
  return {
    ...base,
    name: (name ?? base.name).slice(0, 60),
    purpose: (purpose ?? base.purpose).slice(0, 300),
    taskType: h.isEmbedding ? "embedding" : taskType,
    systemPrompt: str(ans.systemPrompt) ?? base.systemPrompt,
    userPromptTemplate: tpl,
    inputVariables,
    outputFormat,
    ...(labels.length ? { labels } : {}),
    ...(jsonFields.length ? { jsonFields } : {}),
    // static evidence in the call expression wins over a model "false"
    usesTools: bool(ans.usesTools, base.usesTools) || base.usesTools,
    usesVision: bool(ans.usesVision, base.usesVision) || base.usesVision,
    streaming: bool(ans.streaming, base.streaming) || base.streaming,
    sensitivity: { level, reasons: strArr(sens.reasons).slice(0, 6) },
  };
}

type Outcome = "ok" | "timeout" | "error" | "unusable";
type Msg = { role: "system" | "user" | "assistant"; content: string };

/**
 * CONTRACT DEVIATION (reported to the lead): Nemotron-3-Ultra reasons by default; with chat()'s fixed body it spends
 * 1500+ reasoning tokens (measured: 1500 reasoning tokens then cut off, or 32 s for a full answer) and the scan misses
 * its 60 s budget. chat() cannot pass chat_template_kwargs, so this one call goes direct with thinking disabled
 * (measured: 4.7 s, 215 tokens). Swap for chat() in one line once chat() gains a body passthrough.
 * Falls back to chat() if the flag is rejected.
 */
async function scannerChat(messages: Msg[], timeoutMs: number): Promise<{ text: string; costUsd: number; truncated: boolean }> {
  const key = process.env.NEBIUS_API_KEY;
  if (!key) throw new Error("NEBIUS_API_KEY is not set on the server");
  const model = ROLE_MODELS.scanner;
  const res = await fetch(TOKEN_FACTORY_BASE_URL + "/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, max_tokens: 1200, temperature: 0, chat_template_kwargs: { enable_thinking: false } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 400 || res.status === 422) {
    const r = await chat({ model, messages, maxTokens: 4000, temperature: 0, timeoutMs });
    return { text: r.text, costUsd: r.costUsd, truncated: false };
  }
  if (res.status === 429 || res.status >= 500) throw new Error("HTTP " + res.status);
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || "HTTP " + res.status);
  const choice = json.choices?.[0] ?? {};
  const pt = json.usage?.prompt_tokens ?? 0, ct = json.usage?.completion_tokens ?? 0;
  return { text: stripThink(String(choice.message?.content ?? "")), costUsd: costFor(model, pt, ct), truncated: choice.finish_reason === "length" };
}

async function structureOne(h: Hit, deadline: number): Promise<{ cs: CallSite; outcome: Outcome; costUsd: number }> {
  const user = [
    "File: " + h.file + " (line " + h.line + ", " + h.language + ")",
    "Detected: provider=" + h.provider + ", sdk=" + h.sdk + ", call=" + h.callKind + ", model=" + (h.model ?? "unknown"),
    "Describe the single LLM call at line " + h.line + " as ONE JSON object. Snippet:",
    "-----",
    h.snippet.slice(0, 6000),
    "-----",
  ].join("\n");
  const messages: Msg[] = [{ role: "system", content: SYSTEM }, { role: "user", content: user }];
  let costUsd = 0;
  let outcome: Outcome = "timeout";
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < (attempt === 0 ? 3000 : 6000)) break;
    try {
      const r = await scannerChat(messages, Math.min(15_000, remaining - 300));
      costUsd += r.costUsd;
      const cs = r.truncated ? null : mergeAnswer(h, parseJsonLoose<Record<string, unknown>>(r.text));
      if (cs) return { cs, outcome: "ok", costUsd };
      outcome = "unusable";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      outcome = /timeout|abort/i.test(msg) ? "timeout" : "error";
      if (outcome === "timeout") break;
      await new Promise((r) => setTimeout(r, 1000)); // 429 / 5xx: short pause, one retry
    }
  }
  return { cs: heuristicCallSite(h), outcome, costUsd };
}

/** Structure hits with concurrency 4; never drops a hit (falls back to a heuristic CallSite). */
export async function structureHits(hits: Hit[], opts: { deadline: number; concurrency?: number }): Promise<{ callSites: CallSite[]; fallbacks: number; fallbackReasons: Record<string, number>; costUsd: number }> {
  const out: CallSite[] = new Array(hits.length);
  let next = 0, fallbacks = 0, costUsd = 0;
  const fallbackReasons: Record<string, number> = {};
  const worker = async () => {
    while (next < hits.length) {
      const i = next++;
      const r = await structureOne(hits[i], opts.deadline);
      out[i] = r.cs;
      if (r.outcome !== "ok") { fallbacks++; fallbackReasons[r.outcome] = (fallbackReasons[r.outcome] ?? 0) + 1; }
      costUsd += r.costUsd;
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 4, hits.length) }, worker));
  return { callSites: out, fallbacks, fallbackReasons, costUsd };
}
