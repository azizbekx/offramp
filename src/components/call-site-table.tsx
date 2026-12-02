import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CallSiteReport } from "@/lib/types";
import { VerdictBadge, SensitivityFlag } from "@/components/verdict-badge";
import { DASH, fmtMs, fmtPct, fmtUsd, modelName, orDash } from "@/components/format";

export function CallSiteTable({ sites }: { sites: CallSiteReport[] }) {
  return (
    <Table className="text-base">
      <TableHeader>
        <TableRow>
          <TableHead>Call site</TableHead>
          <TableHead>Current model</TableHead>
          <TableHead>Task</TableHead>
          <TableHead>Verdict</TableHead>
          <TableHead>Recommended open model</TableHead>
          <TableHead className="text-right">Pass rate</TableHead>
          <TableHead className="text-right">Cost / 1,000</TableHead>
          <TableHead className="text-right">p50 latency</TableHead>
          <TableHead>Sensitive data</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sites.map((c) => {
          const rec = c.recommendation;
          const r = rec?.modelId ? c.results?.find((x) => x.modelId === rec.modelId) : undefined;
          const href = "/audit/" + encodeURIComponent(c.callSite.id);
          return (
            <TableRow key={c.callSite.id}>
              <TableCell>
                <Link href={href} className="font-semibold hover:underline">{c.callSite.name || c.callSite.file}</Link>
                <div className="font-mono text-xs text-muted-foreground">{c.callSite.file}:{c.callSite.line}</div>
              </TableCell>
              <TableCell className="font-mono text-sm">{orDash(c.callSite.model)}</TableCell>
              <TableCell className="text-sm">{c.callSite.taskType?.replace("_", " ")}</TableCell>
              <TableCell>{rec ? <VerdictBadge verdict={rec.verdict} /> : DASH}</TableCell>
              <TableCell>{rec?.modelId ? modelName(rec.modelId) : DASH}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{orDash(fmtPct(r?.passRate))}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{orDash(fmtUsd(r?.costPer1kUsd))}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{orDash(fmtMs(r?.p50LatencyMs))}</TableCell>
              <TableCell><SensitivityFlag s={c.callSite.sensitivity} /></TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

