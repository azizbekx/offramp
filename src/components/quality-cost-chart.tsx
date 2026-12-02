"use client";
import * as React from "react";
import type { CallSiteReport } from "@/lib/types";
import { fmtPct, fmtUsd, modelName } from "@/components/format";

interface Point { modelId: string; label: string; cost: number; pass: number; sites: number; kind: "open" | "closed" }

const COLOR = { open: "var(--chart-1)", closed: "#52525b" };

function aggregate(rows: { modelId: string; passRate: number; costPer1kUsd: number }[], kind: Point["kind"]): Point[] {
  const by = new Map<string, { pass: number; cost: number; n: number }>();
  for (const r of rows) {
    if (!Number.isFinite(r.passRate) || !Number.isFinite(r.costPer1kUsd) || r.costPer1kUsd <= 0) continue;
    const a = by.get(r.modelId) ?? { pass: 0, cost: 0, n: 0 };
    a.pass += r.passRate; a.cost += r.costPer1kUsd; a.n += 1;
    by.set(r.modelId, a);
  }
  return [...by.entries()].map(([modelId, a]) => ({
    modelId, label: modelName(modelId), cost: a.cost / a.n, pass: (a.pass / a.n) * 100, sites: a.n, kind,
  }));
}

export function useChartPoints(sites: CallSiteReport[]) {
  return React.useMemo(() => {
    const open = aggregate(sites.flatMap((s) => (s.results ?? []).filter((r) => r.n > 0)), "open");
    const closed = aggregate(sites.flatMap((s) =>
      s.reference?.kind === "closed" && s.reference.measured && s.reference.result && s.reference.result.n > 0 ? [s.reference.result] : []), "closed");
    return { open, closed };
  }, [sites]);
}

/** 1-2-5 ticks inside [lo, hi] for a log axis. */
function logTicks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
  }
  return out;
}

/** Hand-drawn SVG scatter: a handful of points, so no chart library is needed and it renders identically everywhere. */
export function QualityCostChart({ sites, sample = false }: { sites: CallSiteReport[]; sample?: boolean }) {
  const { open, closed } = useChartPoints(sites);
  const all = [...open, ...closed];
  if (!all.length) return <p className="py-10 text-center text-muted-foreground">No measured results yet.</p>;

  const W = 1000, H = 360, L = 64, R = 40, T = 44, B = 60;
  const costs = all.map((p) => p.cost);
  const lo = Math.min(...costs) / 1.8, hi = Math.max(...costs) * 1.8;
  const x = (v: number) => L + ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (W - L - R);
  const yMin = Math.max(0, Math.floor((Math.min(...all.map((p) => p.pass)) - 8) / 10) * 10);
  const y = (v: number) => T + (1 - (v - yMin) / (100 - yMin)) * (H - T - B);
  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + ((100 - yMin) * i) / 4);
  const xTicks = logTicks(lo, hi);

  // Place labels above the point; when a neighbour's label would collide, put this one below.
  const sorted = [...all].sort((a, b) => x(a.cost) - x(b.cost));
  // Try above, below, then right/left of the point; keep the first spot that clears earlier labels and points.
  const placed: { x0: number; x1: number; py: number }[] = [];
  const pts = all.map((p) => ({ px: x(p.cost), py: y(p.pass) }));
  const labels = sorted.map((p) => {
    const px = x(p.cost), cy = y(p.pass), w = p.label.length * 7.6;
    const clamp = (v: number) => Math.min(Math.max(v, L + w / 2), W - R - w / 2);
    const options: { lx: number; py: number; anchor: "middle" }[] = [
      { lx: clamp(px), py: cy - 15, anchor: "middle" },
      { lx: clamp(px), py: cy + 26, anchor: "middle" },
      { lx: clamp(px + w / 2 + 14), py: cy + 5, anchor: "middle" },
      { lx: clamp(px - w / 2 - 14), py: cy + 5, anchor: "middle" },
    ];
    const free = (o: { lx: number; py: number }) => !placed.some((q) => o.lx - w / 2 < q.x1 && o.lx + w / 2 > q.x0 && Math.abs(q.py - o.py) < 17)
      && !pts.some((q) => !(q.px === px && q.py === cy) && Math.abs(q.px - o.lx) < w / 2 + 6 && q.py > o.py - 16 && q.py < o.py + 8);
    const pick = options.find(free) ?? options[0];
    placed.push({ x0: pick.lx - w / 2, x1: pick.lx + w / 2, py: pick.py });
    return { p, px, py: pick.py, lx: pick.lx };
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-2"><span className="inline-block size-3 rounded-full" style={{ background: COLOR.open }} />Open model on Token Factory</span>
        {closed.length > 0 && (
          <span className="flex items-center gap-2"><span className="inline-block size-3 rotate-45" style={{ background: COLOR.closed }} />{sample ? "Closed model (placeholder, not measured)" : "Your closed model (measured)"}</span>
        )}
      </div>
      <svg viewBox={"0 0 " + W + " " + H} className="h-auto w-full font-sans" role="img" aria-label="Pass rate against cost per 1,000 requests for each model">
        {yTicks.map((t) => (
          <g key={"y" + t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#ececef" strokeWidth={1} />
            <text x={L - 10} y={y(t) + 5} textAnchor="end" fontSize={14} fill="#52525b">{Math.round(t)}%</text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#a1a1aa" strokeWidth={1} />
        {xTicks.map((t) => (
          <g key={"x" + t}>
            <line x1={x(t)} x2={x(t)} y1={H - B} y2={H - B + 6} stroke="#a1a1aa" strokeWidth={1} />
            <text x={x(t)} y={H - B + 24} textAnchor="middle" fontSize={14} fill="#52525b">{fmtUsd(t) ?? ""}</text>
          </g>
        ))}
        <text x={(L + W - R) / 2} y={H - 10} textAnchor="middle" fontSize={14} fill="#52525b">Cost per 1,000 requests (USD, log scale)</text>
        <text x={L} y={22} fontSize={14} fill="#52525b">Pass rate</text>
        {labels.map(({ p, px, py, lx }) => (
          <g key={p.kind + p.modelId}>
            <title>{p.label + ": " + (fmtPct(p.pass / 100) ?? "") + " pass rate, " + (fmtUsd(p.cost) ?? "") + " per 1,000 requests, averaged over " + p.sites + " call site" + (p.sites === 1 ? "" : "s")}</title>
            {p.kind === "open"
              ? <circle cx={px} cy={y(p.pass)} r={7} fill={COLOR.open} stroke="#fff" strokeWidth={2} />
              : <rect x={px - 8} y={y(p.pass) - 8} width={16} height={16} fill={COLOR.closed} stroke="#fff" strokeWidth={2} transform={"rotate(45 " + px + " " + y(p.pass) + ")"} />}
            <text x={lx} y={py} textAnchor="middle" fontSize={14} fontWeight={500} fill="#27272a">{p.label}</text>
          </g>
        ))}
      </svg>
      {sample ? <p className="text-[13px] text-muted-foreground">Placeholder data, not measured.</p> : null}
    </div>
  );
}
