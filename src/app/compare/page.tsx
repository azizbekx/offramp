"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Lock, Play, Sparkles, Wand2, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { startTaskComparison, useOfframp } from "@/lib/client/store";
import { CURRENT_CLOSED_MODELS as CLOSED_MODELS } from "@/lib/closed-models";
import { DEFAULT_CANDIDATES, OPEN_MODELS, ROLE_MODELS, getOpenModel } from "@/lib/models";
import { hostedProvider } from "@/lib/hosted";
import type { EvalCase, OutputFormat } from "@/lib/types";
import { PRESETS, type ClosedProvider, type TaskPreset } from "./presets";
import { buildCallSite, buildScan, casesToLines, defaultTaskType, parseInputs, templateVariables, MAX_INPUTS, type TaskForm } from "./task";

const PROVIDERS: { id: ClosedProvider; label: string; vendor: string; keyHint: string }[] = [
  { id: "openai", label: "OpenAI", vendor: "OpenAI", keyHint: "sk-…" },
  { id: "anthropic", label: "Anthropic", vendor: "Anthropic", keyHint: "sk-ant-…" },
];
const CUSTOM = "__custom__";
const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const EMPTY: TaskForm = {
  name: "", purpose: "", taskType: "classification", systemPrompt: "", userPromptTemplate: "{input}",
  outputFormat: "label", labels: "", jsonFields: "", provider: "openai", model: "gpt-6-luna",
};

const fmtPrice = (p: number) => "$" + (p < 1 ? p.toFixed(2) : p % 1 === 0 ? p.toFixed(0) : p.toFixed(2));

