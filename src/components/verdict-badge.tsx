import { CheckCircle2, AlertTriangle, Lock, ShieldAlert } from "lucide-react";
import type { Verdict, CallSite } from "@/lib/types";
import { VERDICT_LABEL } from "@/components/format";
import { cn } from "@/lib/utils";

const STYLE: Record<Verdict, string> = {
  migrate: "bg-emerald-50 text-emerald-900 border-emerald-300",
  migrate_with_review: "bg-amber-50 text-amber-900 border-amber-300",
  keep_closed: "bg-red-50 text-red-900 border-red-300",
};
const ICON_COLOR: Record<Verdict, string> = {
  migrate: "text-emerald-600", migrate_with_review: "text-amber-600", keep_closed: "text-red-600",
};

export function VerdictIcon({ verdict, className }: { verdict: Verdict; className?: string }) {
  const Icon = verdict === "migrate" ? CheckCircle2 : verdict === "migrate_with_review" ? AlertTriangle : Lock;
  return <Icon className={cn("size-4 shrink-0", ICON_COLOR[verdict], className)} aria-hidden />;
}

export function VerdictBadge({ verdict, size = "md" }: { verdict: Verdict; size?: "md" | "lg" }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap",
      size === "lg" ? "px-3 py-1 text-base" : "px-2.5 py-0.5 text-sm", STYLE[verdict])}>
      <VerdictIcon verdict={verdict} className={size === "lg" ? "size-5" : undefined} />
      {VERDICT_LABEL[verdict]}
    </span>
  );
}

export function SensitivityFlag({ s }: { s: CallSite["sensitivity"] | undefined }) {
  if (!s || s.level === "none") return <span className="text-muted-foreground">None</span>;
  const likely = s.level === "likely";
  return (
    <span title={s.reasons?.join("; ")} className={cn("inline-flex items-center gap-1 font-medium whitespace-nowrap", likely ? "text-red-700" : "text-amber-800")}>
      <ShieldAlert className="size-4" aria-hidden />
      {likely ? "Likely" : "Possible"}
    </span>
  );
}
