"use client";
import * as React from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { CallSiteReport } from "@/lib/types";
import { currentCallSites, loadSampleAudit, useOfframp, type OfframpState } from "@/lib/client/store";
import { EmptyState, KpiTile, LoadingPage, PageTitle } from "@/components/common";
import { CallSiteTable } from "@/components/call-site-table";
import { QualityCostChart } from "@/components/quality-cost-chart";
import { DASH, fmtUsdLong, repoLabel } from "@/components/format";

export default function AuditPage() {
  const s = useOfframp();
  if (!s.hydrated) return <LoadingPage />;
  const sites = currentCallSites(s);
  const live = s.status === "scanning" || s.status === "running";
  if (!s.report && !live && s.status !== "error" && !s.scan) return <EmptyState />;

  const t = s.report?.totals;
  // Show a dash, never a 0, until the number has a source.
  const hasVerdicts = !!s.report || !!s.progress;
  const count = (v: CallSiteReport["recommendation"]["verdict"]) => hasVerdicts ? String(sites.filter((c) => c.recommendation?.verdict === v).length) : DASH;
  const scanSites = s.report?.scan?.callSites ?? s.scan?.callSites;
  const kpi = {
    found: t ? String(t.callSites) : scanSites ? String(scanSites.length) : DASH,
    migrate: t ? String(t.migrate) : count("migrate"),
    review: t ? String(t.migrateWithReview) : count("migrate_with_review"),
    keep: t ? String(t.keepClosed) : count("keep_closed"),
    sensitive: t ? String(t.sensitiveCallSites) : scanSites ? String(scanSites.filter((c) => c.sensitivity?.level && c.sensitivity.level !== "none").length) : DASH,
  };
  const unfinished = !s.report && !live && s.status !== "error" && !!s.scan && s.scan.callSites.length > 0;
  const saving = t?.monthlyCostReferenceUsd !== undefined && t.monthlyCostAfterUsd !== undefined
    ? t.monthlyCostReferenceUsd - t.monthlyCostAfterUsd : undefined;

  return (
    <div className="flex flex-col gap-8">
      <PageTitle title="Audit overview"
        sub={<>
          {repoLabel(s.report?.scan.repo ?? s.scan?.repo) ?? "Repository"}
          {s.scan ? <> · {s.scan.filesScanned} files scanned</> : null}
          {s.report?.sample ? <> · <span className="font-semibold text-amber-800">sample data, not a live measurement</span></> : null}
        </>} />

      {(live || s.status === "error") && <LivePanel s={s} />}
      {unfinished && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-5 text-amber-950">
          <p className="text-lg">The scan finished but the audit did not complete (the page was reloaded during the run).</p>
          <Link href="/" className={buttonVariants({ size: "lg" }) + " h-11 px-5 text-base"}>Run it again</Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Call sites found" value={kpi.found} />
        <KpiTile label="Safe to migrate" value={kpi.migrate} tone="good" />
        <KpiTile label="Need review" value={kpi.review} tone="warn" />
        <KpiTile label="Keep on closed" value={kpi.keep} tone="bad" />
        <KpiTile label="Sending sensitive data" value={kpi.sensitive} sub="to a closed API" />
        {saving !== undefined && t?.monthlyCostReferenceUsd !== undefined ? (
          <KpiTile label="Projected monthly saving" value={fmtUsdLong(saving) ?? DASH}
            sub={<>{fmtUsdLong(t.monthlyCostReferenceUsd)} → {fmtUsdLong(t.monthlyCostAfterUsd)} {s.report?.sample ? "· sample figures, not measured" : "where the closed model was measured"}</>} />
        ) : t ? (
          <KpiTile label="This audit cost" value={fmtUsdLong(t.evalCostUsd) ?? DASH} sub={<>{t.requestsRun} requests on Token Factory</>} />
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Call sites</CardTitle>
          <CardDescription className="text-base">Figures are for the recommended open model on this call site&apos;s test cases. Click a row for details.</CardDescription>
        </CardHeader>
        <CardContent>
          {sites.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">{live ? "Waiting for the first call site to finish…" : "No call sites evaluated."}</p>
          ) : <CallSiteTable sites={sites} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Quality vs cost across candidate models</CardTitle>
        </CardHeader>
        <CardContent><QualityCostChart sites={sites} sample={!!s.report?.sample} /></CardContent>
      </Card>

      {t && (
        <p className="text-sm text-muted-foreground">
          {s.report?.sample ? "Sample report. " : null}
          {t.requestsRun} requests run · audit cost on Token Factory {fmtUsdLong(t.evalCostUsd) ?? DASH} · prices from catalogue snapshot {s.report?.catalogueSnapshotDate}
        </p>
      )}
    </div>
  );
}

function LivePanel({ s }: { s: OfframpState }) {
  const logRef = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  React.useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [s.log.length]);
  const p = s.progress;
  const pct = p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;

  if (s.status === "error") {
    return (
      <div className="flex flex-col gap-3 rounded-xl border-2 border-red-300 bg-red-50 p-5 text-red-950">
        <div className="flex items-center gap-2 text-lg font-semibold"><AlertCircle className="size-5" /> The live run stopped</div>
        <p className="font-mono text-sm">{s.error ?? "Unknown error"}</p>
        {(s.progress?.completed?.length ?? 0) > 0 && <p className="text-sm">Call sites finished before the error are shown below.</p>}
        <div><Button size="lg" className="h-11 text-base" onClick={async () => { await loadSampleAudit(); router.refresh(); }}>Open sample audit instead</Button></div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-blue-300 bg-blue-50/60 p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-lg font-semibold text-blue-950">
          <Loader2 className="size-5 animate-spin" />
          {s.status === "scanning" ? "Scanning repository…" : p ? phaseLabel(p.phase) : "Starting audit…"}
        </div>
        <div className="font-mono text-lg tabular-nums text-blue-950">
          {pct !== null ? `${pct}%` : null}{p && p.total > 0 ? <span className="ml-2 text-sm text-blue-900">({p.done}/{p.total} batches)</span> : null}
        </div>
      </div>
      <Progress value={pct ?? null} className="[&_[data-slot=progress-track]]:h-3 [&_[data-slot=progress-indicator]]:bg-blue-600" />
      <div ref={logRef} className="max-h-48 overflow-y-auto rounded-md bg-white p-3 font-mono text-sm leading-relaxed text-slate-800">
        {s.log.map((l, i) => <div key={i}>{l}</div>)}
      </div>
    </div>
  );
}

function phaseLabel(ph: string): string {
  switch (ph) {
    case "cases": return "Writing test cases…";
    case "reference": return "Measuring the reference…";
    case "candidates": return "Replaying on open models…";
    case "scoring": return "Scoring answers…";
    case "done": return "Finishing up…";
    default: return "Running…";
  }
}
