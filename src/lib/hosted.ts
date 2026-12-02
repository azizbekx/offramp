// Demo keys held on the server, so a visitor can measure a closed baseline without pasting a key.
// The browser never sees a key: it sends the marker below, and /api/run swaps it for the server key
// only for the providers and models listed here.
export const HOSTED_KEY = "hosted";
export const HOSTED_MODELS = {
  openai: ["gpt-6-luna", "gpt-6.2-sol"],
  anthropic: ["claude-haiku-5-5", "claude-sonnet-5-5"],
} as const;
export type HostedProvider = keyof typeof HOSTED_MODELS;
export const HOSTED_PROVIDERS = Object.keys(HOSTED_MODELS) as HostedProvider[];
export function hostedProvider(provider: string | undefined, model: string | null | undefined): HostedProvider | null {
  if (!model || (provider !== "openai" && provider !== "anthropic")) return null;
  return (HOSTED_MODELS[provider] as readonly string[]).includes(model) ? provider : null;
}
export function hostedCovers(provider: string | undefined, model: string | null | undefined): boolean {
  return hostedProvider(provider, model) !== null;
}
