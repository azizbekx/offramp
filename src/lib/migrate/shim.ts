// Owner: agent D (migration). Downloadable drop-in "llm router" shims + combined fallback config.
import type { MigrationArtifact } from "@/lib/types";
import { TOKEN_FACTORY_BASE_URL } from "@/lib/models";

/** Python router (save as offramp_router.py). Needs: pip install openai pyyaml */
export const PYTHON_SHIM: string = String.raw`"""Offramp LLM router: primary/fallback failover for chat completions.

Requires: pip install openai pyyaml
Usage:
    from offramp_router import Router
    router = Router("offramp.fallback.yaml")
    text = router.chat("cs_abc123", [{"role": "user", "content": "Hi"}], max_tokens=512)
Fails over to the other provider on timeout, connection error, 429, 5xx, or a
model-not-found / deprecated error. Other errors (bad request) are raised as-is.
"""
import os
import re
import time

import openai
import yaml
from openai import OpenAI

FAILOVER_STATUS = {404, 408, 429}
MODEL_GONE = re.compile(r"model.*(not found|does not exist|deprecat|decommission|unknown|unsupported)", re.I)


class Router:
    def __init__(self, path="offramp.fallback.yaml"):
        with open(path) as f:
            self.sites = yaml.safe_load(f)["call_sites"]
        self._clients = {}

    def _client(self, target, timeout):
        key = (target["base_url"], target["api_key_env"], timeout)
        if key not in self._clients:
            self._clients[key] = OpenAI(base_url=target["base_url"], api_key=os.environ[target["api_key_env"]],
                                        timeout=timeout, max_retries=0)
        return self._clients[key]

    @staticmethod
    def _should_fail_over(err):
        if isinstance(err, (openai.APITimeoutError, openai.APIConnectionError)):
            return True
        status = getattr(err, "status_code", None)
        if status is not None and (status >= 500 or status in FAILOVER_STATUS):
            return True
        return bool(MODEL_GONE.search(str(err)))

    def chat(self, site_id, messages, **kwargs):
        site = self.sites[site_id]
        retries, backoff = int(site.get("retries", 2)), float(site.get("backoff_s", 1.0))
        errors = []
        for role in ("primary", "fallback"):
            target = site.get(role)
            if not target or not target.get("model"):
                continue
            if not os.environ.get(target["api_key_env"]):
                errors.append(role + ": " + target["api_key_env"] + " is not set")
                continue
            for attempt in range(retries + 1):
                try:
                    client = self._client(target, float(site.get("timeout_s", 30)))
                    resp = client.chat.completions.create(model=target["model"], messages=messages, **kwargs)
                    text = resp.choices[0].message.content or ""
                    return re.sub(r"<think>[\s\S]*?</think>", "", text).strip()
                except Exception as err:  # noqa: BLE001
                    errors.append(role + "/" + str(target["model"]) + ": " + str(err))
                    if not self._should_fail_over(err):
                        raise
                    if MODEL_GONE.search(str(err)) or getattr(err, "status_code", None) == 404:
                        break  # retrying a removed model is pointless; go to the other provider
                    if attempt < retries:
                        time.sleep(backoff * (2 ** attempt))
        raise RuntimeError("All providers failed for " + site_id + ": " + " | ".join(errors))
`;

