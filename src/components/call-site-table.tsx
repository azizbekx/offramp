"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { CallSiteReport } from "@/lib/types";
import { VerdictBadge, SensitivityFlag } from "@/components/verdict-badge";
import { DASH, fmtMs, fmtPct, fmtUsd, modelName, orDash } from "@/components/format";

const num = "text-right font-mono text-[13px] tabular-nums";

export function CallSiteTable({ sites }: { sites: CallSiteReport[] }) {
  const router = useRouter();
  return (
    <Table className="table-fixed">
      <colgroup>
        <col />
        <col className="w-[230px]" />
        <col className="w-[164px]" />
        <col className="w-[60px]" />
        <col className="w-[84px]" />
        <col className="w-[68px]" />
        <col className="w-[40px]" />
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-4 text-[13px] text-muted-foreground">Call site</TableHead>
          <TableHead className="text-[13px] text-muted-foreground">Current → open model</TableHead>
          <TableHead className="text-[13px] text-muted-foreground">Verdict</TableHead>
          <TableHead className="text-right text-[13px] text-muted-foreground">Pass</TableHead>
          <TableHead className="text-right text-[13px] text-muted-foreground">Cost / 1k</TableHead>
          <TableHead className="text-right text-[13px] text-muted-foreground">p50</TableHead>
          <TableHead className="pr-4 text-[13px] text-muted-foreground"><span className="sr-only">Sensitive data</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sites.map((c) => {
          const rec = c.recommendation;
          const shownId = rec?.modelId ?? rec?.fallbackModelId ?? null;
          const isFallback = !rec?.modelId && !!rec?.fallbackModelId;
          const r = shownId ? c.results?.find((x) => x.modelId === shownId) : undefined;
          const href = "/audit/" + encodeURIComponent(c.callSite.id);
          const where = c.callSite.file + ":" + c.callSite.line + (c.callSite.taskType ? " · " + c.callSite.taskType.replace("_", " ") : "");
          return (
            <TableRow key={c.callSite.id} className="cursor-pointer" onClick={(e) => { if ((e.target as HTMLElement).closest("a,button")) return; router.push(href); }}>
              <TableCell className="py-2.5 pl-4">
                <Link href={href} className="block truncate font-medium hover:underline">{c.callSite.name || c.callSite.file}</Link>
                <Tooltip>
                  <TooltipTrigger render={<div />} className="truncate text-[13px] text-muted-foreground">{where}</TooltipTrigger>
                  <TooltipContent className="text-[13px]">{where}</TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell className="py-2.5">
                <div className="truncate font-mono text-[13px] text-muted-foreground">{orDash(c.callSite.model)}</div>
                <div className="flex min-w-0 items-center gap-1">
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{shownId ? <>{modelName(shownId)}{isFallback ? <span className="text-muted-foreground"> · fallback only</span> : null}</> : <span className="text-muted-foreground">{c.results?.length ? "No open model passed" : "Not replayed"}</span>}</span>
                </div>
              </TableCell>
              <TableCell className="py-2.5">{rec ? <VerdictBadge verdict={rec.verdict} /> : DASH}</TableCell>
              <TableCell className={num}>{orDash(fmtPct(r?.passRate))}</TableCell>
              <TableCell className={num}>{orDash(fmtUsd(r?.costPer1kUsd))}</TableCell>
              <TableCell className={num}>{orDash(fmtMs(r?.p50LatencyMs))}</TableCell>
              <TableCell className="pr-4 text-center"><SensitivityFlag s={c.callSite.sensitivity} compact /></TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
