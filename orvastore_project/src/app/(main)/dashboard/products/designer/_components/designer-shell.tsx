"use client";

import type React from "react";

import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { unsavedAttr } from "@/lib/ui/unsaved";
import { cn } from "@/lib/utils";

import { TopToolbar } from "./top-toolbar";
import type { ViewportMode } from "./types";

export interface DesignerShellProps {
  children: React.ReactNode;
  toolbarProps: React.ComponentProps<typeof TopToolbar>;
  sidebarContent: React.ReactNode;
  inspectorContent: React.ReactNode;
  viewport: ViewportMode;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
}

export function DesignerShell({
  children,
  toolbarProps,
  sidebarContent,
  inspectorContent,
  viewport,
  leftCollapsed,
  rightCollapsed,
  onToggleLeft,
  onToggleRight,
}: DesignerShellProps) {
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col gap-3" dir="rtl">
      {/* Top Toolbar */}
      <TopToolbar {...toolbarProps} />

      {/* Three-Pane Layout */}
      <div className="flex-1 min-h-0 flex gap-2">
        {/* Left Sidebar: Layer Tree */}
        <aside
          className={cn(
            "shrink-0 flex flex-col border rounded-xl bg-card overflow-hidden transition-all duration-200",
            leftCollapsed ? "w-0 border-0 opacity-0 overflow-hidden" : "w-[280px]",
          )}
        >
          <div className="flex items-center justify-between border-b px-3 py-2 shrink-0">
            <h2 className="text-xs font-bold text-foreground">الطبقات والأقسام</h2>
            <Button variant="ghost" size="icon" className="size-6" onClick={onToggleLeft} title="إخفاء الطبقات">
              <PanelLeftClose className="size-3.5" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">{sidebarContent}</div>
        </aside>

        {/* Center: Canvas */}
        <section
          aria-label="المعاينة الحية"
          className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-slate-50"
        >
          {/* Canvas Header */}
          <div className="flex items-center justify-between border-b bg-background px-3 py-2 shrink-0">
            <div className="flex items-center gap-2">
              {leftCollapsed && (
                <Button variant="ghost" size="icon" className="size-6" onClick={onToggleLeft} title="إظهار الطبقات">
                  <PanelLeftOpen className="size-3.5" />
                </Button>
              )}
              <div className="size-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-foreground">المعاينة الحية</span>
              <span className="text-[10px] text-muted-foreground">— {viewport.toUpperCase()}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground hidden sm:inline">
                معاينة فورية — لا تُرسل طلبات حقيقية
              </span>
              {rightCollapsed && (
                <Button variant="ghost" size="icon" className="size-6" onClick={onToggleRight} title="إظهار المفتش">
                  <PanelRightOpen className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          {/* Canvas Content */}
          <div className="flex-1 overflow-auto p-4">{children}</div>
        </section>

        {/* Right Sidebar: Inspector */}
        <aside
          data-unsaved={unsavedAttr(toolbarProps.isDirty)}
          className={cn(
            "shrink-0 flex flex-col border rounded-xl bg-card overflow-hidden transition-all duration-200",
            rightCollapsed ? "w-0 border-0 opacity-0 overflow-hidden" : "w-[320px]",
          )}
        >
          <div className="flex items-center justify-between border-b px-3 py-2 shrink-0">
            <h2 className="text-xs font-bold text-foreground">المفتش</h2>
            <Button variant="ghost" size="icon" className="size-6" onClick={onToggleRight} title="إخفاء المفتش">
              <PanelRightClose className="size-3.5" />
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden p-3">{inspectorContent}</div>
        </aside>
      </div>
    </div>
  );
}
