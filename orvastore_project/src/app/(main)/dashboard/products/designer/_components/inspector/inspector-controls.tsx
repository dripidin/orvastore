"use client";

import type * as React from "react";
import { useId, useState } from "react";

import { ChevronDown, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function InspectorGroup({
  title,
  hint,
  icon,
  defaultOpen = true,
  children,
}: {
  title: string;
  hint?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-start text-[11px] font-bold text-foreground hover:bg-muted/40"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {icon && <span className="shrink-0 text-muted-foreground">{icon}</span>}
          <span className="truncate">{title}</span>
        </span>
        {hint && <span className="shrink-0 text-[10px] font-medium text-muted-foreground">{hint}</span>}
        <ChevronDown
          className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={panelId} className="space-y-2.5 border-t px-2.5 py-2.5">
          {children}
        </div>
      )}
    </section>
  );
}

export function InspectorToggleRow({
  label,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={cn("min-w-0 flex-1 text-[11px]", disabled ? "text-muted-foreground" : "text-foreground")}>
        {label}
      </span>
      <Switch
        size="sm"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onCheckedChange(Boolean(value))}
      />
    </div>
  );
}

export function InspectorSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; labelAr: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="block text-[10px] font-medium text-muted-foreground">{label}</span>
      <div className="flex gap-1 rounded-lg border bg-muted/30 p-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            className={cn(
              "flex-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors",
              value === option.value
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.labelAr}
          </button>
        ))}
      </div>
    </div>
  );
}

export function InspectorTextInput({
  label,
  value,
  placeholder,
  maxLength,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[10px] font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 bg-background text-[11px]"
      />
    </div>
  );
}

export function InspectorNumberInput({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-0.5">
      <label htmlFor={id} className="block text-center text-[9px] font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (!Number.isFinite(next)) return;
          onChange(Math.round(Math.min(Math.max(next, 0), max)));
        }}
        className="h-7 bg-background px-1 text-center text-[11px] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
    </div>
  );
}

const COLOR_SWATCHES: readonly { value: string; labelAr: string }[] = [
  { value: "#ffffff", labelAr: "أبيض" },
  { value: "#f8fafc", labelAr: "رمادي فاتح" },
  { value: "#fef3c7", labelAr: "عنبري فاتح" },
  { value: "#dcfce7", labelAr: "أخضر فاتح" },
  { value: "#dbeafe", labelAr: "أزرق فاتح" },
  { value: "#fee2e2", labelAr: "أحمر فاتح" },
  { value: "#0f172a", labelAr: "كحلي" },
  { value: "#b45309", labelAr: "عنبري" },
  { value: "#15803d", labelAr: "أخضر" },
  { value: "#1d4ed8", labelAr: "أزرق" },
  { value: "#b91c1c", labelAr: "أحمر" },
  { value: "#475569", labelAr: "رمادي" },
];

export function InspectorColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[10px] font-medium text-muted-foreground">
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            aria-label={`إزالة ${label}`}
            className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-2.5" aria-hidden="true" />
            إزالة
          </button>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="color"
          value={value ?? "#ffffff"}
          onChange={(event) => onChange(event.target.value)}
          className="size-7 shrink-0 cursor-pointer rounded-md border bg-background p-0.5"
        />
        <span dir="ltr" className="flex-1 text-start font-mono text-[10px] uppercase text-muted-foreground">
          {value ?? "بدون"}
        </span>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {COLOR_SWATCHES.map((swatch) => (
          <button
            key={swatch.value}
            type="button"
            title={swatch.labelAr}
            aria-label={swatch.labelAr}
            aria-pressed={value === swatch.value}
            onClick={() => onChange(swatch.value)}
            style={{ backgroundColor: swatch.value }}
            className={cn(
              "h-5 rounded border transition-shadow",
              value === swatch.value ? "ring-2 ring-blue-600 ring-offset-1" : "hover:ring-1 hover:ring-blue-400",
            )}
          />
        ))}
      </div>
    </div>
  );
}

export function InspectorNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-muted/40 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">{children}</p>
  );
}
