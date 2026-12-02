// Owner: agent E. Bundled sample repository: a small, fictional helpdesk SaaS backend ("helpdesk-app").
// All people, companies and addresses are fictional (example.com). Exactly one closed-model call per call-site file:
//   app/triage/classify_ticket.py          OpenAI    gpt-6-luna         label (5 queues)
//   src/services/urgency.ts                Anthropic claude-haiku-5-5   label (3 levels)
//   app/orders/extract_refund.py           OpenAI    gpt-6.2-sol        json (5 fields)
//   src/billing/extractInvoice.ts          OpenAI    gpt-6-luna         json (8 fields)
//   app/handoff/summarize_conversation.py  Anthropic claude-sonnet-5-5  text
//   src/replies/draftReply.ts              Google    gemini-3.8-flash   text (rag_qa)
//   app/agent/refund_agent.py              OpenAI    gpt-6.2-astra      tool calling (detected, not replayable)
// Model ids: OpenAI and Google ids checked against their official model pages on 2026-12-02; Anthropic ids taken from
// the claude-api skill's current-model table (cached 2026-11-03).
import type { RepoRef } from "@/lib/types";

export const SAMPLE_REPO_REF: RepoRef = { owner: "sample", repo: "helpdesk-app", url: "sample://helpdesk-app" };

/** Files that contain exactly one closed-model call each (useful for tests). */
export const SAMPLE_CALL_SITE_FILES: string[] = [
  "app/triage/classify_ticket.py",
  "src/services/urgency.ts",
  "app/orders/extract_refund.py",
  "src/billing/extractInvoice.ts",
  "app/handoff/summarize_conversation.py",
  "src/replies/draftReply.ts",
  "app/agent/refund_agent.py"
];

