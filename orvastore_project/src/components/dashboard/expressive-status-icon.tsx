"use client";

import type { ReactNode } from "react";

import type { LucideIcon } from "lucide-react";

import { Badge as AffectBadge, type BadgeTone } from "@/components/affectui/badge";
import { IconTile } from "@/components/reui/icon-tile";
import { cn } from "@/lib/utils";

export type GatewayHealthState = "connected" | "paused" | "not_configured" | "warning" | "error";

const HEALTH_MAP: Record<GatewayHealthState, { tone: BadgeTone; label: string; live: boolean; dot: boolean }> = {
  connected: { tone: "success", label: "متصل ونشط", live: true, dot: true },
  paused: { tone: "warning", label: "متوقف مؤقتاً", live: false, dot: true },
  warning: { tone: "warning", label: "يتطلب مراجعة", live: true, dot: true },
  error: { tone: "danger", label: "خطأ اتصال", live: false, dot: true },
  not_configured: { tone: "neutral", label: "غير مهيأ", live: false, dot: true },
};

/**
 * Semantic pulsing / static gateway health cue backed by AffectUI's reduced-motion-safe Badge.
 */
export function GatewayStatusBadge({
  state,
  label,
  size = "sm",
  className,
}: {
  state: GatewayHealthState;
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const cfg = HEALTH_MAP[state] ?? HEALTH_MAP.not_configured;
  return (
    <AffectBadge
      tone={cfg.tone}
      size={size}
      dot={cfg.dot}
      live={cfg.live}
      className={cn("font-semibold shrink-0", className)}
    >
      {label ?? cfg.label}
    </AffectBadge>
  );
}

/**
 * High-contrast count / urgency pill (`Hot Zone`) using AffectUI rounded badge formatting.
 */
export function LiveQueueCue({
  count,
  tone = "warning",
  max = 99,
  className,
}: {
  count: number;
  tone?: BadgeTone;
  max?: number;
  className?: string;
}) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return <AffectBadge tone={tone} count={count} max={max} size="sm" className={className} />;
}

const TONE_CLASS_MAP = {
  success: "text-success-foreground dark:text-success",
  warning: "text-warning-foreground dark:text-warning",
  info: "text-info-foreground dark:text-info",
  destructive: "text-destructive-foreground dark:text-destructive",
  neutral: "text-muted-foreground",
  primary: "text-primary",
} as const;

/**
 * Uniform square icon surface powered by ReUI's `IconTile` (`base-nova`).
 */
export function FeatureIconTile({
  icon: Icon,
  tone = "primary",
  variant = "soft",
  size = "sm",
  className,
  children,
}: {
  icon?: LucideIcon;
  tone?: "primary" | "success" | "warning" | "info" | "destructive" | "neutral";
  variant?: "soft" | "outline" | "frame" | "elevated";
  size?: "xs" | "sm" | "default" | "lg";
  className?: string;
  children?: ReactNode;
}) {
  const toneClass = TONE_CLASS_MAP[tone] ?? TONE_CLASS_MAP.primary;

  return (
    <IconTile variant={variant} size={size} className={cn(toneClass, className)}>
      {Icon ? <Icon aria-hidden="true" /> : children}
    </IconTile>
  );
}
