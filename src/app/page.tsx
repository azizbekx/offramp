"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { FileBarChart2, Play, Search, ChevronDown, Lock, Loader2, Columns2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
      if (src === "mock") toast.info("The precomputed audit could not be loaded, so placeholder data is shown (not measured).");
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Connect a codebase</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Find every closed-model call, replay it on open models, and get a patch for the ones that pass.</p>
        <p className="mt-2 text-[13px] text-muted-foreground"><span className="font-medium text-foreground">Quick tour:</span> open the sample audit, click a call and its Cases tab to see closed and open answers side by side, then generate its patch under Migration plan.</p>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card size="sm" className="shadow-none ring-primary/40 ring-2">
          <CardHeader>
            <div className="mb-1 grid size-8 place-items-center rounded-md bg-primary/10 text-primary"><FileBarChart2 className="size-4" /></div>
            <CardTitle>Precomputed audit</CardTitle>
            <CardDescription>Measured earlier on the bundled helpdesk app. Opens instantly.</CardDescription>
          </CardHeader>
          <CardFooter className="mt-auto border-t-0 bg-transparent">
            <Button onClick={openSample} disabled={loadingSample} className="w-full">
              {loadingSample ? <Loader2 className="animate-spin" /> : null}Open sample audit
            </Button>
          </CardFooter>
        </Card>
        <Card size="sm" className="shadow-none">
          <CardHeader>
            <div className="mb-1 grid size-8 place-items-center rounded-md bg-muted text-foreground"><Play className="size-4" /></div>
            <CardTitle>Live audit</CardTitle>
            <CardDescription>Scans the sample repo and replays every call on open models now. About two minutes.</CardDescription>
          </CardHeader>
          <CardFooter className="mt-auto border-t-0 bg-transparent">
            <Button variant="outline" onClick={scanSampleLive} disabled={busy} className="w-full">
              {busy ? <Loader2 className="animate-spin" /> : null}Scan sample repo live
            </Button>
          </CardFooter>
        </Card>
        <Card size="sm" className="shadow-none">
          <CardHeader>
            <div className="mb-1 grid size-8 place-items-center rounded-md bg-muted text-foreground"><Columns2 className="size-4" /></div>
            <CardTitle>Single task</CardTitle>
            <CardDescription>No repository needed. Write a prompt and a few inputs, see answers side by side.</CardDescription>
          </CardHeader>
          <CardFooter className="mt-auto border-t-0 bg-transparent">
            <Link href="/compare" className={buttonVariants({ variant: "outline", className: "w-full" })}>Compare a task</Link>
          </CardFooter>
        </Card>
      </div>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Audit your own repository</CardTitle>
          <CardDescription>Public GitHub repos work without a token.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={scanRepo} className="flex flex-col gap-4">
            <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="repo">GitHub repository URL</Label>
                <Input id="repo" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" autoComplete="off" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="token">Access token <span className="font-normal text-muted-foreground">(private repos)</span></Label>
                <Input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_…" autoComplete="off" />
              </div>
            </div>

            <Collapsible>
              <CollapsibleTrigger type="button" className="group/coll flex items-center gap-1.5 text-sm font-medium text-foreground hover:underline">
                <ChevronDown className="size-4 transition-transform group-data-[panel-open]/coll:rotate-180" /> Compare against your current model
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-3 grid gap-3 rounded-md border bg-muted/40 p-3 md:grid-cols-3">
                  <p className="text-[13px] text-muted-foreground md:col-span-3">
                    Optional. With a key, Offramp measures your current closed model on the same test cases, so savings are real numbers. Without one, candidates are compared against gold labels or an open reference model, and the report says which.
                  </p>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-openai">OpenAI key</Label><Input id="k-openai" type="password" value={openai} onChange={(e) => setOpenai(e.target.value)} placeholder="sk-…" autoComplete="off" /></div>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-anthropic">Anthropic key</Label><Input id="k-anthropic" type="password" value={anthropic} onChange={(e) => setAnthropic(e.target.value)} placeholder="sk-ant-…" autoComplete="off" /></div>
                  <div className="flex flex-col gap-1.5"><Label htmlFor="k-google">Google AI key</Label><Input id="k-google" type="password" value={google} onChange={(e) => setGoogle(e.target.value)} placeholder="AIza…" autoComplete="off" /></div>
                </div>
              </CollapsibleContent>
            </Collapsible>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <Lock className="size-3.5" aria-hidden /> Token and keys stay in this tab&apos;s memory only. They are never saved.
              </p>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Search />} Scan repository
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