export default function ComparePage() {
  const router = useRouter();
  const s = useOfframp();
  const busy = s.status === "scanning" || s.status === "running";
  const [form, setForm] = React.useState<TaskForm>(EMPTY);
  const [inputs, setInputs] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [customModel, setCustomModel] = React.useState(false);
  const [candidates, setCandidates] = React.useState<string[]>(DEFAULT_CANDIDATES.filter((id) => getOpenModel(id)));
  const [activePreset, setActivePreset] = React.useState<string | null>(null);
  const [writing, setWriting] = React.useState(false);

  const upd = <K extends keyof TaskForm>(k: K, v: TaskForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const providerModels = CLOSED_MODELS.filter((m) => m.vendor === PROVIDERS.find((p) => p.id === form.provider)?.vendor);
  const vars = templateVariables(form.userPromptTemplate);
  const callSite = React.useMemo(() => buildCallSite(form), [form]);
  const parsed = React.useMemo(() => parseInputs(inputs, callSite), [inputs, callSite]);
  const [hosted, setHosted] = React.useState<{ openai?: boolean; anthropic?: boolean }>({});
  React.useEffect(() => { fetch("/api/keys").then((r) => r.json()).then((h: { openai?: boolean; anthropic?: boolean }) => setHosted(h ?? {})).catch(() => {}); }, []);
  const typedKey = !!apiKey.trim();
  const demoProvider = hostedProvider(form.provider, form.model);
  const demoKey = !typedKey && !!demoProvider && !!hosted[demoProvider];
  const hasKey = typedKey || demoKey;
  const hasModel = !!form.model.trim();
  const allExpected = parsed.cases.length > 0 && parsed.withExpected === parsed.cases.length;
  const refName = getOpenModel(ROLE_MODELS.openReference)?.name ?? ROLE_MODELS.openReference;
  const refKind: "closed" | "gold" | "open_reference" = hasKey && hasModel ? "closed" : allExpected ? "gold" : "open_reference";

  function applyPreset(p: TaskPreset) {
    if (p.provider !== form.provider) setApiKey("");
    setForm({ name: p.name, purpose: p.purpose, taskType: p.taskType, systemPrompt: p.systemPrompt, userPromptTemplate: p.userPromptTemplate,
      outputFormat: p.outputFormat, labels: p.labels, jsonFields: p.jsonFields, provider: p.provider, model: p.model });
    setInputs(p.inputs);
    setCustomModel(!CLOSED_MODELS.some((m) => m.id === p.model));
    setActivePreset(p.key);
  }

  function setProvider(id: ClosedProvider) {
    const vendor = PROVIDERS.find((p) => p.id === id)?.vendor;
    const first = CLOSED_MODELS.find((m) => m.vendor === vendor)?.id ?? "";
    if (id !== form.provider) setApiKey(""); // a key is only ever sent to the provider it was typed for
    setForm((f) => ({ ...f, provider: id, model: first }));
    setCustomModel(false);
  }

  function setOutputFormat(f: OutputFormat) {
    setForm((x) => ({ ...x, outputFormat: f, taskType: defaultTaskType(f) === "generation" && x.taskType === "summarization" ? x.taskType : defaultTaskType(f) }));
  }

  async function writeInputs() {
    if (!form.name.trim()) { toast.error("Give the task a name first."); return; }
    setWriting(true);
    try {
      const res = await fetch("/api/cases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ callSite, n: 6 }) });
      const data = (await res.json().catch(() => null)) as { cases?: EvalCase[]; error?: string } | null;
      if (!res.ok || !data?.cases?.length) throw new Error(data?.error ?? "HTTP " + res.status);
      setInputs(casesToLines(data.cases.map((c) => ({ input: c.input })), callSite));
      toast.success("Wrote " + data.cases.length + " test inputs (no expected answers).");
    } catch (e) {
      toast.error("Could not write test inputs: " + (e instanceof Error ? e.message : String(e)));
    } finally { setWriting(false); }
  }

  function run() {
    if (busy) { router.push("/audit"); return; }
    if (!form.name.trim()) { toast.error("Give the task a name."); return; }
    if (!form.userPromptTemplate.trim()) { toast.error("Write a user prompt template."); return; }
    if (hasKey && !hasModel) { toast.error("Pick the closed model your key should run."); return; }
    if (!candidates.length) { toast.error("Pick at least one open model."); return; }
    if (!parsed.cases.length) { toast.error("Add at least one test input."); return; }
    if (parsed.errors.length) { toast.error(parsed.errors[0]); return; }
    const scan = buildScan(callSite);
    void startTaskComparison({
      scan, cases: parsed.cases, candidates,
      closedKeys: typedKey ? { [form.provider]: apiKey } : undefined,
    });
    router.push("/audit");
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 py-6">
      <section className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Compare a task</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Define one task, run it on your closed model and on open models, and see side by side how the answers differ. No repository needed.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Start from an example</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {PRESETS.map((p) => (
            <button key={p.key} type="button" onClick={() => applyPreset(p)}
              className={"flex flex-col items-start gap-1.5 rounded-lg border p-4 text-left transition " +
                (activePreset === p.key ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card hover:bg-muted/50")}>
              <span className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-muted-foreground" /> {p.title}</span>
              <span className="text-[13px] text-muted-foreground">{p.blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. The task</CardTitle>
          <CardDescription className="text-base">The same prompt is sent to every model.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-name" className="text-base">Task name</Label>
              <Input id="t-name" value={form.name} onChange={(e) => upd("name", e.target.value)} placeholder="e.g. Ticket triage" className="h-9" autoComplete="off" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-format" className="text-base">Output type</Label>
              <select id="t-format" className={selectCls} value={form.outputFormat} onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}>
                <option value="label">Label (one of a fixed set)</option>
                <option value="json">JSON object</option>
                <option value="text">Free text</option>
              </select>
            </div>
          </div>
          {form.outputFormat === "label" && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-labels" className="text-base">Labels <span className="font-normal text-muted-foreground">(comma-separated)</span></Label>
              <Input id="t-labels" value={form.labels} onChange={(e) => upd("labels", e.target.value)} placeholder="billing, technical_issue, shipping" className="h-9" autoComplete="off" />
            </div>
          )}
          {form.outputFormat === "json" && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-fields" className="text-base">JSON fields <span className="font-normal text-muted-foreground">(comma-separated)</span></Label>
              <Input id="t-fields" value={form.jsonFields} onChange={(e) => upd("jsonFields", e.target.value)} placeholder="order_number, refund_amount, reason" className="h-9" autoComplete="off" />
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="t-system" className="text-base">System prompt</Label>
            <Textarea id="t-system" value={form.systemPrompt} onChange={(e) => upd("systemPrompt", e.target.value)} rows={6}
              placeholder="You are the triage step of our support desk. Answer with the queue name only." className="max-h-72 font-mono text-sm md:text-sm" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="t-user" className="text-base">User prompt template <span className="font-normal text-muted-foreground">(use {"{variables}"})</span></Label>
            <Textarea id="t-user" value={form.userPromptTemplate} onChange={(e) => upd("userPromptTemplate", e.target.value)} rows={4}
              placeholder={"Subject: {subject}\n\n{body}"} className="max-h-60 font-mono text-sm md:text-sm" />
            <p className="text-sm text-muted-foreground">
              Variables: {vars.length ? vars.map((v) => <code key={v} className="mr-1.5 rounded bg-muted px-1.5 py-0.5">{v}</code>) : <span>none found, each test input is sent as is</span>}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Test inputs</CardTitle>
          <CardDescription className="text-base">
            One test input per line, up to {MAX_INPUTS}. {vars.length > 1 ? "Your template has several variables, so write each line as a JSON object." : "Plain text works for a single variable; a JSON object per line works too."}{" "}
            Add an expected answer after <code className="rounded bg-muted px-1">|||</code> (or a tab) to score against it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Textarea value={inputs} onChange={(e) => setInputs(e.target.value)} rows={8} spellCheck={false}
            placeholder={vars.length > 1
              ? '{"' + vars[0] + '": "…", "' + vars[1] + '": "…"} ||| expected answer (optional)\n{"' + vars[0] + '": "…", "' + vars[1] + '": "…"} ||| expected answer (optional)'
              : "My card was charged twice for one order ||| billing\nThe checkout page shows error 500 ||| technical_issue\n(the ||| expected part is optional; a tab works too)"}
            className="max-h-96 whitespace-pre font-mono text-sm md:text-sm" />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={writeInputs} disabled={writing} className="h-9">
              {writing ? <Loader2 className="animate-spin" /> : <Wand2 />} Write test inputs for me
            </Button>
            <span className="text-sm text-muted-foreground">
              {parsed.cases.length} input{parsed.cases.length === 1 ? "" : "s"}{parsed.withExpected ? ", " + parsed.withExpected + " with expected answers" : ""}
            </span>
          </div>
          {parsed.errors.length > 0 && (
            <ul className="list-disc rounded-lg border border-destructive/40 bg-destructive/5 py-2 pl-7 pr-3 text-sm text-destructive">
              {parsed.errors.slice(0, 4).map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">3. Your current closed model</CardTitle>
          <CardDescription className="text-base">Optional key: with it, the closed model runs on the same inputs and is measured, not estimated.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="c-provider" className="text-base">Provider</Label>
              <select id="c-provider" className={selectCls} value={form.provider} onChange={(e) => setProvider(e.target.value as ClosedProvider)}>
                {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="c-model" className="text-base">Model</Label>
              <select id="c-model" className={selectCls} value={customModel ? CUSTOM : form.model}
                onChange={(e) => { if (e.target.value === CUSTOM) { setCustomModel(true); } else { setCustomModel(false); upd("model", e.target.value); } }}>
                {providerModels.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.id})</option>)}
                <option value={CUSTOM}>Other model id…</option>
              </select>
              {customModel && (
                <Input value={form.model} onChange={(e) => upd("model", e.target.value)} placeholder="exact API model id" className="h-9" autoComplete="off" aria-label="Closed model id" />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="c-key" className="text-base">API key <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="c-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={PROVIDERS.find((p) => p.id === form.provider)?.keyHint} className="h-9" autoComplete="off" />
            </div>
          </div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Lock className="size-4 shrink-0" aria-hidden /> {demoKey ? "No key needed for this model: a demo key with a spending cap runs it. Paste your own to use yours. " : ""}The key stays in this tab&apos;s memory. It is sent once per request to run your closed model and is never stored or logged.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">4. Open models to try</CardTitle>
          <CardDescription className="text-base">Served by Nebius Token Factory. Prices are USD per 1M tokens (input / output), from the public catalogue.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 md:grid-cols-2">
            {OPEN_MODELS.map((m) => {
              const on = candidates.includes(m.id);
              return (
                <label key={m.id} className={"flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition " + (on ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
                  <input type="checkbox" className="size-4 accent-primary" checked={on}
                    onChange={(e) => setCandidates((c) => e.target.checked ? [...c, m.id] : c.filter((x) => x !== m.id))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{m.vendor} · {m.id}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{fmtPrice(m.inputPricePerM)} / {fmtPrice(m.outputPricePerM)}</span>
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4">
        <p className="flex items-start gap-2 text-base">
          <Info className="mt-0.5 size-5 shrink-0" aria-hidden />
          <span>
            {refKind === "closed" && <>Open models will be compared against <b>{form.model}</b>, run now with {demoKey ? "the demo key" : "your key"} on the same inputs{allExpected ? ", and every model is also scored against your expected answers" : ""}.</>}
            {refKind === "gold" && <>No API key, so <b>{form.model || "your closed model"}</b> will not run. Open models will be scored against <b>your expected answers</b>.</>}
            {refKind === "open_reference" && <>No API key and no expected answers, so <b>{form.model || "your closed model"}</b> will not run. Open models will be compared against an <b>open reference model ({refName})</b>, not against your closed model.</>}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="lg" onClick={run} disabled={busy} className="h-9 px-4">
            {busy ? <Loader2 className="animate-spin" /> : <Play />} Run comparison
          </Button>
          {busy && <Link href="/audit" className="text-sm font-medium underline">A run is in progress. View it</Link>}
          <span className="text-sm">{parsed.cases.length} inputs × {candidates.length + (refKind === "gold" ? 0 : 1)} models</span>
        </div>
      </section>
    </div>
  );
}
