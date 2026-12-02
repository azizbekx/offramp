// Bundled sample pull request for the code review page: a refund endpoint added to the sample helpdesk app,
// with five defects planted on purpose. Line numbers refer to the new file and are checked by scripts/review-check.mts.
import type { PlantedIssue, ReviewFinding } from "./types";

export const SAMPLE_REVIEW_TITLE = "Add refund endpoint (sample PR with 5 planted defects)";
export const SAMPLE_REVIEW_CONTEXT = "Add POST /orders/:orderId/refund so customers can request a partial or full refund of a paid order.";

/** A second sample with no known defect: everything the loop confirms here is a false alarm. Measures noise, not catches. */
export const SAMPLE_CLEAN_TITLE = "Add ?limit= to the refunds list (sample PR with no known defect)";
export const SAMPLE_CLEAN_CONTEXT = "Let clients page the refunds list with ?limit= (1-100, default 50). Switch db.many to db.any so a customer with no refunds gets [] instead of an error.";
export const SAMPLE_CLEAN_DIFF = "diff --git a/src/routes/refunds.ts b/src/routes/refunds.ts\n--- a/src/routes/refunds.ts\n+++ b/src/routes/refunds.ts\n@@ -12,7 +12,21 @@ refunds.get(\"/refunds/:id\", requireUser, async (req, res) => {\n   res.json(refund);\n });\n \n+const DEFAULT_PAGE_SIZE = 50;\n+const MAX_PAGE_SIZE = 100;\n+\n+/** Reads ?limit= as an integer between 1 and MAX_PAGE_SIZE; anything else falls back to the default. */\n+function pageSize(raw: unknown): number {\n+  const n = Number.parseInt(String(raw ?? \"\"), 10);\n+  if (!Number.isFinite(n) || n < 1) return DEFAULT_PAGE_SIZE;\n+  return Math.min(n, MAX_PAGE_SIZE);\n+}\n+\n refunds.get(\"/refunds\", requireUser, async (req, res) => {\n-  const rows = await db.many(\"SELECT * FROM refunds WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50\", [req.user.id]);\n+  const limit = pageSize(req.query.limit);\n+  const rows = await db.any(\n+    \"SELECT * FROM refunds WHERE customer_id = $1 ORDER BY created_at DESC LIMIT $2\",\n+    [req.user.id, limit],\n+  );\n   res.json(rows);\n });";

export const SAMPLE_REVIEW_DIFF = "diff --git a/src/routes/refunds.ts b/src/routes/refunds.ts\n--- a/src/routes/refunds.ts\n+++ b/src/routes/refunds.ts\n@@ -3,6 +3,7 @@ import { db } from \"../lib/db\";\n import { requireUser } from \"../lib/auth\";\n import { payments } from \"../lib/payments\";\n import { logger } from \"../lib/logger\";\n+import { notify } from \"../lib/notify\";\n \n export const refunds = Router();\n \n@@ -16,3 +17,29 @@ refunds.get(\"/refunds\", requireUser, async (req, res) => {\n   const rows = await db.many(\"SELECT * FROM refunds WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50\", [req.user.id]);\n   res.json(rows);\n });\n+\n+// Customers can request a partial or full refund of a paid order.\n+refunds.post(\"/orders/:orderId/refund\", requireUser, async (req, res) => {\n+  const { amount, reason } = req.body;\n+  const order = await db.one(\"SELECT * FROM orders WHERE id = $1\", [req.params.orderId]);\n+  if (!order) return res.status(404).json({ error: \"order not found\" });\n+  if (order.status !== \"paid\") return res.status(409).json({ error: \"order is not paid\" });\n+\n+  if (amount < order.total) {\n+    return res.status(400).json({ error: \"amount exceeds order total\" });\n+  }\n+\n+  await db.none(\"UPDATE orders SET status = 'refunded', refund_note = '\" + reason + \"' WHERE id = $1\", [order.id]);\n+  const refund = await db.one(\n+    \"INSERT INTO refunds (order_id, customer_id, amount, reason) VALUES ($1, $2, $3, $4) RETURNING *\",\n+    [order.id, req.user.id, amount, reason],\n+  );\n+\n+  payments.refund(order.payment_id, amount).catch((e) => logger.warn(\"refund failed\", e));\n+\n+  // Let the customer know straight away.\n+  await notify(order.customer_email, \"Your refund is on its way\");\n+\n+  logger.info(\"refund issued\", { refund, card: order.card_number });\n+  res.status(201).json(refund);\n+});\n";

export const SAMPLE_PLANTED: (PlantedIssue & { match: RegExp })[] = [
  { id: "ownership", file: "src/routes/refunds.ts", line: 24, title: "Any signed-in user can refund any order (no ownership check)",
    match: /\bowns?\b|owner|belong|idor|authori[sz]|another (user|customer)|other (users|customers)|any (order|customer)/i },
  { id: "amount", file: "src/routes/refunds.ts", line: 28, title: "Amount check is inverted: refunds above the order total pass, partial refunds are rejected",
    match: /invert|revers|backwards|wrong (direction|comparison)|over-?refund|rejects? (valid )?partial|amount > order\.total/i },
  { id: "sql-injection", file: "src/routes/refunds.ts", line: 32, title: "SQL injection through the refund reason",
    match: /inject|concatenat|interpolat/i },
  { id: "unawaited-refund", file: "src/routes/refunds.ts", line: 38, title: "Payment refund is not awaited: failures are logged and the order is still marked refunded",
    match: /await|fire.and.forget|swallow|without waiting|before .*(provider|payment|refund) (succe|confirm|complet)/i },
  { id: "card-in-logs", file: "src/routes/refunds.ts", line: 43, title: "Card number written to the logs",
    match: /card|pci/i },
];

/** Line distance within which a finding may point at a planted defect (models often cite the line above or below). */
export const LINE_TOLERANCE = 1;

/** Which planted defects a model's findings caught: same file, line within LINE_TOLERANCE, and wording about that defect. */
export function plantedCaught(findings: ReviewFinding[]): Set<string> {
  return new Set(plantedMatches(findings).keys());
}

/** Planted defect id -> title of the finding that was credited with catching it (for checking the matcher). */
export function plantedMatches(findings: ReviewFinding[]): Map<string, string> {
  const caught = new Map<string, string>();
  for (const f of findings) {
    if (f.line == null) continue;
    const text = f.title + " " + f.detail + " " + (f.suggestion ?? "");
    for (const p of SAMPLE_PLANTED) {
      if (caught.has(p.id)) continue;
      if (!f.file.endsWith(p.file) && !p.file.endsWith(f.file)) continue;
      if (Math.abs(f.line - p.line) > LINE_TOLERANCE) continue;
      if (p.match.test(text)) caught.set(p.id, f.line + " " + f.title);
    }
  }
  return caught;
}
