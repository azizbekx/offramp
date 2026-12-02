"use client";
// Owner: dashboard UI agent. Small external store for the client: scan, report, live run progress, migrations.
// Persisted to sessionStorage (scan, report, migrations only). API keys and tokens are NEVER persisted.
import { useSyncExternalStore } from "react";
import type { AuditReport, CallSiteReport, ClosedKeys, EvalCase, MigrationArtifact, ScanResult } from "@/lib/types";
import { runAudit, type AuditProgress } from "@/lib/client/runner";
import { DEFAULT_CANDIDATES } from "@/lib/models";
import { MOCK_AUDIT } from "@/data/mock-audit";

export type RunStatus = "idle" | "scanning" | "running" | "done" | "error";

export interface OfframpState {
  hydrated: boolean;
  scan: ScanResult | null;
  report: AuditReport | null;
  status: RunStatus;
  progress: AuditProgress | null;
  log: string[];
  error: string | null;
  migrations: Record<string, MigrationArtifact>;
}

const STORAGE_KEY = "offramp:v1";
const MAX_LOG = 300;

const initial: OfframpState = {
  hydrated: false, scan: null, report: null, status: "idle", progress: null, log: [], error: null, migrations: {},
};

let state: OfframpState = initial;
let runToken = 0;
const listeners = new Set<() => void>();

/** Session-only secrets. Held in module memory, never written to storage. */
const secrets: { token?: string; closedKeys?: ClosedKeys } = {};

function emit() { for (const l of listeners) l(); }
function set(patch: Partial<OfframpState>) { state = { ...state, ...patch }; emit(); }

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ scan: state.scan, report: state.report, migrations: state.migrations }));
  } catch { /* quota or private mode: ignore, the app still works in memory */ }
}

export function hydrateFromSession() {
  if (state.hydrated || typeof window === "undefined") return;
  let patch: Partial<OfframpState> = {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<OfframpState>;
      patch = {
        scan: saved.scan ?? null,
        report: isReport(saved.report) ? saved.report : null,
        migrations: saved.migrations && typeof saved.migrations === "object" ? saved.migrations : {},
      };
      if (patch.report) patch.status = "done";
    }
  } catch { /* corrupt storage: start clean */ }
  set({ ...patch, hydrated: true });
}

function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
const getSnapshot = () => state;
const getServerSnapshot = () => initial;

export function useOfframp(): OfframpState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function isReport(x: unknown): x is AuditReport {
  if (!x || typeof x !== "object") return false;
  const r = x as Partial<AuditReport>;
  return Array.isArray(r.callSites) && !!r.totals && !!r.scan && typeof r.scan === "object";
}

/** Call sites to render now: the finished report, or the ones completed so far in a live run. */
export function currentCallSites(s: OfframpState): CallSiteReport[] {
  if (s.report) return s.report.callSites;
  return s.progress?.completed ?? [];
}

