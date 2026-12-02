// Pure helpers for /compare: turn the task form into a CallSite, a ScanResult and EvalCases.
import { callSiteId, type CallSite, type EvalCase, type OutputFormat, type ScanResult, type TaskType } from "@/lib/types";
import type { ClosedProvider } from "./presets";

export interface TaskForm {
  name: string;
  purpose: string;
  taskType: TaskType;
  systemPrompt: string;
  userPromptTemplate: string;
  outputFormat: OutputFormat;
  labels: string;
  jsonFields: string;
  provider: ClosedProvider;
  model: string;
}

const VAR_RE = /\{\{?\s*([A-Za-z_][\w.]*)\s*\}?\}/g;

export function templateVariables(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(VAR_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "task";
}

const splitList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function defaultTaskType(f: OutputFormat): TaskType {
  return f === "label" ? "classification" : f === "json" ? "extraction" : "generation";
}

export function buildCallSite(f: TaskForm): CallSite {
  const slug = slugify(f.name);
  const file = "compare/" + slug;
  const vars = templateVariables(f.userPromptTemplate);
  const labels = splitList(f.labels);
  const jsonFields = splitList(f.jsonFields);
  const snippet = [f.systemPrompt.trim() ? "SYSTEM:\n" + f.systemPrompt.trim() : "", "USER:\n" + f.userPromptTemplate.trim()].filter(Boolean).join("\n\n");
  return {
    id: callSiteId(file, 1), file, line: 1, language: "other",
    provider: f.provider, sdk: f.provider, model: f.model.trim() || null, snippet,
    name: f.name.trim() || "Untitled task",
    purpose: f.purpose.trim() || "Task defined on the Compare page.",
    taskType: f.taskType,
    systemPrompt: f.systemPrompt.trim() || null,
    userPromptTemplate: f.userPromptTemplate.trim() || null,
    inputVariables: vars,
    outputFormat: f.outputFormat,
    ...(f.outputFormat === "label" && labels.length ? { labels } : {}),
    ...(f.outputFormat === "json" && jsonFields.length ? { jsonFields } : {}),
    usesTools: false, usesVision: false, streaming: false,
    sensitivity: { level: "none", reasons: [] },
  };
}

export function buildScan(cs: CallSite): ScanResult {
  const slug = cs.file.replace(/^compare\//, "");
  return {
    repo: { owner: "task", repo: cs.name, url: "compare://" + slug },
    scannedAt: new Date().toISOString(), filesScanned: 0, filesWithHits: 0,
    callSites: [cs], warnings: [], sample: false,
  };
}

export const MAX_INPUTS = 12;

export interface ParseResult { cases: EvalCase[]; errors: string[]; withExpected: number }

/** One test input per line. "input ||| expected" or "input<TAB>expected". A line that is a JSON object maps keys to variables. */
export function parseInputs(text: string, cs: CallSite): ParseResult {
  const vars = cs.inputVariables.length ? cs.inputVariables : ["input"];
  const errors: string[] = [];
  const parsed: { input: Record<string, string>; expected?: string }[] = [];
  const rows = text.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim());
  rows.forEach((raw, i) => {
    const n = i + 1;
    let left = raw;
    let expected: string | undefined;
    let idx = raw.lastIndexOf("|||");
    if (idx >= 0) { left = raw.slice(0, idx); expected = raw.slice(idx + 3); }
    else if ((idx = raw.lastIndexOf("\t")) >= 0) { left = raw.slice(0, idx); expected = raw.slice(idx + 1); }
    left = left.trim();
    expected = expected?.trim() || undefined;
    let input: Record<string, string> | null = null;
    if (left.startsWith("{")) {
      try {
        const obj = JSON.parse(left) as unknown;
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          const rec = obj as Record<string, unknown>;
          input = {};
          for (const v of vars) {
            const val = rec[v];
            input[v] = val == null ? "" : typeof val === "string" ? val : JSON.stringify(val);
          }
          const missing = vars.filter((v) => !(v in rec));
          if (missing.length) errors.push("Line " + n + ": missing " + missing.map((m) => "{" + m + "}").join(", "));
        }
      } catch { /* not JSON: treated as plain text below */ }
    }
    if (!input) {
      if (vars.length > 1) { errors.push("Line " + n + ": the template has " + vars.length + " variables, so write this line as a JSON object, e.g. {\"" + vars[0] + "\": \"…\"}"); return; }
      input = { [vars[0]]: left };
    }
    if (Object.values(input).every((x) => !x.trim())) { errors.push("Line " + n + ": empty input"); return; }
    if (expected && cs.outputFormat === "json") {
      try { expected = JSON.stringify(JSON.parse(expected)); } catch { errors.push("Line " + n + ": expected answer is not valid JSON"); }
    }
    parsed.push({ input, expected });
  });
  if (parsed.length > MAX_INPUTS) errors.push("Use at most " + MAX_INPUTS + " test inputs (found " + parsed.length + ").");
  const withExpected = parsed.filter((p) => p.expected).length;
  if (withExpected > 0 && withExpected < parsed.length) {
    errors.push(withExpected + " of " + parsed.length + " lines have an expected answer. Give an expected answer on every line, or on none.");
  }
  const cases: EvalCase[] = parsed.slice(0, MAX_INPUTS).map((p, i) => ({
    id: "t" + String(i + 1).padStart(2, "0"),
    callSiteId: cs.id,
    input: p.input,
    ...(p.expected ? { gold: p.expected, source: "gold" as const } : { source: "synthetic" as const }),
  }));
  return { cases, errors, withExpected };
}

/** Writes generated inputs back as lines: plain text for single-variable templates, a JSON object otherwise. */
export function casesToLines(cases: { input: Record<string, string>; gold?: string }[], cs: CallSite): string {
  const vars = cs.inputVariables;
  return cases.map((c) => {
    let line: string;
    const only = vars.length === 1 ? c.input[vars[0]] ?? "" : null;
    if (only !== null && !/[\n\t]|\|\|\|/.test(only) && !only.trim().startsWith("{")) line = only;
    else line = JSON.stringify(c.input);
    return c.gold ? line + " ||| " + c.gold : line;
  }).join("\n");
}
