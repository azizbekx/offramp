"use client";
import { useParams } from "next/navigation";
import { currentCallSites, useOfframp } from "@/lib/client/store";
import { EmptyState, LoadingPage } from "@/components/common";
import { CallSiteDetail } from "@/components/call-site-detail";

export default function CallSitePage() {
  const params = useParams<{ id: string }>();
  const s = useOfframp();
  const raw = typeof params?.id === "string" ? params.id : "";
  const id = safeDecode(raw);
  if (!s.hydrated) return <LoadingPage />;
  const c = currentCallSites(s).find((x) => x.callSite.id === id);
  if (!c) return <EmptyState title="Call site not found">This call site is not in the current audit. It may still be running, or the audit was cleared.</EmptyState>;
  return <CallSiteDetail c={c} sample={s.report?.origin === "mock"} />;
}

function safeDecode(x: string) { try { return decodeURIComponent(x); } catch { return x; } }
