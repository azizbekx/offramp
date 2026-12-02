"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { zipSync, strToU8 } from "fflate";
import { Download, Loader2, Wand2, PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { CallSiteReport, MigrationArtifact } from "@/lib/types";
import { currentCallSites, saveMigration, useOfframp } from "@/lib/client/store";
import { Code, EmptyState, LoadingPage, PageTitle, SectionLabel } from "@/components/common";
import { VerdictBadge } from "@/components/verdict-badge";
import { DiffView } from "@/components/diff-view";
import { downloadBlob, downloadText, modelName, slug } from "@/components/format";

const targetOf = (c: CallSiteReport) => c.recommendation?.modelId ?? c.recommendation?.fallbackModelId ?? null;
const fallbackOnly = (c: CallSiteReport) => !c.recommendation?.modelId && !!c.recommendation?.fallbackModelId;

async function requestMigration(c: CallSiteReport): Promise<MigrationArtifact> {
  const res = await fetch("/api/migrate", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ callSite: c.callSite, targetModelId: targetOf(c), verdict: c.recommendation.verdict }),
  });
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string" ? (data as { error: string }).error : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  const a = (data && typeof data === "object" && "artifact" in data ? (data as { artifact: unknown }).artifact : data) as Partial<MigrationArtifact> | null;
  if (!a || typeof a.patch !== "string") throw new Error("Unexpected response from /api/migrate");
  return {
    callSiteId: a.callSiteId ?? c.callSite.id,
    targetModelId: a.targetModelId ?? targetOf(c) ?? "",
    patch: a.patch,
    envChanges: Array.isArray(a.envChanges) ? a.envChanges : [],
    notes: Array.isArray(a.notes) ? a.notes : [],
    fallbackConfig: typeof a.fallbackConfig === "string" ? a.fallbackConfig : "",
  };
}

