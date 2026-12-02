// Checks the hosted /api/run + /api/score path with a closed key (keys read from env, never printed).
import { readFileSync } from "node:fs";
const base = process.argv[2];
const a = JSON.parse(readFileSync("public/demo/audit.json", "utf8"));
for (const [name, keyName, prov] of [["Customer urgency rating", "ANTHROPIC_API_KEY", "anthropic"], ["Refund request extraction", "OPENAI_API_KEY", "openai"]] as const) {
  const s = a.callSites.find((x: any) => x.callSite.name === name);
  const cases = s.cases.slice(0, 3);
  const closedKeys = { [prov]: process.env[keyName] };
  const t0 = Date.now();
  const run = await fetch(base + "/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callSite: s.callSite, cases, modelId: s.callSite.model, closedKeys }) }).then((r) => r.json());
  const outs = run.outputs ?? [];
  console.log(name, "closed run:", (Date.now() - t0) + "ms", outs.map((o: any) => (o.error ? "ERR " + String(o.error).slice(0, 80) : JSON.stringify(o.output).slice(0, 50) + " " + o.latencyMs + "ms $" + o.costUsd.toFixed(6))).join(" | "), run.error ?? "");
  const sc = await fetch(base + "/api/score", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callSite: s.callSite, cases, referenceOutputs: null, candidateOutputs: outs }) }).then((r) => r.json());
  console.log("   scored vs gold:", (sc.scores ?? []).map((x: any) => (x.pass ? "pass" : "FAIL") + "(" + x.method + ")").join(" "), sc.error ?? "");
}