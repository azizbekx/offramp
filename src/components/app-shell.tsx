"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plug, Columns2, LayoutDashboard, GitPullRequestArrow, Boxes, ScanSearch, Loader2, FolderGit2, ChevronRight, ArrowDownRight } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, SidebarFooter, SidebarGroupLabel,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { OriginBadge } from "@/components/verdict-badge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { hydrateFromSession, useOfframp } from "@/lib/client/store";
import { repoLabel } from "@/components/format";

const NAV = [
  { href: "/", label: "Connect", icon: Plug },
  { href: "/compare", label: "Compare a task", icon: Columns2 },
  { href: "/review", label: "Code review", icon: ScanSearch },
  { href: "/audit", label: "Audit overview", icon: LayoutDashboard },
  { href: "/migrate", label: "Migration plan", icon: GitPullRequestArrow },
  { href: "/models", label: "Model catalogue", icon: Boxes },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const s = useOfframp();
  React.useEffect(() => { hydrateFromSession(); }, []);
  const repo = repoLabel(s.report?.scan?.repo ?? s.scan?.repo);
  const busy = s.status === "scanning" || s.status === "running";

  const page = pageTitle(pathname);

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar variant="inset" collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" render={<Link href="/" />}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground"><ArrowDownRight className="size-4" /></span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate font-semibold">Offramp</span>
                    <span className="truncate text-[13px] text-muted-foreground">Closed → open models</span>
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            {groupNav(NAV).map((grp) => (
              <SidebarGroup key={grp.label}>
                <SidebarGroupLabel className="text-[13px]">{grp.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {grp.items.map((n) => {
                      const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
                      return (
                        <SidebarMenuItem key={n.href}>
                          <SidebarMenuButton isActive={active} tooltip={n.label} render={<Link href={n.href} />}>
                            <n.icon />
                            <span>{n.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </SidebarContent>
          <SidebarFooter>
            <div className="rounded-md border bg-background p-3 text-[13px] leading-snug group-data-[collapsible=icon]:hidden">
              <div className="font-medium">Nebius Token Factory</div>
              <div className="text-muted-foreground">Open models are replayed and served here.</div>
            </div>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/95 px-4 backdrop-blur">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mx-1 h-4 data-[orientation=vertical]:self-center" />
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {repo ? (
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <FolderGit2 className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{repo}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">No repository loaded</span>
              )}
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate font-medium">{page}</span>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {busy ? (
                <Link href="/audit" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  {s.status === "scanning" ? "Scanning…" : "Audit running…"}
                </Link>
              ) : (
                <OriginBadge report={s.report} />
              )}
            </div>
          </header>
          <div className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 p-4 md:p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
      <Toaster theme="light" position="bottom-right" richColors />
    </TooltipProvider>
  );
}

const GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "Start", hrefs: ["/", "/compare", "/review"] },
  { label: "Audit", hrefs: ["/audit", "/migrate"] },
];

function groupNav<T extends { href: string }>(items: T[]): { label: string; items: T[] }[] {
  const used = new Set<string>();
  const out = GROUPS.map((g) => {
    const its = items.filter((i) => g.hrefs.includes(i.href));
    its.forEach((i) => used.add(i.href));
    return { label: g.label, items: its };
  });
  out.push({ label: "Reference", items: items.filter((i) => !used.has(i.href)) });
  return out.filter((g) => g.items.length);
}

function pageTitle(p: string): string {
  if (p === "/") return "Connect";
  if (p.startsWith("/audit/")) return "Call site";
  if (p.startsWith("/audit")) return "Audit overview";
  if (p.startsWith("/migrate")) return "Migration plan";
  if (p.startsWith("/models")) return "Model catalogue";
  if (p.startsWith("/compare")) return "Compare a task";
  if (p.startsWith("/review")) return "Code review";
  return "Offramp";
}
