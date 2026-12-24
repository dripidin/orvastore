import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface OperationalPageHeaderProps {
  title: string;
  subtitle: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/**
 * Shared page header for operational dashboard screens.
 * Matches the typography and spacing introduced by the settings/gateways IA redesign.
 */
export function OperationalPageHeader({ title, subtitle, meta, actions, className }: OperationalPageHeaderProps) {
  return (
    <header
      className={cn("flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between", className)}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-semibold text-2xl tracking-tight text-foreground">{title}</h1>
          {meta}
        </div>
        <p className="max-w-3xl text-muted-foreground text-sm leading-relaxed">{subtitle}</p>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
