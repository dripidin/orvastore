"use client";

import * as React from "react";

import { RotateCcw, SlidersHorizontal } from "lucide-react";

import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type {
  CodFormCustomizationConfig,
  FormContrastPreset,
  OrderFormStyle,
  StoreAccentPreset,
} from "@/lib/settings/storefront-theme";

interface CodFormCustomizerCardProps {
  config: CodFormCustomizationConfig;
  hasCustomConfig: boolean;
  scopeLabel: string;
  onChange: (config: CodFormCustomizationConfig) => void;
  onResetDefaults: () => void;
  onUseGlobalConfig: () => void;
}

const ACCENT_PRESETS: Array<{ id: StoreAccentPreset; labelAr: string; swatchClass: string }> = [
  { id: "amber", labelAr: "ذهبي أورفا", swatchClass: "bg-amber-500" },
  { id: "obsidian", labelAr: "أسود سبري", swatchClass: "bg-slate-900" },
  { id: "emerald", labelAr: "أخضر تجاري", swatchClass: "bg-emerald-600" },
  { id: "royal", labelAr: "أزرق ملكي", swatchClass: "bg-blue-600" },
];

const FORM_STYLE_OPTIONS: Array<{ value: OrderFormStyle; label: string }> = [
  { value: "default", label: "الافتراضي" },
  { value: "monochrome", label: "MONOCHROM" },
];

const FORM_CONTRAST_PRESETS: Array<{ value: FormContrastPreset; label: string }> = [
  { value: "black", label: "أسود" },
  { value: "charcoal", label: "رمادي غامق" },
  { value: "store", label: "لون المتجر" },
];

const PAGE_BLOCK_TOGGLES = [
  { key: "showPriceBefore", label: "السعر السابق" },
  { key: "showPriceNow", label: "السعر الحالي" },
  { key: "showHeadline", label: "العنوان" },
  { key: "showOfferTimer", label: "عدّاد العرض" },
  { key: "showOrderForm", label: "نموذج الطلب" },
  { key: "showDeliveryChoice", label: "خيارات الاستلام" },
  { key: "showCustomerAddress", label: "عنوان الزبون" },
  { key: "showPickupOfficeWarning", label: "تنبيه مكتب الاستلام" },
] as const;

