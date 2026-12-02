"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check, X, Scale } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CallSiteReport, CaseScore, ModelOutput, ModelResult } from "@/lib/types";
import { Code } from "@/components/common";
import { SensitivityFlag, VerdictBadge } from "@/components/verdict-badge";
import { DASH, fmtMs, fmtPct, fmtUsd, fmtX, modelName, orDash } from "@/components/format";
import { cn } from "@/lib/utils";

function referenceText(c: CallSiteReport, sample: boolean): { title: string; body: string } {
  const r = c.reference;
  if (!r) return { title: "Unknown reference", body: "" };
  if (!c.results?.length && !c.cases?.length) return { title: "Not measured", body: c.recommendation?.reason ?? "This call site was not replayed." };
  if (r.kind === "closed") {
    if (sample) return { title: `Your closed model: ${r.modelId ?? "unknown"} (sample figures, not measured)`, body: "In a live audit Offramp calls your current closed model through its API on the same cases. In this sample report the closed-model figures are illustrative." };
    return {
      title: `Your closed model: ${r.modelId ?? "unknown"}${r.measured ? " (measured)" : " (not measured)"}`,
      body: r.measured ? "We called your current closed model through its API on the same cases. Its answers are the target; its cost and latency below are measured." : "The closed model was not measured; no closed-model figures are shown.",
    };
  }
  if (r.kind === "gold") return { title: "Gold labels", body: "Candidates are scored against known-correct answers for these cases. No closed model was called." };
  return {
    title: `Open reference model: ${modelName(r.modelId)}`,
    body: "No closed-model key or gold labels were available, so a large open model's answers are the target. This is a stand-in, not your current model.",
  };
}

