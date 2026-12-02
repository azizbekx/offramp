import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CATALOGUE_SNAPSHOT_DATE, CATALOGUE_SOURCE, DEFAULT_CANDIDATES, OPEN_MODELS } from "@/lib/models";
import { PageTitle } from "@/components/common";
import { DASH, fmtUsd } from "@/components/format";

const num = "text-right font-mono text-[13px] tabular-nums";
const th = "text-[13px] text-muted-foreground";

export default function ModelsPage() {
  const models = [...OPEN_MODELS].sort((a, b) => a.inputPricePerM + a.outputPricePerM - (b.inputPricePerM + b.outputPricePerM));
  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Model catalogue" sub={<>Open models on Nebius Token Factory · {models.length} models</>} />
      <Card className="gap-0 pb-0 shadow-none">
        <CardHeader className="border-b">
          <CardTitle>Prices and capabilities</CardTitle>
          <CardDescription>Catalogue snapshot of {CATALOGUE_SNAPSHOT_DATE}, source <a className="underline underline-offset-2" href={CATALOGUE_SOURCE} target="_blank" rel="noreferrer">{CATALOGUE_SOURCE}</a></CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table className="table-fixed">
            <colgroup><col /><col className="w-[110px]" /><col className="w-[96px]" /><col className="w-[96px]" /><col className="w-[84px]" /><col className="w-[76px]" /><col className="w-[110px]" /><col className="w-[90px]" /></colgroup>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={th + " pl-4"}>Model</TableHead>
                <TableHead className={th}>Vendor</TableHead>
                <TableHead className={th + " text-right"}>Input / 1M</TableHead>
                <TableHead className={th + " text-right"}>Output / 1M</TableHead>
                <TableHead className={th + " text-right"}>Tokens/s</TableHead>
                <TableHead className={th + " text-right"}>Context</TableHead>
                <TableHead className={th}>Region</TableHead>
                <TableHead className={th + " pr-4"}>Fine-tune</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium">{m.name}</span>
                      {DEFAULT_CANDIDATES.includes(m.id) && <Badge variant="secondary" className="h-5 rounded px-1.5 text-[13px]">Default candidate</Badge>}
                      {m.nemotron && <Badge variant="outline" className="h-5 rounded px-1.5 text-[13px] text-muted-foreground">Nemotron</Badge>}
                    </div>
                    <div className="truncate font-mono text-[13px] text-muted-foreground">{m.id}</div>
                  </TableCell>
                  <TableCell className="truncate capitalize">{m.vendor}</TableCell>
                  <TableCell className={num}>{fmtUsd(m.inputPricePerM) ?? DASH}</TableCell>
                  <TableCell className={num}>{fmtUsd(m.outputPricePerM) ?? DASH}</TableCell>
                  <TableCell className={num}>{typeof m.tokensPerSecond === "number" && Number.isFinite(m.tokensPerSecond) ? Math.round(m.tokensPerSecond) : DASH}</TableCell>
                  <TableCell className={num}>{typeof m.contextK === "number" && Number.isFinite(m.contextK) ? m.contextK + "K" : DASH}</TableCell>
                  <TableCell className="truncate font-mono text-[13px]">{m.region ?? DASH}</TableCell>
                  <TableCell className="pr-4">{m.fineTunable === undefined ? DASH : m.fineTunable ? "Yes" : "No"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className="text-[13px] text-muted-foreground">Speed figures are the catalogue&apos;s published throughput, not measured by Offramp. Measured latency per call site is on each audit page.</CardFooter>
      </Card>
    </div>
  );
}