export function reset() {
  ++runToken; // cancel any live run so it cannot overwrite the cleared state
  secrets.token = undefined; secrets.closedKeys = undefined;
  set({ scan: null, report: null, status: "idle", progress: null, log: [], error: null, migrations: {} });
  try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

/** Loads the precomputed sample audit from /demo/audit.json, or the bundled mock if that is missing or malformed. */
export async function loadSampleAudit(): Promise<"demo" | "mock"> {
  ++runToken; // a live run in flight must not overwrite the sample later
  let report: AuditReport = MOCK_AUDIT;
  let source: "demo" | "mock" = "mock";
  try {
    const res = await fetch("/demo/audit.json", { cache: "no-store" });
    if (res.ok) {
      const data: unknown = await res.json();
      if (isReport(data)) { report = { ...data, origin: data.origin ?? "precomputed" }; source = "demo"; }
    }
  } catch { /* fall back to mock */ }
  // sample = the bundled sample repo; origin says whether it was measured (precomputed) or hand-written (mock).
  report = { ...report, sample: true, origin: source === "mock" ? "mock" : (report.origin ?? "precomputed") };
  set({ report, scan: report.scan, status: "done", progress: null, log: [], error: null, migrations: {} });
  persist();
  return source;
}

export interface StartScanInput { repoUrl?: string; token?: string; sample?: boolean; closedKeys?: ClosedKeys }

/** Scans (POST /api/scan) then runs the live audit in the browser. Lives at module level so it survives navigation. */
export async function startScanAndAudit(input: StartScanInput): Promise<void> {
  if (state.status === "scanning" || state.status === "running") return;
  const myRun = ++runToken;
  secrets.token = input.token?.trim() || undefined;
  const keys: ClosedKeys = {};
  if (input.closedKeys?.openai?.trim()) keys.openai = input.closedKeys.openai.trim();
  if (input.closedKeys?.anthropic?.trim()) keys.anthropic = input.closedKeys.anthropic.trim();
  if (input.closedKeys?.google?.trim()) keys.google = input.closedKeys.google.trim();
  secrets.closedKeys = Object.keys(keys).length ? keys : undefined;

  set({ status: "scanning", report: null, scan: null, progress: null, error: null, migrations: {},
    log: [input.sample ? "Scanning the bundled sample repository…" : `Scanning ${input.repoUrl ?? "repository"}…`] });

  let scan: ScanResult;
  try {
    const body = input.sample ? { sample: true } : { repoUrl: input.repoUrl, token: secrets.token };
    const res = await fetch("/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) throw new Error(errorText(data) ?? `Scan failed (HTTP ${res.status})`);
    const maybe = (data && typeof data === "object" && "scan" in data ? (data as { scan: unknown }).scan : data) as ScanResult | null;
    if (!maybe || !Array.isArray(maybe.callSites)) throw new Error("Scan returned an unexpected response");
    scan = maybe;
  } catch (e) {
    if (myRun !== runToken) return;
    set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    return;
  }
  if (myRun !== runToken) return;
  const found = `Found ${scan.callSites.length} closed-model call site${scan.callSites.length === 1 ? "" : "s"} in ${scan.filesScanned} files`;
  set({ scan, status: scan.callSites.length ? "running" : "done", log: [...state.log, found] });
  persist();
  if (!scan.callSites.length) return;

  try {
    const report = await runAudit(scan, { candidates: DEFAULT_CANDIDATES, casesPerSite: 6, closedKeys: secrets.closedKeys, maxCallSites: 8 }, (p) => {
      if (myRun !== runToken) return;
      const log = p.message ? [...state.log, p.message].slice(-MAX_LOG) : state.log;
      set({ progress: p, log });
    });
    if (myRun !== runToken) return;
    set({ report: { ...report, origin: "live" }, scan: report.scan ?? scan, status: "done", log: [...state.log, "Audit complete"].slice(-MAX_LOG) });
    persist();
  } catch (e) {
    if (myRun !== runToken) return;
    set({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

export interface StartTaskComparisonInput { scan: ScanResult; cases: EvalCase[]; candidates: string[]; closedKeys?: ClosedKeys }

/** Task-first run (/compare): no repo scan; the scan holds one hand-made call site and the user's own test cases. */
export async function startTaskComparison(input: StartTaskComparisonInput): Promise<void> {
  if (state.status === "scanning" || state.status === "running") return;
  const myRun = ++runToken;
  secrets.token = undefined;
  const keys: ClosedKeys = {};
  if (input.closedKeys?.openai?.trim()) keys.openai = input.closedKeys.openai.trim();
  if (input.closedKeys?.anthropic?.trim()) keys.anthropic = input.closedKeys.anthropic.trim();
  if (input.closedKeys?.google?.trim()) keys.google = input.closedKeys.google.trim();
  secrets.closedKeys = Object.keys(keys).length ? keys : undefined;
  const scan = input.scan;
  const cs = scan.callSites[0];
  if (!cs) return;
  set({ scan, status: "running", report: null, progress: null, error: null, migrations: {},
    log: [`Comparing task "${cs.name}" on ${input.cases.length} test input${input.cases.length === 1 ? "" : "s"}…`] });
  persist();
  try {
    const report = await runAudit(scan, {
      candidates: input.candidates.length ? input.candidates : DEFAULT_CANDIDATES,
      casesPerSite: Math.min(12, input.cases.length), closedKeys: secrets.closedKeys, maxCallSites: 1,
      casesBySite: { [cs.id]: input.cases },
    }, (p) => {
      if (myRun !== runToken) return;
      const log = p.message ? [...state.log, p.message].slice(-MAX_LOG) : state.log;
      set({ progress: p, log });
    });
    if (myRun !== runToken) return;
    set({ report: { ...report, origin: "live" }, scan: report.scan ?? scan, status: "done", log: [...state.log, "Comparison complete"].slice(-MAX_LOG) });
    persist();
  } catch (e) {
    if (myRun !== runToken) return;
    set({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

export function saveMigration(a: MigrationArtifact) {
  set({ migrations: { ...state.migrations, [a.callSiteId]: a } });
  persist();
}

function errorText(data: unknown): string | null {
  if (data && typeof data === "object" && "error" in data) {
    const e = (data as { error: unknown }).error;
    if (typeof e === "string") return e;
  }
  return null;
}
