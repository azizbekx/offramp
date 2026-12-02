// Owner: agent D (migration). Deterministic OpenAI-SDK rewrite (no LLM) and LLM rewrite for other SDKs.
import type { CallSite } from "@/lib/types";
import { ROLE_MODELS, TOKEN_FACTORY_BASE_URL } from "@/lib/models";
import { chat, parseJsonLoose, stripThink } from "@/lib/llm/tokenfactory";
import { toLines } from "./diff";

export interface RewriteResult { code: string | null; notes: string[]; manual?: string[] }

/** Index of the paren that closes the one at `open`, skipping strings. -1 if unbalanced. */
function matchParen(s: string, open: number): number {
  let depth = 0; let q: string | null = null;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Split on top-level commas. */
function splitArgs(s: string): string[] {
  const out: string[] = []; let depth = 0; let q: string | null = null; let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === "\\") { cur += s[++i] ?? ""; } else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; cur += c; continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    if (c === ")" || c === "]" || c === "}") depth--;
    if (c === "," && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((a) => a.trim()).filter(Boolean);
}

function lineIndentAt(s: string, pos: number): string {
  const ls = s.lastIndexOf("\n", pos - 1) + 1;
  return /^[ \t]*/.exec(s.slice(ls))![0];
}

/** Rebuild an argument list, keeping its single-line or multi-line shape. */
function formatArgs(original: string, args: string[], baseIndent: string): string {
  if (!original.includes("\n")) return args.join(", ");
  const m = /\n([ \t]*)\S/.exec(original);
  const ind = m ? m[1] : baseIndent + "    ";
  return "\n" + args.map((a) => ind + a + ",").join("\n") + "\n" + baseIndent;
}

function swapModel(code: string, model: string | null, target: string): { code: string; swapped: number } {
  if (!model) return { code, swapped: 0 };
  let swapped = 0;
  const esc = model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("([\"'`])" + esc + "\\1", "g");
  const out = code.replace(re, (_m, q: string) => { swapped++; return q + target + q; });
  return { code: out, swapped };
}

/** Deterministic rewrite for the official OpenAI SDK (Python and JS/TS). Returns code null when it cannot be done safely. */
export function rewriteOpenAI(cs: CallSite, target: string): RewriteResult {
  const notes: string[] = []; const manual: string[] = [];
  const py = cs.language === "python";
  let code = cs.snippet.replace(/\r\n?/g, "\n");
  if (cs.taskType === "embedding" || /\.embeddings\.create\s*\(/.test(code)) {
    return { code: null, notes: ["Embedding call: switching it needs an open embedding model and re-indexing stored vectors; not patched automatically."], manual: ["Pick an embedding model on Token Factory and re-embed existing vectors; chat models cannot replace an embedding call."] };
  }
  if (/\.responses\.create\s*\(/.test(code)) {
    return { code: null, notes: ["OpenAI Responses API call (client.responses.create): Token Factory is used through chat.completions, so this call has to be rewritten to client.chat.completions.create; not patched automatically."], manual: ["Rewrite client.responses.create(...) as client.chat.completions.create(model, messages) and read choices[0].message.content."] };
  }
  if (py && /\bopenai\.(ChatCompletion|Completion)\.create\s*\(/.test(code) && !/\bOpenAI\s*\(/.test(code)) {
    return { code: null, notes: ["Legacy module-level openai.ChatCompletion API (openai<1.0) detected; not rewritten deterministically."] };
  }
  const ctorRe = py ? /\b(?:Async)?OpenAI\s*\(/g : /\bnew\s+(?:OpenAI|AsyncOpenAI)\s*\(/g;
  let ctorCount = 0;
  // Rewrite constructors from the end so earlier offsets stay valid.
  const hits: number[] = [];
  for (let m = ctorRe.exec(code); m; m = ctorRe.exec(code)) hits.push(m.index + m[0].length - 1);
  for (const open of hits.reverse()) {
    const close = matchParen(code, open);
    if (close < 0) { manual.push("Client constructor is cut off by the end of the snippet; set its base URL and API key by hand."); continue; }
    const inner = code.slice(open + 1, close);
    const indent = lineIndentAt(code, open);
    let replacement: string | null = null;
    if (py) {
      const kept = splitArgs(inner).filter((a) => !/^(api_key|base_url)\s*=/.test(a));
      const args = ['base_url="' + TOKEN_FACTORY_BASE_URL + '"', 'api_key=os.environ["NEBIUS_API_KEY"]', ...kept];
      replacement = formatArgs(inner, args, indent);
    } else {
      const t = inner.trim();
      if (t === "") {
        replacement = "{ baseURL: \"" + TOKEN_FACTORY_BASE_URL + "\", apiKey: process.env.NEBIUS_API_KEY }";
      } else if (t.startsWith("{") && t.endsWith("}")) {
        const objInner = t.slice(1, -1);
        const kept = splitArgs(objInner).filter((a) => !/^(apiKey|baseURL|["']?(apiKey|baseURL)["']?)\s*:/.test(a) && !/^(apiKey|baseURL)$/.test(a));
        const props = ['baseURL: "' + TOKEN_FACTORY_BASE_URL + '"', "apiKey: process.env.NEBIUS_API_KEY", ...kept];
        replacement = objInner.includes("\n") ? "{" + formatArgs(objInner, props, indent) + "}" : "{ " + props.join(", ") + " }";
      } else {
        manual.push("Client is built from a variable (new OpenAI(" + t + ")); set baseURL and apiKey on that options object by hand.");
      }
    }
    if (replacement !== null) { code = code.slice(0, open + 1) + replacement + code.slice(close); ctorCount++; }
  }
  // Client built outside the snippet: give this one call its own Token Factory client, so the patch is complete on its own.
  let localSwap = false;
  if (ctorCount === 0 && manual.length === 0) {
    const call = /([A-Za-z_][\w.]*)\.chat\.completions\.create\s*\(/.exec(code);
    const open = call ? call.index + call[0].length - 1 : -1;
    const close = call ? matchParen(code, open) : -1;
    if (call && close > 0) {
      const ls = code.lastIndexOf("\n", call.index - 1) + 1;
      const indent = lineIndentAt(code, call.index);
      const ctor = py
        ? indent + 'nebius = OpenAI(base_url="' + TOKEN_FACTORY_BASE_URL + '", api_key=os.environ["NEBIUS_API_KEY"])\n'
        : indent + 'const nebius = new OpenAI({ baseURL: "' + TOKEN_FACTORY_BASE_URL + '", apiKey: process.env.NEBIUS_API_KEY });\n';
      let was: string | null = null;
      const inner = code.slice(open + 1, close).replace(py ? /(\bmodel\s*=\s*)([^,\n)]+)/ : /(\bmodel\s*:\s*)([^,\n}]+)/, (_m, a: string, b: string) => { was = b.trim(); return a + JSON.stringify(target); });
      if (was !== null) {
        code = code.slice(0, ls) + ctor + code.slice(ls, call.index) + "nebius" + code.slice(call.index + call[1].length, open + 1) + inner + code.slice(close);
        localSwap = true;
        notes.push("This call now uses its own client (nebius) pointed at Token Factory; the shared client (" + call[1] + ") and every other call that uses it are untouched.");
        notes.push("The model argument was " + was + (cs.model && was !== JSON.stringify(cs.model) ? " (" + cs.model + ")" : "") + "; it is now the literal \"" + target + "\".");
        notes.push(py ? "OpenAI and os must be imported in " + cs.file + " (add 'import os' if it is missing)." : "OpenAI must be imported in " + cs.file + " (it is, if the shared client is built there).");
      }
    }
  }
  if (ctorCount === 0 && manual.length === 0 && !localSwap) {
    manual.push(
      "The OpenAI client is created outside the scanned snippet. Point that client at Token Factory (" +
      (py ? 'base_url="' + TOKEN_FACTORY_BASE_URL + '", api_key=os.environ["NEBIUS_API_KEY"]' : 'baseURL: "' + TOKEN_FACTORY_BASE_URL + '", apiKey: process.env.NEBIUS_API_KEY') +
      "), or this call will send an open-model id to OpenAI and fail.",
    );
  }
  const sw = swapModel(code, cs.model, target);
  code = sw.code;
  if (localSwap) { /* model already set inside the call */ }
  else if (!cs.model) manual.push("The model is chosen dynamically (no string literal found); set it to \"" + target + "\" where it is defined.");
  else if (sw.swapped === 0) manual.push("Model literal \"" + cs.model + "\" was not found in the snippet; set the model to \"" + target + "\" where it is defined.");
  if (py && ctorCount > 0 && !/^\s*import\s+os\b|^\s*import\s+[\w., ]*\bos\b|^\s*from\s+os\s+import/m.test(code)) {
    const lines = code.split("\n");
    const imp = lines.findIndex((l) => /^(import|from)\s+\w/.test(l));
    if (imp >= 0) { lines.splice(imp, 0, "import os"); code = lines.join("\n"); }
    else notes.push("Add `import os` at the top of " + cs.file + " if it is not already imported (the patch uses os.environ).");
  }
  return { code, notes, manual };
}

function stripFences(t: string): string {
  const m = /```[\w+-]*\n([\s\S]*?)```/.exec(t);
  if (m) return m[1];
  return t.replace(/^```[\w+-]*\n?/, "").replace(/```\s*$/, "");
}

function minIndent(lines: string[]): number {
  const ind = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)![0].length);
  return ind.length ? Math.min(...ind) : 0;
}

/** Ask ROLE_MODELS.patchWriter to rewrite only the snippet to the OpenAI-compatible client. Never throws. */
export async function rewriteWithLLM(cs: CallSite, target: string, deadlineMs = 40_000): Promise<RewriteResult> {
  const lang = cs.language === "python" ? "Python" : cs.language === "other" ? "the same language" : "TypeScript/JavaScript";
  const client = cs.language === "python"
    ? 'from openai import OpenAI\nclient = OpenAI(base_url="' + TOKEN_FACTORY_BASE_URL + '", api_key=os.environ["NEBIUS_API_KEY"])\nresp = client.chat.completions.create(model="' + target + '", messages=[...], max_tokens=...)\ntext = resp.choices[0].message.content'
    : 'import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "' + TOKEN_FACTORY_BASE_URL + '", apiKey: process.env.NEBIUS_API_KEY });\nconst resp = await client.chat.completions.create({ model: "' + target + '", messages: [...], max_tokens: ... });\nconst text = resp.choices[0].message.content;';
  const prompt = [
    "Rewrite this " + lang + " code snippet (SDK: " + cs.sdk + ") so the model call goes through the OpenAI SDK pointed at an OpenAI-compatible endpoint.",
    "Rules:",
    "- Use exactly this base URL: " + TOKEN_FACTORY_BASE_URL,
    "- API key from the NEBIUS_API_KEY environment variable.",
    '- model must be exactly "' + target + '".',
    "- Map the system prompt to a {role: system} message; keep the prompts, variables and max tokens; always set max_tokens.",
    "- Convert response access to the OpenAI shape (e.g. .content[0].text or .text -> .choices[0].message.content).",
    "- Replace the old SDK import/client lines inside the snippet with the OpenAI ones. Keep every unrelated line identical, same order, same indentation.",
    "- If the client is not created inside the snippet, create it on the line directly above the call, at the call's indentation. Do not add import lines.",
    "- Do not add explanations or comments about the change. Return ONLY the full rewritten snippet in one fenced code block.",
    "Target shape:",
    "```\n" + client + "\n```",
    "Snippet:",
    "```\n" + cs.snippet + "\n```",
  ].join("\n");
  let text: string;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call = chat({ model: ROLE_MODELS.patchWriter, messages: [{ role: "user", content: prompt }], maxTokens: 4000, temperature: 0, timeoutMs: 30_000, disableThinking: true });
    const timeout = new Promise<never>((_r, rej) => { timer = setTimeout(() => rej(new Error("patch writer deadline (" + deadlineMs + " ms) exceeded")), deadlineMs); });
    text = (await Promise.race([call, timeout])).text;
  } catch (e) {
    return { code: null, notes: ["Automatic rewrite failed: " + (e instanceof Error ? e.message : String(e))] };
  } finally {
    if (timer) clearTimeout(timer);
  }
  const t = stripThink(text);
  const j = parseJsonLoose<{ code?: string }>(t);
  let code = j && typeof j === "object" && typeof j.code === "string" ? j.code : stripFences(t);
  code = code.replace(/\r\n?/g, "\n").replace(/^\n+/, "").replace(/\s+$/, "");
  if (!code.includes(target) || !code.includes(TOKEN_FACTORY_BASE_URL)) {
    return { code: null, notes: ["The patch writer's rewrite did not contain the target model id and the Token Factory base URL, so it was discarded."] };
  }
  // Lines added above the snippet's first line would land wherever the snippet happens to start (possibly mid-expression).
  // Imports become a note; a client constructor moves to the line directly above the call.
  const hoisted: string[] = [];
  {
    const firstOrig = toLines(cs.snippet).find((l) => l.trim());
    const cl = code.split("\n");
    const at = firstOrig ? cl.findIndex((l) => l.trim() === firstOrig.trim()) : -1;
    if (at > 0) {
      const head = cl.slice(0, at).filter((l) => l.trim());
      const isImport = (l: string) => /^\s*(import|from)\s/.test(l);
      const rest = head.filter((l) => !isImport(l));
      const body = cl.slice(at);
      const ci = body.findIndex((l) => /\.chat\.completions\.create\s*\(/.test(l));
      if (!rest.length || ci >= 0) {
        if (rest.length) { const ind = /^[ \t]*/.exec(body[ci])![0]; body.splice(ci, 0, ...rest.map((l) => ind + l.trim())); }
        code = body.join("\n");
        hoisted.push(...head.filter(isImport).map((l) => l.trim()));
      }
    }
  }
  const origLines = toLines(cs.snippet);
  const newLines = code.split("\n");
  const oi = minIndent(origLines), ni = minIndent(newLines);
  if (oi > ni) {
    const pad = (/^[ \t]*/.exec(origLines.find((l) => l.trim() && /^[ \t]*/.exec(l)![0].length === oi) ?? "")![0]).slice(0, oi - ni);
    code = newLines.map((l) => (l.trim() ? pad + l : l)).join("\n");
  }
  const notes: string[] = [];
  if (hoisted.length) notes.push("Add at the top of " + cs.file + ": " + hoisted.join(" ; "));
  else if (/\bOpenAI\s*\(/.test(code) && !/import\s+OpenAI|from\s+openai\s+import/.test(code)) notes.push("Add at the top of " + cs.file + ": " + (cs.language === "python" ? "from openai import OpenAI" : 'import OpenAI from "openai";'));
  if (/\bOpenAI\s*\(/.test(code) && !/\b(Anthropic|AsyncAnthropic|GenerativeModel|Client|ChatAnthropic|ChatOpenAI|ChatGoogleGenerativeAI|OpenAI|AzureOpenAI)\s*\(/.test(cs.snippet)) {
    notes.push("The original client and SDK import live outside the scanned snippet; the patch creates an OpenAI client inside it. Remove the old client/import if nothing else uses them.");
  }
  if (cs.language === "python" && /\bos\./.test(code) && !/^\s*import\s+os\b|^\s*import\s+[\w., ]*\bos\b|^\s*from\s+os\s+import/m.test(code)) {
    notes.push("Add `import os` at the top of " + cs.file + " if it is not already imported (the rewrite uses os.environ).");
  }
  return {
    code,
    notes: [...notes, "Rewritten by " + ROLE_MODELS.patchWriter + " (LLM). Check the request parameters and response handling carefully."],
  };
}
