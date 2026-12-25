"use client";

import React from "react";

import { CheckCircle2, Phone, Truck } from "lucide-react";

import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";

import { SECTION_REGISTRY } from "../section-registry";
import type { ViewportMode } from "../types";
import {
  getRenderedSectionOrder,
  isSectionVisible,
  isSplitLayout,
  SPLIT_BELOW_SECTIONS,
  SPLIT_LEFT_COLUMN,
} from "./section-order";
import { type DemoOrderFormState, SectionRenderer } from "./section-renderers";
import { SectionWrapper } from "./section-wrapper";

const VIEWPORT_MAX_WIDTH: Record<ViewportMode, string> = {
  desktop: "100%",
  tablet: "768px",
  mobile: "375px",
};

export interface CanvasContainerProps {
  viewport: ViewportMode;
  config: ProductPageLayoutConfig;
  product: Product | null;
  products: Product[];
  codFormConfig: CodFormCustomizationConfig;
  demoForm: DemoOrderFormState;
  demoOrderSubmitted: boolean;
  onSelectProduct: (productId: string) => void;
  selectedSectionId: ProductPageSectionId | null;
  hoveredSectionId: ProductPageSectionId | null;
  onSelectSection: (sectionId: ProductPageSectionId | null) => void;
  onHoverSection: (sectionId: ProductPageSectionId | null) => void;
}

export function CanvasContainer({
  viewport,
  config,
  product,
  products,
  codFormConfig,
  demoForm,
  demoOrderSubmitted,
  onSelectProduct,
  selectedSectionId,
  hoveredSectionId,
  onSelectSection,
  onHoverSection,
}: CanvasContainerProps) {
  const rendererProps = { product, products, config, codFormConfig, demoForm, onSelectProduct };

  const renderSection = (sectionId: ProductPageSectionId) => (
    <SectionWrapper
      key={sectionId}
      sectionId={sectionId}
      label={SECTION_REGISTRY[sectionId].labelAr}
      isSelected={selectedSectionId === sectionId}
      isHovered={hoveredSectionId === sectionId}
      styleOverride={config.sectionStyles?.[sectionId]}
      onSelect={onSelectSection}
      onHoverChange={onHoverSection}
    >
      <SectionRenderer sectionId={sectionId} {...rendererProps} />
    </SectionWrapper>
  );

  const isSplit = isSplitLayout(config, viewport);
  const visibleOrder = getRenderedSectionOrder(config, viewport);
  const isVisible = (sectionId: ProductPageSectionId) => isSectionVisible(config, sectionId);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click deselects section; keyboard users navigate via LayerTree
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer convenience
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onSelectSection(null);
        }
      }}
      className="mx-auto w-full overflow-y-auto rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm transition-all duration-300"
      style={{
        maxWidth: VIEWPORT_MAX_WIDTH[viewport],
        fontFamily: "var(--font-sans)",
        direction: "rtl",
        minHeight: "calc(100dvh - 280px)",
      }}
    >
      {/* Top Reassurance Notice Bar */}
      <div className="bg-amber-50 text-amber-900 text-[11px] font-bold py-1.5 px-3 rounded-md text-center mb-3 flex items-center justify-center gap-2 border border-amber-200">
        <Truck className="h-3.5 w-3.5 text-amber-600" />
        <span>التوصيل متوفر لجميع الولايات (69 ولاية) والدفع عند الاستلام.</span>
      </div>

      {/* Brand Mini Header */}
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
        <div className="font-extrabold text-base tracking-wider flex items-center gap-1">
          <span className="text-amber-600 font-black">ORVA</span>
          <span className="text-slate-900">STORE</span>
        </div>
        <div className="text-[11px] text-slate-600 flex items-center gap-1">
          <Phone className="h-3 w-3 text-amber-600" />
          <span>خدمة الزبائن: 0798282495</span>
        </div>
      </div>

      {/* Interactive Demo Order Success Toast */}
      {demoOrderSubmitted && (
        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs flex items-start gap-2 animate-in fade-in zoom-in-95">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">✅ محاكاة طلب تجريبي ناجحة!</div>
            <div className="text-[11px] mt-0.5 text-emerald-700">
              شكراً {demoForm.name}، تم اختبار إرسال الطلب للمنتج &quot;{product?.title}&quot; بنجاح دون استدعاء
              /api/orders أو المساس بقاعدة البيانات.
            </div>
          </div>
        </div>
      )}

      {isSplit ? (
        <div className="space-y-5">
          <div className="grid grid-cols-12 gap-5 items-start">
            <div className="col-span-6 min-w-0 space-y-3">{SPLIT_LEFT_COLUMN.filter(isVisible).map(renderSection)}</div>
            <div className="col-span-6 min-w-0 space-y-3">{renderSection("orderForm")}</div>
          </div>
          {SPLIT_BELOW_SECTIONS.filter(isVisible).map(renderSection)}
        </div>
      ) : (
        <div className="space-y-4">{visibleOrder.map(renderSection)}</div>
      )}

      {/* Storefront Footer */}
      <div className="mt-8 pt-4 border-t border-slate-200 text-center text-[10px] text-slate-500 pb-8">
        <div>جميع الحقوق محفوظة © 2026 ORVA Store DZ</div>
        <div className="text-[9px] text-slate-500 mt-0.5">معاينة تجريبية مؤمنة داخل الداشبورد</div>
      </div>
    </div>
  );
}
