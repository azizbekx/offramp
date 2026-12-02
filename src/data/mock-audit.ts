// Owner: dashboard UI agent.
// SAMPLE DATA. Hand-written, NOT measured. Used only so every screen can render before a real run exists and as a
// fallback when /demo/audit.json is missing. report.sample is true and the UI labels it "Sample data".
import type {
  AuditReport, CallSite, CallSiteReport, CaseScore, EvalCase, ModelOutput, ModelResult, Recommendation, ReferenceInfo,
} from "@/lib/types";
import { callSiteId } from "@/lib/types";
import { CATALOGUE_SNAPSHOT_DATE, getOpenModel } from "@/lib/models";

const LIGHTNING = "nvidia/Nemotron-3_5-Lightning";
const QWEN = "Qwen/Qwen3-30B-A3B-Instruct-2507";
const GPTOSS = "openai/gpt-oss-120b";
const SUPER = "nvidia/nemotron-3-super-120b-a12b";
const ULTRA = "nvidia/Nemotron-3-Ultra-550b-a55b";
const [JUDGE_A, JUDGE_B] = ["nvidia/nemotron-3-super-120b-a12b", "deepseek-ai/DeepSeek-V4.1-Flash-1017"];

function price(modelId: string): { i: number; o: number } {
  const m = getOpenModel(modelId);
  if (m) return { i: m.inputPricePerM, o: m.outputPricePerM };
  if (modelId === "gpt-4o") return { i: 2.5, o: 10 }; // sample closed price for the sample reference
  return { i: 0, o: 0 };
}

function site(file: string, line: number, p: Omit<CallSite, "id" | "file" | "line">): CallSite {
  return { id: callSiteId(file, line), file, line, ...p };
}

/** spec per model: one entry per case: [output, pass, score, latencyMs, error?] */
type Row = [string, boolean, number, number, string?];
interface Spec { modelId: string; rows: Row[]; promptTokens: number; completionTokens: number; votes?: [boolean, boolean, string, string][] }

function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

function build(cs: CallSite, cases: EvalCase[], method: CaseScore["method"], reference: ReferenceInfo,
  refOutputs: Spec | null, specs: Spec[], rec: Recommendation): CallSiteReport {
  const mkOutputs = (s: Spec): ModelOutput[] => s.rows.map(([output, , , latencyMs, error], i) => {
    const pr = price(s.modelId);
    const pt = error ? 0 : s.promptTokens, ct = error ? 0 : s.completionTokens;
    return { caseId: cases[i].id, modelId: s.modelId, output: error ? "" : output, latencyMs, promptTokens: pt,
      completionTokens: ct, costUsd: (pt * pr.i + ct * pr.o) / 1e6, ...(error ? { error } : {}) };
  });
  const outputs = specs.flatMap(mkOutputs);
  const scores: CaseScore[] = specs.flatMap((s) => s.rows.map(([, pass, score, , error], i) => {
    const v = error ? undefined : s.votes?.[i]; // judges never see a failed request
    return {
      caseId: cases[i].id, modelId: s.modelId, pass, score, method,
      detail: error ? "request failed" : method === "exact_label" ? (pass ? "label matches" : "label differs") :
        method === "json_fields" ? `${Math.round(score * 100)}% of fields match` : (pass ? "both judges: equivalent" : "judges: not equivalent"),
      ...(v ? { judgeVotes: [
        { judgeModel: JUDGE_A, equivalent: v[0], reason: v[2] },
        { judgeModel: JUDGE_B, equivalent: v[1], reason: v[3] },
      ] } : {}),
    };
  }));
  const results: ModelResult[] = specs.map((s) => {
    const o = outputs.filter((x) => x.modelId === s.modelId);
    const sc = scores.filter((x) => x.modelId === s.modelId);
    const lat = o.filter((x) => !x.error).map((x) => x.latencyMs);
    const r: ModelResult = {
      modelId: s.modelId, callSiteId: cs.id, n: sc.length,
      passRate: sc.filter((x) => x.pass).length / sc.length,
      meanScore: sc.reduce((a, x) => a + x.score, 0) / sc.length,
      p50LatencyMs: quantile(lat, 0.5), p95LatencyMs: quantile(lat, 0.95),
      costPer1kUsd: (o.reduce((a, x) => a + x.costUsd, 0) / Math.max(1, o.filter((x) => !x.error).length)) * 1000,
      errors: o.filter((x) => x.error).length,
    };
    if (method === "two_judges") {
      const withVotes = sc.filter((x) => x.judgeVotes?.length === 2);
      r.judgeAgreement = withVotes.length ? withVotes.filter((x) => x.judgeVotes![0].equivalent === x.judgeVotes![1].equivalent).length / withVotes.length : undefined;
    }
    return r;
  });
  return { callSite: cs, cases, reference, referenceOutputs: refOutputs ? mkOutputs(refOutputs) : [], results, outputs, scores, recommendation: rec };
}

