"use client";
import { ShieldAlert } from "lucide-react";
import type { Verdict, CallSite, AuditReport } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { VERDICT_LABEL, originLabel } from "@/components/format";
import { cn } from "@/lib/utils";

export const VERDICT_DOT: Record<Verdict, string> = {
  migrate: "bg-emerald-500",
  migrate_with_review: "bg-amber-500",
  keep_closed: "bg-red-500",
};

export function VerdictDot({ verdict, className }: { verdict: Verdict; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", VERDICT_DOT[verdict], className)} />;
}

/** Kept for existing imports: a dot, not an icon. */
export function VerdictIcon({ verdict, className }: { verdict: Verdict; className?: string }) {
  return <VerdictDot verdict={verdict} className={className} />;
}

export function VerdictBadge({ verdict, size = "md" }: { verdict: Verdict; size?: "md" | "lg" }) {
  return (
    <Badge variant="outline" className={cn("gap-1.5 rounded-md font-medium text-foreground", size === "lg" ? "h-7 px-2.5 text-sm" : "h-6 px-2 text-[13px]")}>
      <VerdictDot verdict={verdict} />
      {VERDICT_LABEL[verdict]}
    </Badge>
  );
}

export function SensitivityFlag({ s, compact = false }: { s: CallSite["sensitivity"] | undefined; compact?: boolean }) {
  if (!s || s.level === "none") return compact ? <span className="sr-only">No sensitive data</span> : <span className="text-muted-foreground">None</span>;
  const likely = s.level === "likely";
  const label = likely ? "Likely sensitive data" : "Possibly sensitive data";
  return (
    <Tooltip>
      <TooltipTrigger render={<span />} className={cn("inline-flex items-center gap-1 font-medium whitespace-nowrap", likely ? "text-red-700" : "text-amber-700")}>
        <ShieldAlert className="size-4" aria-label={label} />
        {compact ? null : likely ? "Likely" : "Possible"}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm text-[13px]">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{label} sent to a closed API</span>
          {s.reasons?.length ? <span className="opacity-80">{s.reasons.join(" · ")}</span> : null}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function OriginBadge({ report }: { report: AuditReport | null | undefined }) {
  const o = originLabel(report);
  if (!o) return null;
  return (
    <Badge variant="outline" className={cn("h-6 gap-1.5 rounded-md px-2 text-[13px] font-medium",
      o.origin === "mock" ? "border-amber-300 bg-amber-50 text-amber-900" : "text-foreground")}>
      <span aria-hidden className={cn("size-1.5 rounded-full", o.origin === "live" ? "bg-emerald-500" : o.origin === "mock" ? "bg-amber-500" : "bg-zinc-400")} />
      {o.label}
    </Badge>
  );
}
