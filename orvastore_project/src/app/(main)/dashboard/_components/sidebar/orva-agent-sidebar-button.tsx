"use client";

import { Bot, Loader2, Sparkles } from "lucide-react";

import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { cn } from "@/lib/utils";

import { useOrvaAgent } from "../orva-agent-workspace";

export function OrvaAgentContextButton() {
  const { isOpen, isLoading, userTurnCount, toggleAgent } = useOrvaAgent();
  const { dir } = useAdminLocale();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          type="button"
          size="lg"
          isActive={isOpen}
          onClick={toggleAgent}
          tooltip={{
            children: "Orva Agent AI — المساعد الذكي (الجلسة محفوظة)",
            side: dir === "rtl" ? "left" : "right",
          }}
          className={cn(
            "group/ai cursor-pointer rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] text-start transition-colors duration-200 hover:border-emerald-500/45 hover:bg-emerald-500/[0.12] hover:text-sidebar-foreground data-active:border-emerald-500/55 data-active:bg-emerald-500/[0.14] data-active:text-sidebar-foreground group-data-[collapsible=icon]:rounded-lg",
            isOpen && "ring-1 ring-emerald-500/30",
          )}
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 ring-1 ring-inset ring-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-400">
            {isLoading ? <Loader2 className="size-4 animate-spin" /> : <Bot className="size-4" />}
          </div>
          <div className="grid min-w-0 flex-1 text-start leading-tight group-data-[collapsible=icon]:hidden">
            <span className="flex items-center gap-1.5 truncate font-semibold text-xs text-sidebar-foreground">
              <span dir="ltr" className="truncate">
                Orva Agent AI
              </span>
              <Sparkles className="size-3 shrink-0 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
            </span>
            <span className="truncate text-[11px] text-muted-foreground">
              {isLoading
                ? "جارٍ تحليل البيانات..."
                : userTurnCount > 0
                  ? `${userTurnCount} رسائل محفوظة`
                  : "المساعد الذكي للمتجر"}
            </span>
          </div>
          <div className="ms-auto flex shrink-0 items-center gap-1.5 ps-1 group-data-[collapsible=icon]:hidden">
            {userTurnCount > 0 && (
              <span
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-emerald-500/15 px-1.5 font-mono text-[10px] font-bold text-emerald-600 tabular-nums dark:bg-emerald-500/20 dark:text-emerald-300"
                title="عدد الرسائل المحفوظة في الجلسة الحالية"
              >
                {userTurnCount > 99 ? "99+" : userTurnCount}
              </span>
            )}
            <span
              className={cn(
                "size-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]",
                (isOpen || isLoading) && "animate-pulse",
              )}
              aria-hidden="true"
            />
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
