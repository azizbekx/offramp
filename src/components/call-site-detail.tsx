"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronRight, X, Minus } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { CallSiteReport, CaseScore, ModelOutput, ModelResult } from "@/lib/types";
import { Code, SectionLabel } from "@/components/common";
import { SensitivityFlag, VerdictBadge } from "@/components/verdict-badge";
import { closedCostMeasured, closedRefMeasured, DASH, fmtMs, fmtPct, fmtUsd, fmtX, modelName, orDash } from "@/components/format";
import { cn } from "@/lib/utils";

const num = "text-right font-mono text-[13px] tabular-nums";

/** placeholder = the report is hand-written mock data (origin "mock"), so nothing in it was measured. */
function referenceText(c: CallSiteReport, placeholder: boolean): { title: string; body: string } {
  const r = c.reference;
  if (!r) return { title: "Unknown reference", body: "" };
  if (!c.results?.length && !c.cases?.length) return { title: "Not measured", body: "This call site was not replayed, so there is nothing to compare." };
  if (r.kind === "closed") {
    if (placeholder) return { title: `Your closed model: ${r.modelId ?? "unknown"} (placeholder figures, not measured)`, body: "In a real audit Offramp calls your current closed model through its API on the same cases. In this placeholder report the closed-model figures are illustrative." };
    return {
      title: `Your closed model: ${r.modelId ?? "unknown"}${r.measured ? " (measured)" : " (not measured)"}`,
      body: r.measured ? "We called your current closed model through its API on the same cases. Its answers are the target; its cost and latency are measured." : "The closed model was not measured; no closed-model figures are shown.",
    };
  }
  if (r.kind === "gold") return { title: "Gold labels", body: "Candidates are scored against known-correct answers for these cases. No closed model was called." };
  return {
    title: `Open reference model: ${modelName(r.modelId)}`,
    body: "No closed-model key or gold labels were available, so a large open model's answers are the target. This is a stand-in, not your current model.",
  };
}

function refShort(c: CallSiteReport): string {
  const r = c.reference;
  if (!r) return DASH;
  if (r.kind === "closed") return (r.modelId ?? "Closed model") + (r.measured ? "" : " (not measured)");
  if (!c.results?.length && !c.cases?.length) return "Not replayed";
  if (r.kind === "gold") return "Gold labels";
  return modelName(r.modelId) + " (open ref.)";
}

function Stat({ label, value, sub, mono = false }: { label: string; value: React.ReactNode; sub?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 bg-card px-4 py-3">
      <SectionLabel>{label}</SectionLabel>
      <div className={cn("text-base font-semibold tracking-tight break-words", mono && "font-mono tabular-nums")}>{value}</div>
      {sub ? <div className="truncate text-[13px] text-muted-foreground" title={typeof sub === "string" ? sub : undefined}>{sub}</div> : null}
    </div>
  );
}

