"use client";

import { Bot, Loader2, Sparkles } from "lucide-react";

import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

import { useOrvaAgent } from "../orva-agent-workspace";

export function OrvaAgentContextButton() {
  const { isOpen, isLoading, userTurnCount, toggleAgent } = useOrvaAgent();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        type="button"
        isActive={isOpen}
        onClick={toggleAgent}
        tooltip="Orva Agent AI — المساعد الذكي (الجلسة محفوظة)"
        className={cn(
          "group/ai relative h-9 cursor-pointer overflow-hidden rounded-xl border border-emerald-500/30 bg-gradient-to-l from-emerald-500/14 via-teal-500/8 to-transparent font-semibold text-foreground shadow-2xs transition-all duration-200 hover:border-emerald-500/50 hover:from-emerald-500/22 hover:via-teal-500/14",
          isOpen && "border-emerald-500/60 ring-1 ring-emerald-500/30",
        )}
      >
        <div className="relative flex size-4 shrink-0 items-center justify-center text-emerald-600 dark:text-emerald-400">
          {isLoading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <>
              <Bot className="size-4" />
              <Sparkles className="absolute -top-1 -end-1 size-2.5 text-amber-500 dark:text-amber-300" />
            </>
          )}
        </div>
        <span className="truncate text-xs font-bold tracking-tight">Orva Agent AI</span>
        <span className="ms-auto flex items-center gap-1.5 group-data-[collapsible=icon]:hidden">
          {userTurnCount > 0 && (
            <span
              className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 tabular-nums dark:text-emerald-300"
              title="عدد الرسائل المحفوظة في الجلسة الحالية"
            >
              {userTurnCount}
            </span>
          )}
          <span className="relative flex size-2" aria-hidden="true">
            <span
              className={cn(
                "absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75",
                (isOpen || isLoading) && "animate-ping",
              )}
            />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
