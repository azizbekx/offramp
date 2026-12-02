"use client";
import Link from "next/link";
import type * as React from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const TONE_DOT = { default: "", good: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-red-500" } as const;

export function KpiTile({ label, value, sub, tone = "default" }: { label: string; value: string; sub?: React.ReactNode; tone?: "default" | "good" | "warn" | "bad" }) {
  return (
    <Card size="sm" className="h-full gap-1 shadow-none">
      <CardContent className="flex h-full flex-col gap-1">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
          {tone !== "default" && <span aria-hidden className={cn("size-2 rounded-full", TONE_DOT[tone])} />}
          {label}
        </div>
        <div className="text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
        {sub ? <div className="mt-auto text-[13px] leading-snug text-muted-foreground">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

export function LoadingPage() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-7 w-56" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
      <Skeleton className="h-80" />
    </div>
  );
}

export function EmptyState({ title = "No audit loaded yet", children }: { title?: string; children?: React.ReactNode }) {
  return (
    <Card className="mx-auto mt-10 w-full max-w-md text-center shadow-none">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{children ?? "Open the sample audit or scan a repository to see results here."}</CardDescription>
      </CardHeader>
      <CardContent>
        <Link href="/" className={buttonVariants()}>Go to Connect</Link>
      </CardContent>
    </Card>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p> : null}
      </div>
      {right ? <div className="flex items-center gap-2">{right}</div> : null}
    </div>
  );
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("text-[13px] font-medium text-muted-foreground", className)}>{children}</div>;
}

export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return <pre className={cn("overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-[13px] leading-relaxed whitespace-pre text-foreground", className)}>{children}</pre>;
}
