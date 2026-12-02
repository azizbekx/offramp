import { cn } from "@/lib/utils";

export function DiffView({ patch }: { patch: string }) {
  const lines = (patch || "").split("\n");
  return (
    <pre className="max-h-[480px] overflow-auto rounded-md border bg-background py-1 font-mono text-[13px] leading-relaxed">
      {lines.map((l, i) => {
        const cls = l.startsWith("+++") || l.startsWith("---") ? "bg-muted font-medium text-foreground"
          : l.startsWith("@@") ? "bg-muted/60 text-muted-foreground"
          : l.startsWith("+") ? "bg-emerald-50 text-emerald-900"
          : l.startsWith("-") ? "bg-red-50 text-red-900"
          : "text-foreground";
        return <div key={i} className={cn("px-3 whitespace-pre", cls)}>{l || " "}</div>;
      })}
    </pre>
  );
}
