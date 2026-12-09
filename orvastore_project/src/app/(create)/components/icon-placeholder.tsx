"use client";

import * as Lucide from "lucide-react";

type IconProps = {
  lucide?: string;
  tabler?: string;
  hugeicons?: string;
  phosphor?: string;
  remixicon?: string;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
};

export function IconPlaceholder({ lucide, className, ...rest }: IconProps) {
  const icons = Lucide as unknown as Record<string, Lucide.LucideIcon | undefined>;
  const name = lucide || "Circle";
  const Icon = icons[name] || icons[name.replace(/Icon$/, "")] || Lucide.Circle;
  return <Icon className={className} aria-hidden {...rest} />;
}