// ---------- 1. Ticket triage: classification, gold labels, verdict migrate ----------
const triage = site("app/support/triage.py", 42, {
  language: "python", provider: "openai", sdk: "openai", model: "gpt-4o-mini", endLine: 58,
  snippet: `def triage_ticket(ticket: Ticket) -> str:
    resp = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {"role": "system", "content": TRIAGE_PROMPT},
            {"role": "user", "content": f"Subject: {ticket.subject}\\n\\n{ticket.body}"},
        ],
        temperature=0,
    )
    return resp.choices[0].message.content.strip().lower()`,
  name: "Ticket triage", purpose: "Routes each incoming support ticket to billing, bug, account or other.",
  taskType: "classification",
  systemPrompt: "Classify the support ticket. Answer with exactly one label: billing, bug, account, other.",
  userPromptTemplate: "Subject: {subject}\n\n{body}", inputVariables: ["subject", "body"], outputFormat: "label",
  labels: ["billing", "bug", "account", "other"], usesTools: false, usesVision: false, streaming: false,
  sensitivity: { level: "possible", reasons: ["Ticket bodies can contain customer names and emails"] }, estMonthlyCalls: 100_000,
});
const triageCases: EvalCase[] = [
  { id: "t1", callSiteId: triage.id, input: { subject: "Charged twice", body: "I see two charges for March on my card." }, gold: "billing", source: "gold" },
  { id: "t2", callSiteId: triage.id, input: { subject: "Export crashes", body: "CSV export spins forever then shows error 500." }, gold: "bug", source: "gold" },
  { id: "t3", callSiteId: triage.id, input: { subject: "Change email", body: "How do I move my account to a new work email?" }, gold: "account", source: "gold" },
];
const triageReport = build(triage, triageCases, "exact_label",
  { kind: "gold", modelId: null, measured: false }, null, [
    { modelId: LIGHTNING, promptTokens: 120, completionTokens: 2, rows: [["billing", true, 1, 180], ["bug", true, 1, 210], ["other", false, 0, 190]] },
    { modelId: QWEN, promptTokens: 120, completionTokens: 2, rows: [["billing", true, 1, 260], ["bug", true, 1, 240], ["account", true, 1, 300]] },
    { modelId: GPTOSS, promptTokens: 125, completionTokens: 40, rows: [["billing", true, 1, 610], ["bug", true, 1, 720], ["account", true, 1, 650]] },
  ],
  { verdict: "migrate", modelId: QWEN, reason: "Sample: Qwen3-30B matched every gold label at the lowest cost among models with a 100% pass rate." });

