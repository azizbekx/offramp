"use client";
import * as React from "react";
import { CartesianGrid, LabelList, Scatter, ScatterChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartLegend, type ChartConfig } from "@/components/ui/chart";
import type { CallSiteReport } from "@/lib/types";
import { fmtPct, fmtUsd, modelName } from "@/components/format";

interface Point { modelId: string; label: string; cost: number; pass: number; sites: number }

const config = {
  open: { label: "Open candidate (Token Factory)", color: "#257de0" },
  closed: { label: "Your closed model (measured)", color: "#f47230" },
} satisfies ChartConfig;

function aggregate(rows: { modelId: string; passRate: number; costPer1kUsd: number }[]): Point[] {
  const by = new Map<string, { pass: number; cost: number; n: number }>();
  for (const r of rows) {
    if (!Number.isFinite(r.passRate) || !Number.isFinite(r.costPer1kUsd) || r.costPer1kUsd <= 0) continue;
    const a = by.get(r.modelId) ?? { pass: 0, cost: 0, n: 0 };
    a.pass += r.passRate; a.cost += r.costPer1kUsd; a.n += 1;
    by.set(r.modelId, a);
  }
  return [...by.entries()].map(([modelId, a]) => ({
    modelId, label: modelName(modelId), cost: a.cost / a.n, pass: (a.pass / a.n) * 100, sites: a.n,
  }));
}

export function useChartPoints(sites: CallSiteReport[]) {
  return React.useMemo(() => {
    const open = aggregate(sites.flatMap((s) => s.results ?? []));
    const closed = aggregate(sites.flatMap((s) =>
      s.reference?.kind === "closed" && s.reference.measured && s.reference.result ? [s.reference.result] : []));
    return { open, closed };
  }, [sites]);
}

function TooltipBody({ active, payload }: { active?: boolean; payload?: readonly { payload?: Point }[] }) {
  const p = active ? payload?.[0]?.payload : undefined;
  if (!p) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-sm shadow-lg">
      <div className="font-semibold">{p.label}</div>
      <div>Pass rate: <span className="font-mono">{fmtPct(p.pass / 100)}</span></div>
      <div>Cost per 1,000 requests: <span className="font-mono">{fmtUsd(p.cost)}</span></div>
      <div className="text-muted-foreground">Averaged over {p.sites} call site{p.sites === 1 ? "" : "s"}</div>
    </div>
  );
}

export function QualityCostChart({ sites, sample = false }: { sites: CallSiteReport[]; sample?: boolean }) {
  const { open, closed } = useChartPoints(sites);
  const closedLabel = sample ? "Closed model (sample figures)" : config.closed.label;
  const all = [...open, ...closed];
  if (!all.length) return <p className="py-10 text-center text-muted-foreground">No measured results yet.</p>;
  const costs = all.map((p) => p.cost);
  const min = Math.min(...costs), max = Math.max(...costs);
  const useLog = max / min > 8;
  return (
    <div className="flex flex-col gap-2">
      <ChartContainer config={config} className="aspect-auto h-[380px] w-full">
        <Plot open={open} closed={closed} closedLabel={closedLabel} useLog={useLog} min={min} max={max} />
      </ChartContainer>
      <p className="text-sm text-muted-foreground">
        {sample ? "Sample data. " : ""}Each point is one model, averaged across the call sites it was tested on (hover for n). Top-left is best: high pass rate, low cost.
      </p>
    </div>
  );
}

/** The plot itself. ResponsiveContainer injects width/height; explicit sizes are only for static rendering checks. */
export function Plot({ open, closed, closedLabel, useLog, min, max, width, height }: {
  open: Point[]; closed: Point[]; closedLabel: string; useLog: boolean; min: number; max: number; width?: number; height?: number;
}) {
  return (
        <ScatterChart width={width} height={height} margin={{ top: 28, right: 40, bottom: 28, left: 8 }}>
          <CartesianGrid strokeDasharray="0" vertical={false} />
          <XAxis type="number" dataKey="cost" name="Cost per 1,000 requests" scale={useLog ? "log" : "auto"}
            domain={useLog ? [min / 1.6, max * 1.6] : [0, max * 1.15]} allowDataOverflow={false}
            tickFormatter={(v: number) => fmtUsd(v) ?? ""} tick={{ fontSize: 13 }}
            label={{ value: "Cost per 1,000 requests (USD" + (useLog ? ", log scale" : "") + ")", position: "insideBottom", offset: -16, fontSize: 13 }} />
          <YAxis type="number" dataKey="pass" name="Pass rate" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(v: number) => v + "%"} tick={{ fontSize: 13 }} width={48} />
          <ChartTooltip cursor={false} content={<TooltipBody />} />
          <ChartLegend verticalAlign="top" align="right" wrapperStyle={{ fontSize: 13, paddingBottom: 8 }}
            formatter={(value: string) => <span style={{ color: "var(--foreground)" }}>{value}</span>} />
          <Scatter name={config.open.label} data={open} fill="var(--color-open)" stroke="#ffffff" strokeWidth={2} shape="circle" legendType="circle">
            <LabelList dataKey="label" position="top" offset={10} style={{ fontSize: 13, fill: "var(--foreground)" }} />
          </Scatter>
          {closed.length > 0 && (
            <Scatter name={closedLabel} data={closed} fill="var(--color-closed)" stroke="#ffffff" strokeWidth={2} shape="diamond" legendType="diamond">
              <LabelList dataKey="label" position="top" offset={10} style={{ fontSize: 13, fill: "var(--foreground)" }} />
            </Scatter>
          )}
        </ScatterChart>
  );
}
