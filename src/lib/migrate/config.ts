// Owner: agent D (migration). Per-call-site fallback config (YAML, written by hand; no YAML dependency).
import type { CallSite, Provider, Verdict } from "@/lib/types";
import { TOKEN_FACTORY_BASE_URL } from "@/lib/models";

export interface ClosedEndpoint { provider: string; baseUrl: string; keyEnv: string; verify: boolean }

/** OpenAI-compatible endpoints of the closed providers, so one router can talk to all of them. */
export function closedEndpoint(p: Provider): ClosedEndpoint {
  switch (p) {
    case "openai": return { provider: "openai", baseUrl: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY", verify: false };
    case "anthropic": return { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1/", keyEnv: "ANTHROPIC_API_KEY", verify: true };
    case "google": return { provider: "google", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", keyEnv: "GEMINI_API_KEY", verify: true };
    case "azure-openai": return { provider: "azure-openai", baseUrl: "https://<your-resource>.openai.azure.com/openai/v1/", keyEnv: "AZURE_OPENAI_API_KEY", verify: true };
    case "mistral": return { provider: "mistral", baseUrl: "https://api.mistral.ai/v1", keyEnv: "MISTRAL_API_KEY", verify: true };
    case "cohere": return { provider: "cohere", baseUrl: "https://api.cohere.ai/compatibility/v1", keyEnv: "COHERE_API_KEY", verify: true };
    default: return { provider: "other", baseUrl: "<set the closed provider's OpenAI-compatible base URL>", keyEnv: "CLOSED_API_KEY", verify: true };
  }
}

const q = (s: string) => JSON.stringify(s); // JSON strings are valid YAML double-quoted scalars

export function fallbackYaml(cs: CallSite, targetModelId: string, verdict: Verdict = "migrate"): string {
  const closed = closedEndpoint(cs.provider);
  const open = [
    "provider: nebius-token-factory",
    "base_url: " + q(TOKEN_FACTORY_BASE_URL),
    "api_key_env: NEBIUS_API_KEY",
    "model: " + q(targetModelId),
  ];
  const closedLines = [
    "provider: " + closed.provider,
    "base_url: " + q(closed.baseUrl) + (closed.verify ? "  # verify: OpenAI-compatible endpoint of this provider" : ""),
    "api_key_env: " + closed.keyEnv,
    "model: " + (cs.model ? q(cs.model) : "null  # TODO: original model is chosen at runtime; set it here"),
  ];
  const openFirst = verdict === "migrate";
  const [primary, fallback] = openFirst ? [open, closedLines] : [closedLines, open];
  const why = openFirst
    ? "open model is primary; the original closed model takes over if Token Factory times out, rate-limits, errors or drops the model"
    : verdict === "migrate_with_review"
      ? "verdict migrate_with_review: closed model stays primary until the open model is reviewed; the open model takes over if the closed provider cuts us off"
      : "verdict keep_closed: closed model stays primary; the open model is an emergency fallback only";
  const ind = (lines: string[], n: number) => lines.map((l) => " ".repeat(n) + l);
  return [
    "# Offramp fallback config for " + (cs.name || cs.id).replace(/\s+/g, " ").slice(0, 80) + " (" + cs.file + ":" + cs.line + ")",
    "# " + why,
    "call_sites:",
    "  " + cs.id + ":",
    "    name: " + q(cs.name || cs.id),
    "    location: " + q(cs.file + ":" + cs.line),
    "    verdict: " + verdict,
    "    primary:",
    ...ind(primary, 6),
    "    fallback:",
    ...ind(fallback, 6),
    "    timeout_s: " + (cs.taskType === "generation" || cs.taskType === "code" || cs.taskType === "agent_tools" ? 60 : 30),
    "    retries: 2            # per provider, before failing over",
    "    backoff_s: 1.0        # doubles each retry",
    "    fail_over_on: [timeout, http_429, http_5xx, model_not_found, model_deprecated]",
    "",
  ].join("\n");
}