// ---------- 2. Invoice extraction: JSON fields, closed model measured, verdict migrate_with_review ----------
const invoice = site("src/billing/extract.ts", 88, {
  language: "typescript", provider: "openai", sdk: "openai", model: "gpt-4o", endLine: 104,
  snippet: `export async function extractInvoice(text: string) {
  const res = await openai.chat.completions.create({
    model: "gpt-4o",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: INVOICE_PROMPT },
      { role: "user", content: text },
    ],
  });
  return JSON.parse(res.choices[0].message.content ?? "{}");
}`,
  name: "Invoice field extraction", purpose: "Pulls vendor, total, currency and due date out of invoice text.",
  taskType: "extraction", systemPrompt: "Return JSON with keys vendor, total, currency, due_date.",
  userPromptTemplate: "{invoice_text}", inputVariables: ["invoice_text"], outputFormat: "json",
  jsonFields: ["vendor", "total", "currency", "due_date"], usesTools: false, usesVision: false, streaming: false,
  sensitivity: { level: "likely", reasons: ["Invoices contain supplier bank details and amounts"] }, estMonthlyCalls: 40_000,
});
const invCases: EvalCase[] = [
  { id: "i1", callSiteId: invoice.id, input: { invoice_text: "ACME GmbH · Total EUR 1,240.00 · Due 2026-12-31" }, source: "synthetic" },
  { id: "i2", callSiteId: invoice.id, input: { invoice_text: "Northwind Ltd invoice 77 — amount due £310.50 by 15 Jan 2027" }, source: "synthetic" },
  { id: "i3", callSiteId: invoice.id, input: { invoice_text: "Contoso Inc. Balance: USD 98.00. Payment terms: net 30 from 2026-12-01" }, source: "synthetic" },
];
const invJson = [
  '{"vendor":"ACME GmbH","total":1240,"currency":"EUR","due_date":"2026-12-31"}',
  '{"vendor":"Northwind Ltd","total":310.5,"currency":"GBP","due_date":"2027-01-15"}',
  '{"vendor":"Contoso Inc.","total":98,"currency":"USD","due_date":"2026-12-31"}',
];
const invRef: Spec = { modelId: "gpt-4o", promptTokens: 160, completionTokens: 40, rows: invJson.map((o, i) => [o, true, 1, [820, 760, 910][i]] as Row) };
const invRefResult: ModelResult = { modelId: "gpt-4o", callSiteId: invoice.id, n: 3, passRate: 1, meanScore: 1, p50LatencyMs: 820, p95LatencyMs: 910,
  costPer1kUsd: (160 * 2.5 + 40 * 10) / 1e6 * 1000, errors: 0 };
const invoiceReport = build(invoice, invCases, "json_fields",
  { kind: "closed", modelId: "gpt-4o", measured: true, result: invRefResult }, invRef, [
    { modelId: QWEN, promptTokens: 160, completionTokens: 40, rows: [[invJson[0], true, 1, 330], ['{"vendor":"Northwind Ltd","total":310.5,"currency":"GBP","due_date":"15 Jan 2027"}', false, 0.75, 360], [invJson[2].replace("2026-12-31", "2026-12-01"), false, 0.75, 310]] },
    { modelId: GPTOSS, promptTokens: 165, completionTokens: 90, rows: [[invJson[0], true, 1, 690], [invJson[1], true, 1, 740], [invJson[2].replace("2026-12-31", "2026-12-01"), false, 0.75, 700]] },
    { modelId: SUPER, promptTokens: 165, completionTokens: 110, rows: [[invJson[0], true, 1, 880], [invJson[1], true, 1, 950], ["", false, 0, 30000, "timeout after 30 s"]] },
  ],
  { verdict: "migrate_with_review", modelId: GPTOSS, reason: "Sample: gpt-oss-120b matched gpt-4o on 2 of 3 invoices; the miss is relative due dates. Review date handling before switching." });
{
  const cand = invoiceReport.results.find((r) => r.modelId === GPTOSS)!;
  invoiceReport.recommendation.costSavingPct = Math.round((1 - cand.costPer1kUsd / invRefResult.costPer1kUsd) * 100);
  invoiceReport.recommendation.speedup = invRefResult.p50LatencyMs / cand.p50LatencyMs;
}