/** path -> file content of the bundled sample repository */
export const SAMPLE_REPO_FILES: Record<string, string> = {
  "README.md": String.raw`# helpdesk-app

Backend for the Kettle & Pine customer support desk (fictional demo company).

- app/      Python services: triage, refund extraction, hand-off summaries, refund agent
- src/      TypeScript services: urgency scoring, invoice parsing, reply drafts

## Running locally

    pip install -r requirements.txt
    npm install
    python -m app.server

Support inbox: support@example.com
`,
  "app/config.py": String.raw`"""Runtime settings for helpdesk-app. Values come from the environment."""
import os

SUPPORT_INBOX = os.environ.get("SUPPORT_INBOX", "support@example.com")
DEFAULT_QUEUE = "technical_issue"
MAX_TICKET_CHARS = 8000
SLA_HOURS = {"high": 2, "medium": 8, "low": 48}
REFUND_AUTO_APPROVE_LIMIT = 50.0
`,
  "app/utils/redact.py": String.raw`"""Masks e-mail addresses and phone numbers before tickets are written to logs."""
import re

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE_RE = re.compile(r"\+?\d[\d ()-]{7,}\d")


def redact(text: str) -> str:
    text = EMAIL_RE.sub("[email]", text)
    return PHONE_RE.sub("[phone]", text)


def truncate(text: str, limit: int = 8000) -> str:
    return text if len(text) <= limit else text[:limit] + "..."
`,
  "src/lib/format.ts": String.raw`// Small formatting helpers shared by the TypeScript services.

export function formatMoney(amount: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

export function clamp(text: string, max = 4000): string {
  return text.length > max ? text.slice(0, max) + "..." : text;
}
`,
  "app/triage/classify_ticket.py": String.raw`"""Ticket triage: routes every inbound support ticket to exactly one queue."""
import os

from openai import OpenAI

client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])

TRIAGE_MODEL = "gpt-6-luna"
QUEUES = ["billing", "technical_issue", "account_access", "shipping", "feature_request"]

SYSTEM_PROMPT = """You are the triage step of the Kettle & Pine support desk.
Classify the customer ticket into exactly one queue:
billing, technical_issue, account_access, shipping, feature_request

Definitions:
- billing: charges, payments, refunds of money, invoices, plan or subscription prices.
- technical_issue: the website or app is broken, erroring, slow or behaving unexpectedly.
- account_access: login, passwords, two-factor codes, locked or deactivated accounts, changing the account email.
- shipping: delivery, tracking, lost, late or damaged parcels, delivery address.
- feature_request: asking for something the product does not offer yet.
If several queues seem to apply, choose the one that matches the action the customer explicitly asks us to take.
Answer with the queue name only, in lowercase, nothing else."""

USER_TEMPLATE = """Customer: {customer_name} <{customer_email}>
Subject: {subject}

{body}"""


def classify_ticket(ticket: dict) -> str:
    prompt = (
        USER_TEMPLATE.replace("{customer_name}", ticket["customer_name"])
        .replace("{customer_email}", ticket["customer_email"])
        .replace("{subject}", ticket["subject"])
        .replace("{body}", ticket["body"])
    )
    response = client.chat.completions.create(
        model=TRIAGE_MODEL,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    )
    label = (response.choices[0].message.content or "").strip().lower()
    return label if label in QUEUES else "technical_issue"
`,
  "src/services/urgency.ts": String.raw`// Urgency scoring: decides how fast a human must reply (drives the SLA timer).
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic();

const URGENCY_MODEL = "claude-haiku-5-5";
export const URGENCY_LEVELS = ["low", "medium", "high"] as const;
export type Urgency = (typeof URGENCY_LEVELS)[number];

const SYSTEM_PROMPT = [
  "You rate how urgently a Kettle & Pine customer message needs a human reply.",
  "Answer with exactly one word: low, medium or high",
  "- high: the customer cannot use the service at all right now, money is being lost right now, there is a security or account-takeover risk, or they threaten to cancel or take legal action.",
  "- medium: something is broken or wrong but a workaround exists, a deadline is mentioned, or the customer is clearly frustrated.",
  "- low: questions, feedback, compliments, feature ideas, anything that can wait a few days.",
  "Rate the situation described, not the tone: a polite message can be high and a shouting one can be low.",
].join("\n");

const USER_TEMPLATE = "Message from {customer_name}:\n\n{message}";

export async function rateUrgency(customerName: string, message: string): Promise<Urgency> {
  const prompt = USER_TEMPLATE.replace("{customer_name}", customerName).replace("{message}", message);
  const response = await anthropic.messages.create({
    model: URGENCY_MODEL,
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: prompt }],
  });
  const block = response.content.find((b) => b.type === "text");
  const word = block && block.type === "text" ? block.text.trim().toLowerCase() : "";
  return (URGENCY_LEVELS as readonly string[]).includes(word) ? (word as Urgency) : "medium";
}
`,
  "app/orders/extract_refund.py": String.raw`"""Reads a customer e-mail and pulls out the refund request so the orders team can act on it."""
import json
import os

from openai import OpenAI

client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])

EXTRACT_MODEL = "gpt-6.2-sol"

SYSTEM_PROMPT = """You extract refund requests from customer e-mails for the Kettle & Pine orders team.
Return only a JSON object with exactly these keys:
- order_number: the id of the order the refund is for, exactly as written (format KP-12345), or null if not given
- customer_name: full name of the customer who placed that order
- customer_email: e-mail address of the customer who placed that order, in lowercase
- refund_amount: the amount the customer asks to get back, as a bare number without currency symbol, or null if no amount is stated
- reason: one of damaged, wrong_item, late_delivery, not_as_described, changed_mind
If several reasons apply, use the one that comes first in that list.
No prose, no code fences."""

USER_TEMPLATE = """From: {sender}
Subject: {subject}

{body}"""


def extract_refund(sender: str, subject: str, body: str) -> dict:
    prompt = (
        USER_TEMPLATE.replace("{sender}", sender)
        .replace("{subject}", subject)
        .replace("{body}", body)
    )
    response = client.chat.completions.create(
        model=EXTRACT_MODEL,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        response_format={"type": "json_object"},
    )
    return json.loads(response.choices[0].message.content or "{}")
`,
  "src/billing/extractInvoice.ts": String.raw`// Supplier invoices are pasted into the back office as plain text; this turns them into a ledger row.
import OpenAI from "openai";

const openai = new OpenAI();

const INVOICE_MODEL = "gpt-6-luna";

const SYSTEM_PROMPT = [
  "Extract the invoice below into a JSON object with exactly these keys:",
  "- invoice_number: string, exactly as printed",
  "- vendor_name: string, the company that issued the invoice",
  "- invoice_date: string, YYYY-MM-DD",
  "- currency: ISO 4217 code, e.g. USD, EUR, GBP",
  "- line_item_count: integer, number of product or service lines (do not count subtotal, tax, total or payment rows)",
  "- subtotal: number, sum of the lines before tax",
  "- tax: number, total tax (0 if none)",
  "- total: number, invoice grand total including tax (not the balance due after payments)",
  "Numbers are bare numbers with no currency symbols or thousands separators.",
  "Return only the JSON object.",
].join("\n");

const USER_TEMPLATE = "Invoice text:\n\n{invoice_text}";

export interface InvoiceRow {
  invoice_number: string; vendor_name: string; invoice_date: string; currency: string;
  line_item_count: number; subtotal: number; tax: number; total: number;
}

export async function extractInvoice(invoiceText: string): Promise<InvoiceRow> {
  const completion = await openai.chat.completions.create({
    model: INVOICE_MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: USER_TEMPLATE.replace("{invoice_text}", invoiceText) },
    ],
    response_format: { type: "json_object" },
  });
  return JSON.parse(completion.choices[0].message.content ?? "{}") as InvoiceRow;
}
`,
  "app/handoff/summarize_conversation.py": String.raw`"""Writes the hand-off note shown to the next agent when a conversation changes owner."""
import anthropic

client = anthropic.Anthropic()

SUMMARY_MODEL = "claude-sonnet-5-5"

SYSTEM_PROMPT = """You write hand-off notes for Kettle & Pine support agents.
Summarise the conversation in at most 5 short bullet points:
what the customer wants, what has been tried or promised, order numbers and amounts mentioned,
the customer's mood, and the next action for the agent who takes over.
Do not invent facts that are not in the conversation."""

USER_TEMPLATE = """Customer: {customer_name} ({customer_email})

Conversation so far:
{transcript}"""


def summarize_for_handoff(customer_name: str, customer_email: str, transcript: str) -> str:
    prompt = (
        USER_TEMPLATE.replace("{customer_name}", customer_name)
        .replace("{customer_email}", customer_email)
        .replace("{transcript}", transcript)
    )
    message = client.messages.create(
        model=SUMMARY_MODEL,
        max_tokens=2048,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(block.text for block in message.content if block.type == "text")
`,
  "src/replies/draftReply.ts": String.raw`// Suggests a reply to the agent, grounded in one knowledge-base article picked by search.
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const REPLY_MODEL = "gemini-3.8-flash";

const SYSTEM_INSTRUCTION = [
  "You draft replies for Kettle & Pine support agents.",
  "Answer the customer's question using only the knowledge-base passage provided.",
  "If the passage does not answer the question, say that you will check with the team and do not guess.",
  "Address the customer by first name, keep it under 120 words, friendly and plain. Sign off as 'The Kettle & Pine team'.",
].join("\n");

const USER_TEMPLATE = [
  "Knowledge-base passage:",
  "{kb_passage}",
  "",
  "Customer name: {customer_name}",
  "Customer question:",
  "{question}",
].join("\n");

export async function draftReply(customerName: string, question: string, kbPassage: string): Promise<string> {
  const prompt = USER_TEMPLATE.replace("{kb_passage}", kbPassage)
    .replace("{customer_name}", customerName)
    .replace("{question}", question);
  const response = await ai.models.generateContent({
    model: REPLY_MODEL,
    contents: prompt,
    config: { systemInstruction: SYSTEM_INSTRUCTION },
  });
  return response.text ?? "";
}
`,
  "app/agent/refund_agent.py": String.raw`"""Refund agent: looks up the order and issues small refunds on its own, escalating the rest."""
import json
import os

from openai import OpenAI

from app.config import REFUND_AUTO_APPROVE_LIMIT
from app.orders import store

client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])

AGENT_MODEL = "gpt-6.2-astra"

TOOLS = [
    {"type": "function", "function": {
        "name": "lookup_order",
        "description": "Fetch an order with its items, payments and shipping status.",
        "parameters": {"type": "object", "properties": {"order_number": {"type": "string"}}, "required": ["order_number"]},
    }},
    {"type": "function", "function": {
        "name": "issue_refund",
        "description": "Refund part or all of an order to the original payment method.",
        "parameters": {"type": "object", "properties": {
            "order_number": {"type": "string"}, "amount": {"type": "number"}, "note": {"type": "string"}},
            "required": ["order_number", "amount"]},
    }},
    {"type": "function", "function": {
        "name": "escalate",
        "description": "Hand the ticket to a human with a short explanation.",
        "parameters": {"type": "object", "properties": {"reason": {"type": "string"}}, "required": ["reason"]},
    }},
]

SYSTEM_PROMPT = (
    "You resolve refund tickets for Kettle & Pine. Always look up the order first. "
    "Refund at most " + str(REFUND_AUTO_APPROVE_LIMIT) + " USD on your own; escalate anything larger or unclear."
)

HANDLERS = {"lookup_order": store.lookup_order, "issue_refund": store.issue_refund, "escalate": store.escalate}


def run_refund_agent(customer_email: str, ticket_text: str, max_steps: int = 6) -> str:
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": "Customer " + customer_email + " writes:\n" + ticket_text},
    ]
    for _ in range(max_steps):
        response = client.chat.completions.create(model=AGENT_MODEL, messages=messages, tools=TOOLS)
        msg = response.choices[0].message
        messages.append(msg)
        if not msg.tool_calls:
            return msg.content or ""
        for call in msg.tool_calls:
            result = HANDLERS[call.function.name](**json.loads(call.function.arguments))
            messages.append({"role": "tool", "tool_call_id": call.id, "content": json.dumps(result)})
    return "escalated: step limit reached"
`,
};
