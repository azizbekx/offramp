// Presets for /compare. Prompts are copied verbatim from the bundled sample repo (src/data/sample-repo.ts);
// test inputs and expected answers come from the curated sample cases (src/data/sample-cases.ts).
import { GOLD_CASES_BY_FILE } from "@/data/sample-cases";
import type { OutputFormat, TaskType } from "@/lib/types";

export type ClosedProvider = "openai" | "anthropic" | "google";

export interface TaskPreset {
  key: string;
  title: string;
  blurb: string;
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
  inputs: string;
}

function lines(file: string, count: number): string {
  return (GOLD_CASES_BY_FILE[file] ?? []).slice(0, count)
    .map((c) => JSON.stringify(c.input) + (c.gold !== undefined ? " ||| " + c.gold : ""))
    .join("\n");
}

const TRIAGE_SYSTEM = `You are the triage step of the Kettle & Pine support desk.
Classify the customer ticket into exactly one queue:
billing, technical_issue, account_access, shipping, feature_request

Definitions:
- billing: charges, payments, refunds of money, invoices, plan or subscription prices.
- technical_issue: the website or app is broken, erroring, slow or behaving unexpectedly.
- account_access: login, passwords, two-factor codes, locked or deactivated accounts, changing the account email.
- shipping: delivery, tracking, lost, late or damaged parcels, delivery address.
- feature_request: asking for something the product does not offer yet.
If several queues seem to apply, choose the one that matches the action the customer explicitly asks us to take.
Answer with the queue name only, in lowercase, nothing else.`;

const TRIAGE_TEMPLATE = `Customer: {customer_name} <{customer_email}>
Subject: {subject}

{body}`;

const REFUND_SYSTEM = `You extract refund requests from customer e-mails for the Kettle & Pine orders team.
Return only a JSON object with exactly these keys:
- order_number: the id of the order the refund is for, exactly as written (format KP-12345), or null if not given
- customer_name: full name of the customer who placed that order
- customer_email: e-mail address of the customer who placed that order, in lowercase
- refund_amount: the amount the customer asks to get back, as a bare number without currency symbol, or null if no amount is stated
- reason: one of damaged, wrong_item, late_delivery, not_as_described, changed_mind
If several reasons apply, use the one that comes first in that list.
No prose, no code fences.`;

const REFUND_TEMPLATE = `From: {sender}
Subject: {subject}

{body}`;

const HANDOFF_SYSTEM = `You write hand-off notes for Kettle & Pine support agents.
Summarise the conversation in at most 5 short bullet points:
what the customer wants, what has been tried or promised, order numbers and amounts mentioned,
the customer's mood, and the next action for the agent who takes over.
Do not invent facts that are not in the conversation.`;

const HANDOFF_TEMPLATE = `Customer: {customer_name} ({customer_email})

Conversation so far:
{transcript}`;

export const PRESETS: TaskPreset[] = [
  {
    key: "triage", title: "Ticket triage", blurb: "Route a support ticket to one of 5 queues. 6 inputs with expected answers.",
    name: "Ticket triage", purpose: "Routes every inbound support ticket to exactly one queue.", taskType: "classification",
    systemPrompt: TRIAGE_SYSTEM, userPromptTemplate: TRIAGE_TEMPLATE, outputFormat: "label",
    labels: "billing, technical_issue, account_access, shipping, feature_request", jsonFields: "",
    provider: "openai", model: "gpt-6-luna", inputs: lines("app/triage/classify_ticket.py", 6),
  },
  {
    key: "refund", title: "Refund email → JSON", blurb: "Pull 5 fields out of a refund e-mail. 6 inputs with expected JSON.",
    name: "Refund email extraction", purpose: "Reads a customer e-mail and pulls out the refund request for the orders team.", taskType: "extraction",
    systemPrompt: REFUND_SYSTEM, userPromptTemplate: REFUND_TEMPLATE, outputFormat: "json",
    labels: "", jsonFields: "order_number, customer_name, customer_email, refund_amount, reason",
    provider: "openai", model: "gpt-6.2-sol", inputs: lines("app/orders/extract_refund.py", 6),
  },
  {
    key: "handoff", title: "Hand-off summary", blurb: "Summarise a support conversation for the next agent. Free text, no expected answers.",
    name: "Hand-off summary", purpose: "Writes the hand-off note shown to the next agent when a conversation changes owner.", taskType: "summarization",
    systemPrompt: HANDOFF_SYSTEM, userPromptTemplate: HANDOFF_TEMPLATE, outputFormat: "text",
    labels: "", jsonFields: "",
    provider: "anthropic", model: "claude-sonnet-5-5", inputs: lines("app/handoff/summarize_conversation.py", 4),
  },
];
