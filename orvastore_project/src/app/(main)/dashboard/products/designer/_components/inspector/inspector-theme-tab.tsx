"use client";

import { Clock, Columns, Layers, Palette, RotateCcw, Sparkles, SquareRoundCorner, Type } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_THEME, resolveTheme, type ThemeOverrides } from "@/lib/page-builder";
import type { DesktopLayoutMode, ProductPageTemplateStyle } from "@/lib/repository/layout-types";
import { cn } from "@/lib/utils";

import { InspectorColorInput, InspectorGroup, InspectorNote, InspectorNumberInput } from "./inspector-controls";

export interface PageStyleUpdatePatch {
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode?: DesktopLayoutMode;
  promoCountdownTextAr?: string;
}

export interface InspectorThemeTabProps {
  themeOverrides?: ThemeOverrides;
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode?: DesktopLayoutMode;
  promoCountdownTextAr?: string;
  onPageStyleChange?: (patch: PageStyleUpdatePatch) => void;
  onChange: (patch: ThemeOverrides, groupKey?: string) => void;
  onReset: () => void;
}

const FONT_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "Thmanyah, system-ui, sans-serif", label: "ثمانية (الافتراضي)" },
  { value: "Cairo, system-ui, sans-serif", label: "القاهرة (Cairo)" },
  { value: "Tajawal, system-ui, sans-serif", label: "تجول (Tajawal)" },
  { value: "IBM Plex Sans Arabic, system-ui, sans-serif", label: "IBM Plex Arabic" },
];

