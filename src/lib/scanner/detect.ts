// Owner: agent A (scanner). Static detection (no LLM) of closed-model call sites.
import type { CallSite, Provider } from "@/lib/types";

export interface Hit {
  file: string;
  line: number;            // 1-based line of the call expression
  endLine: number;         // last line of the call expression
  language: CallSite["language"];
  provider: Provider;
  sdk: string;
  model: string | null;
  snippet: string;
  callKind: string;        // e.g. "chat.completions.create"
  region: string;          // text of the call expression itself
  hasPromptContext: boolean;
  isTest: boolean;
  isEmbedding: boolean;
}

const Q = "[\"'\\x60]";      // any quote char
const NQ = "[^\"'\\x60\\n]";  // non-quote char

export function languageOf(path: string): CallSite["language"] {
  const p = path.toLowerCase();
  if (p.endsWith(".py") || p.endsWith(".ipynb")) return "python";
  if (p.endsWith(".ts") || p.endsWith(".tsx")) return "typescript";
  if (p.endsWith(".js") || p.endsWith(".jsx") || p.endsWith(".mjs")) return "javascript";
  return "other";
}

interface Signals {
  openai: boolean; azure: boolean; anthropic: boolean; google: boolean;
  langchain: string | null;       // langchain chat class family present
  litellm: boolean; vercelAi: boolean; vercelProviders: string[];
  customBaseUrl: boolean;
}

