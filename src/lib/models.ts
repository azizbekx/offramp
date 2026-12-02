import snapshot from "./catalogue.snapshot.json";
import type { ModelInfo } from "./types";

/** Open models on Nebius Token Factory. Prices come from the public catalogue snapshot (see fetchedAt). */
export const CATALOGUE_SNAPSHOT_DATE: string = snapshot.fetchedAt;
export const CATALOGUE_SOURCE: string = snapshot.source;

export const OPEN_MODELS: ModelInfo[] = snapshot.models
  .filter((m) => m.type !== "embedding")
  .map((m) => ({
    id: m.id, name: m.name, vendor: m.vendor, kind: "open" as const,
    inputPricePerM: m.inputPricePerM, outputPricePerM: m.outputPricePerM,
    tokensPerSecond: m.tokensPerSecond, region: m.region, contextK: m.contextK,
    fineTunable: m.fineTunable, nemotron: m.nemotron,
    priceSource: snapshot.source + " (" + snapshot.fetchedAt + ")",
  }));

export const TOKEN_FACTORY_BASE_URL = "https://api.tokenfactory.nebius.com/v1";

/** Role assignments. All ids verified against GET /v1/models on 2026-12-02. */
export const ROLE_MODELS = {
  /** Reads code snippets and structures each call site (Nemotron bounty role). */
  scanner: "nvidia/Nemotron-3-Ultra-550b-a55b",
  /** Writes synthetic test inputs for a call site. */
  caseWriter: "nvidia/Nemotron-3-Ultra-550b-a55b",
  /** Two judges from different model families for free-text equivalence. Neither is a replay candidate, so no model grades its own answer. */
  judges: ["nvidia/Nemotron-3-Ultra-550b-a55b", "MiniMaxAI/MiniMax-M3"] as const,
  /** Rewrites call-site code for the migration patch. */
  patchWriter: "nvidia/Nemotron-3-Ultra-550b-a55b",
  /** Used as the comparison point only when no closed key and no gold labels exist. Labelled as such in the UI. */
  openReference: "nvidia/Nemotron-3-Ultra-550b-a55b",
};

/** Default replay candidates, cheapest first. */
export const DEFAULT_CANDIDATES: string[] = [
  "nvidia/Nemotron-3_5-Lightning",
  "Qwen/Qwen3-30B-A3B-Instruct-2507",
  "openai/gpt-oss-120b",
  "nvidia/nemotron-3-super-120b-a12b",
  "deepseek-ai/DeepSeek-V4.1-Flash-1017",
];

export function getOpenModel(id: string): ModelInfo | undefined {
  return OPEN_MODELS.find((m) => m.id === id);
}
