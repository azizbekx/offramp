"use client";
import Link from "next/link";
import type * as React from "react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function KpiTile({ label, value, sub, tone = "default" }: { label: string; value: string; sub?: React.ReactNode; tone?: "default" | "good" | "warn" | "bad" }) {
  const toneCls = { default: "border-border", good: "border-l-emerald-500", warn: "border-l-amber-500", bad: "border-l-red-500" }[tone];
  return (
    <div className={cn("flex flex-col gap-1 rounded-xl border bg-card p-5 shadow-xs", tone !== "default" && "border-l-[6px]", toneCls)}>
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className="text-4xl font-bold tabular-nums tracking-tight">{value}</div>
      {sub ? <div className="text-sm text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

export function LoadingPage() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-10 w-72" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-80" />
    </div>
  );
}

export function EmptyState({ title = "No audit loaded yet", children }: { title?: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-xl border-2 border-dashed p-10 text-center">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <p className="text-lg text-muted-foreground">{children ?? "Open the sample audit or scan a repository to see results here."}</p>
      <Link href="/" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>Go to Connect</Link>
    </div>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{title}</h1>
        {sub ? <p className="mt-1 text-lg text-muted-foreground">{sub}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return <pre className={cn("overflow-x-auto rounded-lg border bg-slate-50 p-4 font-mono text-sm leading-relaxed whitespace-pre text-slate-900", className)}>{children}</pre>;
}
