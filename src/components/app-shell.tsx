"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plug, LayoutDashboard, GitPullRequestArrow, Boxes, Loader2, FolderGit2 } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, SidebarFooter,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { hydrateFromSession, useOfframp } from "@/lib/client/store";
import { repoLabel } from "@/components/format";

const NAV = [
  { href: "/", label: "Connect", icon: Plug },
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

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarHeader className="px-4 py-5">
            <Link href="/" className="flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-lg bg-primary text-lg font-bold text-primary-foreground">O</span>
              <span className="text-xl font-bold tracking-tight">Offramp</span>
            </Link>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {NAV.map((n) => {
                    const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
                    return (
                      <SidebarMenuItem key={n.href}>
                        <SidebarMenuButton isActive={active} size="lg" className="text-base" render={<Link href={n.href} />}>
                          <n.icon />
                          <span>{n.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="px-4 pb-4 text-xs text-muted-foreground">
            Open models served by Nebius Token Factory
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
            <SidebarTrigger />
            {repo ? (
              <div className="flex min-w-0 items-center gap-2 text-lg font-semibold">
                <FolderGit2 className="size-5 shrink-0" aria-hidden />
                <span className="truncate">{repo}</span>
              </div>
            ) : (
              <span className="text-lg font-semibold text-muted-foreground">No repository loaded</span>
            )}
            {s.report?.sample && (
              <span className="rounded-md border-2 border-amber-500 bg-amber-100 px-2.5 py-0.5 text-sm font-bold uppercase tracking-wide text-amber-900">
                Sample data
              </span>
            )}
            {!s.report?.sample && (s.report?.scan?.sample ?? s.scan?.sample) && (
              <span className="rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-800">
                Sample repo · live measurements
              </span>
            )}
            {busy && (
              <Link href="/audit" className="ml-auto inline-flex items-center gap-2 text-sm font-medium text-blue-700">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {s.status === "scanning" ? "Scanning…" : "Audit running…"}
              </Link>
            )}
          </header>
          <div className="flex-1 p-4 md:p-8">{children}</div>
        </SidebarInset>
      </SidebarProvider>
      <Toaster theme="light" position="bottom-right" richColors />
    </TooltipProvider>
  );
}