export function CallSiteDetail({ c, sample }: { c: CallSiteReport; sample: boolean }) {
  const cs = c.callSite;
  const rec = c.recommendation;
  const ref = referenceText(c, sample);
  const results = c.results ?? [];
  const modelIds = results.map((r) => r.modelId);
  const method = c.scores?.[0]?.method;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/audit" className="inline-flex w-fit items-center gap-1 text-base text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Audit overview</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{cs.name || cs.file}</h1>
          <p className="mt-1 font-mono text-base text-muted-foreground">{cs.file}:{cs.line}{cs.endLine ? `–${cs.endLine}` : ""}</p>
          <p className="mt-3 max-w-3xl text-lg">{cs.purpose}</p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-base">
            <span><span className="text-muted-foreground">Provider:</span> {cs.provider} ({cs.sdk})</span>
            <span><span className="text-muted-foreground">Current model:</span> <span className="font-mono">{orDash(cs.model)}</span></span>
            <span><span className="text-muted-foreground">Task:</span> {cs.taskType?.replace("_", " ")}</span>
            <span className="inline-flex items-center gap-1"><span className="text-muted-foreground">Sensitive data:</span> <SensitivityFlag s={cs.sensitivity} /></span>
          </div>
          {cs.sensitivity?.reasons?.length ? <p className="mt-1 text-sm text-muted-foreground">{cs.sensitivity.reasons.join(" · ")}</p> : null}
        </div>
        {rec && <VerdictBadge verdict={rec.verdict} size="lg" />}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-xl">Recommendation</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-base">
            {rec ? (<>
              <div className="flex flex-wrap items-center gap-3">
                <VerdictBadge verdict={rec.verdict} />
                {rec.modelId && <span className="text-lg font-semibold">{modelName(rec.modelId)}</span>}
              </div>
              <p>{rec.reason}</p>
              <div className="flex flex-wrap gap-6">
                {rec.costSavingPct !== undefined && Number.isFinite(rec.costSavingPct) && (
                  <div><div className="text-sm text-muted-foreground">Cost saving vs {sample ? "sample" : "measured"} reference</div><div className="text-3xl font-bold tabular-nums">{Math.round(rec.costSavingPct)}%</div></div>
                )}
                {rec.speedup !== undefined && fmtX(rec.speedup) && (
                  <div><div className="text-sm text-muted-foreground">Speed-up (p50)</div><div className="text-3xl font-bold tabular-nums">{fmtX(rec.speedup)}</div></div>
                )}
              </div>
            </>) : <p className="text-muted-foreground">No recommendation yet.</p>}
          </CardContent>
        </Card>
        <Card className="border-blue-200 bg-blue-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl"><Scale className="size-5" /> Compared against</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-base">
            <p className="text-lg font-semibold">{ref.title}</p>
            <p>{ref.body}</p>
            <p className="text-sm text-muted-foreground">
              {c.cases?.length ?? 0} test cases ({c.cases?.filter((x) => x.source === "gold").length ?? 0} gold, {c.cases?.filter((x) => x.source === "synthetic").length ?? 0} synthetic)
              {method ? <> · scoring: {method === "exact_label" ? "exact label match" : method === "json_fields" ? "JSON field match" : "two independent judges must both agree"}</> : null}
              {sample ? " · sample data" : null}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-xl">Results per model</CardTitle></CardHeader>
        <CardContent><ResultsTable c={c} /></CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-xl">Source</CardTitle><CardDescription className="font-mono">{cs.file}:{cs.line}</CardDescription></CardHeader>
          <CardContent><Code className="max-h-[420px]">{cs.snippet || "(no snippet)"}</Code></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-xl">Prompt</CardTitle><CardDescription>Extracted from the code{cs.inputVariables?.length ? <> · variables: <span className="font-mono">{cs.inputVariables.join(", ")}</span></> : null}</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div><div className="mb-1 text-sm font-medium text-muted-foreground">System</div><Code className="whitespace-pre-wrap">{cs.systemPrompt ?? "(none or dynamic)"}</Code></div>
            <div><div className="mb-1 text-sm font-medium text-muted-foreground">User template</div><Code className="whitespace-pre-wrap">{cs.userPromptTemplate ?? "(none or dynamic)"}</Code></div>
            {cs.labels?.length ? <p className="text-sm"><span className="text-muted-foreground">Labels:</span> <span className="font-mono">{cs.labels.join(", ")}</span></p> : null}
            {cs.jsonFields?.length ? <p className="text-sm"><span className="text-muted-foreground">JSON fields:</span> <span className="font-mono">{cs.jsonFields.join(", ")}</span></p> : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Case by case</CardTitle>
          <CardDescription>Every input, the target answer and each model&apos;s actual output.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {(c.cases ?? []).map((k, i) => <CaseBlock key={k.id} c={c} caseIdx={i} modelIds={modelIds} />)}
          {!c.cases?.length && <p className="text-muted-foreground">No cases.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function ResultsTable({ c }: { c: CallSiteReport }) {
  const rows: { r: ModelResult; label: string; isRef: boolean }[] = (c.results ?? []).map((r) => ({ r, label: modelName(r.modelId), isRef: false }));
  if (c.reference?.result && c.reference.measured) rows.unshift({ r: c.reference.result, label: (c.reference.modelId ?? "Reference") + " (reference)", isRef: true });
  const two = (c.results ?? []).some((r) => r.judgeAgreement !== undefined);
  const recId = c.recommendation?.modelId;
  return (
    <Table className="text-base">
      <TableHeader>
        <TableRow>
          <TableHead>Model</TableHead>
          <TableHead className="text-right">Pass rate</TableHead>
          <TableHead className="text-right">Mean score</TableHead>
          <TableHead className="text-right">p50</TableHead>
          <TableHead className="text-right">p95</TableHead>
          <TableHead className="text-right">Cost / 1,000</TableHead>
          <TableHead className="text-right">Errors</TableHead>
          {two && <TableHead className="text-right">Judge agreement</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ r, label, isRef }) => (
          <TableRow key={(isRef ? "ref:" : "") + r.modelId} className={cn(isRef && "bg-orange-50/60", !isRef && r.modelId === recId && "bg-emerald-50/70 font-semibold")}>
            <TableCell>{label}{!isRef && r.modelId === recId ? <span className="ml-2 text-sm font-medium text-emerald-800">recommended</span> : null}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{orDash(fmtPct(r.passRate))}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{Number.isFinite(r.meanScore) ? r.meanScore.toFixed(2) : DASH}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{orDash(fmtMs(r.p50LatencyMs))}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{orDash(fmtMs(r.p95LatencyMs))}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{orDash(fmtUsd(r.costPer1kUsd))}</TableCell>
            <TableCell className={cn("text-right font-mono tabular-nums", r.errors > 0 && "text-red-700")}>{Number.isFinite(r.errors) ? r.errors : DASH}{Number.isFinite(r.n) ? <span className="text-muted-foreground"> / {r.n}</span> : null}</TableCell>
            {two && <TableCell className="text-right font-mono tabular-nums">{orDash(fmtPct(r.judgeAgreement))}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function CaseBlock({ c, caseIdx, modelIds }: { c: CallSiteReport; caseIdx: number; modelIds: string[] }) {
  const k = c.cases[caseIdx];
  const refOut: ModelOutput | undefined = c.referenceOutputs?.find((o) => o.caseId === k.id);
  const target = k.gold !== undefined && k.gold !== null && k.gold !== ""
    ? { label: "Gold answer", text: k.gold }
    : refOut ? { label: `Reference output (${c.reference?.kind === "open_reference" ? "open reference " : ""}${modelName(refOut.modelId)})`, text: refOut.error ? "(reference failed: " + refOut.error + ")" : refOut.output }
    : { label: "Target", text: DASH };
  return (
    <div className="rounded-xl border">
      <div className="grid gap-4 border-b bg-muted/40 p-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-sm font-medium text-muted-foreground">Case {caseIdx + 1} input{k.source === "synthetic" ? " (synthetic)" : " (gold)"}</div>
          <div className="flex flex-col gap-1 text-sm">
            {Object.entries(k.input ?? {}).map(([key, val]) => (
              <div key={key}><span className="font-mono text-muted-foreground">{key}:</span> <span className="whitespace-pre-wrap">{val}</span></div>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-sm font-medium text-muted-foreground">{target.label}</div>
          <div className="font-mono text-sm whitespace-pre-wrap">{target.text}</div>
        </div>
      </div>
      <Table>
        <TableBody>
          {modelIds.map((mid) => {
            const out = c.outputs?.find((o) => o.caseId === k.id && o.modelId === mid);
            const sc: CaseScore | undefined = c.scores?.find((x) => x.caseId === k.id && x.modelId === mid);
            return (
              <TableRow key={mid} className="align-top">
                <TableCell className="w-48 font-medium">{modelName(mid)}</TableCell>
                <TableCell className="w-24">
                  {sc ? (sc.pass
                    ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><Check className="size-4" /> Pass</span>
                    : <span className="inline-flex items-center gap-1 font-semibold text-red-700"><X className="size-4" /> Fail</span>) : DASH}
                </TableCell>
                <TableCell className="max-w-xl">
                  {out?.error ? <span className="font-mono text-sm text-red-700">Error: {out.error}</span>
                    : <div className="font-mono text-sm break-words whitespace-pre-wrap">{out?.output || DASH}</div>}
                  {sc?.detail ? <div className="mt-1 text-xs text-muted-foreground">{sc.detail}{Number.isFinite(sc.score) ? ` · score ${sc.score.toFixed(2)}` : ""}</div> : null}
                  {sc?.judgeVotes?.length ? (
                    <div className="mt-2 flex flex-col gap-1">
                      {sc.judgeVotes.map((v, i) => (
                        <div key={i} className="text-xs">
                          <span className={cn("font-semibold", v.equivalent ? "text-emerald-700" : "text-red-700")}>{v.equivalent ? "✓ equivalent" : "✗ not equivalent"}</span>
                          <span className="text-muted-foreground"> · {modelName(v.judgeModel)}:</span> {v.reason}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="w-28 text-right font-mono text-sm text-muted-foreground">{out && !out.error ? orDash(fmtMs(out.latencyMs)) : ""}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