const FORM_TOGGLES = [
  { key: "showHeaderSection", label: "إظهار رأس النموذج" },
  { key: "showSummaryBox", label: "إظهار ملخص السعر" },
  { key: "showOriginalPriceComparison", label: "مقارنة السعر السابق" },
  { key: "showSavingsBadge", label: "إظهار شارة التوفير" },
  { key: "showCommuneField", label: "حقل اختيار البلدية" },
  { key: "requireDeliveryAddress", label: "إلزامية العنوان للمنزل" },
  { key: "showReassuranceNote", label: "رسالة الطمأنينة بالأسفل" },
  { key: "compactMode", label: "العرض المضغوط للنموذج" },
] as const;

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CodFormCustomizerCard({
  config,
  hasCustomConfig,
  scopeLabel,
  onChange,
  onResetDefaults,
  onUseGlobalConfig,
}: CodFormCustomizerCardProps) {
  const [durationHours, setDurationHours] = React.useState("");

  const update = <K extends keyof CodFormCustomizationConfig>(key: K, value: CodFormCustomizationConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const applyTimerDuration = () => {
    const hours = Number(durationHours);
    if (!Number.isFinite(hours) || hours <= 0) return;
    const capped = Math.min(hours, 24 * 90);
    onChange({
      ...config,
      offerTimerEndsAt: new Date(Date.now() + capped * 60 * 60 * 1000).toISOString(),
      showOfferTimer: true,
    });
  };

  return (
    <Card className="border shadow-sm">
      <CardHeader className="gap-2 border-b pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <SlidersHorizontal className="size-3.5" />
            </span>
            <div>
              <CardTitle className="text-sm font-bold">إعدادات نموذج الطلب COD</CardTitle>
              <CardDescription className="mt-0.5 text-[11px] leading-relaxed">
                تُحفظ هذه الإعدادات مع مسوّدة التصميم وتُطبّق عند النشر على: {scopeLabel}.
              </CardDescription>
            </div>
          </div>
          <Badge variant={hasCustomConfig ? "default" : "outline"} className="text-[10px]">
            {hasCustomConfig ? "إعدادات مخصصة" : "إعدادات المتجر الحالية"}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onResetDefaults} className="text-[11px]">
            <RotateCcw data-icon="inline-start" className="size-3" />
            استعادة الإعدادات الافتراضية
          </Button>
          {hasCustomConfig ? (
            <Button type="button" variant="ghost" size="sm" onClick={onUseGlobalConfig} className="text-[11px]">
              استخدام إعدادات المتجر
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="p-3">
        <FieldGroup>
          <FieldGroup className="gap-3 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="text-xs font-bold text-foreground">كتل صفحة المنتج</div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                تحكم في ظهور السعر والعنوان والعداد ونموذج الطلب داخل صفحة هذا المنتج.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PAGE_BLOCK_TOGGLES.map((toggle) => (
                <div
                  key={toggle.key}
                  className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2"
                >
                  <span className="text-xs font-medium text-foreground">{toggle.label}</span>
                  <Switch
                    aria-label={toggle.label}
                    checked={config[toggle.key] !== false}
                    onCheckedChange={(checked) => update(toggle.key, Boolean(checked))}
                  />
                </div>
              ))}
            </div>
            {config.showOrderForm === false ? (
              <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] font-medium text-destructive">
                نموذج الطلب مخفي. لن يستطيع الزبون إتمام الشراء من صفحة المنتج.
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="designer-cod-timer-end">وقت انتهاء العرض</FieldLabel>
                <Input
                  id="designer-cod-timer-end"
                  type="datetime-local"
                  value={toDatetimeLocalValue(config.offerTimerEndsAt)}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!value) {
                      update("offerTimerEndsAt", null);
                      return;
                    }
                    const parsed = new Date(value);
                    if (!Number.isNaN(parsed.getTime())) update("offerTimerEndsAt", parsed.toISOString());
                  }}
                  className="h-8 text-xs"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="designer-cod-timer-hours">أو مدة بالساعات</FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id="designer-cod-timer-hours"
                    type="number"
                    min={1}
                    max={2160}
                    inputMode="numeric"
                    value={durationHours}
                    placeholder="24"
                    onChange={(event) => setDurationHours(event.target.value)}
                    className="h-8 text-xs"
                  />
                  <Button type="button" size="sm" variant="outline" onClick={applyTimerDuration}>
                    تطبيق
                  </Button>
                </div>
              </Field>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {config.offerTimerEndsAt
                ? `ينتهي العداد في ${new Date(config.offerTimerEndsAt).toLocaleString("ar-DZ")}.`
                : "بدون وقت انتهاء، العداد لا يظهر في الصفحة."}
            </p>
          </FieldGroup>

          <Field>
            <FieldLabel>ستايل النموذج</FieldLabel>
            <SegmentedControl<OrderFormStyle>
              kind="radio"
              variant="buttons"
              size="sm"
              value={config.formStyle}
              onChange={(value) => update("formStyle", value)}
              aria-label="ستايل النموذج"
              options={FORM_STYLE_OPTIONS}
            />
          </Field>

          {config.formStyle === "monochrome" ? (
            <Field>
              <FieldLabel>تباين نموذج الطلب</FieldLabel>
              <SegmentedControl<FormContrastPreset>
                kind="radio"
                variant="buttons"
                size="sm"
                value={config.formContrast}
                onChange={(value) => update("formContrast", value)}
                aria-label="تباين نموذج الطلب"
                options={FORM_CONTRAST_PRESETS}
              />
            </Field>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel>أسلوب البطاقة</FieldLabel>
              <SegmentedControl<CodFormCustomizationConfig["cardStyle"]>
                kind="radio"
                variant="buttons"
                size="sm"
                value={config.cardStyle}
                onChange={(value) => update("cardStyle", value)}
                aria-label="أسلوب البطاقة"
                options={[
                  { value: "card", label: "قياسي" },
                  { value: "elevated", label: "بارز" },
                  { value: "borderless", label: "مسطّح" },
                ]}
              />
            </Field>
            <Field>
              <FieldLabel>استدارة الحواف</FieldLabel>
              <SegmentedControl<CodFormCustomizationConfig["cornerRadius"]>
                kind="radio"
                variant="buttons"
                size="sm"
                value={config.cornerRadius}
                onChange={(value) => update("cornerRadius", value)}
                aria-label="استدارة الحواف"
                options={[
                  { value: "sharp", label: "حادة" },
                  { value: "rounded", label: "ناعمة" },
                  { value: "pill", label: "عريضة" },
                ]}
              />
            </Field>
            <Field>
              <FieldLabel>التوصيل الافتراضي</FieldLabel>
              <SegmentedControl<CodFormCustomizationConfig["defaultDeliveryType"]>
                kind="radio"
                variant="buttons"
                size="sm"
                value={config.defaultDeliveryType}
                onChange={(value) => update("defaultDeliveryType", value)}
                aria-label="التوصيل الافتراضي"
                options={[
                  { value: "DOMICILE", label: "للمنزل" },
                  { value: "STOP_DESK", label: "للمكتب" },
                ]}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel>لون زر التأكيد</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => update("accentColor", preset.id)}
                  aria-pressed={config.accentColor === preset.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    config.accentColor === preset.id
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                  }`}
                >
                  <span className={`size-3 rounded-full ${preset.swatchClass}`} />
                  {preset.labelAr}
                </button>
              ))}
            </div>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="designer-cod-header-title">عنوان رأس النموذج</FieldLabel>
              <Input
                id="designer-cod-header-title"
                value={config.headerTitleAr}
                onChange={(event) => update("headerTitleAr", event.target.value)}
                className="h-8 text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="designer-cod-header-badge">الشارة العلوية</FieldLabel>
              <Input
                id="designer-cod-header-badge"
                value={config.headerBadgeAr}
                onChange={(event) => update("headerBadgeAr", event.target.value)}
                className="h-8 text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="designer-cod-submit-text">نص زر التأكيد</FieldLabel>
              <Input
                id="designer-cod-submit-text"
                value={config.submitButtonTextAr}
                onChange={(event) => update("submitButtonTextAr", event.target.value)}
                className="h-8 text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="designer-cod-free-label">نص التوصيل المجاني</FieldLabel>
              <Input
                id="designer-cod-free-label"
                value={config.freeShippingLabelAr}
                onChange={(event) => update("freeShippingLabelAr", event.target.value)}
                className="h-8 text-xs"
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="designer-cod-reassurance">نص الطمأنينة أسفل الزر</FieldLabel>
              <Input
                id="designer-cod-reassurance"
                value={config.reassuranceTextAr}
                onChange={(event) => update("reassuranceTextAr", event.target.value)}
                className="h-8 text-xs"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {FORM_TOGGLES.map((toggle) => (
              <div
                key={toggle.key}
                className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2"
              >
                <span className="text-xs font-medium text-foreground">{toggle.label}</span>
                <Switch
                  aria-label={toggle.label}
                  checked={Boolean(config[toggle.key])}
                  onCheckedChange={(checked) => update(toggle.key, Boolean(checked))}
                />
              </div>
            ))}
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