export default function MigratePage() {
  const s = useOfframp();
  const [pending, setPending] = React.useState<Record<string, boolean>>({});
  const [allBusy, setAllBusy] = React.useState(false);
  if (!s.hydrated) return <LoadingPage />;
  const sites = currentCallSites(s).filter((c) => ((c.recommendation?.verdict === "migrate" || c.recommendation?.verdict === "migrate_with_review") && !!c.recommendation.modelId) || fallbackOnly(c));
  if (!s.report && !sites.length) return <EmptyState />;

  async function generate(c: CallSiteReport): Promise<MigrationArtifact | null> {
    setPending((p) => ({ ...p, [c.callSite.id]: true }));
    try {
      const a = await requestMigration(c);
      saveMigration(a);
      return a;
    } catch (e) {
      toast.error(`Patch for ${c.callSite.name} failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally {
      setPending((p) => ({ ...p, [c.callSite.id]: false }));
    }
  }

  async function downloadAll() {
    setAllBusy(true);
    try {
      const have: Record<string, MigrationArtifact> = { ...s.migrations };
      const missing = sites.filter((c) => !have[c.callSite.id]);
      for (let i = 0; i < missing.length; i += 3) {
        const batch = await Promise.all(missing.slice(i, i + 3).map(generate));
        batch.forEach((a) => { if (a) have[a.callSiteId] = a; });
      }
      const files: Record<string, Uint8Array> = {};
      const readme: string[] = ["# Offramp migration bundle", ""];
      for (const c of sites) {
        const a = have[c.callSite.id];
        if (!a) continue;
        const base = slug(c.callSite.name || c.callSite.file);
        if (!fallbackOnly(c)) files[`patches/${base}.patch`] = strToU8(a.patch);
        if (a.fallbackConfig) files[`fallback/${base}.yaml`] = strToU8(a.fallbackConfig);
        readme.push(`## ${c.callSite.name} (${c.callSite.file}:${c.callSite.line})`, `Target: ${a.targetModelId}`, "", "Env changes:", ...a.envChanges.map((x) => "- " + x), "", "Notes:", ...a.notes.map((x) => "- " + x), "");
      }
      if (!Object.keys(files).length) { toast.error("No patches could be generated."); return; }
      files["README.md"] = strToU8(readme.join("\n"));
      const zip = zipSync(files);
      downloadBlob("offramp-migration.zip", new Blob([zip as BlobPart], { type: "application/zip" }));
    } finally { setAllBusy(false); }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Migration plan"
        sub={<>A patch and a fallback config for every call that can move, and a fallback config for calls you keep · {sites.length} {sites.length === 1 ? "call site" : "call sites"}</>}
        right={sites.length > 0 ? (
          <Button size="sm" className="text-[13px]" onClick={downloadAll} disabled={allBusy}>
            {allBusy ? <Loader2 className="animate-spin" /> : <PackageOpen />} Download all
          </Button>
        ) : null} />
      {sites.length === 0 && <p className="text-sm text-muted-foreground">No call site is ready to migrate. See the <Link className="underline underline-offset-2" href="/audit">audit overview</Link>.</p>}
      {sites.map((c) => {
        const a = s.migrations[c.callSite.id];
        const busy = !!pending[c.callSite.id];
        const base = slug(c.callSite.name || c.callSite.file);
        return (
          <Card key={c.callSite.id} className="shadow-none">
            <CardHeader className={a ? "border-b" : undefined}>
              <CardTitle className="flex items-center gap-2.5">
                <Link href={"/audit/" + encodeURIComponent(c.callSite.id)} className="hover:underline">{c.callSite.name || c.callSite.file}</Link>
                <VerdictBadge verdict={c.recommendation.verdict} />
              </CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-x-1.5">
                <span className="font-mono text-[13px]">{c.callSite.file}:{c.callSite.line}</span> · <span className="font-mono text-[13px]">{c.callSite.model ?? "dynamic model"}</span> → <span className="font-medium text-foreground">{modelName(targetOf(c))}</span>{fallbackOnly(c) ? <span> · fallback only, the closed model stays primary</span> : null}
              </CardDescription>
              <CardAction>
                <Button size="sm" className="text-[13px]" variant={a ? "outline" : "default"} onClick={() => void generate(c)} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} {fallbackOnly(c) ? (a ? "Regenerate fallback" : "Generate fallback") : a ? "Regenerate patch" : "Generate patch"}
                </Button>
              </CardAction>
            </CardHeader>
            {a && (
              <CardContent className="flex flex-col gap-4">
                {fallbackOnly(c) ? <p className="text-sm text-muted-foreground">No code change is recommended for this call. Keep the config below so it can switch to the tested open model if the provider cuts you off.</p> : <DiffView patch={a.patch} />}
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="flex flex-col gap-3">
                    {a.envChanges.length > 0 && (
                      <div>
                        <SectionLabel className="mb-1">Environment changes</SectionLabel>
                        <ul className="list-disc pl-5 font-mono text-[13px]">{a.envChanges.map((x, i) => <li key={i}>{x}</li>)}</ul>
                      </div>
                    )}
                    {!fallbackOnly(c) && a.notes.length > 0 && (
                      <div>
                        <SectionLabel className="mb-1">Review before merging</SectionLabel>
                        <ul className="list-disc pl-5 text-sm">{a.notes.slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}</ul>
                        {a.notes.length > 4 && (
                          <details className="mt-1.5 text-sm">
                            <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">{a.notes.length - 4} more notes</summary>
                            <ul className="mt-1 list-disc pl-5">{a.notes.slice(4).map((x, i) => <li key={i}>{x}</li>)}</ul>
                          </details>
                        )}
                      </div>
                    )}
                  </div>
                  {a.fallbackConfig && (
                    <div>
                      <SectionLabel className="mb-1">Fallback config</SectionLabel>
                      <Code className="max-h-72">{a.fallbackConfig}</Code>
                    </div>
                  )}
                </div>
              </CardContent>
            )}
            {a && (
              <CardFooter className="gap-2">
                {!fallbackOnly(c) && <Button variant="outline" size="sm" className="text-[13px]" onClick={() => downloadText(base + ".patch", a.patch, "text/x-diff")}><Download /> Download patch</Button>}
                {a.fallbackConfig && <Button variant="outline" size="sm" className="text-[13px]" onClick={() => downloadText(base + ".fallback.yaml", a.fallbackConfig, "application/yaml")}><Download /> Download fallback config</Button>}
              </CardFooter>
            )}
          </Card>
        );
      })}
    </div>
  );
}
