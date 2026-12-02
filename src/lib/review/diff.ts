// Unified-diff helpers for code review. No server-only imports (used in the browser too).

/** Hard cap on what one review request may send: the public site spends the owner's Token Factory key. */
export const MAX_DIFF_CHARS = 60_000;

export interface DiffStats { files: string[]; added: number; removed: number }

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

type DiffLine = { kind: "header" | "hunk" | "add" | "del" | "ctx" | "other"; text: string; file: string; newLine?: number };

/** Walks a unified diff using each hunk's line counts, so content lines that look like headers ("-- sql comment") stay content. */
function walk(diff: string): DiffLine[] {
  const out: DiffLine[] = [];
  let file = "", n = 0, oldLeft = 0, newLeft = 0;
  for (const l of diff.replace(/\r\n/g, "\n").split("\n")) {
    const inHunk = oldLeft > 0 || newLeft > 0;
    if (inHunk) {
      if (l.startsWith("+")) { out.push({ kind: "add", text: l, file, newLine: n }); n++; newLeft--; continue; }
      if (l.startsWith("-")) { out.push({ kind: "del", text: l, file }); oldLeft--; continue; }
      if (l.startsWith("\\")) { out.push({ kind: "other", text: l, file }); continue; }
      out.push({ kind: "ctx", text: l, file, newLine: n }); n++; oldLeft--; newLeft--; continue;
    }
    const h = HUNK.exec(l);
    if (h) { n = Number(h[3]); oldLeft = h[2] === undefined ? 1 : Number(h[2]); newLeft = h[4] === undefined ? 1 : Number(h[4]); out.push({ kind: "hunk", text: l, file }); continue; }
    if (l.startsWith("+++ ")) { file = pathOf(l); out.push({ kind: "header", text: l, file }); continue; }
    out.push({ kind: l.startsWith("diff --git") || l.startsWith("--- ") || l.startsWith("index ") ? "header" : "other", text: l, file });
  }
  return out;
}

function pathOf(line: string): string {
  return line.replace(/^\+\+\+ /, "").replace(/^b\//, "").replace(/\t.*$/, "").trim();
}

export function diffStats(diff: string): DiffStats {
  const files: string[] = [];
  let added = 0, removed = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) { const p = pathOf(l); if (p !== "/dev/null") files.push(p); }
    else if (l.startsWith("+") ) added++;
    else if (l.startsWith("-") && !l.startsWith("--- ")) removed++;
  }
  return { files, added, removed };
}

export function looksLikeDiff(text: string): boolean {
  return /^@@ -\d+/m.test(text) && /^\+\+\+ /m.test(text);
}

/** Line numbers (new file) of the lines each file's diff adds. */
export function addedLines(diff: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const d of walk(diff)) {
    if (d.kind === "header" && d.file && !out.has(d.file)) out.set(d.file, new Set());
    if (d.kind === "add" && d.newLine != null) { if (!out.has(d.file)) out.set(d.file, new Set()); out.get(d.file)!.add(d.newLine); }
  }
  return out;
}

/** Splits a multi-file diff and keeps whole files until maxChars, skipping lockfiles and generated files. */
export function capDiff(diff: string, maxChars = MAX_DIFF_CHARS): { diff: string; skipped: string[] } {
  const parts = diff.split(/(?=^diff --git )/m);
  const kept: string[] = [], skipped: string[] = [];
  let size = 0;
  for (const p of parts) {
    const name = /^\+\+\+ b\/(.+)$/m.exec(p)?.[1] ?? /^diff --git a\/\S+ b\/(\S+)/.exec(p)?.[1] ?? "(unknown)";
    const generated = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock|go\.sum|uv\.lock)$|\.min\.(js|css)$|(^|\/)(dist|build|vendor)\//.test(name);
    if (generated || size + p.length > maxChars) { if (p.trim()) skipped.push(name); continue; }
    kept.push(p); size += p.length;
  }
  return { diff: kept.join(""), skipped };
}

/**
 * Rewrites a unified diff so every added or context line carries its line number in the new file.
 * Models miscount lines in raw hunks; with explicit numbers their findings point at the right place.
 *   "+  const x = 1"  ->  "  42 +  const x = 1"     removed lines get no number: "     -  old"
 */
export function annotateDiff(diff: string): string {
  return walk(diff).map((d) =>
    d.kind === "add" || d.kind === "ctx" ? String(d.newLine).padStart(5) + " " + d.text
    : d.kind === "del" ? "      " + d.text
    : d.text).join("\n");
}