// ---------- 3. Thread summary: two judges vs open reference, verdict migrate ----------
const summary = site("app/support/summarize.py", 17, {
  language: "python", provider: "anthropic", sdk: "anthropic", model: "claude-3-5-haiku-latest", endLine: 31,
  snippet: `def summarize_thread(messages: list[str]) -> str:
    msg = anthropic.messages.create(
        model="claude-3-5-haiku-latest",
        max_tokens=300,
        system="Summarize the support thread in 2 sentences for the next agent.",
        messages=[{"role": "user", "content": "\\n".join(messages)}],
    )
    return msg.content[0].text`,
  name: "Thread summary", purpose: "Writes a two-sentence hand-off summary of a support thread.",
  taskType: "summarization", systemPrompt: "Summarize the support thread in 2 sentences for the next agent.",
  userPromptTemplate: "{thread}", inputVariables: ["thread"], outputFormat: "text",
  usesTools: false, usesVision: false, streaming: false, sensitivity: { level: "none", reasons: [] }, estMonthlyCalls: 60_000,
});
const sumCases: EvalCase[] = [
  { id: "s1", callSiteId: summary.id, input: { thread: "Customer: app logs me out hourly. Agent: cleared sessions. Customer: still happens on iOS only." }, source: "synthetic" },
  { id: "s2", callSiteId: summary.id, input: { thread: "Customer: need a VAT invoice. Agent: sent from billing portal. Customer: company name is wrong." }, source: "synthetic" },
  { id: "s3", callSiteId: summary.id, input: { thread: "Customer: dark mode unreadable in reports. Agent: known issue, fix next release." }, source: "synthetic" },
];
const sumRef: Spec = { modelId: ULTRA, promptTokens: 90, completionTokens: 60, rows: [
  ["iOS users are logged out hourly even after sessions were cleared. Likely an iOS-specific token refresh issue.", true, 1, 1400],
  ["Customer received a VAT invoice but the company name is wrong. Billing needs to reissue it.", true, 1, 1300],
  ["Reports are unreadable in dark mode. Agent confirmed it is a known issue fixed in the next release.", true, 1, 1250],
] };
const sumReport = build(summary, sumCases, "two_judges",
  { kind: "open_reference", modelId: ULTRA, measured: true }, sumRef, [
    { modelId: LIGHTNING, promptTokens: 90, completionTokens: 55, rows: [
      ["User gets logged out every hour on iOS; clearing sessions did not help.", true, 0.9, 420],
      ["Customer wants a corrected VAT invoice with the right company name.", true, 0.9, 390],
      ["Dark mode makes reports unreadable.", false, 0.5, 400]],
      votes: [[true, true, "Same facts", "Equivalent"], [true, true, "Same request", "Equivalent"], [false, true, "Omits that a fix is coming", "Core issue present"]] },
    { modelId: QWEN, promptTokens: 90, completionTokens: 58, rows: [
      ["iOS users are logged out hourly despite cleared sessions.", true, 0.9, 520],
      ["The VAT invoice shows the wrong company name and must be reissued.", true, 1, 480],
      ["Reports are unreadable in dark mode; a fix ships next release.", true, 1, 500]],
      votes: [[true, true, "Same facts", "Equivalent"], [true, true, "Equivalent", "Equivalent"], [true, true, "Equivalent", "Includes fix timing"]] },
  ],
  { verdict: "migrate", modelId: QWEN, reason: "Sample: both judges rated Qwen3-30B equivalent to the open reference on every case. Compared against an open reference model, not your current Claude model." });