/** TypeScript router (save as offramp-router.ts). Needs: npm i yaml */
export const TS_SHIM: string = String.raw`// Offramp LLM router: primary/fallback failover for chat completions (Node 18+).
// Requires: npm i yaml
// Usage:
//   import { Router } from "./offramp-router";
//   const router = Router.fromFile("offramp.fallback.yaml");
//   const text = await router.chat("cs_abc123", [{ role: "user", content: "Hi" }], { max_tokens: 512 });
// Fails over to the other provider on timeout, connection error, 429, 5xx, or a
// model-not-found / deprecated error. Other errors (bad request) are thrown as-is.
import { readFileSync } from "node:fs";
import { parse } from "yaml";

type Msg = { role: "system" | "user" | "assistant"; content: string };
type Target = { provider: string; base_url: string; api_key_env: string; model: string | null };
type Site = { primary: Target; fallback?: Target; timeout_s?: number; retries?: number; backoff_s?: number };

const MODEL_GONE = /model.*(not found|does not exist|deprecat|decommission|unknown|unsupported)/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ProviderError extends Error {
  failOver: boolean;
  skipRetries: boolean;
  constructor(message: string, failOver: boolean, skipRetries = false) {
    super(message);
    this.failOver = failOver;
    this.skipRetries = skipRetries;
  }
}

export class Router {
  private sites: Record<string, Site>;
  constructor(sites: Record<string, Site>) { this.sites = sites; }

  static fromFile(path = "offramp.fallback.yaml"): Router {
    return new Router(parse(readFileSync(path, "utf8")).call_sites);
  }

  private async once(t: Target, site: Site, messages: Msg[], extra: Record<string, unknown>): Promise<string> {
    const key = process.env[t.api_key_env];
    if (!key) throw new ProviderError(t.api_key_env + " is not set", true, true);
    let res: Response;
    try {
      res = await fetch(t.base_url.replace(/\/$/, "") + "/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ ...extra, model: t.model, messages }),
        signal: AbortSignal.timeout((site.timeout_s ?? 30) * 1000),
      });
    } catch (e) {
      throw new ProviderError("timeout or network error: " + String(e), true);
    }
    const body = await res.text();
    if (!res.ok) {
      const gone = res.status === 404 || MODEL_GONE.test(body);
      const transient = res.status === 408 || res.status === 429 || res.status >= 500;
      throw new ProviderError("HTTP " + res.status + ": " + body.slice(0, 300), gone || transient, gone);
    }
    const text: string = JSON.parse(body).choices?.[0]?.message?.content ?? "";
    return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  }

  async chat(siteId: string, messages: Msg[], extra: Record<string, unknown> = {}): Promise<string> {
    const site = this.sites[siteId];
    if (!site) throw new Error("Unknown call site " + siteId);
    const retries = site.retries ?? 2;
    const backoffMs = (site.backoff_s ?? 1) * 1000;
    const errors: string[] = [];
    for (const t of [site.primary, site.fallback]) {
      if (!t || !t.model) continue;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          return await this.once(t, site, messages, extra);
        } catch (e) {
          const err = e instanceof ProviderError ? e : new ProviderError(String(e), false);
          errors.push(t.provider + "/" + t.model + ": " + err.message);
          if (!err.failOver) throw err;
          if (err.skipRetries) break; // model gone or key missing: go straight to the other provider
          if (attempt < retries) await sleep(backoffMs * 2 ** attempt);
        }
      }
    }
    throw new Error("All providers failed for " + siteId + ": " + errors.join(" | "));
  }
}
`;

/** Merge per-call-site fallback YAML documents into one offramp.fallback.yaml. */
export function buildCombinedConfig(artifacts: MigrationArtifact[]): string {
  const seen = new Set<string>();
  const blocks: string[] = [];
  for (const a of artifacts) {
    if (seen.has(a.callSiteId)) continue;
    seen.add(a.callSiteId);
    const lines = a.fallbackConfig.replace(/\r\n?/g, "\n").split("\n");
    const at = lines.findIndex((l) => l.trim() === "call_sites:");
    if (at < 0) continue;
    const comments = lines.slice(0, at).filter((l) => l.startsWith("#")).map((l) => "  " + l);
    const body = lines.slice(at + 1).filter((l) => l.trim() !== "");
    blocks.push([...comments, ...body].join("\n"));
  }
  return [
    "# offramp.fallback.yaml: generated by Offramp on " + new Date().toISOString().slice(0, 10),
    "# Read by offramp_router.py / offramp-router.ts. Each call site has a primary and a fallback provider;",
    "# the router fails over on timeout, HTTP 429, HTTP 5xx, or a model-not-found / deprecated error.",
    "# Required env: NEBIUS_API_KEY (Token Factory, " + TOKEN_FACTORY_BASE_URL + ") plus the closed provider keys listed below.",
    "version: 1",
    blocks.length ? "call_sites:" : "call_sites: {}",
    ...blocks,
    "",
  ].join("\n");
}