export function InspectorThemeTab({
  themeOverrides,
  templateStyle = "cod_landing",
  desktopLayoutMode = "split",
  promoCountdownTextAr = "",
  onPageStyleChange,
  onChange,
  onReset,
}: InspectorThemeTabProps) {
  const resolved = resolveTheme(themeOverrides);
  const hasOverrides = Boolean(
    themeOverrides &&
      (Object.keys(themeOverrides.colors ?? {}).length > 0 ||
        Object.keys(themeOverrides.typography ?? {}).length > 0 ||
        Object.keys(themeOverrides.spacing ?? {}).length > 0 ||
        Object.keys(themeOverrides.radii ?? {}).length > 0 ||
        Object.keys(themeOverrides.buttons ?? {}).length > 0 ||
        themeOverrides.containerMaxWidth !== undefined),
  );

  return (
    <div className="space-y-3">
      {onPageStyleChange && (
        <InspectorGroup title="أسلوب الصفحة والتخطيط" icon={<Sparkles className="size-3.5" />} defaultOpen>
          <div className="space-y-1.5">
            <span className="block font-medium text-[10px] text-muted-foreground">نمط العرض (أسلوب الصفحة)</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onPageStyleChange({ templateStyle: "cod_landing" })}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg border-2 px-2 py-2 font-medium text-[11px] transition-all",
                  templateStyle === "cod_landing"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-muted-foreground/50",
                )}
              >
                <span>🎯</span>
                <span>صفحة هبوط COD</span>
              </button>
              <button
                type="button"
                onClick={() => onPageStyleChange({ templateStyle: "storefront_classic" })}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg border-2 px-2 py-2 font-medium text-[11px] transition-all",
                  templateStyle === "storefront_classic"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-muted-foreground/50",
                )}
              >
                <span>🏪</span>
                <span>المتجر الكلاسيكي</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5 border-t pt-2">
            <span className="block font-medium text-[10px] text-muted-foreground">تخطيط الحاسوب</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onPageStyleChange({ desktopLayoutMode: "split" })}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 font-medium text-[11px] transition-colors",
                  desktopLayoutMode === "split"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                <Columns className="size-3" />
                <span>قسمان متجاوران</span>
              </button>
              <button
                type="button"
                onClick={() => onPageStyleChange({ desktopLayoutMode: "stacked" })}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 font-medium text-[11px] transition-colors",
                  desktopLayoutMode === "stacked"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                <Layers className="size-3" />
                <span>تتالي رأسي</span>
              </button>
            </div>
          </div>

          <div className="space-y-1 border-t pt-2">
            <span className="flex items-center gap-1 font-medium text-[10px] text-muted-foreground">
              <Clock className="size-3 text-amber-600" />
              <span>شريط الندرة والعد التنازلي</span>
            </span>
            <Input
              value={promoCountdownTextAr}
              onChange={(e) => onPageStyleChange({ promoCountdownTextAr: e.target.value })}
              placeholder="مثال: ينتهي العرض خلال ساعات"
              maxLength={120}
              className="h-7 bg-background text-[11px]"
            />
          </div>
        </InspectorGroup>
      )}

      <InspectorNote>
        تُحدَّث متغيرات <span className="font-mono">--theme-*</span> مباشرة داخل معاينة الصفحة دون التأثير على باقي لوحة
        التحكم.
      </InspectorNote>

      <InspectorGroup title="الألوان العامة" icon={<Palette className="size-3.5" />} defaultOpen>
        <InspectorColorInput
          label="اللون الرئيسي (Primary)"
          value={resolved.colors.primary}
          onChange={(color) =>
            onChange({ colors: { primary: color ?? DEFAULT_THEME.colors.primary } }, "theme:colors.primary")
          }
        />
        <InspectorColorInput
          label="اللون الثانوي (Secondary)"
          value={resolved.colors.secondary}
          onChange={(color) =>
            onChange({ colors: { secondary: color ?? DEFAULT_THEME.colors.secondary } }, "theme:colors.secondary")
          }
        />
        <InspectorColorInput
          label="لون خلفية الصفحة"
          value={resolved.colors.background}
          onChange={(color) =>
            onChange({ colors: { background: color ?? DEFAULT_THEME.colors.background } }, "theme:colors.background")
          }
        />
        <InspectorColorInput
          label="لون البطاقات (Surface)"
          value={resolved.colors.surface}
          onChange={(color) =>
            onChange({ colors: { surface: color ?? DEFAULT_THEME.colors.surface } }, "theme:colors.surface")
          }
        />
        <InspectorColorInput
          label="لون النصوص"
          value={resolved.colors.text}
          onChange={(color) => onChange({ colors: { text: color ?? DEFAULT_THEME.colors.text } }, "theme:colors.text")}
        />
        <InspectorColorInput
          label="لون الحدود (Border)"
          value={resolved.colors.border}
          onChange={(color) =>
            onChange({ colors: { border: color ?? DEFAULT_THEME.colors.border } }, "theme:colors.border")
          }
        />
      </InspectorGroup>

      <InspectorGroup title="الخطوط والطباعة" icon={<Type className="size-3.5" />} defaultOpen={false}>
        <div className="space-y-1">
          <span className="block font-medium text-[10px] text-muted-foreground">خط العناوين</span>
          <select
            aria-label="خط العناوين"
            value={resolved.typography.fontHeading}
            onChange={(event) =>
              onChange({ typography: { fontHeading: event.target.value } }, "theme:typography.fontHeading")
            }
            className="h-7 w-full rounded-md border bg-background px-2 text-[11px]"
          >
            {FONT_OPTIONS.map((font) => (
              <option key={font.value} value={font.value}>
                {font.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <span className="block font-medium text-[10px] text-muted-foreground">خط النصوص</span>
          <select
            aria-label="خط النصوص"
            value={resolved.typography.fontBody}
            onChange={(event) =>
              onChange({ typography: { fontBody: event.target.value } }, "theme:typography.fontBody")
            }
            className="h-7 w-full rounded-md border bg-background px-2 text-[11px]"
          >
            {FONT_OPTIONS.map((font) => (
              <option key={font.value} value={font.value}>
                {font.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <InspectorNumberInput
            label="حجم النص (px)"
            value={resolved.typography.baseFontSizePx}
            max={28}
            onChange={(val) =>
              onChange({ typography: { baseFontSizePx: Math.max(12, val) } }, "theme:typography.baseFontSizePx")
            }
          />
          <InspectorNumberInput
            label="عرض الحاوية (px)"
            value={resolved.containerMaxWidth}
            max={1600}
            onChange={(val) => onChange({ containerMaxWidth: Math.max(640, val) }, "theme:containerMaxWidth")}
          />
        </div>
      </InspectorGroup>

      <InspectorGroup title="الاستدارة والأزرار" icon={<SquareRoundCorner className="size-3.5" />} defaultOpen={false}>
        <div className="grid grid-cols-3 gap-2">
          <InspectorNumberInput
            label="صغير sm"
            value={resolved.radii.sm}
            max={48}
            onChange={(val) => onChange({ radii: { sm: val } }, "theme:radii.sm")}
          />
          <InspectorNumberInput
            label="متوسط md"
            value={resolved.radii.md}
            max={48}
            onChange={(val) => onChange({ radii: { md: val } }, "theme:radii.md")}
          />
          <InspectorNumberInput
            label="كبير lg"
            value={resolved.radii.lg}
            max={48}
            onChange={(val) => onChange({ radii: { lg: val } }, "theme:radii.lg")}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <InspectorNumberInput
            label="استدارة الأزرار"
            value={resolved.buttons.radius}
            max={48}
            onChange={(val) => onChange({ buttons: { radius: val } }, "theme:buttons.radius")}
          />
          <InspectorNumberInput
            label="تباعد الأقسام"
            value={resolved.spacing.sectionY}
            max={96}
            onChange={(val) => onChange({ spacing: { sectionY: val } }, "theme:spacing.sectionY")}
          />
        </div>
      </InspectorGroup>

      <div className="pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasOverrides}
          onClick={onReset}
          className="h-7 w-full gap-1.5 text-[11px]"
        >
          <RotateCcw className="size-3" />
          <span>استعادة السمة الافتراضية</span>
        </Button>
      </div>
    </div>
  );
}
