"use client";

import type { ComponentType } from "react";

import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CirclePlus,
  PinOff,
  Plus,
  Settings2,
} from "lucide-react";

const ICON_MAP: Record<string, ComponentType<{ className?: string }>> = {
  ArrowDownIcon: ArrowDown,
  ArrowLeftIcon: ArrowLeft,
  ArrowLeftToLineIcon: ArrowLeftToLine,
  ArrowRightIcon: ArrowRight,
  ArrowRightToLineIcon: ArrowRightToLine,
  ArrowUpIcon: ArrowUp,
  CheckIcon: Check,
  ChevronLeftIcon: ChevronLeft,
  ChevronRightIcon: ChevronRight,
  ChevronsUpDownIcon: ChevronsUpDown,
  CirclePlusIcon: CirclePlus,
  PinOffIcon: PinOff,
  PlusIcon: Plus,
  Settings2Icon: Settings2,
};

export interface IconPlaceholderProps {
  lucide?: string;
  tabler?: string;
  hugeicons?: string;
  phosphor?: string;
  remixicon?: string;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}

export function IconPlaceholder({ lucide, className, "aria-hidden": ariaHidden }: IconPlaceholderProps) {
  const Icon = (lucide && ICON_MAP[lucide]) || Settings2;
  const resolvedHidden = ariaHidden === undefined ? true : ariaHidden === "false" ? false : Boolean(ariaHidden);
  return <Icon className={className} aria-hidden={resolvedHidden} />;
}
