"use client";

import Link from "next/link";

import { ExternalLink, Layers } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";

import { canHideSection, isSectionVisible, setSectionVisible } from "../canvas/section-order";
import { SECTION_CHILD_TOGGLES } from "../section-meta";
import { SECTION_REGISTRY } from "../section-registry";
import {
  InspectorGroup,
  InspectorNote,
  InspectorSegmented,
  InspectorTextInput,
  InspectorToggleRow,
} from "./inspector-controls";

export interface InspectorContentTabProps {
  sectionId: ProductPageSectionId;
  config: ProductPageLayoutConfig;
  codFormConfig: CodFormCustomizationConfig;
  onChange: (next: ProductPageLayoutConfig) => void;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
  onOpenContentBuilder: () => void;
}

function ProductSourcedNote({ labelAr }: { labelAr: string }) {
  return (
    <div className="space-y-2">
      <InspectorNote>«{labelAr}» يقرأ نصّه وصوره من بيانات المنتج نفسها، لا من إعدادات الصفحة.</InspectorNote>
      <Button
        variant="outline"
        size="sm"
        render={<Link href="/dashboard/products/" />}
        className="h-7 w-full gap-1.5 text-[11px]"
      >
        <ExternalLink className="size-3" aria-hidden="true" />
        تحرير بيانات المنتج
      </Button>
    </div>
  );
}

function ContentBuilderShortcut({ summaryAr, onOpen }: { summaryAr: string; onOpen: () => void }) {
  return (
    <div className="space-y-2">
      <InspectorNote>{summaryAr}</InspectorNote>
      <Button type="button" variant="outline" size="sm" onClick={onOpen} className="h-7 w-full gap-1.5 text-[11px]">
        <Layers className="size-3" aria-hidden="true" />
        فتح باني المحتوى
      </Button>
    </div>
  );
}

function SectionContentFields({
  sectionId,
  config,
  codFormConfig,
  onChange,
  onCodFormChange,
  onOpenContentBuilder,
}: InspectorContentTabProps) {
  const registry = SECTION_REGISTRY[sectionId];

  switch (sectionId) {
    case "gallery":
      return (
        <InspectorSegmented
          label="خلفية صور الاستوديو"
          value={config.galleryStudioBackground ?? "default"}
          options={[
            { value: "default", labelAr: "افتراضية" },
            { value: "pure_white", labelAr: "أبيض ناصع" },
          ]}
          onChange={(value) => onChange({ ...config, galleryStudioBackground: value })}
        />
      );

    case "promoBanner":
      return (
        <div className="space-y-2.5">
          <InspectorTextInput
            label="نص عدّاد ندرة العرض"
            value={config.promoCountdownTextAr ?? ""}
            placeholder="مثال: العرض ينتهي خلال ساعات"
            maxLength={120}
            onChange={(value) => onChange({ ...config, promoCountdownTextAr: value })}
          />
          <ContentBuilderShortcut
            summaryAr={`عدد بلوكات الهبوط الحالية: ${config.landingBlocks?.length ?? 0}. أضف البانرات وجداول المقارنة من باني المحتوى.`}
            onOpen={onOpenContentBuilder}
          />
        </div>
      );

    case "reviews":
      return (
        <ContentBuilderShortcut
          summaryAr={`عدد آراء الزبائن: ${config.reviews?.length ?? 0}. أضف الشهادات والتقييمات من باني المحتوى.`}
          onOpen={onOpenContentBuilder}
        />
      );

    case "faq":
      return (
        <ContentBuilderShortcut
          summaryAr={`عدد الأسئلة الشائعة: ${config.faqItems?.length ?? 0}. أضف الأسئلة وأجوبتها من باني المحتوى.`}
          onOpen={onOpenContentBuilder}
        />
      );

    case "orderForm":
      return (
        <div className="space-y-2.5">
          <InspectorTextInput
            label="عنوان النموذج"
            value={codFormConfig.headerTitleAr}
            maxLength={80}
            onChange={(value) => onCodFormChange({ ...codFormConfig, headerTitleAr: value })}
          />
          <InspectorTextInput
            label="شارة النموذج"
            value={codFormConfig.headerBadgeAr}
            maxLength={60}
            onChange={(value) => onCodFormChange({ ...codFormConfig, headerBadgeAr: value })}
          />
          <InspectorTextInput
            label="نص زر الإرسال"
            value={codFormConfig.submitButtonTextAr}
            maxLength={40}
            onChange={(value) => onCodFormChange({ ...codFormConfig, submitButtonTextAr: value })}
          />
          <InspectorTextInput
            label="نص الطمأنة"
            value={codFormConfig.reassuranceTextAr}
            maxLength={120}
            onChange={(value) => onCodFormChange({ ...codFormConfig, reassuranceTextAr: value })}
          />
          <InspectorTextInput
            label="نص الشحن المجاني"
            value={codFormConfig.freeShippingLabelAr}
            maxLength={40}
            onChange={(value) => onCodFormChange({ ...codFormConfig, freeShippingLabelAr: value })}
          />
          <InspectorNote>
            خيارات المظهر والتكوين المتقدم (نمط البطاقة، الألوان، إظهار/إخفاء العناصر) في تبويب «الهبوط الذكي».
          </InspectorNote>
        </div>
      );

    default:
      return <ProductSourcedNote labelAr={registry.labelAr} />;
  }
}

export function InspectorContentTab(props: InspectorContentTabProps) {
  const { sectionId, config, codFormConfig, onChange, onCodFormChange } = props;
  const registry = SECTION_REGISTRY[sectionId];
  const childToggles = SECTION_CHILD_TOGGLES[sectionId] ?? [];
  const hideable = canHideSection(sectionId);
  const visible = isSectionVisible(config, sectionId);

  return (
    <div className="space-y-2">
      <InspectorGroup title="الظهور والعناصر" hint={visible ? "ظاهر" : "مخفي"}>
        {hideable ? (
          <InspectorToggleRow
            label="إظهار هذا القسم في الصفحة"
            checked={visible}
            onCheckedChange={(checked) => onChange(setSectionVisible(config, sectionId, checked))}
          />
        ) : (
          <InspectorNote>
            {registry.isEssential
              ? "قسم أساسي لا يمكن إخفاؤه — نموذج الطلب هو مسار التحويل الوحيد في الصفحة."
              : "هذا القسم ظاهر دائماً ولا يملك مفتاح إخفاء مستقلاً."}
          </InspectorNote>
        )}

        {childToggles.length > 0 && (
          <div className="space-y-2 border-t pt-2.5">
            {childToggles.map((child) => {
              const childVisible = child.codKey
                ? codFormConfig[child.codKey] !== false
                : (config as unknown as Record<string, unknown>)[child.key] !== false;
              const toggle = (checked: boolean) => {
                if (child.codKey) {
                  onCodFormChange({ ...codFormConfig, [child.codKey]: checked });
                } else {
                  onChange({ ...config, [child.key]: checked } as unknown as ProductPageLayoutConfig);
                }
              };
              return (
                <InspectorToggleRow
                  key={child.key}
                  label={child.labelAr}
                  checked={childVisible}
                  onCheckedChange={toggle}
                />
              );
            })}
          </div>
        )}
      </InspectorGroup>

      <InspectorGroup title="محتوى القسم">
        <SectionContentFields {...props} />
      </InspectorGroup>
    </div>
  );
}
