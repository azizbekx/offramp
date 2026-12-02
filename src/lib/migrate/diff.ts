// Owner: agent D (migration). Small line diff + unified diff builder. No model writes diff syntax.
import type { CallSite } from "@/lib/types";

/** Normalise a snippet into lines: CRLF -> LF, drop one trailing empty line. */
export function toLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

const CALL_RE =
  /(\.completions\.create\s*\(|\.responses\.create\s*\(|\.messages\.create\s*\(|ChatCompletion\.create\s*\(|generate_content\s*\(|generateContent\s*\(|\.invoke\s*\(|\.ainvoke\s*\(|\.chat\s*\(|\.complete\s*\()/;

/** Marker the scanner uses to append prompt definitions found elsewhere in the file after the code window. */
const CONTEXT_MARKER = /\n\n--- referenced definition: /;

/** The contiguous code window of the snippet (drops appended "referenced definition" blocks, which are not contiguous file lines). */
export function codeWindow(snippet: string): string {
  const s = snippet.replace(/\r\n?/g, "\n");
  const m = CONTEXT_MARKER.exec(s);
  return m ? s.slice(0, m.index) : s;
}

/**
 * Work out which file line the snippet's first line is (cs.snippet should already be the code window).
 * 1) endLine - line + 1 equals the snippet length -> the snippet starts at `line`.
 * 2) otherwise `line` is taken to be the call line: find the call in the snippet and subtract its index.
 */
export function snippetStartLine(cs: CallSite): { start: number; how: string } {
  const lines = toLines(cs.snippet);
  const line = Math.max(1, Math.floor(cs.line || 1));
  if (cs.endLine && cs.endLine - line + 1 === lines.length) {
    return { start: line, how: "snippet spans lines " + line + "-" + cs.endLine + " (from scanner line/endLine)" };
  }
  // Scanner convention (src/lib/scanner/detect.ts): window starts 12 lines before the call line.
  const scannerStart = Math.max(1, line - 12);
  if (lines.length > line - scannerStart) {
    return { start: scannerStart, how: "snippet starts at line " + scannerStart + " (scanner window: up to 12 lines before the call on line " + line + ")" };
  }
  let idx = lines.findIndex((l) => CALL_RE.test(l));
  if (idx < 0 && cs.model) idx = lines.findIndex((l) => l.includes(cs.model as string));
  if (idx < 0) idx = 0;
  const start = Math.max(1, line - idx);
  return {
    start,
    how: "snippet start line " + start + " inferred by aligning the call on snippet line " + (idx + 1) + " with scanned line " + line,
  };
}

type Op = { t: " " | "-" | "+"; s: string };

/** LCS line diff (snippets are ~30 lines, O(n*m) is fine). */
export function lineDiff(a: string[], b: string[]): Op[] {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops: Op[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: " ", s: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: "-", s: a[i] }); i++; }
    else { ops.push({ t: "+", s: b[j] }); j++; }
  }
  while (i < n) ops.push({ t: "-", s: a[i++] });
  while (j < m) ops.push({ t: "+", s: b[j++] });
  return ops;
}

/**
 * Build a unified diff for one file. The hunk covers only the snippet region (startLine..) and
 * keeps at most `context` unchanged lines before the first and after the last change.
 * Returns "" when nothing changed.
 */
export function unifiedDiff(file: string, oldText: string, newText: string, startLine: number, context = 3): string {
  const a = toLines(oldText), b = toLines(newText);
  const ops = lineDiff(a, b);
  const first = ops.findIndex((o) => o.t !== " ");
  if (first < 0) return "";
  let last = ops.length - 1;
  while (ops[last].t === " ") last--;
  const from = Math.max(0, first - context);
  const to = Math.min(ops.length - 1, last + context);
  // count old/new lines consumed before `from`
  let oldBefore = 0, newBefore = 0;
  for (let k = 0; k < from; k++) { oldBefore++; newBefore++; } // all leading ops before first change are context
  const body = ops.slice(from, to + 1);
  const oldCount = body.filter((o) => o.t !== "+").length;
  const newCount = body.filter((o) => o.t !== "-").length;
  const oldStart = oldCount === 0 ? startLine + oldBefore - 1 : startLine + oldBefore;
  const newStart = newCount === 0 ? startLine + newBefore - 1 : startLine + newBefore;
  const path = file.replace(/^\.?\//, "");
  return [
    "--- a/" + path,
    "+++ b/" + path,
    "@@ -" + oldStart + "," + oldCount + " +" + newStart + "," + newCount + " @@",
    ...body.map((o) => o.t + o.s),
  ].join("\n") + "\n";
}