export function CallSiteDetail({ c, sample }: { c: CallSiteReport; sample: boolean }) {
  const placeholder = sample;
  const cs = c.callSite;
  const rec = c.recommendation;
  const ref = referenceText(c, placeholder);
  const results = c.results ?? [];
  const modelIds = results.map((r) => r.modelId);
  const method = c.scores?.[0]?.method;
  const fallbackId = !rec?.modelId ? rec?.fallbackModelId ?? null : null;
  const shownId = rec?.modelId ?? fallbackId;
  const best = shownId ? results.find((r) => r.modelId === shownId) : undefined;
  const replayed = results.length > 0 || (c.cases?.length ?? 0) > 0;
  const showSaving = (closedCostMeasured(c) || placeholder) && typeof rec?.costSavingPct === "number" && Number.isFinite(rec.costSavingPct);
  const showSpeed = (closedRefMeasured(c) || placeholder) && !!fmtX(rec?.speedup);
  const nGold = c.cases?.filter((x) => x.source === "gold").length ?? 0;
  const nSyn = c.cases?.filter((x) => x.source === "synthetic").length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/audit" className="inline-flex w-fit items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Audit overview</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">{cs.name || cs.file}</h1>
            {rec && <VerdictBadge verdict={rec.verdict} />}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="font-mono text-[13px]">{cs.file}:{cs.line}{cs.endLine && cs.endLine !== cs.line ? `–${cs.endLine}` : ""}</span>
            <span aria-hidden>·</span><span>{cs.taskType?.replace("_", " ")}</span>
            <span aria-hidden>·</span><span>{cs.provider} ({cs.sdk})</span>
            {cs.sensitivity && cs.sensitivity.level !== "none" ? <><span aria-hidden>·</span><SensitivityFlag s={cs.sensitivity} /></> : null}
          </div>
          {cs.purpose ? <p className="mt-2 max-w-3xl text-sm">{cs.purpose}</p> : null}
        </div>
      </div>

      <Card className="gap-0 py-0 shadow-none">
        <div className="grid grid-cols-2 gap-px bg-border md:grid-cols-3">
          <Stat label={fallbackId ? "Tested fallback" : "Recommended model"} value={shownId ? modelName(shownId) : <span className="text-muted-foreground">None</span>} sub={fallbackId ? "stay on the closed model; switch only if cut off" : rec?.modelId ?? "stay on closed model"} />
          <Stat label="Compared against" value={refShort(c)} sub={replayed ? `${c.cases?.length ?? 0} cases · ${nGold} gold, ${nSyn} synthetic` : "no test cases were run"} />
          <Stat label="Pass rate" mono value={orDash(fmtPct(best?.passRate))} sub={method ? (method === "exact_label" ? "exact label match" : method === "json_fields" ? "JSON field match" : "two judges agree") : undefined} />
          <Stat label="Cost / 1,000" mono value={orDash(fmtUsd(best?.costPer1kUsd))} sub={showSaving ? `${Math.round(rec!.costSavingPct!)}% cheaper${placeholder ? " (placeholder)" : " than measured closed"}` : "on Token Factory"} />
          <Stat label="Latency p50" mono value={orDash(fmtMs(best?.p50LatencyMs))} sub={showSpeed ? `${fmtX(rec!.speedup)} faster${placeholder ? " (placeholder)" : " than closed"}` : best ? `p95 ${orDash(fmtMs(best.p95LatencyMs))}` : undefined} />
          <Stat label="Errors" mono value={best && Number.isFinite(best.errors) ? <>{best.errors}<span className="text-muted-foreground">{Number.isFinite(best.n) ? ` / ${best.n}` : ""}</span></> : DASH} sub="failed requests" />
        </div>
        {rec?.reason ? <div className="border-t bg-muted/40 px-4 py-2.5 text-sm"><span className="font-medium">Why: </span>{rec.reason}</div> : null}
      </Card>

      <Tabs defaultValue="results">
        <TabsList variant="line" className="h-9 border-b w-full justify-start rounded-none">
          <TabsTrigger value="results" className="flex-none px-3">Results</TabsTrigger>
          <TabsTrigger value="cases" className="flex-none px-3">Cases <Badge variant="secondary" className="h-5 rounded px-1.5 text-[13px] tabular-nums">{c.cases?.length ?? 0}</Badge></TabsTrigger>
          <TabsTrigger value="source" className="flex-none px-3">Source &amp; prompt</TabsTrigger>
        </TabsList>

        <TabsContent value="results" className="flex flex-col gap-4 pt-3">
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Results per model</CardTitle>
              <CardDescription>{ref.title}. {ref.body}{placeholder ? " Placeholder data." : ""}</CardDescription>
            </CardHeader>
            <CardContent className="px-0">{results.length ? <ResultsTable c={c} /> : <p className="px-4 pb-2 text-muted-foreground">No candidate was measured on this call site.</p>}</CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cases" className="pt-3">
          <Card className="gap-0 pb-0 shadow-none">
            <CardHeader className="border-b">
              <CardTitle>Case by case</CardTitle>
              <CardDescription>One row per test case. Expand a row for the full outputs and the judges&apos; reasons.</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {c.cases?.length ? <CasesTable c={c} modelIds={modelIds} /> : <p className="p-4 text-muted-foreground">No cases.</p>}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="source" className="pt-3">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="shadow-none">
              <CardHeader><CardTitle>Source</CardTitle><CardDescription className="font-mono text-[13px]">{cs.file}:{cs.line}</CardDescription></CardHeader>
              <CardContent><Code className="max-h-[480px]">{cs.snippet || "(no snippet)"}</Code></CardContent>
            </Card>
            <Card className="shadow-none">
              <CardHeader><CardTitle>Prompt</CardTitle><CardDescription>Extracted from the code{cs.inputVariables?.length ? <> · variables: <span className="font-mono text-[13px]">{cs.inputVariables.join(", ")}</span></> : null}</CardDescription></CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div><SectionLabel className="mb-1">System</SectionLabel><Code className="whitespace-pre-wrap">{cs.systemPrompt ?? "(none or dynamic)"}</Code></div>
                <div><SectionLabel className="mb-1">User template</SectionLabel><Code className="whitespace-pre-wrap">{cs.userPromptTemplate ?? "(none or dynamic)"}</Code></div>
                {cs.labels?.length ? <p className="text-sm"><span className="text-muted-foreground">Labels:</span> <span className="font-mono text-[13px]">{cs.labels.join(", ")}</span></p> : null}
                {cs.jsonFields?.length ? <p className="text-sm"><span className="text-muted-foreground">JSON fields:</span> <span className="font-mono text-[13px]">{cs.jsonFields.join(", ")}</span></p> : null}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ResultsTable({ c }: { c: CallSiteReport }) {
  const rows: { r: ModelResult; label: string; isRef: boolean }[] = (c.results ?? []).map((r) => ({ r, label: modelName(r.modelId), isRef: false }));
  if (c.reference?.result && c.reference.measured) rows.unshift({ r: c.reference.result, label: (c.reference.modelId ?? "Reference"), isRef: true });
  const refCostHidden = c.reference?.kind === "closed" && !closedCostMeasured(c);
  const two = (c.results ?? []).some((r) => r.judgeAgreement !== undefined);
  const recId = c.recommendation?.modelId;
  const fbId = !recId ? c.recommendation?.fallbackModelId : undefined;
  const refUnscored = (c.reference as { qualityMeasured?: boolean } | undefined)?.qualityMeasured === false || c.reference?.result?.n === 0;
  const th = "text-[13px] text-muted-foreground";
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(th, "pl-4")}>Model</TableHead>
          <TableHead className={cn(th, "text-right")}>Pass rate</TableHead>
          <TableHead className={cn(th, "text-right")}>Mean score</TableHead>
          <TableHead className={cn(th, "text-right")}>p50</TableHead>
          <TableHead className={cn(th, "text-right")}>p95</TableHead>
          <TableHead className={cn(th, "text-right")}>Cost / 1,000</TableHead>
          <TableHead className={cn(th, "text-right", !two && "pr-4")}>Errors</TableHead>
          {two && <TableHead className={cn(th, "pr-4 text-right")}>Judge agreement</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ r, label, isRef }) => {
          const isRec = !isRef && r.modelId === recId;
          const isFb = !isRef && !!fbId && r.modelId === fbId;
          const target = isRef && refUnscored;
          return (
            <TableRow key={(isRef ? "ref:" : "") + r.modelId} className={cn(isRec && "bg-primary/5 hover:bg-primary/10")}>
              <TableCell className="pl-4">
                <div className="flex items-center gap-2">
                  <span className={cn(isRec && "font-medium")}>{label}</span>
                  {isRec ? <Badge className="h-5 rounded px-1.5 text-[13px]">Recommended</Badge> : null}
                  {isFb ? <Badge variant="secondary" className="h-5 rounded px-1.5 text-[13px]">Tested fallback</Badge> : null}
                  {isRef ? <Badge variant="outline" className="h-5 rounded px-1.5 text-[13px] text-muted-foreground">Reference</Badge> : null}
                </div>
              </TableCell>
              <TableCell className={num}>{target ? <span className="font-sans text-muted-foreground">target</span> : orDash(fmtPct(r.passRate))}</TableCell>
              <TableCell className={num}>{target ? DASH : Number.isFinite(r.meanScore) ? r.meanScore.toFixed(2) : DASH}</TableCell>
              <TableCell className={num}>{orDash(fmtMs(r.p50LatencyMs))}</TableCell>
              <TableCell className={num}>{orDash(fmtMs(r.p95LatencyMs))}</TableCell>
              <TableCell className={num}>{isRef && refCostHidden ? DASH : orDash(fmtUsd(r.costPer1kUsd))}</TableCell>
              <TableCell className={cn(num, !two && "pr-4", r.errors > 0 && "text-red-700")}>{Number.isFinite(r.errors) ? r.errors : DASH}{Number.isFinite(r.n) ? <span className="text-muted-foreground"> / {target ? (c.cases?.length ?? r.n) : r.n}</span> : null}</TableCell>
              {two && <TableCell className={cn(num, "pr-4")}>{orDash(fmtPct(r.judgeAgreement))}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function shortModel(id: string): string {
  const n = modelName(id);
  if (/Lightning/i.test(n)) return "Lightning";
  if (/Nemotron-3-Super/i.test(n)) return "N3 Super";
  if (/Nemotron-3-Ultra/i.test(n)) return "N3 Ultra";
  if (/^Qwen3-30B/i.test(n)) return "Qwen3 30B";
  if (/^DeepSeek V4\.1 Flash/i.test(n)) return "DS Flash";
  if (/^gpt-oss/i.test(n)) return "gpt-oss";
  return n.length > 10 ? n.slice(0, 9) + "…" : n;
}

function firstLine(s: string | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

function caseTarget(c: CallSiteReport, k: CallSiteReport["cases"][number]): { label: string; text: string } {
  const refOut: ModelOutput | undefined = c.referenceOutputs?.find((o) => o.caseId === k.id);
  if (k.gold !== undefined && k.gold !== null && k.gold !== "") return { label: "Gold answer", text: k.gold };
  if (refOut) return { label: `Reference output (${c.reference?.kind === "open_reference" ? "open reference " : ""}${modelName(refOut.modelId)})`, text: refOut.error ? "(reference failed: " + refOut.error + ")" : refOut.output };
  return { label: "Target", text: DASH };
}

function Mark({ sc }: { sc: CaseScore | undefined }) {
  if (!sc) return <Minus className="mx-auto size-4 text-muted-foreground" aria-label="not scored" />;
  return sc.pass
    ? <Check className="mx-auto size-4 text-emerald-600" aria-label="pass" />
    : <X className="mx-auto size-4 text-red-600" aria-label="fail" />;
}

function CasesTable({ c, modelIds }: { c: CallSiteReport; modelIds: string[] }) {
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const th = "text-[13px] text-muted-foreground";
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-[44px]" />
        <col />
        <col className="w-[26%]" />
        {modelIds.map((m) => <col key={m} className="w-[80px]" />)}
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(th, "pl-4")}>#</TableHead>
          <TableHead className={th}>Input</TableHead>
          <TableHead className={th}>Target</TableHead>
          {modelIds.map((m) => (
            <TableHead key={m} className={cn(th, "px-1 text-center")}>
              <Tooltip>
                <TooltipTrigger render={<span />} className="block truncate">{shortModel(m)}</TooltipTrigger>
                <TooltipContent className="text-[13px]">{modelName(m)}</TooltipContent>
              </Tooltip>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {(c.cases ?? []).map((k, i) => {
          const target = caseTarget(c, k);
          const isOpen = !!open[k.id];
          const inputText = Object.values(k.input ?? {}).map(firstLine).join(" · ");
          return (
            <React.Fragment key={k.id}>
              <TableRow className="cursor-pointer" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [k.id]: !o[k.id] }))}>
                <TableCell className="pl-4">
                  <button type="button" data-case-toggle aria-label={isOpen ? "Collapse case" : "Expand case"} className="inline-flex items-center gap-0.5 font-mono text-[13px] text-muted-foreground" onClick={(e) => { e.stopPropagation(); setOpen((o) => ({ ...o, [k.id]: !o[k.id] })); }}>
                    <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} />{i + 1}
                  </button>
                </TableCell>
                <TableCell className="truncate">
                  {k.source === "gold" ? <Badge variant="outline" className="mr-1.5 h-5 rounded px-1.5 text-[13px] text-muted-foreground">gold</Badge> : null}
                  {inputText || DASH}
                </TableCell>
                <TableCell className="truncate font-mono text-[13px]">{firstLine(target.text) || DASH}</TableCell>
                {modelIds.map((m) => <TableCell key={m} className="px-1 text-center"><Mark sc={c.scores?.find((x) => x.caseId === k.id && x.modelId === m)} /></TableCell>)}
              </TableRow>
              {isOpen && (
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableCell colSpan={3 + modelIds.length} className="px-4 py-3 whitespace-normal">
                    <CaseDetail c={c} k={k} target={target} modelIds={modelIds} />
                  </TableCell>
                </TableRow>
              )}
            </React.Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

function CaseDetail({ c, k, target, modelIds }: { c: CallSiteReport; k: CallSiteReport["cases"][number]; target: { label: string; text: string }; modelIds: string[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2 [&>*]:min-w-0">
        <div>
          <SectionLabel className="mb-1">Input {k.source === "synthetic" ? "(synthetic)" : "(gold)"}</SectionLabel>
          <div className="flex flex-col gap-1 rounded-md border bg-background p-2.5 text-sm">
            {Object.entries(k.input ?? {}).map(([key, val]) => (
              <div key={key}><span className="font-mono text-[13px] text-muted-foreground">{key}:</span> <span className="whitespace-pre-wrap">{val}</span></div>
            ))}
          </div>
        </div>
        <div>
          <SectionLabel className="mb-1">{target.label}</SectionLabel>
          <div className="rounded-md border bg-background p-2.5 font-mono text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">{target.text}</div>
        </div>
      </div>
      <div className="flex flex-col divide-y rounded-md border bg-background">
        {modelIds.map((mid) => {
          const out = c.outputs?.find((o) => o.caseId === k.id && o.modelId === mid);
          const sc: CaseScore | undefined = c.scores?.find((x) => x.caseId === k.id && x.modelId === mid);
          return (
            <div key={mid} className="grid grid-cols-[180px_1fr_auto] gap-3 p-2.5">
              <div className="flex items-start gap-1.5 text-sm font-medium">
                {sc ? (sc.pass ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="pass" /> : <X className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="fail" />) : <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 break-words">{modelName(mid)}</span>
              </div>
              <div className="min-w-0">
                {out?.error ? <span className="font-mono text-[13px] text-red-700">Error: {out.error}</span>
                  : <div className="font-mono text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">{out?.output || DASH}</div>}
                {sc?.detail ? <div className="mt-1 text-[13px] text-muted-foreground">{sc.detail}{Number.isFinite(sc.score) ? ` · score ${sc.score.toFixed(2)}` : ""}</div> : null}
                {sc?.judgeVotes?.length ? (
                  <div className="mt-1.5 flex flex-col gap-0.5">
                    {sc.judgeVotes.map((v, i) => (
                      <div key={i} className="text-[13px]">
                        <span className={cn("font-medium", v.equivalent ? "text-emerald-700" : "text-red-700")}>{v.equivalent ? "Equivalent" : "Not equivalent"}</span>
                        <span className="text-muted-foreground"> · {modelName(v.judgeModel)}:</span> {v.reason}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="font-mono text-[13px] text-muted-foreground tabular-nums">{out && !out.error ? orDash(fmtMs(out.latencyMs)) : ""}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
