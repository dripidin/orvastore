"use client";

import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";

import {
  canHideSection,
  getTreeSectionOrder,
  isSectionVisible,
  isSplitLayout,
  setSectionVisible,
} from "../canvas/section-order";
import { SECTION_CHILD_TOGGLES } from "../section-meta";
import { SECTION_REGISTRY } from "../section-registry";
import type { ViewportMode } from "../types";
import { InspectorGroup, InspectorNote } from "./inspector-controls";

export interface InspectorAdvancedTabProps {
  sectionId: ProductPageSectionId;
  config: ProductPageLayoutConfig;
  codFormConfig: CodFormCustomizationConfig;
  viewport: ViewportMode;
  onChange: (next: ProductPageLayoutConfig) => void;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
}

const VIEWPORT_LABEL_AR: Record<ViewportMode, string> = {
  desktop: "الحاسوب",
  tablet: "اللوحي",
  mobile: "الجوال",
};

export function InspectorAdvancedTab({
  sectionId,
  config,
  codFormConfig,
  viewport,
  onChange,
  onCodFormChange,
}: InspectorAdvancedTabProps) {
  const registry = SECTION_REGISTRY[sectionId];
  const order = getTreeSectionOrder(config, viewport);
  const index = order.indexOf(sectionId);
  const canReorder = !isSplitLayout(config, viewport);
  const orderKey = viewport === "desktop" ? "desktopSectionOrder" : "mobileSectionOrder";
  const visible = isSectionVisible(config, sectionId);
  const styled = Boolean(config.sectionStyles?.[sectionId]);

  const move = (direction: -1 | 1) => {
    const target = index + direction;
    if (index === -1 || target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ ...config, [orderKey]: next });
  };

  const resetSection = () => {
    let next = config;
    if (canHideSection(sectionId)) next = setSectionVisible(next, sectionId, registry.defaultVisible);
    for (const child of SECTION_CHILD_TOGGLES[sectionId] ?? []) {
      if (child.codKey) {
        onCodFormChange({ ...codFormConfig, [child.codKey]: true });
      } else {
        next = { ...next, [child.key]: true } as unknown as ProductPageLayoutConfig;
      }
    }
    if (next.sectionStyles?.[sectionId]) {
      const map = { ...next.sectionStyles };
      delete map[sectionId];
      next = { ...next, sectionStyles: Object.keys(map).length > 0 ? map : undefined };
    }
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <InspectorGroup title="الموضع في الصفحة">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-muted-foreground">الترتيب على {VIEWPORT_LABEL_AR[viewport]}</span>
          <span className="font-mono font-bold text-foreground">
            {index + 1} / {order.length}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={!canReorder || index <= 0}
            className="flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-medium hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <ArrowUp className="size-3" aria-hidden="true" />
            تقديم
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={!canReorder || index === -1 || index >= order.length - 1}
            className="flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-medium hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <ArrowDown className="size-3" aria-hidden="true" />
            تأخير
          </button>
        </div>
        {!canReorder && (
          <InspectorNote>
            ترتيب الأعمدة ثابت في وضع «قسمان متجاوران». بدّل إلى «تتالي رأسي» من تخطيط الحاسوب لإعادة الترتيب.
          </InspectorNote>
        )}
        {viewport === "tablet" && (
          <InspectorNote>اللوحي يتبع ترتيب الجوال حالياً، فأي تعديل هنا يُحفظ على ترتيب الجوال.</InspectorNote>
        )}
      </InspectorGroup>

      <InspectorGroup title="هوية القسم" defaultOpen={false}>
        <dl className="space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">المعرّف</dt>
            <dd dir="ltr" className="font-mono text-foreground">
              {sectionId}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">نوع العقدة</dt>
            <dd dir="ltr" className="font-mono text-foreground">
              {registry.type}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">الحالة</dt>
            <dd className="flex items-center gap-1">
              <Badge variant="secondary" className="h-4 px-1.5 py-0 text-[9px]">
                {visible ? "ظاهر" : "مخفي"}
              </Badge>
              {registry.isEssential && (
                <Badge
                  variant="secondary"
                  className="h-4 border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-600"
                >
                  أساسي
                </Badge>
              )}
              {styled && (
                <Badge
                  variant="secondary"
                  className="h-4 border-blue-500/20 bg-blue-500/10 px-1.5 py-0 text-[9px] text-blue-600"
                >
                  منسّق
                </Badge>
              )}
            </dd>
          </div>
        </dl>
        <p className="text-[10px] leading-relaxed text-muted-foreground">{registry.descriptionAr}</p>
      </InspectorGroup>

      <button
        type="button"
        onClick={resetSection}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <RotateCcw className="size-3" aria-hidden="true" />
        إعادة هذا القسم إلى الافتراضي
      </button>
    </div>
  );
}
