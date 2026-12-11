"use client";

import { Clock, Palette, Type } from "lucide-react";

import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";

import {
  InspectorGroup,
  InspectorNote,
  InspectorSegmented,
  InspectorTextInput,
  InspectorToggleRow,
} from "./inspector-controls";

export interface InspectorLandingTabProps {
  codFormConfig: CodFormCustomizationConfig;
  onChange: (next: CodFormCustomizationConfig) => void;
}

const CARD_STYLE_OPTIONS = [
  { value: "card" as const, labelAr: "بطاقة" },
  { value: "elevated" as const, labelAr: "بارز" },
  { value: "borderless" as const, labelAr: "بدون حدود" },
];

const CORNER_OPTIONS = [
  { value: "rounded" as const, labelAr: "دائري" },
  { value: "pill" as const, labelAr: "حبّة" },
  { value: "sharp" as const, labelAr: "حاد" },
];

const ACCENT_OPTIONS = [
  { value: "amber" as const, labelAr: "عنبري" },
  { value: "obsidian" as const, labelAr: "Obsidian" },
  { value: "emerald" as const, labelAr: "زمرد" },
  { value: "royal" as const, labelAr: "ملكي" },
];

const FORM_STYLE_OPTIONS = [
  { value: "default" as const, labelAr: "ملوّن" },
  { value: "monochrome" as const, labelAr: "أحادي اللون" },
];

const CONTRAST_OPTIONS = [
  { value: "black" as const, labelAr: "أسود" },
  { value: "charcoal" as const, labelAr: "فحمي" },
  { value: "store" as const, labelAr: "لون المتجر" },
];

const DELIVERY_OPTIONS = [
  { value: "DOMICILE" as const, labelAr: "توصيل للمنزل" },
  { value: "STOP_DESK" as const, labelAr: "مكتب الاستلام" },
];

