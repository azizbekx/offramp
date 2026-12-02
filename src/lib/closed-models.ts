// Owner: agent B (eval engine). Closed-model prices, read from the official pricing pages on 2026-12-02.
// Only models whose id AND both prices were confirmed are listed. Lookup is by exact id:
// an unknown id (including dated snapshots, which can be priced differently) has no measured cost.
// Older ids stay in the list (marked legacy) because customer code still calls them and the audit must price those calls;
// pickers in the UI show only CURRENT_CLOSED_MODELS.
import type { ModelInfo } from "./types";

export const CLOSED_PRICES_READ_ON = "2026-12-02";

const ANTHROPIC_SRC = "https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-02)";
const OPENAI_SRC = "https://developers.openai.com/api/docs/pricing, Standard tier, short context (read 2026-12-02)";
const GOOGLE_SRC = "https://aistudio.google.com/docs/pricing, Paid tier Standard, text (read 2026-12-02)";

export type ClosedModelInfo = ModelInfo & { legacy?: boolean };

function m(id: string, name: string, vendor: string, inP: number, outP: number, src: string, note?: string, legacy?: boolean): ClosedModelInfo {
  return { id, name, vendor, kind: "closed", inputPricePerM: inP, outputPricePerM: outP, priceSource: note ? src + "; " + note : src, ...(legacy ? { legacy } : {}) };
}
const old = (id: string, name: string, vendor: string, inP: number, outP: number, src: string, note?: string) => m(id, name, vendor, inP, outP, src, note, true);

export const CLOSED_MODELS: ClosedModelInfo[] = [
  // Anthropic (base input / output tokens). Ids as published in the Claude model list.
  m("claude-fable-5-2", "Claude Fable 5.2", "Anthropic", 8, 40, ANTHROPIC_SRC),
  m("claude-opus-5-5", "Claude Opus 5.5", "Anthropic", 4, 20, ANTHROPIC_SRC),
  m("claude-sonnet-5-5", "Claude Sonnet 5.5", "Anthropic", 2, 10, ANTHROPIC_SRC),
  m("claude-haiku-5-5", "Claude Haiku 5.5", "Anthropic", 0.1, 0.5, ANTHROPIC_SRC, "prompts up to 100,000 tokens"),
  old("claude-opus-5", "Claude Opus 5", "Anthropic", 5, 25, ANTHROPIC_SRC),
  old("claude-sonnet-5", "Claude Sonnet 5", "Anthropic", 2, 10, ANTHROPIC_SRC),
  old("claude-opus-4-8", "Claude Opus 4.8", "Anthropic", 5, 25, ANTHROPIC_SRC),
  old("claude-sonnet-4-6", "Claude Sonnet 4.6", "Anthropic", 3, 15, ANTHROPIC_SRC),
  old("claude-haiku-4-5", "Claude Haiku 4.5", "Anthropic", 1, 5, ANTHROPIC_SRC),
  // OpenAI (Standard tier)
  m("gpt-6.2-astra", "GPT-6.2 Astra", "OpenAI", 8, 40, OPENAI_SRC),
  m("gpt-6.2-sol", "GPT-6.2 Sol", "OpenAI", 2, 10, OPENAI_SRC),
  m("gpt-6.1-sol", "GPT-6.1 Sol", "OpenAI", 2, 10, OPENAI_SRC),
  m("gpt-6.1-terra", "GPT-6.1 Terra", "OpenAI", 1, 5, OPENAI_SRC),
  m("gpt-6-luna", "GPT-6 Luna", "OpenAI", 0.1, 0.5, OPENAI_SRC),
  old("gpt-6-astra", "GPT-6 Astra", "OpenAI", 10, 50, OPENAI_SRC),
  old("gpt-6-sol", "GPT-6 Sol", "OpenAI", 2, 10, OPENAI_SRC),
  old("gpt-5.6-sol", "GPT-5.6 Sol", "OpenAI", 5, 30, OPENAI_SRC),
  old("gpt-5.6-terra", "GPT-5.6 Terra", "OpenAI", 2, 12, OPENAI_SRC),
  old("gpt-5.6-luna", "GPT-5.6 Luna", "OpenAI", 0.2, 1.2, OPENAI_SRC),
  old("gpt-5.5", "GPT-5.5", "OpenAI", 5, 30, OPENAI_SRC, "under 272K context"),
  old("gpt-5.4", "GPT-5.4", "OpenAI", 2.5, 15, OPENAI_SRC, "under 272K context"),
  old("gpt-5.4-mini", "GPT-5.4 mini", "OpenAI", 0.75, 4.5, OPENAI_SRC),
  old("gpt-5.4-nano", "GPT-5.4 nano", "OpenAI", 0.2, 1.25, OPENAI_SRC),
  old("gpt-5", "GPT-5", "OpenAI", 1.25, 10, OPENAI_SRC),
  old("gpt-5-mini", "GPT-5 mini", "OpenAI", 0.25, 2, OPENAI_SRC),
  old("gpt-5-nano", "GPT-5 nano", "OpenAI", 0.05, 0.4, OPENAI_SRC),
  old("gpt-4.1", "GPT-4.1", "OpenAI", 2, 8, OPENAI_SRC),
  old("gpt-4.1-mini", "GPT-4.1 mini", "OpenAI", 0.4, 1.6, OPENAI_SRC),
  old("gpt-4o", "GPT-4o", "OpenAI", 2.5, 10, OPENAI_SRC),
  old("gpt-4o-mini", "GPT-4o mini", "OpenAI", 0.15, 0.6, OPENAI_SRC),
  // Google (output price includes thinking tokens)
  m("gemini-4-carbon", "Gemini 4 Carbon", "Google", 4, 20, GOOGLE_SRC),
  m("gemini-4-argon", "Gemini 4 Argon", "Google", 4, 20, GOOGLE_SRC),
  m("gemini-4-neon", "Gemini 4 Neon", "Google", 3, 15, GOOGLE_SRC),
  m("gemini-4-hydrogen", "Gemini 4 Hydrogen", "Google", 1.5, 7.5, GOOGLE_SRC),
  m("gemini-3.8-flash", "Gemini 3.8 Flash", "Google", 0.75, 3.75, GOOGLE_SRC, "price through 2026-12-31; doubles on 2027-01-01"),
  m("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite", "Google", 0.3, 2.5, GOOGLE_SRC),
  old("gemini-3.6-flash", "Gemini 3.6 Flash", "Google", 0.75, 3.75, GOOGLE_SRC, "previous generation; price through 2026-12-31"),
  old("gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite", "Google", 0.25, 1.5, GOOGLE_SRC),
  old("gemini-3-flash-preview", "Gemini 3 Flash Preview", "Google", 0.5, 3, GOOGLE_SRC, "listed as legacy"),
  old("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", "Google", 0.1, 0.4, GOOGLE_SRC),
];

/** Current-generation models only: what model pickers offer. */
export const CURRENT_CLOSED_MODELS: ClosedModelInfo[] = CLOSED_MODELS.filter((x) => !x.legacy);

export function getClosedModel(id: string | null | undefined): ClosedModelInfo | undefined {
  if (!id) return undefined;
  return CLOSED_MODELS.find((x) => x.id === id);
}

/** USD for one closed call; 0 when the price is unknown (callers must then treat cost as not measured). */
export function closedCostFor(modelId: string, promptTokens: number, completionTokens: number): number {
  const x = getClosedModel(modelId);
  if (!x) return 0;
  return (promptTokens * x.inputPricePerM + completionTokens * x.outputPricePerM) / 1_000_000;
}
