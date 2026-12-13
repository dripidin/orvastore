"use client";

import { useId, useState } from "react";

import { AlignCenter, AlignLeft, AlignRight, Link2, RotateCcw, Smartphone, Tablet, Unlink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { CategoryRecord } from "@/lib/categories/types";
import {
  AVAILABLE_DYNAMIC_BINDINGS,
  type BlockNode,
  type Breakpoint,
  type ComponentDefinition,
  type DynamicBinding,
  evaluateFieldCondition,
  type FieldSchema,
  isFieldOverridden,
  resolveEffectiveSettings,
  type SectionNode,
} from "@/lib/page-builder";
import type { Product } from "@/lib/repository/product-types";

import {
  InspectorColorInput,
  InspectorGroup,
  InspectorNote,
  InspectorNumberInput,
  InspectorToggleRow,
} from "./inspector-controls";

export type SchemaFieldFilter = "all" | "content" | "style" | "condition";

export interface SchemaInspectorProps {
  definition: ComponentDefinition;
  node: SectionNode | BlockNode;
  viewport: Breakpoint;
  fieldFilter?: SchemaFieldFilter;
  products?: Product[];
  categories?: CategoryRecord[];
  onSettingChange: (key: string, value: unknown, options?: { debounceMs?: number; groupKey?: string }) => void;
  onBindingChange?: (key: string, binding: DynamicBinding | null) => void;
  onResetOverride?: (key: string) => void;
}

interface SpacingBoxValue {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

function BreakpointBadge({
  viewport,
  overridden,
  onReset,
}: {
  viewport: Breakpoint;
  overridden: boolean;
  onReset?: () => void;
}) {
  if (viewport === "desktop") return null;
  const Icon = viewport === "mobile" ? Smartphone : Tablet;
  const label = viewport === "mobile" ? "موبايل" : "تابلت";
  return (
    <span className="inline-flex items-center gap-1">
      <Badge
        variant="outline"
        className={
          overridden
            ? "h-4 border-amber-500/40 bg-amber-500/10 px-1 py-0 text-[9px] text-amber-700"
            : "h-4 px-1 py-0 text-[9px] text-muted-foreground"
        }
      >
        <Icon className="me-0.5 size-2.5" aria-hidden="true" />
        {label}
      </Badge>
      {overridden && onReset && (
        <button
          type="button"
          onClick={onReset}
          title="إعادة القيمة للوضع الافتراضي"
          aria-label="إعادة القيمة للوضع الافتراضي"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <RotateCcw className="size-2.5" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

function SchemaFieldControl({
  field,
  value,
  binding,
  nodeId,
  viewport,
  overridden,
  products,
  categories,
  onChange,
  onBindingChange,
  onResetOverride,
}: {
  field: FieldSchema;
  value: unknown;
  binding?: DynamicBinding;
  nodeId: string;
  viewport: Breakpoint;
  overridden: boolean;
  products?: Product[];
  categories?: CategoryRecord[];
  onChange: (value: unknown, debounceMs?: number) => void;
  onBindingChange?: (binding: DynamicBinding | null) => void;
  onResetOverride?: () => void;
}) {
  const controlId = useId();
  const [bindingMenuOpen, setBindingMenuOpen] = useState(false);

  const groupHeader = (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-1.5">
        <label htmlFor={controlId} className="flex items-center gap-1 font-medium text-[10px] text-muted-foreground">
          <span>{field.label}</span>
          {field.bindable && (
            <button
              type="button"
              onClick={() => setBindingMenuOpen((v) => !v)}
              title="ربط الحقل ببيانات المتجر الديناميكية"
              aria-label={`ربط ${field.label}`}
              className="rounded p-0.5 text-blue-600 hover:bg-blue-500/10"
            >
              <Link2 className="size-3" aria-hidden="true" />
            </button>
          )}
        </label>
        {field.responsive && <BreakpointBadge viewport={viewport} overridden={overridden} onReset={onResetOverride} />}
      </div>

      {binding && (
        <div className="flex items-center justify-between gap-1 rounded border border-blue-500/30 bg-blue-500/5 px-2 py-1 text-[10px] text-blue-700">
          <span dir="ltr" className="truncate font-mono">
            {`{{ ${binding.source}.${binding.path} }}`}
          </span>
          {onBindingChange && (
            <button
              type="button"
              onClick={() => onBindingChange(null)}
              title="فصل الربط الديناميكي"
              className="rounded p-0.5 hover:bg-blue-500/15"
            >
              <Unlink className="size-2.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {bindingMenuOpen && field.bindable && (
        <div className="flex flex-wrap gap-1 rounded border bg-muted/40 p-1.5">
          {AVAILABLE_DYNAMIC_BINDINGS.map((item) => (
            <button
              key={`${item.binding.source}.${item.binding.path}`}
              type="button"
              onClick={() => {
                if (onBindingChange) {
                  onBindingChange(item.binding);
                } else {
                  onChange(`{{ ${item.binding.source}.${item.binding.path} }}`);
                }
                setBindingMenuOpen(false);
              }}
              className="rounded border bg-background px-1.5 py-0.5 font-medium text-[9px] text-foreground hover:border-blue-500 hover:text-blue-600"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  switch (field.type) {
    case "toggle":
      return (
        <div className="space-y-1">
          {field.responsive && viewport !== "desktop" && (
            <div className="flex justify-end">
              <BreakpointBadge viewport={viewport} overridden={overridden} onReset={onResetOverride} />
            </div>
          )}
          <InspectorToggleRow
            label={field.label}
            checked={Boolean(value)}
            onCheckedChange={(checked) => onChange(checked)}
          />
        </div>
      );

    case "color":
      return (
        <div className="space-y-1">
          {field.responsive && viewport !== "desktop" && (
            <div className="flex justify-end">
              <BreakpointBadge viewport={viewport} overridden={overridden} onReset={onResetOverride} />
            </div>
          )}
          <InspectorColorInput
            label={field.label}
            value={typeof value === "string" && value !== "transparent" ? value : undefined}
            onChange={(next) => onChange(next ?? "transparent", 150)}
          />
        </div>
      );

    case "text":
    case "link":
    case "image": {
      const strVal = typeof value === "string" ? value : "";
      let placeholder: string | undefined;
      if (field.type === "link") {
        placeholder = "https://... أو /p/slug";
      } else if (field.type === "image") {
        placeholder = "https://... رابط الصورة";
      }
      return (
        <div className="space-y-1">
          {groupHeader}
          <Input
            id={controlId}
            type={field.type === "link" || field.type === "image" ? "url" : "text"}
            value={strVal}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value, 250)}
            className="h-7 bg-background text-[11px]"
          />
        </div>
      );
    }

    case "richtext": {
      const textVal = typeof value === "string" ? value : "";
      return (
        <div className="space-y-1">
          {groupHeader}
          <textarea
            id={controlId}
            rows={3}
            value={textVal}
            onChange={(e) => onChange(e.target.value, 250)}
            className="w-full rounded-md border bg-background px-2 py-1.5 text-[11px] leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      );
    }

    case "number": {
      const numVal = typeof value === "number" && Number.isFinite(value) ? value : Number(field.default ?? 0);
      return (
        <div className="space-y-1">
          {groupHeader}
          <Input
            id={controlId}
            type="number"
            min={field.min}
            max={field.max}
            step={field.step}
            value={numVal}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) onChange(parsed, 150);
            }}
            className="h-7 bg-background text-[11px]"
          />
        </div>
      );
    }

    case "range": {
      const min = field.min ?? 0;
      const max = field.max ?? 100;
      const step = field.step ?? 1;
      const numVal = typeof value === "number" && Number.isFinite(value) ? value : Number(field.default ?? min);
      return (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            {groupHeader}
            <span dir="ltr" className="font-mono text-[10px] text-muted-foreground">
              {numVal}
              {field.unit ?? ""}
            </span>
          </div>
          <input
            id={controlId}
            type="range"
            min={min}
            max={max}
            step={step}
            value={numVal}
            onChange={(e) => onChange(Number(e.target.value), 120)}
            className="h-1.5 w-full cursor-pointer accent-primary"
          />
        </div>
      );
    }

    case "select": {
      const currentVal = typeof value === "string" ? value : String(field.default ?? field.options?.[0]?.value ?? "");
      if (field.key === "style.align" || field.key === "align") {
        const alignIcons: Record<string, React.ReactNode> = {
          right: <AlignRight className="size-3.5" aria-hidden="true" />,
          center: <AlignCenter className="size-3.5" aria-hidden="true" />,
          left: <AlignLeft className="size-3.5" aria-hidden="true" />,
        };
        return (
          <div className="space-y-1">
            {groupHeader}
            <fieldset aria-label={field.label} className="m-0 grid grid-cols-4 gap-1 rounded-lg border bg-muted/30 p-1">
              {(field.options ?? []).map((opt) => {
                const active = currentVal === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(opt.value)}
                    title={opt.label}
                    className={
                      active
                        ? "flex items-center justify-center gap-1 rounded-md bg-primary px-1.5 py-1 font-bold text-[10px] text-primary-foreground shadow-2xs transition-colors"
                        : "flex items-center justify-center gap-1 rounded-md px-1.5 py-1 font-medium text-[10px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                    }
                  >
                    {alignIcons[opt.value] ?? null}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </fieldset>
          </div>
        );
      }
      return (
        <div className="space-y-1">
          {groupHeader}
          <select
            id={controlId}
            value={currentVal}
            onChange={(e) => onChange(e.target.value)}
            className="h-7 w-full rounded-md border bg-background px-2 text-[11px]"
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    }

    case "product_picker": {
      const currentVal = typeof value === "string" ? value : "";
      return (
        <div className="space-y-1">
          {groupHeader}
          {products && products.length > 0 ? (
            <select
              id={controlId}
              value={currentVal}
              onChange={(e) => onChange(e.target.value)}
              className="h-7 w-full rounded-md border bg-background px-2 text-[11px]"
            >
              <option value="">— اختر منتجاً —</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          ) : (
            <Input
              id={controlId}
              value={currentVal}
              placeholder="معرّف المنتج"
              onChange={(e) => onChange(e.target.value, 200)}
              className="h-7 bg-background text-[11px]"
            />
          )}
        </div>
      );
    }

    case "collection_picker": {
      const currentVal = typeof value === "string" ? value : "";
      return (
        <div className="space-y-1">
          {groupHeader}
          {categories && categories.length > 0 ? (
            <select
              id={controlId}
              value={currentVal}
              onChange={(e) => onChange(e.target.value)}
              className="h-7 w-full rounded-md border bg-background px-2 text-[11px]"
            >
              <option value="">— كل التصنيفات —</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          ) : (
            <Input
              id={controlId}
              value={currentVal}
              placeholder="معرّف التصنيف (Collection)"
              onChange={(e) => onChange(e.target.value, 200)}
              className="h-7 bg-background text-[11px]"
            />
          )}
        </div>
      );
    }

    case "spacing_box": {
      const box = (value && typeof value === "object" ? value : {}) as SpacingBoxValue;
      const updateSide = (side: keyof SpacingBoxValue, nextNum: number) => {
        onChange({ ...box, [side]: nextNum }, 120);
      };
      return (
        <div className="space-y-1.5" data-node-id={nodeId}>
          {groupHeader}
          <div dir="ltr" className="grid grid-cols-4 gap-1.5 rounded-lg border bg-muted/20 p-2">
            <InspectorNumberInput label="أعلى" value={box.top ?? 0} max={200} onChange={(v) => updateSide("top", v)} />
            <InspectorNumberInput
              label="يمين"
              value={box.right ?? 0}
              max={200}
              onChange={(v) => updateSide("right", v)}
            />
            <InspectorNumberInput
              label="أسفل"
              value={box.bottom ?? 0}
              max={200}
              onChange={(v) => updateSide("bottom", v)}
            />
            <InspectorNumberInput
              label="يسار"
              value={box.left ?? 0}
              max={200}
              onChange={(v) => updateSide("left", v)}
            />
          </div>
        </div>
      );
    }
  }
}

/**
 * Dynamically renders inspector controls straight from a ComponentDefinition's schema,
 * evaluating `showIf` visibility rules and handling responsive overrides cleanly.
 */
function matchesFieldFilter(key: string, filter: SchemaFieldFilter): boolean {
  if (filter === "all") return true;
  if (filter === "condition") return key.startsWith("visibility.");
  if (filter === "style") {
    return key.startsWith("style.") || key.startsWith("divider.") || key.startsWith("badge.");
  }
  return (
    !key.startsWith("style.") &&
    !key.startsWith("divider.") &&
    !key.startsWith("badge.") &&
    !key.startsWith("visibility.")
  );
}

export function SchemaInspector({
  definition,
  node,
  viewport,
  fieldFilter = "all",
  products,
  categories,
  onSettingChange,
  onBindingChange,
  onResetOverride,
}: SchemaInspectorProps) {
  const effectiveSettings = resolveEffectiveSettings(node, viewport);
  const settingsWithDefaults = { ...definition.defaultSettings, ...effectiveSettings };
  const visibleFields = definition.schema.filter(
    (field) => matchesFieldFilter(field.key, fieldFilter) && evaluateFieldCondition(field, settingsWithDefaults),
  );
  const nodeBindings = "bindings" in node ? node.bindings : undefined;

  if (visibleFields.length === 0) {
    if (fieldFilter !== "all") return null;
    return <InspectorNote>لا توجد خصائص مخصصة لهذا العنصر حالياً.</InspectorNote>;
  }

  const renderField = (field: FieldSchema) => {
    const value = effectiveSettings[field.key] ?? field.default;
    const overridden = isFieldOverridden(node, field.key, viewport);
    return (
      <SchemaFieldControl
        key={field.key}
        field={field}
        value={value}
        binding={nodeBindings?.[field.key]}
        nodeId={node.id}
        viewport={viewport}
        overridden={overridden}
        products={products}
        categories={categories}
        onChange={(nextVal, debounceMs) =>
          onSettingChange(field.key, nextVal, {
            debounceMs,
            groupKey: `${node.id}:${viewport}:${field.key}`,
          })
        }
        onBindingChange={
          "bindings" in node && onBindingChange ? (nextBinding) => onBindingChange(field.key, nextBinding) : undefined
        }
        onResetOverride={onResetOverride ? () => onResetOverride(field.key) : undefined}
      />
    );
  };

  if (visibleFields.length <= 6) {
    return (
      <div className="space-y-3" data-testid={`schema-inspector-${definition.type}`}>
        {visibleFields.map(renderField)}
      </div>
    );
  }

  const contentFields: FieldSchema[] = [];
  const styleFields: FieldSchema[] = [];
  const dividerFields: FieldSchema[] = [];
  const conditionFields: FieldSchema[] = [];
  const badgeFields: FieldSchema[] = [];

  for (const field of visibleFields) {
    if (field.key.startsWith("divider.")) dividerFields.push(field);
    else if (field.key.startsWith("visibility.")) conditionFields.push(field);
    else if (field.key.startsWith("badge.")) badgeFields.push(field);
    else if (field.key.startsWith("style.")) styleFields.push(field);
    else contentFields.push(field);
  }

  const hasCustomStyle =
    (typeof settingsWithDefaults["style.align"] === "string" && settingsWithDefaults["style.align"] !== "auto") ||
    settingsWithDefaults["style.borderEnabled"] === true ||
    (typeof settingsWithDefaults["style.transitionPreset"] === "string" &&
      settingsWithDefaults["style.transitionPreset"] !== "none") ||
    (typeof settingsWithDefaults["style.widthMode"] === "string" && settingsWithDefaults["style.widthMode"] !== "auto");

  const hasActiveDivider =
    (typeof settingsWithDefaults["divider.topShape"] === "string" &&
      settingsWithDefaults["divider.topShape"] !== "none") ||
    (typeof settingsWithDefaults["divider.bottomShape"] === "string" &&
      settingsWithDefaults["divider.bottomShape"] !== "none");

  const hasActiveCondition =
    typeof settingsWithDefaults["visibility.condition"] === "string" &&
    settingsWithDefaults["visibility.condition"] !== "always";

  const hasActiveBadge = settingsWithDefaults["badge.enabled"] === true;

  return (
    <div className="space-y-2.5" data-testid={`schema-inspector-${definition.type}`}>
      {contentFields.length > 0 && (
        <InspectorGroup title="المحتوى والإعدادات الأساسية" defaultOpen>
          {contentFields.map(renderField)}
        </InspectorGroup>
      )}
      {styleFields.length > 0 && (
        <InspectorGroup
          title="الألوان والأبعاد والحركة"
          hint={hasCustomStyle ? "مخصص" : undefined}
          defaultOpen={contentFields.length === 0 || hasCustomStyle}
        >
          {styleFields.map(renderField)}
        </InspectorGroup>
      )}
      {dividerFields.length > 0 && (
        <InspectorGroup
          title="فواصل الأشكال بين الأقسام"
          hint={hasActiveDivider ? "مفعّل" : undefined}
          defaultOpen={hasActiveDivider}
        >
          {dividerFields.map(renderField)}
        </InspectorGroup>
      )}
      {conditionFields.length > 0 && (
        <InspectorGroup
          title="شروط الظهور"
          hint={hasActiveCondition ? "مشروط" : undefined}
          defaultOpen={hasActiveCondition}
        >
          {conditionFields.map(renderField)}
        </InspectorGroup>
      )}
      {badgeFields.length > 0 && (
        <InspectorGroup
          title="إعدادات الشارة (Badge)"
          hint={hasActiveBadge ? "مفعّل" : undefined}
          defaultOpen={hasActiveBadge}
        >
          {badgeFields.map(renderField)}
        </InspectorGroup>
      )}
    </div>
  );
}