export function InspectorLandingTab({ codFormConfig, onChange }: InspectorLandingTabProps) {
  const patch = (patch: Partial<CodFormCustomizationConfig>) => {
    onChange({ ...codFormConfig, ...patch });
  };

  return (
    <div className="space-y-2">
      <InspectorGroup title="نصوص النموذج" icon={<Type className="size-3" />}>
        <InspectorTextInput
          label="عنوان النموذج"
          value={codFormConfig.headerTitleAr}
          maxLength={80}
          onChange={(value) => patch({ headerTitleAr: value })}
        />
        <InspectorTextInput
          label="شارة النموذج"
          value={codFormConfig.headerBadgeAr}
          maxLength={60}
          onChange={(value) => patch({ headerBadgeAr: value })}
        />
        <InspectorTextInput
          label="نص زر الإرسال"
          value={codFormConfig.submitButtonTextAr}
          maxLength={40}
          onChange={(value) => patch({ submitButtonTextAr: value })}
        />
        <InspectorTextInput
          label="نص الشحن المجاني"
          value={codFormConfig.freeShippingLabelAr}
          maxLength={40}
          onChange={(value) => patch({ freeShippingLabelAr: value })}
        />
        <InspectorTextInput
          label="نص الطمأنة"
          value={codFormConfig.reassuranceTextAr}
          maxLength={120}
          onChange={(value) => patch({ reassuranceTextAr: value })}
        />
      </InspectorGroup>

      <InspectorGroup title="مظهر النموذج" icon={<Palette className="size-3" />}>
        <InspectorSegmented
          label="نمط البطاقة"
          value={codFormConfig.cardStyle}
          options={CARD_STYLE_OPTIONS}
          onChange={(value) => patch({ cardStyle: value })}
        />
        <InspectorSegmented
          label="استدارة الزوايا"
          value={codFormConfig.cornerRadius}
          options={CORNER_OPTIONS}
          onChange={(value) => patch({ cornerRadius: value })}
        />
        <InspectorSegmented
          label="اللون الرئيسي"
          value={codFormConfig.accentColor}
          options={ACCENT_OPTIONS}
          onChange={(value) => patch({ accentColor: value })}
        />
        <InspectorSegmented
          label="نمط الخلفية"
          value={codFormConfig.formStyle}
          options={FORM_STYLE_OPTIONS}
          onChange={(value) => patch({ formStyle: value })}
        />
        {codFormConfig.formStyle === "monochrome" && (
          <InspectorSegmented
            label="تباين النموذج"
            value={codFormConfig.formContrast}
            options={CONTRAST_OPTIONS}
            onChange={(value) => patch({ formContrast: value })}
          />
        )}
        <InspectorToggleRow
          label="الوضع المدمج (مسافات أقل)"
          checked={codFormConfig.compactMode}
          onCheckedChange={(checked) => patch({ compactMode: checked })}
        />
      </InspectorGroup>

      <InspectorGroup title="عناصر النموذج" hint="إظهار/إخفاء">
        <InspectorToggleRow
          label="رأس النموذج (العنوان والشارة)"
          checked={codFormConfig.showHeaderSection !== false}
          onCheckedChange={(checked) => patch({ showHeaderSection: checked })}
        />
        <InspectorToggleRow
          label="ملخص السعر والمجموع"
          checked={codFormConfig.showSummaryBox !== false}
          onCheckedChange={(checked) => patch({ showSummaryBox: checked })}
        />
        <InspectorToggleRow
          label="مقارنة السعر السابق"
          checked={codFormConfig.showOriginalPriceComparison !== false}
          onCheckedChange={(checked) => patch({ showOriginalPriceComparison: checked })}
        />
        <InspectorToggleRow
          label="شارة التوفير"
          checked={codFormConfig.showSavingsBadge !== false}
          onCheckedChange={(checked) => patch({ showSavingsBadge: checked })}
        />
        <InspectorToggleRow
          label="نص الطمأنة أسفل الزر"
          checked={codFormConfig.showReassuranceNote !== false}
          onCheckedChange={(checked) => patch({ showReassuranceNote: checked })}
        />
      </InspectorGroup>

      <InspectorGroup title="التوصيل والعنوان" defaultOpen={false}>
        <InspectorSegmented
          label="نوع التوصيل الافتراضي"
          value={codFormConfig.defaultDeliveryType}
          options={DELIVERY_OPTIONS}
          onChange={(value) => patch({ defaultDeliveryType: value })}
        />
        <InspectorToggleRow
          label="خيار التوصيل (منزل/مكتب)"
          checked={codFormConfig.showDeliveryChoice !== false}
          onCheckedChange={(checked) => patch({ showDeliveryChoice: checked })}
        />
        <InspectorToggleRow
          label="حقل عنوان التوصيل"
          checked={codFormConfig.showCustomerAddress !== false}
          onCheckedChange={(checked) => patch({ showCustomerAddress: checked })}
        />
        <InspectorToggleRow
          label="إلزام عنوان التوصيل"
          checked={codFormConfig.requireDeliveryAddress}
          onCheckedChange={(checked) => patch({ requireDeliveryAddress: checked })}
        />
        <InspectorToggleRow
          label="تنبيه عدم وجود مكتب استلام"
          checked={codFormConfig.showPickupOfficeWarning !== false}
          onCheckedChange={(checked) => patch({ showPickupOfficeWarning: checked })}
        />
        <InspectorToggleRow
          label="حقل البلدية"
          checked={codFormConfig.showCommuneField !== false}
          onCheckedChange={(checked) => patch({ showCommuneField: checked })}
        />
      </InspectorGroup>

      <InspectorGroup title="العرض والندرة" icon={<Clock className="size-3" />} defaultOpen={false}>
        <InspectorToggleRow
          label="إظهار عدّاد الندرة"
          checked={codFormConfig.showOfferTimer !== false}
          onCheckedChange={(checked) => patch({ showOfferTimer: checked })}
        />
        <InspectorToggleRow
          label="إظهار السعر الحالي"
          checked={codFormConfig.showPriceNow !== false}
          onCheckedChange={(checked) => patch({ showPriceNow: checked })}
        />
        <InspectorToggleRow
          label="إظهار السعر السابق"
          checked={codFormConfig.showPriceBefore !== false}
          onCheckedChange={(checked) => patch({ showPriceBefore: checked })}
        />
        <InspectorToggleRow
          label="إظهار العنوان الرئيسي"
          checked={codFormConfig.showHeadline !== false}
          onCheckedChange={(checked) => patch({ showHeadline: checked })}
        />
        <div className="space-y-1">
          <span className="block text-[10px] font-medium text-muted-foreground">وقت انتهاء العرض (ISO)</span>
          <input
            type="text"
            value={codFormConfig.offerTimerEndsAt ?? ""}
            placeholder="2026-12-31T23:59:00.000Z"
            onChange={(e) => {
              const v = e.target.value.trim();
              patch({ offerTimerEndsAt: v || null });
            }}
            className="h-7 w-full rounded-md border bg-background px-2 text-[10px] font-mono text-foreground outline-none focus:ring-1 focus:ring-blue-500"
            dir="ltr"
          />
          <InspectorNote>اترك الحقل فارغاً لإيقاف العدّاد.</InspectorNote>
        </div>
      </InspectorGroup>
    </div>
  );
}
