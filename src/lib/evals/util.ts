// Owner: agent B (eval engine). Small helpers shared by the eval modules. No server-only imports (used in the browser too).

/** Run fn over items with at most `limit` in flight. Never rejects: fn must handle its own errors. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Start fn only if time is left, and reject with "timed out" at the deadline (keeps routes under the serverless limit).
 *  Takes a thunk so that nothing is started (and orphaned) once the budget is used up. */
export function withDeadline<T>(fn: () => Promise<T>, deadline: number, label = "request"): Promise<T> {
  const ms = deadline - Date.now();
  if (ms <= 1000) return Promise.reject(new Error(label + " skipped: route time budget used up"));
  const p = fn();
  p.catch(() => { /* handled by the race below; avoid unhandled rejections after a timeout */ });
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([
    p.finally(() => clearTimeout(t)),
    new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(label + " timed out")), ms); }),
  ]);
}

export function errMsg(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}
