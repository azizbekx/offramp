"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2, RotateCcw } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { CallSiteReport } from "@/lib/types";
import { currentCallSites, loadSampleAudit, useOfframp, type OfframpState } from "@/lib/client/store";
import { EmptyState, KpiTile, LoadingPage, PageTitle } from "@/components/common";
import { CallSiteTable } from "@/components/call-site-table";
import { QualityCostChart } from "@/components/quality-cost-chart";
import { closedCostMeasured, DASH, fmtDate, fmtInt, fmtUsdLong, repoLabel } from "@/components/format";

export default function AuditPage() {
  const s = useOfframp();
  if (!s.hydrated) return <LoadingPage />;
  const sites = currentCallSites(s);
  const live = s.status === "scanning" || s.status === "running";
  if (!s.report && !live && s.status !== "error" && !s.scan) return <EmptyState />;

  const t = s.report?.totals;
  const placeholder = s.report?.origin === "mock";
  // Show a dash, never a 0, until the number has a source.
  const hasVerdicts = !!s.report || !!s.progress;
  const count = (v: CallSiteReport["recommendation"]["verdict"]) => hasVerdicts ? String(sites.filter((c) => c.recommendation?.verdict === v).length) : DASH;
  const scanSites = s.report?.scan?.callSites ?? s.scan?.callSites;
  const n = (x: number | undefined) => fmtInt(x) ?? DASH;
  const kpi = {
    found: t ? n(t.callSites) : scanSites ? String(scanSites.length) : DASH,
    migrate: t ? n(t.migrate) : count("migrate"),
    review: t ? n(t.migrateWithReview) : count("migrate_with_review"),
    keep: t ? n(t.keepClosed) : count("keep_closed"),
    sensitive: t ? n(t.sensitiveCallSites) : scanSites ? String(scanSites.filter((c) => c.sensitivity?.level && c.sensitivity.level !== "none").length) : DASH,
  };
  const unfinished = !s.report && !live && s.status !== "error" && !!s.scan && s.scan.callSites.length > 0;
  const costMeasuredSomewhere = sites.some(closedCostMeasured);
  const saving = costMeasuredSomewhere && typeof t?.monthlyCostReferenceUsd === "number" && typeof t.monthlyCostAfterUsd === "number"
    && Number.isFinite(t.monthlyCostReferenceUsd - t.monthlyCostAfterUsd) ? t.monthlyCostReferenceUsd - t.monthlyCostAfterUsd : undefined;
  const repo = repoLabel(s.report?.scan.repo ?? s.scan?.repo) ?? "Repository";
  const files = s.scan?.filesScanned ?? s.report?.scan?.filesScanned;
  const date = fmtDate(s.report?.createdAt);

  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Audit overview"
        sub={<>
          <span className="text-foreground">{repo}</span>
          {typeof files === "number" && files > 0 ? <> · {files} files scanned</> : null}
          {date && s.report?.origin !== "live" ? <> · {date}</> : null}
        </>}
        right={s.report ? <Link href="/migrate" className={buttonVariants({ size: "sm", className: "text-[13px]" })}>Migration plan <ArrowRight /></Link> : null} />

      {(live || s.status === "error") && <LivePanel s={s} />}
      {unfinished && (
        <Alert>
          <RotateCcw />
          <AlertTitle>The audit did not complete</AlertTitle>
          <AlertDescription>The scan finished, but the page was reloaded during the run.</AlertDescription>
          <AlertAction><Link href="/" className={buttonVariants({ size: "sm", variant: "outline" })}>Run it again</Link></AlertAction>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Call sites" value={kpi.found} sub={typeof files === "number" && files > 0 ? <>in {files} files</> : "closed-model calls"} />
        <KpiTile label="Migrate" value={kpi.migrate} tone="good" sub="safe to switch now" />
        <KpiTile label="With review" value={kpi.review} tone="warn" sub="passed, check edge cases" />
        <KpiTile label="Keep closed" value={kpi.keep} tone="bad" sub="no cheaper open model proven" />
        <KpiTile label="Sensitive data" value={kpi.sensitive} sub="sent to a closed API" />
        {saving !== undefined ? (
          <KpiTile label="Monthly saving" value={fmtUsdLong(saving) ?? DASH}
            sub={<>{fmtUsdLong(t?.monthlyCostReferenceUsd)} → {fmtUsdLong(t?.monthlyCostAfterUsd)}{placeholder ? " · placeholder, not measured" : <> · {(t as { monthlyCostCallSitesCovered?: number } | undefined)?.monthlyCostCallSitesCovered ?? "measured"} measured calls at 100k requests each / month</>}</>} />
        ) : t && fmtUsdLong(t.evalCostUsd) ? (
          <KpiTile label="This audit cost" value={fmtUsdLong(t.evalCostUsd) ?? DASH} sub={fmtInt(t.requestsRun) ? <>{fmtInt(t.requestsRun)} requests on Token Factory</> : "on Token Factory"} />
        ) : <KpiTile label="This audit cost" value={DASH} sub="on Token Factory" />}
      </div>

      <Card className="gap-0 pb-0 shadow-none">
        <CardHeader className="border-b">
          <CardTitle>Call sites</CardTitle>
          <CardDescription>Figures are for the recommended open model (or the tested fallback) on each call site&apos;s test cases.</CardDescription>
          <CardAction><Badge variant="secondary" className="h-6 rounded-md px-2 text-[13px] tabular-nums">{sites.length} {sites.length === 1 ? "site" : "sites"}</Badge></CardAction>
        </CardHeader>
        <CardContent className="px-0">
          {sites.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">{live ? "Waiting for the first call site to finish…" : "No call sites evaluated."}</p>
          ) : <CallSiteTable sites={sites} />}
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Quality vs cost</CardTitle>
          <CardDescription>Each point is one candidate model, averaged across the call sites it was tested on. Top-left is best.</CardDescription>
        </CardHeader>
        <CardContent><QualityCostChart sites={sites} sample={placeholder} /></CardContent>
        {t && (
          <CardFooter className="text-[13px] text-muted-foreground">
            {placeholder ? "Placeholder report, not measured. " : null}
            {fmtInt(t.requestsRun) ? <>{fmtInt(t.requestsRun)} requests run · </> : null}
            {fmtUsdLong(t.evalCostUsd) ? <>audit cost on Token Factory {fmtUsdLong(t.evalCostUsd)} · </> : null}
            {s.report?.catalogueSnapshotDate ? <>prices from catalogue snapshot {s.report.catalogueSnapshotDate}</> : null}
          </CardFooter>
        )}
      </Card>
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
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>The live run stopped</AlertTitle>
        <AlertDescription>
          <p className="font-mono text-[13px]">{s.error ?? "Unknown error"}</p>
          {(s.progress?.completed?.length ?? 0) > 0 && <p>Call sites finished before the error are shown below.</p>}
        </AlertDescription>
        <AlertAction><Button size="sm" variant="outline" onClick={async () => { await loadSampleAudit(); router.refresh(); }}>Open sample audit instead</Button></AlertAction>
      </Alert>
    );
  }
  return (
    <Card size="sm" className="shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin text-primary" />
          {s.status === "scanning" ? "Scanning repository…" : p ? phaseLabel(p.phase) : "Starting audit…"}
        </CardTitle>
        <CardAction className="font-mono text-[13px] text-muted-foreground tabular-nums">
          {pct !== null ? `${pct}%` : null}{p && p.total > 0 ? <span className="ml-2">{p.done}/{p.total} batches</span> : null}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Progress value={pct ?? null} className="[&_[data-slot=progress-track]]:h-1.5" />
        <div ref={logRef} className="max-h-40 overflow-y-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[13px] leading-relaxed text-muted-foreground">
          {s.log.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      </CardContent>
    </Card>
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