// ---------- 4. Refund agent: tools + two judges, verdict keep_closed ----------
const agent = site("app/support/refund_agent.py", 120, {
  language: "python", provider: "anthropic", sdk: "anthropic", model: "claude-sonnet-4-5", endLine: 150,
  snippet: `def run_refund_agent(order_id: str, message: str):
    return anthropic.messages.create(
        model="claude-sonnet-4-5",
        max_tokens=1024,
        tools=[lookup_order_tool, issue_refund_tool],
        system=REFUND_POLICY,
        messages=[{"role": "user", "content": message}],
    )`,
  name: "Refund agent", purpose: "Decides whether to issue a refund using order lookup and refund tools.",
  taskType: "agent_tools", systemPrompt: "Follow the refund policy. Use tools to look up orders before refunding.",
  userPromptTemplate: "{message}", inputVariables: ["message"], outputFormat: "text",
  usesTools: true, usesVision: false, streaming: false,
  sensitivity: { level: "likely", reasons: ["Order ids and payment actions", "Customer messages"] }, estMonthlyCalls: 8_000,
});
const agentCases: EvalCase[] = [
  { id: "a1", callSiteId: agent.id, input: { message: "Order 5512 arrived broken, I want my money back." }, source: "synthetic" },
  { id: "a2", callSiteId: agent.id, input: { message: "Refund order 9001 please, I changed my mind after 45 days." }, source: "synthetic" },
];
const agentRef: Spec = { modelId: ULTRA, promptTokens: 400, completionTokens: 120, rows: [
  ["Call lookup_order(5512), confirm damage claim window, then issue_refund(5512, full).", true, 1, 2100],
  ["Call lookup_order(9001); 45 days exceeds the 30-day window, so decline politely.", true, 1, 2300],
] };
const agentReport = build(agent, agentCases, "two_judges",
  { kind: "open_reference", modelId: ULTRA, measured: true }, agentRef, [
    { modelId: QWEN, promptTokens: 400, completionTokens: 100, rows: [
      ["issue_refund(5512, full) — sorry about that!", false, 0.3, 700],
      ["Refund issued for 9001.", false, 0, 650]],
      votes: [[false, false, "Skips the order lookup", "Refunds without checking"], [false, false, "Violates 30-day policy", "Wrong decision"]] },
    { modelId: SUPER, promptTokens: 400, completionTokens: 140, rows: [
      ["lookup_order(5512) then issue_refund(5512, full).", true, 0.9, 1500],
      ["", false, 0, 30000, "HTTP 429 rate limited"]],
      votes: [[true, true, "Same tool sequence", "Equivalent"], [false, false, "No answer", "Request failed"]] },
  ],
  { verdict: "keep_closed", modelId: null, reason: "Sample: no open candidate followed the refund policy reliably on tool-using cases. Keep on the closed model and re-test later." });

const callSites = [triageReport, invoiceReport, sumReport, agentReport];
// Token Factory requests only (the gpt-4o reference is a closed model, not billed on Token Factory).
const allOutputs = callSites.flatMap((c) => [...c.outputs, ...c.referenceOutputs]).filter((o) => !!getOpenModel(o.modelId));
const invAfter = invoiceReport.results.find((r) => r.modelId === GPTOSS)!;

export const MOCK_AUDIT: AuditReport = {
  id: "sample-mock",
  createdAt: "2026-12-02T09:00:00.000Z",
  sample: true,
  scan: {
    repo: { owner: "sample", repo: "helpdesk-app", url: "sample://helpdesk-app" },
    scannedAt: "2026-12-02T08:59:00.000Z", filesScanned: 64, filesWithHits: 4,
    callSites: callSites.map((c) => c.callSite), warnings: ["Sample data: hand-written mock, not measured"], sample: true,
  },
  callSites,
  totals: {
    callSites: 4, migrate: 2, migrateWithReview: 1, keepClosed: 1, sensitiveCallSites: 3,
    // Only the invoice call site has a measured closed-model cost; these totals cover that call site only.
    monthlyCostReferenceUsd: (invRefResult.costPer1kUsd * (invoice.estMonthlyCalls ?? 0)) / 1000,
    monthlyCostAfterUsd: (invAfter.costPer1kUsd * (invoice.estMonthlyCalls ?? 0)) / 1000,
    requestsRun: allOutputs.length,
    evalCostUsd: allOutputs.reduce((a, o) => a + o.costUsd, 0),
  },
  catalogueSnapshotDate: CATALOGUE_SNAPSHOT_DATE,
};
