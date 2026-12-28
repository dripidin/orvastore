"use client";

import type { ReactNode } from "react";
import * as React from "react";

import { AppSidebar } from "@/app/(main)/dashboard/_components/sidebar/app-sidebar";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { APP_CONFIG } from "@/config/app-config";
import { AdminLocaleProvider, useAdminLocale } from "@/lib/i18n/admin-locale";
import { cn } from "@/lib/utils";
import { getPreference } from "@/server/server-actions";

import { AbandonedOrdersSessionDialog } from "./_components/abandoned-orders-session-dialog";
import { AdminSessionGate } from "./_components/admin-session-gate";
import { HeaderQuickDock } from "./_components/header/header-quick-dock";
import { LayoutControls } from "./_components/header/layout-controls";
import { SearchDialog } from "./_components/header/search-dialog";
import { TeamChatInboxButton } from "./_components/header/team-chat-inbox-button";
import { ThemeSwitcher } from "./_components/header/theme-switcher";
import { OrderSoundWatcher } from "./_components/order-sound-watcher";
import { OrvaAgentProvider } from "./_components/orva-agent-workspace";
import { TeamChatWatcher } from "./_components/team-chat-watcher";

function DashboardShell({
  children,
  variant,
  collapsible,
}: {
  children: ReactNode;
  variant: "inset" | "sidebar" | "floating";
  collapsible: "offcanvas" | "icon" | "none";
}) {
  const { dir } = useAdminLocale();

  return (
    <AdminSessionGate>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[100] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:font-medium focus:text-primary-foreground focus:text-sm focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
      >
        تجاوز إلى المحتوى
      </a>
      <OrderSoundWatcher />
      <TeamChatWatcher />
      <AbandonedOrdersSessionDialog />
      <OrvaAgentProvider>
        <SidebarProvider
          dir={dir}
          defaultOpen={true}
          style={
            {
              "--sidebar-width": "calc(var(--spacing) * 68)",
            } as React.CSSProperties
          }
        >
          <AppSidebar variant={variant} collapsible={collapsible} />
          <SidebarInset
            dir={dir}
            className={cn(
              "[html[data-content-layout=centered]_&>*]:mx-auto",
              "[html[data-content-layout=centered]_&>*]:w-full",
              "[html[data-content-layout=centered]_&>*]:max-w-screen-2xl",
              "peer-data-[variant=inset]:border",
              "[--dashboard-header-height:--spacing(12)]",
              "min-w-0 overflow-x-clip",
            )}
          >
            <header
              className={cn(
                "flex h-12 shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12",
                "[html[data-navbar-style=sticky]_&]:sticky [html[data-navbar-style=sticky]_&]:top-0 [html[data-navbar-style=sticky]_&]:z-50 [html[data-navbar-style=sticky]_&]:overflow-x-clip [html[data-navbar-style=sticky]_&]:rounded-t-[inherit] [html[data-navbar-style=sticky]_&]:bg-background/75 [html[data-navbar-style=sticky]_&]:backdrop-blur-md",
              )}
            >
              <div className="flex w-full items-center justify-between gap-2 px-4 md:px-6">
                <div className="flex min-w-0 items-center gap-1.5 lg:gap-2">
                  <SidebarTrigger className="-ms-1" />
                  <Separator
                    orientation="vertical"
                    className="mx-1 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
                  />
                  <SearchDialog />
                </div>
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <HeaderQuickDock />
                  <Separator orientation="vertical" className="hidden h-4 self-center sm:block" />
                  <TeamChatInboxButton />
                  <LayoutControls />
                  <ThemeSwitcher />
                </div>
              </div>
            </header>
            {/* Pages can set data-content-padding="false" to render full-bleed app layouts. */}
            <main
              id="main-content"
              tabIndex={-1}
              className="min-h-0 min-w-0 flex-1 overflow-x-clip p-4 outline-none has-data-[content-padding=false]:p-0 md:p-6 md:has-data-[content-padding=false]:p-0"
            >
              {children}
            </main>
            <footer className="flex h-8 shrink-0 items-center justify-between gap-2 border-border/60 border-t bg-background/60 px-4 text-[11px] text-muted-foreground md:px-6">
              <a
                href="https://www.instagram.com/dripidin/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                dir="ltr"
              >
                <img
                  src="/brand/dripidin.png"
                  alt="DRIPIDIN"
                  width={16}
                  height={16}
                  className="size-4 rounded-[3px] border border-border/60 object-cover"
                />
                <span>@dripidin</span>
              </a>
              <span className="font-mono text-[10px] tabular-nums" dir="ltr">
                v{APP_CONFIG.version}
              </span>
            </footer>
          </SidebarInset>
        </SidebarProvider>
      </OrvaAgentProvider>
    </AdminSessionGate>
  );
}

export default function Layout({ children }: Readonly<{ children: ReactNode }>) {
  const [variant, setVariant] = React.useState<"inset" | "sidebar" | "floating">("inset");
  const [collapsible, setCollapsible] = React.useState<"offcanvas" | "icon" | "none">("icon");

  React.useEffect(() => {
    async function loadPreferences() {
      try {
        const [v, c] = await Promise.all([getPreference("sidebar_variant"), getPreference("sidebar_collapsible")]);
        if (v === "inset" || v === "sidebar" || v === "floating") setVariant(v);
        if (c === "offcanvas" || c === "icon" || c === "none") setCollapsible(c);
      } catch (_e) {
        // Fallback to default inset / icon
      }
    }
    void loadPreferences();
  }, []);

  return (
    <AdminLocaleProvider>
      <DashboardShell variant={variant} collapsible={collapsible}>
        {children}
      </DashboardShell>
    </AdminLocaleProvider>
  );
}
