"use client";

import type { CSSProperties, ReactNode } from "react";

import { usePathname } from "next/navigation";

import { ThemeSwitcher } from "@/app/(main)/dashboard/_components/header/theme-switcher";
import { ORVA_TEAM_NAME } from "@/app/confirm-desk/_data/seo";
import { PendingReminderKick } from "@/components/telegram/pending-reminder-kick";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

import { ConfirmDeskChatDrawer } from "./confirm-desk-chat-drawer";
import { ConfirmDeskPageSkeleton } from "./confirm-desk-page-skeleton";
import { ConfirmDeskSessionProvider, useConfirmDeskSession } from "./confirm-desk-session";
import { ConfirmDeskSidebar } from "./confirm-desk-sidebar";
import { isTeamPublicPath, normalizeTeamPath } from "./team-next-path";

function ConfirmDeskShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { state } = useConfirmDeskSession();
  const current = normalizeTeamPath(pathname);
  const hideProtected =
    (state === "checking" && !isTeamPublicPath(current)) ||
    (state === "signed-out" && !isTeamPublicPath(current)) ||
    (state === "signed-in" && current === "/confirm-desk/login");

  return (
    <SidebarProvider
      defaultOpen={true}
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 68)",
        } as CSSProperties
      }
    >
      <ConfirmDeskSidebar />
      <SidebarInset
        className={cn(
          "min-w-0 overflow-x-clip",
          "peer-data-[variant=inset]:border",
          "[--dashboard-header-height:--spacing(12)]",
        )}
      >
        <header className="flex h-12 shrink-0 items-center gap-2 border-b">
          <div className="flex w-full items-center justify-between px-4 md:px-6">
            <div className="flex min-w-0 items-center gap-1 lg:gap-2">
              <SidebarTrigger className="-ms-1" aria-label="فتح قائمة فريق التأكيد" />
              <Separator
                orientation="vertical"
                className="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
              />
              <span className="truncate font-medium text-sm">{ORVA_TEAM_NAME}</span>
            </div>
            <ThemeSwitcher />
          </div>
        </header>
        <div className="min-h-0 min-w-0 flex-1 overflow-x-clip p-4 md:p-6">
          {hideProtected ? <ConfirmDeskPageSkeleton /> : children}
        </div>
      </SidebarInset>
      {state === "signed-in" ? <ConfirmDeskChatDrawer /> : null}
      {state === "signed-in" ? <PendingReminderKick /> : null}
    </SidebarProvider>
  );
}

export function ConfirmDeskShell({ children }: { children: ReactNode }) {
  return (
    <ConfirmDeskSessionProvider>
      <ConfirmDeskShellFrame>{children}</ConfirmDeskShellFrame>
    </ConfirmDeskSessionProvider>
  );
}
