// Owner: dashboard UI agent. Number formatting that never prints NaN/undefined. Returns null when there is nothing to show.
import type { Verdict } from "@/lib/types";
import { getOpenModel } from "@/lib/models";

const ok = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

export function fmtUsd(n: number | null | undefined): string | null {
  if (!ok(n)) return null;
  if (n === 0) return "$0";
  const a = Math.abs(n);
  if (a >= 1000) return "$" + Math.round(n).toLocaleString("en-US");
  if (a >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // small values: keep 2 significant digits, e.g. $0.042, $0.00031
  const digits = Math.min(10, Math.max(2, Math.ceil(-Math.log10(a)) + 1));
  return (n < 0 ? "-$" : "$") + a.toFixed(digits).replace(/(\.\d\d\d*?)0+$/, "$1");
}

export function fmtUsdLong(n: number | null | undefined): string | null {
  if (!ok(n)) return null;
  if (Math.abs(n) >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return fmtUsd(n);
}

export function fmtPct(n: number | null | undefined, digits = 0): string | null {
  if (!ok(n)) return null;
  return (n * 100).toFixed(digits) + "%";
}

export function fmtMs(n: number | null | undefined): string | null {
  if (!ok(n)) return null;
  if (n >= 10_000) return (n / 1000).toFixed(0) + " s";
  if (n >= 1000) return (n / 1000).toFixed(1) + " s";
  return Math.round(n) + " ms";
}

export function fmtInt(n: number | null | undefined): string | null {
  if (!ok(n)) return null;
  return Math.round(n).toLocaleString("en-US");
}

export function fmtX(n: number | null | undefined): string | null {
  if (!ok(n)) return null;
  return n.toFixed(1) + "×";
}

export const DASH = "—";
export const orDash = (s: string | null | undefined) => (s == null || s === "" ? DASH : s);

export function modelName(id: string | null | undefined): string {
  if (!id) return DASH;
  return getOpenModel(id)?.name ?? id.split("/").pop() ?? id;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  migrate: "Migrate",
  migrate_with_review: "Migrate with review",
  keep_closed: "Keep closed",
};

export function repoLabel(repo: { owner?: string; repo?: string; url?: string } | null | undefined): string | null {
  if (!repo) return null;
  if (repo.owner && repo.repo) return repo.owner + "/" + repo.repo;
  return repo.url ?? null;
}

export function downloadText(filename: string, text: string, type = "text/plain") {
  const blob = new Blob([text], { type });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "call-site";
}
