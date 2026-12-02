import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { CATALOGUE_SNAPSHOT_DATE, CATALOGUE_SOURCE, DEFAULT_CANDIDATES, OPEN_MODELS } from "@/lib/models";
import { PageTitle } from "@/components/common";
import { DASH, fmtUsd } from "@/components/format";

export default function ModelsPage() {
  const models = [...OPEN_MODELS].sort((a, b) => a.inputPricePerM + a.outputPricePerM - (b.inputPricePerM + b.outputPricePerM));
  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Model catalogue"
        sub={<>Open models on Nebius Token Factory. Prices from the catalogue snapshot of <span className="font-semibold text-foreground">{CATALOGUE_SNAPSHOT_DATE}</span>, source <a className="underline" href={CATALOGUE_SOURCE} target="_blank" rel="noreferrer">{CATALOGUE_SOURCE}</a>.</>} />
      <Card>
        <CardContent>
          <Table className="text-base">
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead className="text-right">Input / 1M tokens</TableHead>
                <TableHead className="text-right">Output / 1M tokens</TableHead>
                <TableHead className="text-right">Speed (tokens/s)</TableHead>
                <TableHead className="text-right">Context</TableHead>
                <TableHead>Region</TableHead>
                <TableHead>Fine-tunable</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="font-semibold">{m.name}
                      {DEFAULT_CANDIDATES.includes(m.id) && <span className="ml-2 rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-900">tested by default</span>}
                      {m.nemotron && <span className="ml-2 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-900">Nemotron</span>}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{m.id}</div>
                  </TableCell>
                  <TableCell className="capitalize">{m.vendor}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{fmtUsd(m.inputPricePerM) ?? DASH}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{fmtUsd(m.outputPricePerM) ?? DASH}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{typeof m.tokensPerSecond === "number" && Number.isFinite(m.tokensPerSecond) ? Math.round(m.tokensPerSecond) : DASH}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{typeof m.contextK === "number" ? m.contextK + "K" : DASH}</TableCell>
                  <TableCell className="font-mono text-sm">{m.region ?? DASH}</TableCell>
                  <TableCell>{m.fineTunable === undefined ? DASH : m.fineTunable ? "Yes" : "No"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">Speed figures are the catalogue&apos;s published throughput, not measured by Offramp. Measured latency per call site is on each audit page.</p>
    </div>
  );
}
