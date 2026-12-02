import { cn } from "@/lib/utils";

export function DiffView({ patch }: { patch: string }) {
  const lines = (patch || "").split("\n");
  return (
    <pre className="max-h-[480px] overflow-auto rounded-lg border bg-white font-mono text-sm leading-relaxed">
      {lines.map((l, i) => {
        const cls = l.startsWith("+++") || l.startsWith("---") ? "bg-slate-100 font-semibold text-slate-800"
          : l.startsWith("@@") ? "bg-blue-50 text-blue-800"
          : l.startsWith("+") ? "bg-emerald-50 text-emerald-900"
          : l.startsWith("-") ? "bg-red-50 text-red-900"
          : "text-slate-800";
        return <div key={i} className={cn("px-4 whitespace-pre", cls)}>{l || " "}</div>;
      })}
    </pre>
  );
}
