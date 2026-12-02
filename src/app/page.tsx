"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileBarChart2, Play, Search, ChevronDown, Lock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { loadSampleAudit, startScanAndAudit, useOfframp } from "@/lib/client/store";

function parseRepoUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) return "https://github.com/" + s;
  try {
    const u = new URL(s.startsWith("http") ? s : "https://" + s);
    if (!/github\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    return parts.length >= 2 ? u.toString() : null;
  } catch { return null; }
}

export default function ConnectPage() {
  const router = useRouter();
  const s = useOfframp();
  const [repoUrl, setRepoUrl] = React.useState("");
  const [token, setToken] = React.useState("");
  const [openai, setOpenai] = React.useState("");
  const [anthropic, setAnthropic] = React.useState("");
  const [google, setGoogle] = React.useState("");
  const [loadingSample, setLoadingSample] = React.useState(false);
  const busy = s.status === "scanning" || s.status === "running";

  async function openSample() {
    setLoadingSample(true);
    try {
      const src = await loadSampleAudit();
      if (src === "mock") toast.info("Showing the bundled sample audit (hand-written sample data).");
      router.push("/audit");
    } finally { setLoadingSample(false); }
  }

  function scanSampleLive() {
    void startScanAndAudit({ sample: true, closedKeys: { openai, anthropic, google } });
    router.push("/audit");
  }

  function scanRepo(e: React.FormEvent) {
    e.preventDefault();
    const url = parseRepoUrl(repoUrl);
    if (!url) { toast.error("Enter a GitHub repository URL, e.g. https://github.com/owner/repo"); return; }
    void startScanAndAudit({ repoUrl: url, token, closedKeys: { openai, anthropic, google } });
    router.push("/audit");
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 py-6">
      <section className="flex flex-col gap-4">
        <h1 className="text-5xl font-bold tracking-tight md:text-6xl">Offramp</h1>
        <p className="max-w-3xl text-2xl leading-snug text-foreground/80">
          Find every closed-model call in your code, prove which ones run on open models, and ship the switch.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <button type="button" onClick={openSample} disabled={loadingSample}
          className="group flex flex-col items-start gap-2 rounded-xl border-2 border-primary bg-primary p-6 text-left text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:opacity-70">
          <span className="flex items-center gap-2 text-2xl font-bold">
            {loadingSample ? <Loader2 className="size-6 animate-spin" /> : <FileBarChart2 className="size-6" />}
            Open sample audit
          </span>
          <span className="text-base opacity-90">Precomputed report for a sample helpdesk app. Opens instantly; labelled as sample data.</span>
        </button>
        <button type="button" onClick={scanSampleLive} disabled={busy}
          className="group flex flex-col items-start gap-2 rounded-xl border-2 border-blue-600 bg-blue-50 p-6 text-left text-blue-950 shadow-sm transition hover:bg-blue-100 disabled:opacity-60">
          <span className="flex items-center gap-2 text-2xl font-bold">
            {busy ? <Loader2 className="size-6 animate-spin" /> : <Play className="size-6" />}
            Scan sample repo live
          </span>
          <span className="text-base text-blue-900">Scans the bundled sample repo and replays every call on open models right now. Takes a few minutes.</span>
        </button>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Audit your own repository</CardTitle>
          <CardDescription className="text-base">Public GitHub repos work without a token.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={scanRepo} className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <Label htmlFor="repo" className="text-base">GitHub repository URL</Label>
              <Input id="repo" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" className="h-11 text-base" autoComplete="off" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="token" className="text-base">Access token <span className="font-normal text-muted-foreground">(optional, for private repos)</span></Label>
              <Input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_…" className="h-11 text-base" autoComplete="off" />
            </div>

            <Collapsible>
              <CollapsibleTrigger type="button" className="flex items-center gap-2 text-base font-medium text-foreground hover:underline">
                <ChevronDown className="size-4" /> Compare against your current model
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-4 grid gap-4 rounded-lg border bg-muted/40 p-4 md:grid-cols-3">
                  <p className="text-sm text-muted-foreground md:col-span-3">
                    Optional. With a key, Offramp measures your current closed model on the same test cases, so savings are real numbers. Without one, candidates are compared against gold labels or an open reference model, and the report says which.
                  </p>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-openai">OpenAI key</Label><Input id="k-openai" type="password" value={openai} onChange={(e) => setOpenai(e.target.value)} placeholder="sk-…" autoComplete="off" /></div>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-anthropic">Anthropic key</Label><Input id="k-anthropic" type="password" value={anthropic} onChange={(e) => setAnthropic(e.target.value)} placeholder="sk-ant-…" autoComplete="off" /></div>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-google">Google AI key</Label><Input id="k-google" type="password" value={google} onChange={(e) => setGoogle(e.target.value)} placeholder="AIza…" autoComplete="off" /></div>
                </div>
              </CollapsibleContent>
            </Collapsible>

            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Lock className="size-4" aria-hidden /> Token and keys stay in this browser tab&apos;s memory for this session only. They are never saved.
            </p>
            <div>
              <Button type="submit" size="lg" disabled={busy} className="h-12 px-6 text-base">
                {busy ? <Loader2 className="animate-spin" /> : <Search />} Scan repository
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