function signals(t: string): Signals {
  const has = (re: RegExp) => re.test(t);
  const vercelProviders: string[] = [];
  for (const m of t.matchAll(/["']@ai-sdk\/(openai|anthropic|google|google-vertex|azure|mistral|cohere)["']/g)) vercelProviders.push(m[1]);
  let langchain: string | null = null;
  if (has(/langchain|@langchain\//)) {
    if (has(/\bAzureChatOpenAI\b/)) langchain = "azure-openai";
    else if (has(/\bChatOpenAI\b/)) langchain = "openai";
    else if (has(/\bChatAnthropic\b/)) langchain = "anthropic";
    else if (has(/\bChat(GoogleGenerativeAI|VertexAI)\b/)) langchain = "google";
  }
  // base_url / baseURL pointing at a non-closed host means the OpenAI SDK is used against another provider
  let customBaseUrl = false;
  for (const m of t.matchAll(/\b(?:base_url|baseURL|api_base|baseUrl)\s*[:=]\s*["']([^"']+)["']/g)) {
    if (!/openai\.com|azure|anthropic\.com|googleapis\.com/i.test(m[1])) customBaseUrl = true;
  }
  return {
    openai: has(/^\s*(from\s+openai\b|import\s+openai\b)|from\s+["']openai["']|require\(\s*["']openai["']\s*\)|github\.com\/(openai\/openai-go|sashabaranov\/go-openai)|\bcom\.openai\b|require\s+["']openai["']|OpenAI::Client|\bnew\s+OpenAI\s*\(|\bOpenAI\s*\(/m),
    azure: has(/\bAzureOpenAI\b|@azure\/openai|openai\.azure\.com|azure_endpoint|AZURE_OPENAI/),
    anthropic: has(/^\s*(from\s+anthropic\b|import\s+anthropic\b)|["']@anthropic-ai\/sdk["']|anthropic-sdk-go|\bcom\.anthropic\b|Anthropic::Client|require\s+["']anthropic["']|\bnew\s+Anthropic\s*\(|\bAnthropic\s*\(/m),
    google: has(/google\.generativeai|from\s+google\s+import\s+genai|google\.genai|@google\/generative-ai|@google\/genai|\bvertexai\b|cloud\.google\.com\/go\/vertexai|google\.golang\.org\/genai|GoogleGenerativeAI\b/),
    langchain,
    litellm: has(/^\s*(import\s+litellm|from\s+litellm\b)/m),
    vercelAi: has(/from\s+["']ai["']|require\(\s*["']ai["']\s*\)/),
    vercelProviders,
    customBaseUrl,
  };
}

interface Pattern { re: RegExp; kind: string; resolve: (s: Signals) => { provider: Provider; sdk: string } | null; embedding?: boolean }

const openaiish = (s: Signals): { provider: Provider; sdk: string } | null =>
  s.azure ? { provider: "azure-openai", sdk: "openai (azure)" } : { provider: "openai", sdk: "openai" };

const PATTERNS: Pattern[] = [
  { re: /\.chat\.completions\.(create|parse|stream)\s*\(|\bChatCompletion\.a?create\s*\(/, kind: "chat.completions.create", resolve: openaiish },
  { re: /\.responses\.(create|parse|stream)\s*\(/, kind: "responses.create", resolve: (s) => (s.openai || s.azure ? openaiish(s) : null) },
  { re: /\.embeddings\.create\s*\(|\bEmbedding\.create\s*\(/, kind: "embeddings.create", embedding: true, resolve: (s) => (s.openai || s.azure ? openaiish(s) : null) },
  { re: /(?<!chat)\.completions\.create\s*\(|\bopenai\.Completion\.create\s*\(/, kind: "completions.create", resolve: (s) => (s.openai || s.azure ? openaiish(s) : null) },
  { re: /\.messages\.(create|stream|parse)\s*\(/, kind: "messages.create", resolve: (s) => (s.anthropic ? { provider: "anthropic", sdk: "anthropic" } : null) },
  { re: /\.(generate_content|generate_content_async|generateContent|generateContentStream|generate_content_stream)\s*\(/, kind: "generateContent", resolve: (s) => (s.google ? { provider: "google", sdk: "google genai" } : null) },
  { re: /\b(generateText|generateObject|streamText|streamObject)\s*\(/, kind: "ai-sdk", resolve: (s) => (s.vercelAi ? { provider: "other", sdk: "ai (vercel)" } : null) },
  { re: /\.(invoke|ainvoke|stream|astream|batch|abatch)\s*\(/, kind: "langchain.invoke", resolve: (s) => (s.langchain ? { provider: s.langchain as Provider, sdk: "langchain" } : null) },
  { re: /\blitellm\.a?completion\s*\(|^(?!.*\bdef\b).*(?<![.\w])a?completion\s*\(\s*(model\s*=|\n|$)/, kind: "litellm.completion", resolve: (s) => (s.litellm ? { provider: "other", sdk: "litellm" } : null) },
  // Go / Java / Ruby SDKs
  { re: /\.Chat\.Completions\.New\s*\(|\.CreateChatCompletion(Stream)?\s*\(/, kind: "chat.completions.create", resolve: openaiish },
  { re: /\.chat\(\)\s*\.completions\(\)\s*\.create\s*\(/, kind: "chat.completions.create", resolve: openaiish },
  { re: /\.Messages\.New\s*\(|\.messages\(\)\s*\.create\s*\(/, kind: "messages.create", resolve: (s) => (s.anthropic ? { provider: "anthropic", sdk: "anthropic" } : null) },
  { re: /\.GenerateContent\s*\(/, kind: "generateContent", resolve: (s) => (s.google ? { provider: "google", sdk: "google genai" } : null) },
  { re: /\.chat\(\s*parameters:/, kind: "chat.completions.create", resolve: (s) => (s.openai ? { provider: "openai", sdk: "ruby-openai" } : null) },
];

const RAW_HOSTS: { re: RegExp; provider: Provider }[] = [
  { re: /api\.openai\.com/, provider: "openai" },
  { re: /api\.anthropic\.com/, provider: "anthropic" },
  { re: /generativelanguage\.googleapis\.com/, provider: "google" },
  { re: /[\w-]+\.openai\.azure\.com/, provider: "azure-openai" },
];
const HTTP_CALL = /\b(fetch|axios(\.\w+)?|requests\.(post|request)|httpx\.(post|request|AsyncClient)|\.post|got(\.post)?|ky\.post|http\.NewRequest|urlopen|HttpRequest)\s*\(/;

function isCommentLine(l: string): boolean {
  const t = l.trim();
  return t.startsWith("#") || t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
}

/** Marks lines inside Python docstrings / triple-quoted strings and JS block comments. */
function commentMask(lines: string[], language: CallSite["language"]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (language === "python") {
      const n = (l.match(/"""|'''/g) || []).length;
      if (inside) mask[i] = true;
      if (n % 2 === 1) { if (!inside) mask[i] = !/=\s*[rfbu]?("""|''')/i.test(l) ? true : false; inside = !inside; }
    } else {
      if (inside) { mask[i] = true; if (l.includes("*/")) inside = false; continue; }
      const s = l.indexOf("/*");
      if (s >= 0 && l.indexOf("*/", s + 2) < 0) { inside = true; mask[i] = l.slice(0, s).trim() === ""; }
    }
  }
  return mask;
}

/** True if position idx on the line is after a line comment marker or inside a simple string literal. */
function inlineCommentOrString(l: string, idx: number): boolean {
  const pre = l.slice(0, idx);
  if (/(^|\s)(#|\/\/)/.test(pre)) return true;
  const dq = (pre.match(/(?<!\\)"/g) || []).length, sq = (pre.match(/(?<!\\)'/g) || []).length, bt = (pre.match(/\x60/g) || []).length;
  return dq % 2 === 1 || sq % 2 === 1 || bt % 2 === 1;
}

/** Find the end line (0-based index) of the call starting at lines[i], col. */
function callEnd(lines: string[], i: number, col: number): number {
  let depth = 0, started = false;
  for (let k = i; k < Math.min(lines.length, i + 80); k++) {
    const l = k === i ? lines[k].slice(col) : lines[k];
    for (const c of l) {
      if (c === "(") { depth++; started = true; }
      else if (c === ")") { depth--; if (started && depth <= 0) return k; }
    }
  }
  return Math.min(lines.length - 1, i + 20);
}

function modelProvider(model: string): Provider | null {
  const m = model.toLowerCase();
  if (m.startsWith("azure/")) return "azure-openai";
  if (/claude|anthropic/.test(m)) return "anthropic";
  if (/gemini|google|vertex/.test(m)) return "google";
  if (/^(openai\/)?(gpt|o1|o3|o4|chatgpt|text-embedding|davinci|text-davinci)/.test(m)) return "openai";
  if (/mistral/.test(m)) return "mistral";
  if (/command|cohere/.test(m)) return "cohere";
  return null;
}

function lookupConst(text: string, ident: string): string | null {
  const name = ident.split(".").pop() || ident;
  if (!/^\w+$/.test(name)) return null;
  const re = new RegExp("(?:^|\\n)[ \\t]*(?:export\\s+)?(?:const|let|var|final|static|private|public)?\\s*(?:[\\w<>]+\\s+)?" + name + "\\s*(?::\\s*[\\w\\[\\]|<>\" ]+)?\\s*:?=\\s*(?:os\\.(?:getenv|environ\\.get)\\(\\s*[\"'][^\"']*[\"']\\s*,\\s*|process\\.env\\.\\w+\\s*(?:\\?\\?|\\|\\|)\\s*)?" + Q + "(" + NQ + "{2,100})" + Q);
  const m = text.match(re);
  return m ? m[1] : null;
}

function findModel(region: string, fileText: string, kind: string, sig: Signals): { model: string | null; provider?: Provider } {
  // Vercel AI SDK provider call: openai("gpt-4o"), anthropic('claude-3-5-sonnet'), google("gemini-1.5-pro")
  const v = region.match(new RegExp("\\b(openai|anthropic|google|azure|vertex|mistral|cohere)(?:\\.\\w+)?\\(\\s*" + Q + "(" + NQ + "+)" + Q));
  if (v) {
    const map: Record<string, Provider> = { openai: "openai", anthropic: "anthropic", google: "google", vertex: "google", azure: "azure-openai", mistral: "mistral", cohere: "cohere" };
    return { model: v[2], provider: map[v[1]] };
  }
  const lit = region.match(new RegExp("\\b(?:model|model_name|modelName|Model)\\s*[:=]\\s*(?:openai\\.F\\()?" + Q + "(" + NQ + "{2,100})" + Q));
  if (lit) return { model: lit[1] };
  const env = region.match(new RegExp("\\bmodel\\s*[:=]\\s*(?:os\\.(?:getenv|environ\\.get)\\(\\s*[\"'][^\"']*[\"']\\s*,\\s*|process\\.env\\.\\w+\\s*(?:\\?\\?|\\|\\|)\\s*)" + Q + "(" + NQ + "{2,100})" + Q));
  if (env) return { model: env[1] };
  const id = region.match(/\b(?:model|model_name|modelName)\s*[:=]\s*([A-Za-z_][\w.]*)/);
  if (id && !/^(None|null|undefined|model)$/.test(id[1])) { const c = lookupConst(fileText, id[1]); if (c) return { model: c }; }
  if (/^\s*model\s*,/m.test(region) || /[{,]\s*model\s*[,}]/.test(region)) { const c = lookupConst(fileText, "model"); if (c) return { model: c }; }
  // model set on a client/constructor elsewhere in the file
  if (kind === "langchain.invoke" || kind === "generateContent") {
    const ctor = fileText.match(new RegExp("(?:Chat(?:OpenAI|Anthropic|GoogleGenerativeAI|VertexAI)|AzureChatOpenAI|GenerativeModel|getGenerativeModel)\\s*\\(\\s*\\{?[^)]*?\\b(?:model|model_name|modelName)?\\s*[:=]?\\s*" + Q + "(" + NQ + "{2,100})" + Q));
    if (ctor) return { model: ctor[1] };
  }
  void sig;
  return { model: null };
}

const PROMPTISH = /prompt|system|instruction|template|messages|schema|labels|categories|format|persona|rules|examples/i;

/** Lines [start, end) of a definition starting at index i. */
function definitionBlock(lines: string[], i: number): [number, number] {
  const first = lines[i];
  const indent = first.match(/^\s*/)?.[0].length ?? 0;
  if (/^\s*(async\s+)?(def|function|export\s+(async\s+)?function)\b/.test(first) || /=\s*(async\s*)?\([^)]*\)\s*=>/.test(first)) {
    if (/^\s*(async\s+)?def\b/.test(first)) {
      let k = i + 1;
      while (k < lines.length && k < i + 40 && (lines[k].trim() === "" || (lines[k].match(/^\s*/)?.[0].length ?? 0) > indent)) k++;
      return [i, k];
    }
  }
  // assignment or JS function: balance triple quotes, backticks and brackets
  let depth = 0, triple = 0, tick = 0;
  for (let k = i; k < Math.min(lines.length, i + 60); k++) {
    const l = lines[k];
    triple += (l.match(/"""|'''/g) || []).length;
    tick += (l.match(/\x60/g) || []).length;
    for (const c of l.replace(/"""|'''/g, "")) { if ("([{".includes(c)) depth++; else if (")]}".includes(c)) depth--; }
    if (triple % 2 === 0 && tick % 2 === 0 && depth <= 0 && !/[,(\[{+\\]\s*$/.test(l)) return [i, k + 1];
  }
  return [i, Math.min(lines.length, i + 30)];
}

function promptContext(lines: string[], winStart: number, winEnd: number): string[] {
  const win = lines.slice(winStart, winEnd).join("\n");
  const idents = new Set<string>();
  for (const m of win.matchAll(/\b([A-Za-z_]\w{2,})\b/g)) idents.add(m[1]);
  const defs: { name: string; start: number; end: number; score: number }[] = [];
  for (const name of idents) {
    if (/^(self|this|const|let|var|def|return|import|from|await|async|function|model|client|messages|content|role|true|false|None|null|print|response)$/.test(name) && !PROMPTISH.test(name)) continue;
    const re = new RegExp("^\\s*(?:export\\s+)?(?:(?:const|let|var)\\s+|(?:async\\s+)?def\\s+|(?:async\\s+)?function\\s+)?" + name + "\\s*(?:[:(][^=]*)?=?");
    for (let k = 0; k < lines.length; k++) {
      if (k >= winStart && k < winEnd) continue;
      const l = lines[k];
      if (!re.test(l)) continue;
      const isDef = new RegExp("^\\s*(?:export\\s+)?(?:(?:const|let|var)\\s+" + name + "\\b|(?:async\\s+)?def\\s+" + name + "\\s*\\(|(?:async\\s+)?function\\s+" + name + "\\s*\\(|" + name + "\\s*(?::[^=]+)?=(?!=))").test(l);
      if (!isDef) continue;
      const [s, e] = definitionBlock(lines, k);
      const body = lines.slice(s, e).join("\n");
      const score = (PROMPTISH.test(name) ? 3 : 0) + (/"""|'''|\x60|"role"|role:/.test(body) ? 2 : 0) + (/^[A-Z_]+$/.test(name) ? 1 : 0) + (e - s > 2 ? 1 : 0);
      if (score >= 2) defs.push({ name, start: s, end: e, score });
      break;
    }
  }
  defs.sort((a, b) => b.score - a.score);
  const out: string[] = [];
  let total = 0;
  for (const d of defs.slice(0, 4)) {
    const len = Math.min(d.end - d.start, 40);
    if (total + len > 90) break;
    total += len;
    out.push("--- referenced definition: " + d.name + " (line " + (d.start + 1) + ") ---\n" + lines.slice(d.start, d.start + len).join("\n"));
  }
  return out;
}

const TEST_RE = /(^|\/)(tests?|__tests__|spec|specs|examples?|samples?|fixtures?)\/|[._-](test|spec)\.\w+$|(^|\/)test_[^/]*$/i;

export function detectFile(path: string, text: string): Hit[] {
  const sig = signals(text);
  const lines = text.split(/\r?\n/);
  const language = languageOf(path);
  const isTest = TEST_RE.test(path);
  const found: { i: number; col: number; kind: string; provider: Provider; sdk: string; embedding: boolean }[] = [];
  const seen = new Set<number>();
  const inComment = commentMask(lines, language);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.length > 2000 || inComment[i] || isCommentLine(l)) continue;
    for (const p of PATTERNS) {
      const m = p.re.exec(l);
      if (!m) continue;
      if (inlineCommentOrString(l, m.index)) continue;
      const r = p.resolve(sig);
      if (!r) continue;
      // one hit per call expression; branches calling the same API a few lines apart count once
      const prev = found[found.length - 1];
      if (prev && prev.kind === p.kind && i - prev.i <= 6) break;
      if (!seen.has(i)) { seen.add(i); found.push({ i, col: m.index, kind: p.kind, provider: r.provider, sdk: r.sdk, embedding: !!p.embedding }); }
      break;
    }
  }
  // Raw HTTP calls to closed-model endpoints (only when no SDK call was found in the file)
  if (found.length === 0) {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (isCommentLine(l) || inComment[i]) continue;
      const host = RAW_HOSTS.find((h) => h.re.test(l));
      if (!host) continue;
      let at = -1;
      if (HTTP_CALL.test(l)) at = i;
      if (!HTTP_CALL.test(l)) {
        const asg = l.match(/^\s*(?:export\s+)?(?:const|let|var)?\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=/);
        if (asg) {
          const name = asg[1];
          const use = lines.findIndex((x, k) => k !== i && HTTP_CALL.test(x) && new RegExp("\\b" + name + "\\b").test(x));
          if (use >= 0) at = use;
        }
        if (at < 0) {
          // URL inside a call spanning several lines: look back a few lines for the HTTP call
          for (let k = i - 1; k >= Math.max(0, i - 4); k--) if (HTTP_CALL.test(lines[k])) { at = k; break; }
        }
      }
      if (at < 0 || seen.has(at)) continue; // a URL that is never used in an HTTP call is configuration, not a call site
      seen.add(at);
      const m = HTTP_CALL.exec(lines[at]);
      found.push({ i: at, col: m ? m.index : 0, kind: "http", provider: host.provider, sdk: "raw http", embedding: /embeddings/.test(l) });
    }
  }
  const hits: Hit[] = [];
  for (const f of found) {
    const end = callEnd(lines, f.i, f.col);
    const region = lines.slice(f.i, end + 1).join("\n");
    const mm = findModel(region, text, f.kind, sig);
    let provider = f.provider;
    let sdk = f.sdk;
    if (f.kind === "ai-sdk") {
      sdk = "ai (vercel)" + (sig.vercelProviders.length ? " + @ai-sdk/" + sig.vercelProviders[0] : "");
      provider = mm.provider ?? (sig.vercelProviders[0] === "anthropic" ? "anthropic" : sig.vercelProviders[0] === "google" || sig.vercelProviders[0] === "google-vertex" ? "google" : sig.vercelProviders[0] === "azure" ? "azure-openai" : sig.vercelProviders[0] === "openai" ? "openai" : "other");
    }
    if ((provider === "other" || f.kind === "http") && mm.model) provider = modelProvider(mm.model) ?? provider;
    if ((provider === "openai") && sig.customBaseUrl && f.kind !== "http") { provider = "other"; sdk += " (custom base_url)"; }
    const winStart = Math.max(0, f.i - 12);
    const winEnd = Math.min(lines.length, Math.min(Math.max(end + 6, f.i + 18), f.i + 45));
    const ctx = promptContext(lines, winStart, winEnd);
    const snippet = lines.slice(winStart, winEnd).join("\n") + (ctx.length ? "\n\n" + ctx.join("\n\n") : "");
    hits.push({
      file: path, line: f.i + 1, endLine: end + 1, language, provider, sdk, model: mm.model, snippet,
      callKind: f.kind, region: region.slice(0, 4000), hasPromptContext: ctx.length > 0 || /"""|\x60|role["']?\s*:/.test(lines.slice(winStart, winEnd).join("\n")),
      isTest, isEmbedding: f.embedding,
    });
  }
  return hits;
}

export function detectAll(files: Record<string, string>): { hits: Hit[]; filesWithHits: number } {
  const hits: Hit[] = [];
  let filesWithHits = 0;
  for (const [path, text] of Object.entries(files)) {
    if (!text || !/openai|anthropic|genai|generativeai|generativelanguage|langchain|litellm|ai-sdk|from ["']ai["']|vertexai|Anthropic|OpenAI/.test(text)) continue;
    try {
      const h = detectFile(path, text);
      if (h.length) { filesWithHits++; hits.push(...h); }
    } catch { /* never let one file break the scan */ }
  }
  return { hits, filesWithHits };
}
