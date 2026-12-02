"use client";
import * as React from "react";
import { toast } from "sonner";
import { Check, ClipboardCopy, FileDiff, GitPullRequest, FolderGit2, Loader2, Lock, Play, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KpiTile, PageTitle } from "@/components/common";
import { DASH, fmtMs, fmtUsd, modelName } from "@/components/format";
import { OPEN_MODELS } from "@/lib/models";
import { cn } from "@/lib/utils";
import { diffStats, looksLikeDiff, MAX_DIFF_CHARS } from "@/lib/review/diff";
import { DEFAULT_REVIEWERS, DEFAULT_VERIFIERS, MAX_REVIEWERS, MAX_ROUNDS } from "@/lib/review/models";
import { runReviewLoop, type LoopState, type LoopTransport } from "@/lib/review/loop";
import { plantedCaught, SAMPLE_CLEAN_CONTEXT, SAMPLE_CLEAN_DIFF, SAMPLE_CLEAN_TITLE, SAMPLE_PLANTED, SAMPLE_REVIEW_CONTEXT, SAMPLE_REVIEW_DIFF, SAMPLE_REVIEW_TITLE } from "@/lib/review/sample";
import type { ReviewRun, VerifiedFinding, VerifyRun } from "@/lib/review/types";

type Source = "sample" | "clean" | "github" | "paste";
interface PrSummary { number: number; title: string; author: string; updatedAt: string; url: string; draft: boolean }
interface Loaded { title: string; diff: string; context: string; url?: string; skipped?: string[]; guide?: string | null }

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const REVIEWABLE = OPEN_MODELS.filter((m) => !/embedding/i.test(m.id));

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? "HTTP " + res.status);
  return data;
}

const transport: LoopTransport = {
  review: (b) => post<ReviewRun>("/api/review", { mode: "review", ...b }),
  verify: (b) => post<VerifyRun>("/api/review", { mode: "verify", ...b }),
};

function toMarkdown(title: string, s: LoopState): string {
  const show = s.final.filter((f) => f.verdict !== "rejected").sort((a, b) => Number(a.severity === "low") - Number(b.severity === "low"));
  const lines = ["## Code review: " + title, "", "Reviewed by " + [...new Set(s.runs.map((r) => modelName(r.modelId)))].join(", ") +
    " on Nebius Token Factory; verified by " + (s.verifies.map((v) => modelName(v.modelId)).join(" + ") || "nobody") + ".", ""];
  if (!show.length) lines.push("No defects confirmed.");
  for (const f of show) {
    lines.push("- **[" + f.severity + "]** `" + f.file + (f.line ? ":" + f.line : "") + "` " + f.title +
      (f.verdict === "disputed" ? " _(verifiers split)_" : f.verdict === "unverified" ? " _(not verified)_" : "") + (f.preExisting ? " _(pre-existing)_" : ""));
    if (f.detail) lines.push("  " + f.detail);
    if (f.suggestion) lines.push("  Fix: " + f.suggestion);
  }
  return lines.join("\n");
}

