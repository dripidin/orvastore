"use client";

import type { ReactNode } from "react";

import type { LucideIcon } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { cn } from "@/lib/utils";

import { FeatureIconTile, type GatewayHealthState, GatewayStatusBadge } from "./expressive-status-icon";

export interface WorkspaceWindowDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  icon?: LucideIcon;
  iconTone?: "primary" | "success" | "warning" | "info" | "destructive" | "neutral";
  statusState?: GatewayHealthState;
  statusLabel?: string;
  width?: "md" | "lg" | "xl";
  footer?: ReactNode;
  children: ReactNode;
}

const WIDTH_CLASS: Record<NonNullable<WorkspaceWindowDrawerProps["width"]>, string> = {
  md: "w-full sm:max-w-lg",
  lg: "w-full sm:max-w-2xl",
  xl: "w-full sm:max-w-3xl",
};

/**
 * Auxiliary Workspace Window (`نوافذ الصفحات المساعدة`) built on ORVA's Sheet primitive.
 * Slides cleanly from the opposite edge of the RTL sidebar so merchants can adjust settings,
 * inspect gateways, or preview templates without losing table scroll or filters.
 */
export function WorkspaceWindowDrawer({
  open,
  onOpenChange,
  title,
  description,
  icon,
  iconTone = "primary",
  statusState,
  statusLabel,
  width = "lg",
  footer,
  children,
}: WorkspaceWindowDrawerProps) {
  const { dir } = useAdminLocale();
  const drawerSide = dir === "rtl" ? "left" : "right";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={drawerSide}
        dir={dir}
        className={cn("flex h-full max-h-svh flex-col gap-0 overflow-hidden p-0", WIDTH_CLASS[width])}
      >
        <SheetHeader className="shrink-0 border-b bg-muted/25 px-5 py-4 pe-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {icon ? <FeatureIconTile icon={icon} tone={iconTone} variant="soft" size="sm" /> : null}
              <div className="min-w-0">
                <SheetTitle className="truncate font-bold text-base text-foreground">{title}</SheetTitle>
                {description ? (
                  <SheetDescription className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    {description}
                  </SheetDescription>
                ) : null}
              </div>
            </div>
            {statusState ? <GatewayStatusBadge state={statusState} label={statusLabel} /> : null}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <SheetFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t bg-muted/20 px-5 py-3">
            {footer}
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