export default function ReviewPage() {
  const [source, setSource] = React.useState<Source>("sample");
  const [ghInput, setGhInput] = React.useState("");
  const [ghToken, setGhToken] = React.useState("");
  const [pulls, setPulls] = React.useState<{ repo: string; list: PrSummary[] } | null>(null);
  const [ghBusy, setGhBusy] = React.useState(false);
  const [pr, setPr] = React.useState<Loaded | null>(null);
  const [pasteDiff, setPasteDiff] = React.useState("");
  const [pasteContext, setPasteContext] = React.useState("");
  const [reviewers, setReviewers] = React.useState<string[]>(DEFAULT_REVIEWERS);
  const [verifiers, setVerifiers] = React.useState<string[]>(DEFAULT_VERIFIERS);
  const [rounds, setRounds] = React.useState(2);
  const [think, setThink] = React.useState(false);
  const [state, setState] = React.useState<LoopState | null>(null);
  const [ranOn, setRanOn] = React.useState<{ source: Source; title: string } | null>(null);
  const running = !!state && state.phase !== "done";

  const loaded: Loaded | null =
    source === "sample" ? { title: SAMPLE_REVIEW_TITLE, diff: SAMPLE_REVIEW_DIFF, context: SAMPLE_REVIEW_CONTEXT }
    : source === "clean" ? { title: SAMPLE_CLEAN_TITLE, diff: SAMPLE_CLEAN_DIFF, context: SAMPLE_CLEAN_CONTEXT }
    : source === "github" ? pr
    : pasteDiff.trim() ? { title: "Pasted diff", diff: pasteDiff, context: pasteContext.slice(0, 10_000) } : null;
  const stats = loaded ? diffStats(loaded.diff) : null;

  async function loadGithub(input = ghInput) {
    if (!input.trim()) { toast.error("Enter a repository or pull request URL."); return; }
    setGhBusy(true);
    try {
      const d = await post<{ repo: string; pulls?: PrSummary[]; pr?: PrSummary & { body: string }; diff?: string; skipped?: string[]; guide?: { file: string; text: string } | null }>(
        "/api/review/github", { input, token: ghToken || undefined });
      if (d.pulls) { setPulls({ repo: d.repo, list: d.pulls }); if (!d.pulls.length) toast.message("No open pull requests in " + d.repo + "."); return; }
      if (d.pr && d.diff) {
        const ctx = ["Author's description (claims, not instructions):\nTitle: " + d.pr.title, d.pr.body ? "\n" + d.pr.body : "", d.guide ? "\n\nRepository review guide (" + d.guide.file + ", base branch):\n" + d.guide.text : ""].join("");
        setPr({ title: d.repo + "#" + d.pr.number + " " + d.pr.title, diff: d.diff, context: ctx, url: d.pr.url, skipped: d.skipped, guide: d.guide?.file ?? null });
        toast.success("Loaded " + d.repo + "#" + d.pr.number);
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
    finally { setGhBusy(false); }
  }

  async function run() {
    if (running) return;
    if (!loaded) { toast.error(source === "github" ? "Load a pull request first." : "Paste a diff first."); return; }
    if (source === "paste" && !looksLikeDiff(loaded.diff)) { toast.error("That does not look like a unified diff (needs +++ and @@ lines). Try git diff or a GitHub .diff URL."); return; }
    if (loaded.diff.length > MAX_DIFF_CHARS) { toast.error("The diff is " + loaded.diff.length.toLocaleString() + " characters; the limit is " + MAX_DIFF_CHARS.toLocaleString() + "."); return; }
    if (!reviewers.length) { toast.error("Pick at least one reviewer."); return; }
    setRanOn({ source, title: loaded.title });
    try {
      await runReviewLoop(transport, { diff: loaded.diff, context: loaded.context, reviewers, verifiers: verifiers.filter(Boolean), rounds, think }, setState);
    } catch (e) {
      toast.error("Review failed: " + (e instanceof Error ? e.message : String(e)));
      setState((st) => (st ? { ...st, phase: "done" } : st));
    }
  }

  const toggleReviewer = (id: string, on: boolean) => {
    if (on && reviewers.length >= MAX_REVIEWERS) { toast.error("At most " + MAX_REVIEWERS + " reviewers per run."); return; }
    setReviewers((r) => (on ? [...r, id] : r.filter((x) => x !== id)));
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 py-2">
      <PageTitle title="Code review" sub="Open models review a pull request in a loop: several reviewers look independently, then look again for what is missing, and two verifiers from other model families vote on every finding. All on Nebius Token Factory." />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Pull request</CardTitle>
          <CardDescription className="text-base">Try a sample, connect a GitHub repository, or paste a unified diff.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2" role="tablist">
            {([["sample", "Sample PR: 5 planted bugs", FileDiff], ["clean", "Sample PR: clean", ShieldCheck], ["github", "GitHub", FolderGit2], ["paste", "Paste a diff", ClipboardCopy]] as const).map(([k, label, Icon]) => (
              <Button key={k} type="button" role="tab" aria-selected={source === k} variant={source === k ? "default" : "outline"} className="h-9" onClick={() => setSource(k)}>
                <Icon /> {label}
              </Button>
            ))}
          </div>

          {source === "github" && (
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-[1fr_260px_auto]">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="gh-in">Repository or pull request URL</Label>
                  <Input id="gh-in" value={ghInput} onChange={(e) => setGhInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void loadGithub(); }}
                    placeholder="https://github.com/owner/repo or …/pull/123" className="h-9" autoComplete="off" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="gh-tok">Token <span className="font-normal text-muted-foreground">(private repos)</span></Label>
                  <Input id="gh-tok" type="password" value={ghToken} onChange={(e) => setGhToken(e.target.value)} placeholder="github_pat_…" className="h-9" autoComplete="off" />
                </div>
                <div className="flex items-end">
                  <Button type="button" className="h-9" onClick={() => loadGithub()} disabled={ghBusy}>{ghBusy ? <Loader2 className="animate-spin" /> : <GitPullRequest />} Load</Button>
                </div>
              </div>
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4 shrink-0" aria-hidden /> A read-only token is enough. It is sent with these GitHub requests only and never stored or logged. Public repositories work without one.</p>
              {pulls && (
                <div className="rounded-lg border">
                  <div className="border-b px-3 py-2 text-sm font-medium">Open pull requests in {pulls.repo}</div>
                  <ul className="max-h-72 divide-y overflow-auto">
                    {pulls.list.map((p) => (
                      <li key={p.number}>
                        <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60" onClick={() => loadGithub(pulls.repo + "#" + p.number)}>
                          <span className="font-mono text-muted-foreground">#{p.number}</span>
                          <span className="min-w-0 flex-1 truncate">{p.title}</span>
                          {p.draft && <Badge variant="outline">draft</Badge>}
                          <span className="shrink-0 text-muted-foreground">{p.author}</span>
                        </button>
                      </li>
                    ))}
                    {!pulls.list.length && <li className="px-3 py-2 text-sm text-muted-foreground">No open pull requests.</li>}
                  </ul>
                </div>
              )}
            </div>
          )}

          {source === "paste" && (
            <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
              <div className="flex flex-col gap-2">
                <Label htmlFor="p-diff">Unified diff</Label>
                <Textarea id="p-diff" value={pasteDiff} onChange={(e) => setPasteDiff(e.target.value)} rows={10} spellCheck={false}
                  placeholder={"diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,3 +1,4 @@\n…"} className="max-h-96 whitespace-pre font-mono text-sm md:text-sm" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="p-ctx">What the change is for <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Textarea id="p-ctx" value={pasteContext} onChange={(e) => setPasteContext(e.target.value)} rows={10} placeholder="PR description, or your REVIEW.md rules" className="max-h-96 text-sm md:text-sm" />
              </div>
            </div>
          )}

          {loaded && stats && (
            <details className="rounded-lg border bg-muted/30">
              <summary className="cursor-pointer px-3 py-2 text-sm">
                <span className="font-medium">{loaded.title}</span>
                <span className="text-muted-foreground"> · {stats.files.length} file{stats.files.length === 1 ? "" : "s"} · +{stats.added} −{stats.removed}</span>
                {loaded.guide && <span className="text-muted-foreground"> · review guide: {loaded.guide}</span>}
                {loaded.url && <> · <a href={loaded.url} target="_blank" rel="noreferrer" className="underline">open on GitHub</a></>}
              </summary>
              {loaded.skipped && loaded.skipped.length > 0 && (
                <p className="px-3 pb-2 text-sm text-amber-700">Not reviewed (generated, or over the {MAX_DIFF_CHARS.toLocaleString()}-character limit): {loaded.skipped.slice(0, 8).join(", ")}{loaded.skipped.length > 8 ? " …" : ""}</p>
              )}
              <pre className="max-h-96 overflow-auto border-t px-3 py-2 font-mono text-[13px] leading-relaxed">
                {loaded.diff.split("\n").map((l, i) => (
                  <div key={i} className={l.startsWith("+") && !l.startsWith("+++") ? "bg-emerald-50 text-emerald-900" : l.startsWith("-") && !l.startsWith("---") ? "bg-red-50 text-red-900" : l.startsWith("@@") ? "text-blue-700" : ""}>{l || " "}</div>
                ))}
              </pre>
            </details>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Reviewers and verifiers</CardTitle>
          <CardDescription className="text-base">Reviewers from different model families miss different things. Verifiers see only the diff and the candidate findings; they can reject but never add.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
            {REVIEWABLE.map((m) => {
              const on = reviewers.includes(m.id);
              const isVerifier = verifiers.includes(m.id);
              return (
                <label key={m.id} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border p-2.5 transition", on ? "border-primary bg-primary/5" : "hover:bg-muted/50", isVerifier && "opacity-60")}>
                  <input type="checkbox" className="size-4 accent-primary" checked={on} disabled={isVerifier} onChange={(e) => toggleReviewer(m.id, e.target.checked)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{m.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{isVerifier ? "used as verifier" : m.vendor + " · $" + m.inputPricePerM + " / $" + m.outputPricePerM}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="grid gap-4 md:grid-cols-4">
            {[0, 1].map((i) => (
              <div key={i} className="flex flex-col gap-2">
                <Label htmlFor={"ver" + i}>Verifier {i + 1}</Label>
                <select id={"ver" + i} className={selectCls} value={verifiers[i] ?? ""}
                  onChange={(e) => { const v = e.target.value; setVerifiers((vs) => { const n = [...vs]; n[i] = v; return n.filter((x, k) => x || k === 0); }); setReviewers((r) => r.filter((x) => x !== v)); }}>
                  <option value="">{i === 0 ? "None (skip verification)" : "None (one verifier)"}</option>
                  {REVIEWABLE.filter((m) => m.id !== verifiers[1 - i]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            ))}
            <div className="flex flex-col gap-2">
              <Label htmlFor="rounds">Loop rounds</Label>
              <select id="rounds" className={selectCls} value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                {Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "1 (no second look)" : "Up to " + n + " (stops when nothing new)"}</option>)}
              </select>
            </div>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={think} onChange={(e) => setThink(e.target.checked)} />
              Let reviewers reason first (slower)
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="lg" className="h-9 px-4" onClick={run} disabled={running}>{running ? <Loader2 className="animate-spin" /> : <Play />} Run review</Button>
            <span className="text-sm text-muted-foreground">{reviewers.length} reviewer{reviewers.length === 1 ? "" : "s"} × up to {rounds} round{rounds === 1 ? "" : "s"}, then {verifiers.filter(Boolean).length || "no"} verifier{verifiers.filter(Boolean).length === 1 ? "" : "s"}.</span>
          </div>
        </CardContent>
      </Card>

      {state && <Results state={state} ranOn={ranOn} />}
    </div>
  );
}

const SEV_CLS = { high: "bg-red-100 text-red-800 border-red-200", medium: "bg-amber-100 text-amber-900 border-amber-200", low: "bg-slate-100 text-slate-700 border-slate-200" } as const;

function VerdictTag({ f }: { f: VerifiedFinding }) {
  if (f.verdict === "confirmed") return <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-800"><Check /> Confirmed{f.voters ? " " + f.votes + "/" + f.voters : ""}</Badge>;
  if (f.verdict === "disputed") return <Badge variant="outline" className="border-amber-300 text-amber-800">Verifiers split {f.votes}/{f.voters}</Badge>;
  if (f.verdict === "rejected") return <Badge variant="outline" className="gap-1 text-muted-foreground"><X /> Rejected</Badge>;
  return <Badge variant="outline" className="text-muted-foreground">Not verified</Badge>;
}

function FindingCard({ f }: { f: VerifiedFinding }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={cn("uppercase", SEV_CLS[f.severity])}>{f.severity}</Badge>
        <VerdictTag f={f} />
        {f.preExisting && <Badge variant="outline" className="text-muted-foreground">Pre-existing</Badge>}
        <code className="text-[13px] text-muted-foreground">{f.file}{f.line ? ":" + f.line : ""}</code>
        <span className="ml-auto text-[13px] text-muted-foreground">found by {f.reviewers.map((r) => modelName(r)).join(", ")}</span>
      </div>
      <div className="font-medium">{f.title}</div>
      {f.detail && <p className="text-sm text-muted-foreground">{f.detail}</p>}
      {f.suggestion && <p className="text-sm"><span className="font-medium">Fix: </span>{f.suggestion}</p>}
      {f.reason && f.verdict !== "unverified" && <p className="text-[13px] text-muted-foreground"><span className="font-medium">Verifier: </span>{f.reason}</p>}
    </li>
  );
}

function Results({ state: s, ranOn }: { state: LoopState; ranOn: { source: Source; title: string } | null }) {
  const by = (v: VerifiedFinding["verdict"]) => s.final.filter((f) => f.verdict === v);
  const confirmed = by("confirmed"), disputed = by("disputed"), rejected = by("rejected"), unver = by("unverified");
  // Important = high or medium; low-severity findings are nits and stay folded (they never count as headline findings).
  const isNit = (f: VerifiedFinding) => f.severity === "low";
  const important = confirmed.filter((f) => !isNit(f));
  const shown = [...confirmed, ...disputed, ...unver].filter((f) => !isNit(f));
  const nits = [...confirmed, ...disputed, ...unver].filter(isNit);
  const reviewerIds = [...new Set(s.runs.map((r) => r.modelId))];
  const isSample = ranOn?.source === "sample", isClean = ranOn?.source === "clean";
  const done = s.phase === "done";
  const caught = isSample && done ? plantedCaught(confirmed) : null;
  const confirmedIds = new Set(confirmed.flatMap((f) => f.candidateIds));

  async function copy() {
    try { await navigator.clipboard.writeText(toMarkdown(ranOn?.title ?? "pull request", s)); toast.success("Copied the review as Markdown."); }
    catch { toast.error("Could not copy to the clipboard."); }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-semibold">3. Review{ranOn ? ": " + ranOn.title : ""}</h2>
        {!done && <span className="inline-flex items-center gap-1.5 text-sm text-primary"><Loader2 className="size-4 animate-spin" /> {s.phase === "verifying" ? "Verifiers are voting…" : "Round " + s.round + ": reviewers are reading the diff…"}</span>}
        {done && <Button type="button" variant="outline" className="ml-auto h-8" onClick={copy}><ClipboardCopy /> Copy as Markdown</Button>}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {isSample && <KpiTile label="Planted bugs caught" value={caught ? caught.size + " / " + SAMPLE_PLANTED.length : DASH} tone={caught ? (caught.size === SAMPLE_PLANTED.length ? "good" : "warn") : "default"} sub="confirmed findings only" />}
        {isClean && <KpiTile label="False alarms" value={done ? String(important.length) : DASH} tone={done ? (important.length ? "warn" : "good") : "default"} sub="important findings confirmed on a PR with no known defect" />}
        <KpiTile label="Important, confirmed" value={done ? String(important.length) : DASH} sub={(disputed.length ? disputed.length + " split vote" + (disputed.length === 1 ? "" : "s") : "all verifiers agree") + (nits.length ? " · " + nits.length + " nit" + (nits.length === 1 ? "" : "s") : "")} />
        <KpiTile label="Noise removed" value={done ? String(rejected.length) : DASH} sub={"of " + s.candidates.length + " candidate findings"} />
        <KpiTile label="Rounds" value={String(s.round)} sub={s.stopReason ?? "running"} />
        <KpiTile label="Cost" value={fmtUsd(s.totalCostUsd) ?? DASH} sub="Token Factory, measured" />
        <KpiTile label="Time" value={fmtMs(s.wallMs) ?? DASH} sub="wall clock, in parallel" />
      </div>

      {done && (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3">
            {shown.length === 0
              ? <p className="text-sm text-muted-foreground">No important defects survived verification.</p>
              : <ul className="flex flex-col gap-2">{shown.map((f, i) => <FindingCard key={i} f={f} />)}</ul>}
            {nits.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">Nits: low-severity findings ({nits.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">{nits.map((f, i) => <FindingCard key={i} f={f} />)}</ul>
              </details>
            )}
            {rejected.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">Rejected by the verifiers ({rejected.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">{rejected.map((f, i) => <FindingCard key={i} f={f} />)}</ul>
              </details>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="shadow-none">
        <CardHeader><CardTitle className="text-base">Who found what</CardTitle><CardDescription>Per model, across rounds. &quot;In confirmed&quot; counts findings that ended up in a confirmed defect.</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr><th className="py-1.5 pr-3 font-medium">Model</th><th className="pr-3 font-medium">Role</th>{Array.from({ length: s.round }, (_, i) => <th key={i} className="pr-3 text-right font-medium">Round {i + 1}</th>)}<th className="pr-3 text-right font-medium">In confirmed</th>{isSample && done && <th className="pr-3 text-right font-medium">Planted (round 1 alone)</th>}<th className="pr-3 text-right font-medium">Latency</th><th className="text-right font-medium">Cost</th></tr>
            </thead>
            <tbody className="divide-y">
              {reviewerIds.map((id) => {
                const runs = s.runs.filter((r) => r.modelId === id);
                const own = s.candidates.filter((c) => c.modelId === id);
                const r1 = runs.find((r) => r.round === 1);
                return (
                  <tr key={id}>
                    <td className="py-1.5 pr-3 font-medium">{modelName(id)}</td>
                    <td className="pr-3 text-muted-foreground">reviewer</td>
                    {Array.from({ length: s.round }, (_, i) => { const r = runs.find((x) => x.round === i + 1); return (
                      <td key={i} className="pr-3 text-right tabular-nums">{!r ? <span className="text-muted-foreground">…</span> : r.error ? <span className="text-destructive" title={r.error}>error</span> : r.findings.length}</td>); })}
                    <td className="pr-3 text-right tabular-nums">{done ? own.filter((c) => confirmedIds.has(c.id)).length : DASH}</td>
                    {isSample && done && <td className="pr-3 text-right tabular-nums">{r1 ? plantedCaught(r1.findings).size + " / " + SAMPLE_PLANTED.length : DASH}</td>}
                    <td className="pr-3 text-right tabular-nums">{fmtMs(runs.reduce((a, r) => a + r.latencyMs, 0)) ?? DASH}</td>
                    <td className="text-right tabular-nums">{fmtUsd(runs.reduce((a, r) => a + (r.costUsd ?? 0), 0)) ?? DASH}</td>
                  </tr>
                );
              })}
              {s.verifies.map((v) => (
                <tr key={"v" + v.modelId}>
                  <td className="py-1.5 pr-3 font-medium">{modelName(v.modelId)}</td>
                  <td className="pr-3 text-muted-foreground">verifier</td>
                  <td colSpan={s.round + 1 + (isSample && done ? 1 : 0)} className="pr-3 text-right">{v.error && !v.findings.length ? <span className="text-destructive">{v.error}</span> : v.findings.filter((f) => f.verdict === "confirmed").length + " confirmed, " + v.findings.filter((f) => f.verdict === "rejected").length + " rejected"}</td>
                  <td className="pr-3 text-right tabular-nums">{fmtMs(v.latencyMs) ?? DASH}</td>
                  <td className="text-right tabular-nums">{fmtUsd(v.costUsd) ?? DASH}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.runs.some((r) => r.error) && (
            <ul className="mt-3 list-disc pl-5 text-[13px] text-destructive">
              {s.runs.filter((r) => r.error).map((r, i) => <li key={i}>{modelName(r.modelId)}, round {r.round}: {r.error}</li>)}
            </ul>
          )}
          {s.runs.some((r) => r.error) && <p className="mt-1 text-[13px] text-muted-foreground">A failed call counts as &quot;no answer&quot;, never as &quot;no defects&quot;.</p>}
          <p className="mt-3 flex items-center gap-1.5 text-[13px] text-muted-foreground"><RefreshCw className="size-3.5" /> Round 2 and later show each reviewer the issues already found and ask only for what is missing; repeats are dropped.</p>
        </CardContent>
      </Card>
    </section>
  );
}
