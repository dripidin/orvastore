"use client";

import React, { useEffect, useId, useState } from "react";

import Image from "next/image";

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  EyeOff,
  Gift,
  Image as ImageIcon,
  Layers,
  Lock,
  MapPin,
  Package,
  Phone,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Star,
  Trash2,
  Truck,
  Unlock,
  User,
} from "lucide-react";

import { usePageBuilderData } from "@/components/page-builder/data-context";
import { NodeErrorBoundary } from "@/components/page-builder/node-error-boundary";
import { SectionDivider } from "@/components/page-builder/section-divider";
import { PromoBlocksSection } from "@/components/storefront/pack/landing-rich-blocks";
import { GalleryDotIndicators } from "@/components/storefront/pack/media-gallery-lightbox";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { ALGERIA_69_WILAYAS } from "@/lib/geo/wilayas-69";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import {
  type BlockNode,
  type Breakpoint,
  computeNodeStyleCss,
  computePriceSummary,
  evaluateDisplayCondition,
  type NodeAlignment,
  type PageSchema,
  resolveNodeAlignment,
  resolveNodeBadge,
  resolveNodeWithBindings,
  resolveRtlFlexJustify,
  resolveSectionDividers,
  resolveTransitionClassName,
  type SectionNode,
} from "@/lib/page-builder";
import type {
  DesktopLayoutMode,
  ProductPageLayoutConfig,
  ProductPageTemplateStyle,
} from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import { resolveClassicFormSkin, resolveFormContrastSkin } from "@/lib/settings/form-contrast";
import { type CodFormCustomizationConfig, DEFAULT_COD_FORM_CONFIG } from "@/lib/settings/storefront-theme";
import { calculateDeliveryTariff } from "@/lib/types/checkout";
import { cn } from "@/lib/utils";

const VIEWPORT_WIDTH_MAP: Record<Breakpoint, string> = {
  desktop: "1280px",
  tablet: "768px",
  mobile: "375px",
};

const VIEWPORT_LABEL_MAP: Record<Breakpoint, string> = {
  desktop: "Desktop 1280px",
  tablet: "Tablet 768px",
  mobile: "Mobile 375px",
};

const SPLIT_START_COLUMN_TYPES = new Set(["gallery", "title", "subtitle", "description"]);

export interface CanvasDemoFormState {
  name: string;
  setName: (value: string) => void;
  phone: string;
  setPhone: (value: string) => void;
  wilaya: string;
  setWilaya: (value: string) => void;
  delivery: "home" | "desk";
  setDelivery: (value: "home" | "desk") => void;
  onSubmit: (event: React.FormEvent) => void;
}

export interface CanvasV2Props {
  doc: PageSchema;
  viewport: Breakpoint;
  selectedId: string | null;
  hoveredId: string | null;
  product: Product | null;
  products: Product[];
  config?: ProductPageLayoutConfig;
  codFormConfig?: CodFormCustomizationConfig;
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode?: DesktopLayoutMode;
  demoForm?: CanvasDemoFormState;
  demoOrderSubmitted?: boolean;
  onSelectProduct?: (productId: string) => void;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onInlineEdit: (nodeId: string, key: string, value: string) => void;
  onMoveSection: (sectionId: string, delta: -1 | 1) => void;
  onDuplicate: (nodeId: string) => void;
  onToggleLock: (sectionId: string) => void;
  onDelete: (nodeId: string) => void;
  onOpenLibrary?: () => void;
  useMockPreview?: boolean;
  onToggleMockPreview?: (next: boolean) => void;
}

function NodeBadgeChip({ settings }: { settings: Record<string, unknown> }) {
  const badge = resolveNodeBadge(settings);
  if (!badge.enabled) return null;
  return (
    <span className="mb-2 inline-flex items-center px-2.5 py-0.5 font-bold text-[11px]" style={badge.style}>
      {badge.text}
    </span>
  );
}

const QUICK_ALIGN_BUTTONS: readonly { value: NodeAlignment; label: string; icon: React.ReactNode }[] = [
  { value: "right", label: "محاذاة لليمين", icon: <AlignRight className="size-2.5" aria-hidden="true" /> },
  { value: "center", label: "محاذاة للوسط", icon: <AlignCenter className="size-2.5" aria-hidden="true" /> },
  { value: "left", label: "محاذاة لليسار", icon: <AlignLeft className="size-2.5" aria-hidden="true" /> },
];

function AlignmentQuickGroup({
  currentAlign,
  onSelectAlign,
}: {
  currentAlign: NodeAlignment | null;
  onSelectAlign: (next: "auto" | NodeAlignment) => void;
}) {
  return (
    <span className="inline-flex items-center gap-0.5 border-white/25 border-s ps-1">
      {QUICK_ALIGN_BUTTONS.map((btn) => {
        const active = currentAlign === btn.value;
        return (
          <button
            key={btn.value}
            type="button"
            aria-pressed={active}
            title={active ? `${btn.label} (اضغط للعودة للتلقائي)` : btn.label}
            onClick={() => onSelectAlign(active ? "auto" : btn.value)}
            className={cn(
              "rounded p-0.5 transition-colors",
              active ? "bg-white text-blue-700 shadow-2xs" : "hover:bg-white/20",
            )}
          >
            {btn.icon}
          </button>
        );
      })}
    </span>
  );
}

function EditableText({
  nodeId,
  fieldKey,
  value,
  multiline,
  className,
  onCommit,
}: {
  nodeId: string;
  fieldKey: string;
  value: string;
  multiline?: boolean;
  className?: string;
  onCommit: (nodeId: string, key: string, next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (editing) {
    if (multiline) {
      return (
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (draft !== value) onCommit(nodeId, fieldKey, draft);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft(value);
              setEditing(false);
            }
          }}
          className="w-full rounded border border-blue-500 bg-white/90 px-2 py-1 text-slate-900 focus:outline-none"
        />
      );
    }
    return (
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft !== value) onCommit(nodeId, fieldKey, draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setEditing(false);
            if (draft !== value) onCommit(nodeId, fieldKey, draft);
          } else if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-full rounded border border-blue-500 bg-white/90 px-2 py-0.5 text-slate-900 focus:outline-none"
      />
    );
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: double-click activates inline text editing inside preview canvas
    <span
      title="انقر مرتين للتعديل المباشر"
      onDoubleClick={(e) => {
        e.stopPropagation();
        setDraft(value);
        setEditing(true);
      }}
      className={cn("cursor-text rounded px-0.5 hover:bg-blue-500/10", className)}
    >
      {value || "انقر مرتين للتحرير"}
    </span>
  );
}

function renderShippingIcon(iconName: unknown) {
  switch (iconName) {
    case "ShieldCheck":
      return <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />;
    case "Gift":
      return <Gift className="size-4 shrink-0" aria-hidden="true" />;
    case "Check":
      return <Check className="size-4 shrink-0" aria-hidden="true" />;
    default:
      return <Truck className="size-4 shrink-0" aria-hidden="true" />;
  }
}

const MemoBlockView = React.memo(function BlockView({
  block,
  viewport,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
  onInlineEdit,
}: {
  block: BlockNode;
  viewport: Breakpoint;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onInlineEdit: (nodeId: string, key: string, value: string) => void;
}) {
  const dataCtx = usePageBuilderData();
  const effective = resolveNodeWithBindings(block, viewport, dataCtx);
  const styleCss = computeNodeStyleCss(effective);
  const transitionClass = resolveTransitionClassName(effective);
  const conditionResult = evaluateDisplayCondition(effective, viewport, dataCtx);
  const align = resolveNodeAlignment(effective);
  const flexJustify = resolveRtlFlexJustify(align);
  const isSelected = selectedId === block.id;
  const isHovered = hoveredId === block.id;

  let ringClass = "";
  if (isSelected) ringClass = "ring-2 ring-blue-600 z-10";
  else if (isHovered) ringClass = "ring-1 ring-blue-400";

  const renderBlockBody = () => {
    if (block.type === "faq_item") {
      return (
        <div className="space-y-1">
          <div className="font-bold text-xs">
            <EditableText
              nodeId={block.id}
              fieldKey="question"
              value={String(effective.question ?? "سؤال")}
              onCommit={onInlineEdit}
            />
          </div>
          <div className="text-[11px] opacity-80">
            <EditableText
              nodeId={block.id}
              fieldKey="answer"
              multiline
              value={String(effective.answer ?? "إجابة")}
              onCommit={onInlineEdit}
            />
          </div>
        </div>
      );
    }

    if (block.type === "free_shipping_notice") {
      return (
        <div className="flex items-start gap-2.5" style={flexJustify ? { justifyContent: flexJustify } : undefined}>
          <span className="mt-0.5">{renderShippingIcon(effective.icon)}</span>
          <div className="min-w-0 space-y-0.5">
            <div className="font-bold text-xs">
              <EditableText
                nodeId={block.id}
                fieldKey="text"
                value={String(effective.text ?? "توصيل مجاني لجميع الولايات")}
                onCommit={onInlineEdit}
              />
            </div>
            {typeof effective.subtext === "string" && effective.subtext.trim().length > 0 && (
              <div className="text-[11px] opacity-80">
                <EditableText nodeId={block.id} fieldKey="subtext" value={effective.subtext} onCommit={onInlineEdit} />
              </div>
            )}
          </div>
        </div>
      );
    }

    if (block.type === "price_display") {
      const summary = computePriceSummary(effective, dataCtx);
      return (
        <div
          className="flex flex-wrap items-baseline gap-2.5"
          style={flexJustify ? { justifyContent: flexJustify } : undefined}
        >
          <span
            className="font-black tabular-nums leading-none"
            style={{
              fontSize: typeof effective.fontSize === "number" ? `${effective.fontSize}px` : "24px",
              color: summary.priceNowColor,
            }}
          >
            {summary.sellingPrice} {summary.currencySymbol}
          </span>
          {summary.showPriceBefore && summary.originalPrice !== null && (
            <span className="text-xs tabular-nums line-through" style={{ color: summary.priceBeforeColor }}>
              {summary.priceBeforeLabel} {summary.originalPrice} {summary.currencySymbol}
            </span>
          )}
          {summary.showSavingsBadge && summary.hasDiscount && (
            <span className="rounded-full bg-rose-100 px-2 py-0.5 font-bold text-[10px] text-rose-700">
              وفر {summary.savingsPercent}%
            </span>
          )}
        </div>
      );
    }

    return (
      <div
        style={{
          fontSize: typeof effective.fontSize === "number" ? `${effective.fontSize}px` : undefined,
        }}
      >
        <EditableText
          nodeId={block.id}
          fieldKey={effective.content !== undefined ? "content" : "titleAr"}
          multiline
          value={String(effective.content ?? effective.titleAr ?? effective.bodyAr ?? "")}
          onCommit={onInlineEdit}
        />
      </div>
    );
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: preview canvas block selection wrapper; keyboard navigation lives in LayerTreeV2
    // biome-ignore lint/a11y/useKeyWithClickEvents: pointer convenience inside canvas preview
    <div
      data-block-id={block.id}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(block.id);
      }}
      onMouseEnter={(e) => {
        e.stopPropagation();
        onHover(block.id);
      }}
      onMouseLeave={(e) => {
        e.stopPropagation();
        onHover(null);
      }}
      style={styleCss}
      className={cn(
        "relative cursor-pointer p-3 transition-shadow",
        transitionClass,
        !conditionResult.visible && "opacity-55 outline-dashed outline-1 outline-amber-400/70",
        ringClass,
      )}
    >
      {isSelected && (
        <div
          role="toolbar"
          aria-label={block.type}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="absolute start-2 -top-3 z-20 flex items-center gap-1 rounded-md bg-blue-600 px-1.5 py-0.5 font-bold text-[10px] text-white shadow"
        >
          <span>{block.type}</span>
          <AlignmentQuickGroup
            currentAlign={align}
            onSelectAlign={(next) => onInlineEdit(block.id, "style.align", next)}
          />
        </div>
      )}
      {!conditionResult.visible && (
        <div className="mb-1.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-medium text-[9px] text-amber-800">
          <EyeOff className="size-2.5" aria-hidden="true" />
          <span>مخفي بالشرط: {conditionResult.reason}</span>
        </div>
      )}
      <NodeBadgeChip settings={effective} />
      {renderBlockBody()}
    </div>
  );
});

const STAR_SLOTS = [1, 2, 3, 4, 5] as const;

const MemoSectionView = React.memo(function SectionView({
  section,
  viewport,
  isFirst,
  isLast,
  selectedId,
  hoveredId,
  product,
  products,
  config,
  codFormConfig,
  isClassicStore,
  demoForm,
  onSelectProduct,
  onSelect,
  onHover,
  onInlineEdit,
  onMoveSection,
  onDuplicate,
  onToggleLock,
  onDelete,
}: {
  section: SectionNode;
  viewport: Breakpoint;
  isFirst: boolean;
  isLast: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  product: Product | null;
  products: Product[];
  config?: ProductPageLayoutConfig;
  codFormConfig?: CodFormCustomizationConfig;
  isClassicStore?: boolean;
  demoForm?: CanvasDemoFormState;
  onSelectProduct?: (productId: string) => void;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onInlineEdit: (nodeId: string, key: string, value: string) => void;
  onMoveSection: (sectionId: string, delta: -1 | 1) => void;
  onDuplicate: (nodeId: string) => void;
  onToggleLock: (sectionId: string) => void;
  onDelete: (nodeId: string) => void;
}) {
  const dataCtx = usePageBuilderData();
  const orderFormId = useId();
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [previewWilayaCode, setPreviewWilayaCode] = useState(16);
  const [previewCommune, setPreviewCommune] = useState("الجزائر الوسطى");
  const [previewPhone2, setPreviewPhone2] = useState("");
  const [previewAddress, setPreviewAddress] = useState("");
  const [previewCommunes, setPreviewCommunes] = useState<
    { id: number; commune_name_ar: string; commune_name_fr: string }[]
  >([]);

  useEffect(() => {
    if (section.type !== "orderForm") return;
    const controller = new AbortController();
    const fallbackWilaya = ALGERIA_69_WILAYAS.find((w) => w.code === previewWilayaCode);
    const fallbackCommune = fallbackWilaya?.capitalNameAr ?? "";

    void fetch(`/api/delivery-communes?wilaya=${encodeURIComponent(String(previewWilayaCode))}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: { ok?: boolean; communes?: { id: number; commune_name_ar: string; commune_name_fr: string }[] } | null,
        ) => {
          if (controller.signal.aborted) return;
          const list = data?.ok && Array.isArray(data.communes) ? data.communes : [];
          setPreviewCommunes(list);
          if (list.length > 0 && list[0]) {
            setPreviewCommune(list[0].commune_name_ar);
          } else if (fallbackCommune) {
            setPreviewCommune(fallbackCommune);
          }
        },
      )
      .catch(() => {
        if (!controller.signal.aborted && fallbackCommune) {
          setPreviewCommunes([]);
          setPreviewCommune(fallbackCommune);
        }
      });

    return () => controller.abort();
  }, [previewWilayaCode, section.type]);

  if (!section.visible) return null;

  const effective = resolveNodeWithBindings(section, viewport, dataCtx);
  const styleCss = computeNodeStyleCss(effective);
  const transitionClass = resolveTransitionClassName(effective);
  const conditionResult = evaluateDisplayCondition(effective, viewport, dataCtx);
  const align = resolveNodeAlignment(effective);
  const flexJustify = resolveRtlFlexJustify(align);
  const dividers = resolveSectionDividers(effective);
  const isSelected = selectedId === section.id;
  const isHovered = hoveredId === section.id;

  let outlineClass = "";
  if (isSelected) outlineClass = "ring-2 ring-blue-600 z-10";
  else if (isHovered) outlineClass = "ring-1 ring-blue-400";

  const renderSectionBody = () => {
    switch (section.type) {
      case "header_nav":
        return (
          <div className="flex items-center justify-between border-b pb-3">
            <span className="font-black text-base" style={{ color: "var(--theme-color-primary)" }}>
              <EditableText
                nodeId={section.id}
                fieldKey="brandName"
                value={String(effective.brandName ?? "ORVA STORE")}
                onCommit={onInlineEdit}
              />
            </span>
            <span className="text-xs opacity-75">{String(effective.supportPhone ?? "0798282495")}</span>
          </div>
        );

      case "hero_banner":
        return (
          <div
            className="space-y-2 py-4"
            style={{
              textAlign: align ?? "center",
            }}
          >
            <h2 className="font-extrabold text-xl" style={{ fontFamily: "var(--theme-font-heading)" }}>
              <EditableText
                nodeId={section.id}
                fieldKey="heading"
                value={String(effective.heading ?? "أفضل تجربة تسوّق")}
                onCommit={onInlineEdit}
              />
            </h2>
            <p className="text-xs opacity-80">
              <EditableText
                nodeId={section.id}
                fieldKey="subheading"
                multiline
                value={String(effective.subheading ?? "")}
                onCommit={onInlineEdit}
              />
            </p>
            {typeof effective.ctaLabel === "string" && effective.ctaLabel.length > 0 && (
              <span
                className="inline-block px-4 py-1.5 font-bold text-xs"
                style={{
                  backgroundColor: "var(--theme-color-primary, #d97706)",
                  color: "var(--theme-color-primary-foreground, #ffffff)",
                  borderRadius: "var(--theme-button-radius, 12px)",
                }}
              >
                {String(effective.ctaLabel)}
              </span>
            )}
          </div>
        );

      case "product_grid": {
        const limit = typeof effective.limit === "number" ? effective.limit : 4;
        const collectionId = typeof effective.collectionId === "string" ? effective.collectionId : "";
        const filtered = collectionId ? products.filter((p) => p.categoryId === collectionId) : products;
        const items = filtered.slice(0, Math.max(1, limit));
        const cols = typeof effective.columns === "number" ? Math.min(4, Math.max(1, effective.columns)) : 3;
        return (
          <div className="space-y-3">
            <h3 className="font-bold text-sm">
              <EditableText
                nodeId={section.id}
                fieldKey="heading"
                value={String(effective.heading ?? "منتجات قد تعجبك")}
                onCommit={onInlineEdit}
              />
            </h3>
            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: `repeat(${viewport === "mobile" ? 1 : cols}, minmax(0, 1fr))` }}
            >
              {(items.length > 0 ? items : [{ id: "mock_1", title: "باقة أورفا النموذجية", sellingPrice: 3900 }]).map(
                (item) => (
                  <div
                    key={item.id}
                    className="space-y-1 border p-2.5 text-xs"
                    style={{
                      borderRadius: "var(--theme-radius-md, 12px)",
                      backgroundColor: "var(--theme-color-surface, #f8fafc)",
                    }}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShoppingBag className="size-3.5 opacity-60" />
                      <span className="truncate">{item.title}</span>
                    </div>
                    {effective.showPrice !== false && (
                      <div className="font-bold" style={{ color: "var(--theme-color-primary)" }}>
                        {item.sellingPrice} د.ج
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>
          </div>
        );
      }

      case "testimonials":
        return (
          <div className="space-y-2">
            <h3 className="font-bold text-sm">
              <EditableText
                nodeId={section.id}
                fieldKey="heading"
                value={String(effective.heading ?? "آراء عملائنا")}
                onCommit={onInlineEdit}
              />
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {["الجزائر العاصمة", "وهران"].map((wilaya) => (
                <div
                  key={wilaya}
                  className="border p-2.5 text-xs"
                  style={{ borderRadius: "var(--theme-radius-md, 12px)" }}
                >
                  <div className="mb-1 flex items-center gap-1 text-amber-500">
                    <Star className="size-3 fill-current" />
                    <span className="font-bold text-slate-900">تقييم موثق — {wilaya}</span>
                  </div>
                  <p className="text-[11px] opacity-80">جودة ممتازة وتوصيل سريع في الموعد.</p>
                </div>
              ))}
            </div>
          </div>
        );

      case "footer":
        return (
          <div className={cn("border-t pt-3 text-[11px] opacity-75", !align && "text-center")}>
            <EditableText
              nodeId={section.id}
              fieldKey="copyrightText"
              value={String(effective.copyrightText ?? "جميع الحقوق محفوظة © 2026 ORVA Store DZ")}
              onCommit={onInlineEdit}
            />
          </div>
        );

      case "gallery": {
        const productImages = (dataCtx.product?.images ?? product?.images ?? []).filter(
          (url) => typeof url === "string" && url.trim().length > 0,
        );
        const slides =
          productImages.length > 0
            ? productImages.map((src, i) => ({ id: `${src}#${i + 1}`, src, label: `صورة ${i + 1}`, num: i + 1 }))
            : [
                { id: "mock-slide-cover", src: "", label: "صورة الغلاف الرئيسية", num: 1 },
                { id: "mock-slide-details", src: "", label: "تفاصيل المنتج", num: 2 },
                { id: "mock-slide-box", src: "", label: "المحتويات والعلبة", num: 3 },
              ];
        const safeGalleryIndex = Math.min(galleryIndex, Math.max(0, slides.length - 1));
        const activeSlide = slides[safeGalleryIndex] ?? slides[0];
        const dotsEnabled = effective["gallery.dotsEnabled"] !== false;
        const rawDotStyle = effective["gallery.dotStyle"];
        const dotStyle = rawDotStyle === "pills" || rawDotStyle === "bars" ? rawDotStyle : "dots";
        const dotPosition = effective["gallery.dotPosition"] === "below_stage" ? "below_stage" : "overlay_bottom";
        const dotActiveColor =
          typeof effective["gallery.dotActiveColor"] === "string" && effective["gallery.dotActiveColor"].trim()
            ? effective["gallery.dotActiveColor"].trim()
            : "#d97706";
        const dotInactiveColor =
          typeof effective["gallery.dotInactiveColor"] === "string" && effective["gallery.dotInactiveColor"].trim()
            ? effective["gallery.dotInactiveColor"].trim()
            : "#cbd5e1";
        const showThumbnails = effective["gallery.showThumbnails"] !== false;
        const pureWhite = effective.studioBackground === "pure_white";
        const hasMultiple = slides.length > 1;

        return (
          <div className="space-y-2.5">
            <div className="relative">
              <div
                dir="rtl"
                className={cn(
                  "flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                  hasMultiple ? "gap-3 px-2" : "px-0",
                )}
              >
                {slides.map((slide, idx) => {
                  const isCurrent = idx === safeGalleryIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGalleryIndex(idx);
                      }}
                      className={cn(
                        "relative flex shrink-0 snap-start items-center justify-center overflow-hidden border transition-shadow",
                        hasMultiple ? "flex-[0_0_88%]" : "flex-[0_0_100%]",
                        isClassicStore ? "aspect-square" : "aspect-4/3",
                        pureWhite
                          ? "border-slate-200 bg-white p-3 ring-1 ring-slate-100"
                          : "border-slate-200/80 bg-white",
                        isCurrent && hasMultiple && "ring-1 ring-amber-500/35",
                      )}
                      style={{
                        borderRadius: isClassicStore ? "var(--theme-radius-lg, 20px)" : "var(--theme-radius-lg, 20px)",
                      }}
                    >
                      {slide.src ? (
                        <Image
                          src={slide.src}
                          alt={String(dataCtx.product?.title ?? product?.title ?? "معاينة المعرض")}
                          fill
                          sizes="(max-width: 768px) 88vw, 440px"
                          unoptimized={shouldUseUnoptimizedImage(slide.src)}
                          className="object-contain p-3"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1.5 text-slate-400">
                          <ImageIcon className="size-8" aria-hidden="true" />
                          <span className="font-medium text-slate-600 text-xs">{slide.label}</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {hasMultiple && (
                <span className="pointer-events-none absolute top-2.5 right-4 rounded-full bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] text-white tabular-nums">
                  {safeGalleryIndex + 1}/{slides.length}
                </span>
              )}
            </div>

            {dotsEnabled && hasMultiple && (
              <GalleryDotIndicators
                count={slides.length}
                activeIndex={safeGalleryIndex}
                onSelect={setGalleryIndex}
                dotStyle={dotStyle}
                dotPosition="below_stage"
                dotActiveColor={dotActiveColor}
                dotInactiveColor={dotInactiveColor}
              />
            )}

            {showThumbnails && hasMultiple && (
              <div className="flex items-center justify-center gap-1.5">
                {slides.map((slide) => (
                  <button
                    key={`thumb-${slide.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setGalleryIndex(slide.num - 1);
                    }}
                    className={cn(
                      "relative flex size-10 items-center justify-center overflow-hidden rounded-lg border font-medium text-[9px] transition-all",
                      slide.num - 1 === safeGalleryIndex
                        ? "border-amber-500 ring-1 ring-amber-500/40"
                        : "border-slate-200 opacity-70 hover:opacity-100",
                    )}
                  >
                    {slide.src ? (
                      <Image
                        src={slide.src}
                        alt=""
                        fill
                        sizes="40px"
                        unoptimized={shouldUseUnoptimizedImage(slide.src)}
                        className="object-cover"
                      />
                    ) : (
                      <span>#{slide.num}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      }

      case "title": {
        const activeProduct = dataCtx.product ?? product;
        const sellPrice = Number(activeProduct?.sellingPrice ?? 4900);
        const origPrice = activeProduct?.originalPrice != null ? Number(activeProduct.originalPrice) : sellPrice + 2500;
        const hasSavings = origPrice > sellPrice;
        const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
        const showBadge = effective.showBadge !== false;
        const showRating = effective.showRating !== false;
        const showSubtitle = effective.showSubtitle !== false;
        const showPriceBox = effective.showPriceBox !== false && formCfg.showPriceNow !== false;
        const showTrustStrip = effective.showTrustStrip !== false;
        const showQuickCta = effective.showQuickCta !== false;
        const shippingBadgeAr = formatShippingBadgeAr(activeProduct?.shippingPolicy);

        return (
          <div
            className={cn("space-y-2.5 border p-3.5", !align && "text-right")}
            style={{
              borderRadius: isClassicStore ? "var(--theme-radius-md, 12px)" : "var(--theme-radius-lg, 16px)",
              backgroundColor: "var(--theme-color-surface, #ffffff)",
              borderColor: "var(--theme-color-border, #e2e8f0)",
            }}
          >
            {(showBadge || showRating) && (
              <div
                className="flex flex-wrap items-center justify-between gap-2"
                style={flexJustify ? { justifyContent: flexJustify } : undefined}
              >
                {showBadge && (
                  <span
                    className="inline-flex items-center px-2.5 py-0.5 font-bold text-[10px]"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--theme-color-primary, #d97706) 14%, transparent)",
                      color: "var(--theme-color-primary, #b45309)",
                      borderRadius: "var(--theme-radius-badge, 9999px)",
                    }}
                  >
                    {isClassicStore ? "متوفر في المخزون" : "باقة متكاملة · عرض محدود"}
                  </span>
                )}
                {showRating && (
                  <div className="flex items-center gap-1 text-[10px] opacity-75">
                    <div className="flex" style={{ color: "var(--theme-color-primary, #f59e0b)" }}>
                      {STAR_SLOTS.map((slot) => (
                        <Star key={slot} className="size-3 fill-current" />
                      ))}
                    </div>
                    <span className="font-bold font-mono">4.9 / 5</span>
                  </div>
                )}
              </div>
            )}

            {formCfg.showHeadline !== false && (
              <h1
                className={cn("font-black leading-snug", isClassicStore ? "text-base" : "text-lg")}
                style={{ fontFamily: "var(--theme-font-heading)" }}
              >
                {String(activeProduct?.title ?? "عنوان المنتج الرئيسي")}
              </h1>
            )}

            {showSubtitle && activeProduct?.subtitle && (
              <p className="text-[11px] leading-relaxed opacity-80">{activeProduct.subtitle}</p>
            )}

            {showPriceBox && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border p-2.5"
                style={{
                  borderRadius: "var(--theme-radius-md, 12px)",
                  borderColor: "var(--theme-color-border, #e2e8f0)",
                  backgroundColor: "var(--theme-color-background, #ffffff)",
                  ...(flexJustify ? { justifyContent: flexJustify } : {}),
                }}
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-black font-mono text-lg" style={{ color: "var(--theme-color-primary)" }}>
                    {new Intl.NumberFormat("fr-DZ").format(sellPrice)} د.ج
                  </span>
                  {formCfg.showPriceBefore !== false && hasSavings && (
                    <span className="font-mono text-[11px] line-through opacity-55">
                      {new Intl.NumberFormat("fr-DZ").format(origPrice)} د.ج
                    </span>
                  )}
                  {formCfg.showSavingsBadge !== false && hasSavings && (
                    <span className="rounded bg-rose-50 px-1.5 py-0.5 font-bold text-[10px] text-rose-600">
                      توفير {new Intl.NumberFormat("fr-DZ").format(origPrice - sellPrice)} د.ج
                    </span>
                  )}
                </div>
                {shippingBadgeAr && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-bold text-[10px] text-emerald-700">
                    <Truck className="size-3" />
                    {shippingBadgeAr}
                  </span>
                )}
              </div>
            )}

            {showTrustStrip && (
              <div className="grid grid-cols-2 gap-2 border-t pt-2 text-[10px]">
                <div className="flex items-center gap-1.5 rounded-lg border bg-background/60 p-1.5">
                  <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" />
                  <span className="font-bold">المعاينة قبل الدفع</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg border bg-background/60 p-1.5">
                  <Truck className="size-3.5 shrink-0" style={{ color: "var(--theme-color-primary)" }} />
                  <span className="font-bold">توصيل سريع 69 ولاية</span>
                </div>
              </div>
            )}

            {showQuickCta && !isClassicStore && (
              <div
                className="py-2 text-center font-black text-[11px]"
                style={{
                  backgroundColor: "var(--theme-color-primary, #d97706)",
                  color: "var(--theme-color-primary-foreground, #ffffff)",
                  borderRadius: "var(--theme-button-radius, 12px)",
                }}
              >
                اطلب الآن — الدفع عند الاستلام ({new Intl.NumberFormat("fr-DZ").format(sellPrice)} د.ج)
              </div>
            )}
          </div>
        );
      }

      case "subtitle":
        return (
          <div
            className="border p-2.5 text-xs leading-relaxed"
            style={{
              borderRadius: "var(--theme-radius-md, 12px)",
              backgroundColor: "var(--theme-color-surface, #f8fafc)",
              borderColor: "var(--theme-color-border, #e2e8f0)",
            }}
          >
            <EditableText
              nodeId={section.id}
              fieldKey="text"
              value={String(
                effective.text && String(effective.text).trim().length > 0
                  ? effective.text
                  : (dataCtx.product?.subtitle ?? product?.subtitle ?? "وصف فرعي جذاب يوضح أبرز ميزة للمنتج."),
              )}
              onCommit={onInlineEdit}
            />
          </div>
        );

      case "orderForm": {
        const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
        if (formCfg.showOrderForm === false) {
          return (
            <div className="rounded-xl border border-dashed bg-white px-4 py-5 text-center text-slate-600 text-xs">
              الطلب من هذه الصفحة متوقف حالياً.
            </div>
          );
        }
        const activeProduct = dataCtx.product ?? product;
        const sellPrice = Number(activeProduct?.sellingPrice ?? 4900);
        const origPrice = activeProduct?.originalPrice != null ? Number(activeProduct.originalPrice) : sellPrice + 2500;
        const savings = origPrice > sellPrice ? origPrice - sellPrice : 0;
        const currentWilaya = ALGERIA_69_WILAYAS.find((w) => w.code === previewWilayaCode) ?? ALGERIA_69_WILAYAS[15];
        const baseHomeFee = calculateDeliveryTariff(currentWilaya.code, "DOMICILE");
        const baseDeskFee = calculateDeliveryTariff(currentWilaya.code, "STOP_DESK");
        const shippingMode = activeProduct?.shippingPolicy?.mode ?? "standard";
        const homeFee = shippingMode === "free_all" ? 0 : baseHomeFee;
        const deskFee = shippingMode === "free_all" || shippingMode === "free_stopdesk" ? 0 : baseDeskFee;
        const isDesk = demoForm?.delivery === "desk";
        const activeFee = isDesk ? deskFee : homeFee;
        const total = sellPrice + activeFee;
        const formFieldGrid =
          viewport === "mobile" ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-2 sm:grid-cols-2";

        const skin =
          formCfg.formStyle === "monochrome"
            ? resolveFormContrastSkin(formCfg.formContrast, formCfg.accentColor)
            : resolveClassicFormSkin(formCfg.accentColor);
        let radiusClass = "rounded-2xl";
        if (formCfg.cornerRadius === "sharp") radiusClass = "rounded-md";
        else if (formCfg.cornerRadius === "pill") radiusClass = "rounded-3xl";

        let cardElevationClass = "";
        if (formCfg.cardStyle === "elevated") cardElevationClass = "shadow-xl";
        else if (formCfg.cardStyle === "borderless") cardElevationClass = "border-0 shadow-none";

        return (
          <div
            className={cn(
              radiusClass,
              cardElevationClass,
              formCfg.compactMode ? "space-y-2.5 p-3.5" : "space-y-3 p-4",
              "border-2",
              formCfg.formStyle === "monochrome"
                ? "border-neutral-700 text-neutral-50"
                : "border-slate-200 text-slate-900",
            )}
          >
            {formCfg.showHeaderSection !== false && (
              <div className={cn("space-y-1 border-b pb-2", skin.rule)}>
                <span className={cn("inline-block w-fit rounded-full px-2 py-0.5 font-bold text-[10px]", skin.badge)}>
                  {formCfg.headerBadgeAr}
                </span>
                <div className={cn("font-black text-sm", skin.title)}>
                  <EditableText
                    nodeId={section.id}
                    fieldKey="headerTitleAr"
                    value={String(effective.headerTitleAr || formCfg.headerTitleAr)}
                    onCommit={onInlineEdit}
                  />
                </div>
              </div>
            )}

            <div className="space-y-2.5 text-[11px]">
              {/* 1. Customer Name */}
              <div className="space-y-1">
                <label
                  htmlFor={`${orderFormId}-name`}
                  className={cn("flex items-center gap-1 font-bold text-[10px]", skin.label)}
                >
                  <User className="size-3" aria-hidden="true" />
                  <span>الاسم واللقب الكريم</span>
                  <span className={skin.required}>*</span>
                </label>
                <input
                  id={`${orderFormId}-name`}
                  type="text"
                  value={demoForm?.name ?? ""}
                  onChange={(e) => demoForm?.setName(e.target.value)}
                  placeholder="مثال: كريم بن علي"
                  className={skin.input}
                />
              </div>

              {/* 2. Phone & Secondary Phone */}
              <div className={formFieldGrid}>
                <div className="space-y-1">
                  <label
                    htmlFor={`${orderFormId}-phone`}
                    className={cn("flex items-center gap-1 font-bold text-[10px]", skin.label)}
                  >
                    <Phone className="size-3" aria-hidden="true" />
                    <span>رقم الهاتف للتواصل</span>
                    <span className={skin.required}>*</span>
                  </label>
                  <input
                    id={`${orderFormId}-phone`}
                    type="tel"
                    dir="ltr"
                    value={demoForm?.phone ?? ""}
                    onChange={(e) => demoForm?.setPhone(e.target.value)}
                    placeholder="05 / 06 / 07 XX XX XX XX"
                    className={cn(skin.input, "text-right font-mono")}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${orderFormId}-phone2`}
                    className={cn("flex items-center gap-1 font-bold text-[10px]", skin.label)}
                  >
                    <Phone className="size-3 opacity-70" aria-hidden="true" />
                    <span>رقم ثانٍ (اختياري)</span>
                  </label>
                  <input
                    id={`${orderFormId}-phone2`}
                    type="tel"
                    dir="ltr"
                    value={previewPhone2}
                    onChange={(e) => setPreviewPhone2(e.target.value)}
                    placeholder="رقم احتياطي"
                    className={cn(skin.input, "text-right font-mono")}
                  />
                </div>
              </div>

              {/* 3. Cascading Wilaya & Commune Selectors */}
              <div className={formFieldGrid}>
                <div className="space-y-1">
                  <label
                    htmlFor={`${orderFormId}-wilaya`}
                    className={cn("flex items-center gap-1 font-bold text-[10px]", skin.label)}
                  >
                    <MapPin className="size-3" aria-hidden="true" />
                    <span>الولاية (69 ولاية)</span>
                    <span className={skin.required}>*</span>
                  </label>
                  <select
                    id={`${orderFormId}-wilaya`}
                    value={previewWilayaCode}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const code = Number(e.target.value);
                      if (!Number.isFinite(code)) return;
                      setPreviewWilayaCode(code);
                      const matched = ALGERIA_69_WILAYAS.find((w) => w.code === code);
                      if (matched) {
                        demoForm?.setWilaya(`${matched.paddedCode} - ${matched.nameAr}`);
                      }
                    }}
                    className={cn(skin.input, "cursor-pointer")}
                  >
                    {ALGERIA_69_WILAYAS.map((w) => (
                      <option key={w.code} value={w.code} className="bg-white text-slate-900">
                        {w.paddedCode} - {w.nameAr} ({w.nameFr})
                      </option>
                    ))}
                  </select>
                </div>

                {formCfg.showCommuneField !== false && (
                  <div className="space-y-1">
                    <label
                      htmlFor={`${orderFormId}-commune`}
                      className={cn("flex items-center gap-1 font-bold text-[10px]", skin.label)}
                    >
                      <Building2 className="size-3" aria-hidden="true" />
                      <span>البلدية أو المدينة</span>
                      <span className={skin.required}>*</span>
                    </label>
                    <select
                      id={`${orderFormId}-commune`}
                      value={previewCommune}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setPreviewCommune(e.target.value)}
                      className={cn(skin.input, "cursor-pointer")}
                    >
                      {previewCommunes.length === 0 ? (
                        <option value={currentWilaya.capitalNameAr} className="bg-white text-slate-900">
                          {currentWilaya.capitalNameAr} ({currentWilaya.capitalNameFr})
                        </option>
                      ) : (
                        previewCommunes.map((c) => (
                          <option key={c.id} value={c.commune_name_ar} className="bg-white text-slate-900">
                            {c.commune_name_ar} ({c.commune_name_fr})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
              </div>

              {effective.showCommuneOfficeNotice !== false && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[10px] text-emerald-900">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 font-bold text-[9px] text-white">
                      <MapPin className="size-2.5" aria-hidden="true" />
                      مكتب استلام متوفر
                    </span>
                    <span className="font-bold">بلدية {previewCommune || currentWilaya.capitalNameAr}</span>
                  </div>
                </div>
              )}

              {formCfg.showDeliveryChoice !== false && (
                <div className="space-y-1">
                  <span className={cn("block font-bold text-[10px]", skin.label)}>مكان الاستلام:</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        demoForm?.setDelivery("home");
                      }}
                      className={cn(
                        "rounded-lg border p-2 text-right transition-all",
                        !isDesk ? skin.cardSelected : skin.cardIdle,
                      )}
                    >
                      <div className="font-semibold text-[11px]">توصيل للمنزل</div>
                      <div className={cn("font-mono text-[9px]", skin.muted)}>
                        {homeFee === 0 ? "مجاني" : `${homeFee} د.ج`}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        demoForm?.setDelivery("desk");
                      }}
                      className={cn(
                        "rounded-lg border p-2 text-right transition-all",
                        isDesk ? skin.cardSelected : skin.cardIdle,
                      )}
                    >
                      <div className="font-semibold text-[11px]">مكتب الشحن</div>
                      <div className={cn("font-mono text-[9px]", skin.muted)}>
                        {deskFee === 0 ? "مجاني" : `${deskFee} د.ج`}
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {formCfg.showCustomerAddress !== false && !isDesk && (
                <div className="space-y-1">
                  <label htmlFor={`${orderFormId}-address`} className={cn("block font-bold text-[10px]", skin.label)}>
                    عنوان التوصيل{" "}
                    {formCfg.requireDeliveryAddress ? <span className={skin.required}>*</span> : "(اختياري)"}
                  </label>
                  <input
                    id={`${orderFormId}-address`}
                    type="text"
                    value={previewAddress}
                    onChange={(e) => setPreviewAddress(e.target.value)}
                    placeholder="الشارع، الحي، رقم المنزل"
                    className={skin.input}
                  />
                </div>
              )}

              {formCfg.showPickupOfficeWarning !== false && isDesk && (
                <div
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-[10px]",
                    skin.inverse
                      ? "border-neutral-300 bg-neutral-100 text-neutral-800"
                      : "border-amber-200 bg-amber-50 text-amber-900",
                  )}
                >
                  تنبيه عند عدم توفر مكتب استلام داخل البلدية المختارة
                </div>
              )}

              {formCfg.showSummaryBox !== false && (
                <div className={cn("space-y-1 rounded-lg border p-2.5 text-[11px]", skin.summary)}>
                  <div className={cn("flex justify-between", skin.body)}>
                    <span>سعر الباقة:</span>
                    <span className={cn("font-mono", skin.title)}>
                      {new Intl.NumberFormat("fr-DZ").format(sellPrice)} د.ج
                    </span>
                  </div>
                  {formCfg.showOriginalPriceComparison !== false && origPrice > sellPrice && (
                    <div className={cn("flex justify-between", skin.muted)}>
                      <span>السعر السابق:</span>
                      <span className="font-mono line-through">
                        {new Intl.NumberFormat("fr-DZ").format(origPrice)} د.ج
                      </span>
                    </div>
                  )}
                  <div className={cn("flex justify-between", skin.body)}>
                    <span>التوصيل ({currentWilaya.nameAr}):</span>
                    <span className={cn("font-mono", skin.title)}>
                      {activeFee === 0 ? formCfg.freeShippingLabelAr : `${activeFee} د.ج`}
                    </span>
                  </div>
                  <div className={cn("flex justify-between border-t pt-1 font-bold", skin.rule, skin.title)}>
                    <span>المجموع عند الاستلام:</span>
                    <span className="font-mono text-xs">{new Intl.NumberFormat("fr-DZ").format(total)} د.ج</span>
                  </div>
                  {formCfg.showSavingsBadge !== false && savings > 0 && (
                    <div className="pt-0.5 text-end">
                      <span className="rounded bg-emerald-100 px-2 py-0.5 font-bold text-[10px] text-emerald-800">
                        وفّرت {new Intl.NumberFormat("fr-DZ").format(savings)} د.ج
                      </span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (demoForm) {
                    demoForm.onSubmit(e as unknown as React.FormEvent);
                  }
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-center gap-1.5 px-3 py-2 font-black text-xs shadow-sm transition",
                  skin.submit,
                )}
                style={{ borderRadius: "var(--theme-button-radius, 12px)" }}
              >
                <CheckCircle2 className="size-3.5" />
                <span>{String(effective.submitButtonTextAr || formCfg.submitButtonTextAr)}</span>
              </button>

              {formCfg.showReassuranceNote !== false && (
                <p className={cn("text-center text-[10px]", skin.muted)}>{formCfg.reassuranceTextAr}</p>
              )}
            </div>
          </div>
        );
      }

      case "description": {
        const activeProduct = dataCtx.product ?? product;
        return (
          <div className="space-y-1.5 text-xs">
            <div
              className="flex items-center gap-1.5 font-bold"
              style={flexJustify ? { justifyContent: flexJustify } : undefined}
            >
              <Package className="size-3.5" style={{ color: "var(--theme-color-primary)" }} />
              <EditableText
                nodeId={section.id}
                fieldKey="heading"
                value={String(effective.heading ?? "تفاصيل ومواصفات المنتج")}
                onCommit={onInlineEdit}
              />
            </div>
            <p className="text-[11px] leading-relaxed opacity-80">
              {String(activeProduct?.description ?? "تفاصيل كاملة ومواصفات دقيقة توضّح جودة المنتج للعميل.")}
            </p>
          </div>
        );
      }

      case "features": {
        const highlights = dataCtx.product?.highlights ?? product?.highlights ?? [];
        const items =
          highlights.length > 0
            ? highlights
            : ["تصميم عملي وجودة مضمونة", "حق المعاينة قبل الدفع", "توصيل سريع إلى 69 ولاية"];
        return (
          <div className="space-y-1.5 text-xs">
            <div className="font-bold">أهم المميزات والقطع المرفقة</div>
            <ul className="space-y-1 text-[11px] opacity-85">
              {items.map((itemText) => (
                <li
                  key={itemText}
                  className="flex items-center gap-1.5"
                  style={flexJustify ? { justifyContent: flexJustify } : undefined}
                >
                  <span style={{ color: "var(--theme-color-primary)" }}>✓</span>
                  <span>{itemText}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      }

      case "specs": {
        const fields = dataCtx.product?.customFields ?? product?.customFields ?? [];
        if (fields.length === 0) {
          return (
            <div className="rounded-lg border border-dashed p-3 text-center text-[11px] opacity-70">
              جدول المواصفات المخصص: يظهر تلقائياً عند إضافة خصائص في محرر المنتج.
            </div>
          );
        }
        return (
          <div className="space-y-1.5 text-xs">
            <div className="font-bold">جدول المواصفات ({fields.length})</div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {fields.slice(0, 4).map((f) => (
                <div key={f.id} className="flex justify-between rounded border bg-background/60 px-2 py-1">
                  <span className="opacity-70">{f.label}:</span>
                  <span className="font-bold">{f.value}</span>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "promoBanner": {
        const hasBlocks = (config?.landingBlocks?.length ?? 0) > 0;
        const rawCountdown =
          typeof effective.countdownTextAr === "string" && effective.countdownTextAr.trim()
            ? effective.countdownTextAr
            : (config?.promoCountdownTextAr ?? "");
        const countdown = rawCountdown.trim();
        if (!hasBlocks && !countdown) {
          return (
            <div className="rounded-lg border border-dashed p-3 text-center text-[11px] opacity-70">
              بلوكات العرض الترويجية — أضف بلوكاً مخصصاً أدناه أو من «باني المحتوى».
            </div>
          );
        }
        return (
          <PromoBlocksSection
            blocks={config?.landingBlocks}
            countdownTextAr={countdown}
            isSpreeVisual={Boolean(isClassicStore)}
            liquidContext={{
              productTitle: String(dataCtx.product?.title ?? product?.title ?? "منتج ORVA"),
              productPriceDzd: Number(dataCtx.product?.sellingPrice ?? product?.sellingPrice ?? 4900),
              shippingBadgeAr: formatShippingBadgeAr((dataCtx.product ?? product)?.shippingPolicy) ?? undefined,
              hasFreeShipping: Boolean(
                (dataCtx.product ?? product)?.shippingPolicy &&
                  (dataCtx.product ?? product)?.shippingPolicy?.mode !== "standard",
              ),
            }}
          />
        );
      }

      case "benefits":
        return (
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="flex items-start gap-2 rounded-lg border bg-background/60 p-2">
              <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-bold">المعاينة قبل الدفع</div>
                <div className="text-[10px] opacity-70">افحص طردك يداً بيد</div>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg border bg-background/60 p-2">
              <Truck className="size-4 shrink-0" style={{ color: "var(--theme-color-primary)" }} />
              <div>
                <div className="font-bold">توصيل سريع ومضمون</div>
                <div className="text-[10px] opacity-70">نحو 69 ولاية</div>
              </div>
            </div>
          </div>
        );

      case "reviews": {
        const reviews = config?.reviews ?? [];
        return (
          <div className="space-y-1.5 text-xs">
            <div className="font-bold">آراء وتقييمات الزبائن ({reviews.length})</div>
            {reviews.length === 0 ? (
              <p className="text-[11px] opacity-70">تقييمات افتراضية موثقة للمنتج — خصّصها من باني المحتوى.</p>
            ) : (
              <div className="space-y-1.5">
                {reviews.slice(0, 2).map((rev) => (
                  <div key={rev.id} className="rounded-lg border bg-background/60 p-2 text-[11px]">
                    <div className="font-bold">
                      {rev.author} {rev.wilaya ? `• ${rev.wilaya}` : ""} ({rev.rating}/5 ★)
                    </div>
                    <p className="opacity-80">{rev.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      case "faq":
        return (
          <div className="space-y-1.5">
            <div className="font-bold text-xs">
              <EditableText
                nodeId={section.id}
                fieldKey="heading"
                value={String(effective.heading ?? "الأسئلة الشائعة")}
                onCommit={onInlineEdit}
              />
            </div>
            {section.blocks.length === 0 && (
              <p className="text-[11px] opacity-70">تظهر الأسئلة الشائعة الافتراضية لمتجر ORVA تلقائياً.</p>
            )}
          </div>
        );

      case "relatedProducts": {
        const others = products.filter((p) => p.id !== product?.id).slice(0, 2);
        return (
          <div className="space-y-2">
            <div className="font-bold text-xs">منتجات مقترحة</div>
            {others.length === 0 ? (
              <p className="text-[11px] opacity-70">تظهر هنا المنتجات المقترحة تلقائياً.</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {others.map((prod) => (
                  <div
                    key={prod.id}
                    className="flex items-center justify-between rounded-lg border bg-background/70 p-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-[11px]">{prod.title}</div>
                      <div className="font-bold font-mono text-[10px]" style={{ color: "var(--theme-color-primary)" }}>
                        {new Intl.NumberFormat("fr-DZ").format(prod.sellingPrice)} د.ج
                      </div>
                    </div>
                    {onSelectProduct && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectProduct(prod.id);
                        }}
                        className="shrink-0 rounded border px-2 py-0.5 text-[10px] hover:bg-muted"
                      >
                        معاينة
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      default: {
        const showHeading = !(section.blocks.length > 0 && effective.heading === "");
        return (
          <div className="space-y-1">
            {showHeading && (
              <div className="font-bold text-xs">
                <EditableText
                  nodeId={section.id}
                  fieldKey="heading"
                  value={String(effective.heading ?? section.label)}
                  onCommit={onInlineEdit}
                />
              </div>
            )}
            {typeof effective.body === "string" && effective.body.length > 0 && (
              <p className="text-[11px] opacity-80">
                <EditableText
                  nodeId={section.id}
                  fieldKey="body"
                  multiline
                  value={String(effective.body)}
                  onCommit={onInlineEdit}
                />
              </p>
            )}
          </div>
        );
      }
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: preview canvas section selection wrapper; keyboard navigation lives in LayerTreeV2
    // biome-ignore lint/a11y/useKeyWithClickEvents: pointer convenience inside canvas preview
    <section
      data-ast-section-id={section.id}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(section.id);
      }}
      onMouseEnter={() => onHover(section.id)}
      onMouseLeave={() => onHover(null)}
      style={styleCss}
      className={cn(
        "relative cursor-pointer p-3 transition-shadow",
        transitionClass,
        !conditionResult.visible && "opacity-55 outline-dashed outline-1 outline-amber-400/70",
        outlineClass,
      )}
    >
      {isSelected && (
        <div
          role="toolbar"
          aria-label={section.label}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="absolute start-2 -top-3 z-20 flex items-center gap-1 rounded-md bg-blue-600 px-1.5 py-0.5 font-bold text-[10px] text-white shadow"
        >
          <span>{section.label}</span>
          <AlignmentQuickGroup
            currentAlign={align}
            onSelectAlign={(next) => onInlineEdit(section.id, "style.align", next)}
          />
          <button
            type="button"
            disabled={isFirst}
            onClick={() => onMoveSection(section.id, -1)}
            title="تحريك لأعلى"
            className="rounded p-0.5 hover:bg-white/20 disabled:opacity-30"
          >
            <ArrowUp className="size-2.5" />
          </button>
          <button
            type="button"
            disabled={isLast}
            onClick={() => onMoveSection(section.id, 1)}
            title="تحريك لأسفل"
            className="rounded p-0.5 hover:bg-white/20 disabled:opacity-30"
          >
            <ArrowDown className="size-2.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleLock(section.id)}
            disabled={section.type === "orderForm"}
            title={section.locked ? "مقفل" : "قفل"}
            className="rounded p-0.5 hover:bg-white/20 disabled:opacity-30"
          >
            {section.locked ? <Lock className="size-2.5" /> : <Unlock className="size-2.5" />}
          </button>
          {!section.locked && (
            <>
              <button
                type="button"
                onClick={() => onDuplicate(section.id)}
                title="تكرار"
                className="rounded p-0.5 hover:bg-white/20"
              >
                <Copy className="size-2.5" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(section.id)}
                title="حذف"
                className="rounded p-0.5 hover:bg-red-500"
              >
                <Trash2 className="size-2.5" />
              </button>
            </>
          )}
        </div>
      )}

      <SectionDivider spec={dividers.top} position="top" className="-mx-3 -mt-3 mb-2" />

      {!conditionResult.visible && (
        <div className="mb-2 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 font-medium text-[10px] text-amber-800">
          <EyeOff className="size-3" aria-hidden="true" />
          <span>مخفي بالشرط: {conditionResult.reason}</span>
        </div>
      )}

      <NodeBadgeChip settings={effective} />
      {renderSectionBody()}

      {section.blocks.length > 0 && (
        <div className="mt-2 space-y-2 border-t border-dashed pt-2">
          {section.blocks.map((block) => (
            <NodeErrorBoundary key={block.id} nodeId={block.id} label={block.type}>
              <MemoBlockView
                block={block}
                viewport={viewport}
                selectedId={selectedId}
                hoveredId={hoveredId}
                onSelect={onSelect}
                onHover={onHover}
                onInlineEdit={onInlineEdit}
              />
            </NodeErrorBoundary>
          ))}
        </div>
      )}

      <SectionDivider spec={dividers.bottom} position="bottom" className="-mx-3 mt-2 -mb-3" />
    </section>
  );
});

/**
 * Isolated, memoized Phase 4 interactive AST preview canvas with responsive viewport frame,
 * floating action toolbars, double-click inline editing, live border stroke & badge rendering.
 */
export function CanvasV2({
  doc,
  viewport,
  selectedId,
  hoveredId,
  product,
  products,
  config,
  codFormConfig,
  templateStyle = "cod_landing",
  desktopLayoutMode = "split",
  demoForm,
  demoOrderSubmitted = false,
  onSelectProduct,
  onSelect,
  onHover,
  onInlineEdit,
  onMoveSection,
  onDuplicate,
  onToggleLock,
  onDelete,
  onOpenLibrary,
  useMockPreview = false,
  onToggleMockPreview,
}: CanvasV2Props) {
  const dataCtx = usePageBuilderData();
  const isClassicStore = templateStyle === "storefront_classic";
  const sections =
    viewport === "mobile" && Array.isArray(doc.mobileSectionOrder) && doc.mobileSectionOrder.length > 0
      ? doc.mobileSectionOrder
          .map((id) => doc.sections.find((s) => s.id === id))
          .filter((s): s is SectionNode => Boolean(s))
      : doc.sections;
  const visibleSections = sections.filter((s) => s.visible);
  const isSplitDesktop = viewport === "desktop" && desktopLayoutMode === "split";
  const countdownText = String(config?.promoCountdownTextAr ?? "").trim();

  const renderSectionItem = (section: SectionNode, idx: number, list: SectionNode[]) => (
    <NodeErrorBoundary key={section.id} nodeId={section.id} label={section.label}>
      <MemoSectionView
        section={section}
        viewport={viewport}
        isFirst={idx === 0}
        isLast={idx === list.length - 1}
        selectedId={selectedId}
        hoveredId={hoveredId}
        product={product}
        products={products}
        config={config}
        codFormConfig={codFormConfig}
        isClassicStore={isClassicStore}
        demoForm={demoForm}
        onSelectProduct={onSelectProduct}
        onSelect={onSelect}
        onHover={onHover}
        onInlineEdit={onInlineEdit}
        onMoveSection={onMoveSection}
        onDuplicate={onDuplicate}
        onToggleLock={onToggleLock}
        onDelete={onDelete}
      />
    </NodeErrorBoundary>
  );

  const splitStartSections = visibleSections.filter((s) => SPLIT_START_COLUMN_TYPES.has(s.type));
  const splitOrderForm = visibleSections.find((s) => s.type === "orderForm");
  const splitBelowSections = visibleSections.filter(
    (s) => !SPLIT_START_COLUMN_TYPES.has(s.type) && s.type !== "orderForm",
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: canvas backdrop click deselects node
    // biome-ignore lint/a11y/useKeyWithClickEvents: pointer backdrop convenience
    <div
      data-testid="canvas-v2"
      data-template-style={templateStyle}
      data-layout-mode={desktopLayoutMode}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
      className="mx-auto w-full overflow-y-auto rounded-xl border shadow-sm transition-all duration-300"
      style={{
        maxWidth:
          viewport === "desktop" ? "min(var(--theme-container-max-width, 1280px), 100%)" : VIEWPORT_WIDTH_MAP[viewport],
        backgroundColor: "var(--theme-color-background, #ffffff)",
        color: "var(--theme-color-text, #0f172a)",
        fontFamily: "var(--theme-font-body, var(--font-sans))",
        borderColor: "var(--theme-color-border, #e2e8f0)",
        direction: "rtl",
        minHeight: "calc(100vh - 280px)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[10px] opacity-75">
        <span>انقر مرتين على أي نص للتحرير المباشر</span>
        <div className="flex items-center gap-2">
          <span
            className="rounded px-1.5 py-0.5 font-bold text-[10px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--theme-color-primary, #d97706) 14%, transparent)",
              color: "var(--theme-color-primary, #b45309)",
            }}
          >
            {isClassicStore ? "المتجر الكلاسيكي" : "صفحة هبوط COD"}
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-[10px] text-slate-700">
            {String(dataCtx.product?.title ?? product?.title ?? "بيانات تجريبية")}
          </span>
          {onToggleMockPreview && (
            <button
              type="button"
              onClick={() => onToggleMockPreview(!useMockPreview)}
              className="rounded border px-1.5 py-0.5 font-medium text-[10px] hover:bg-slate-100"
            >
              {useMockPreview ? "البيانات التجريبية" : "المنتج الفعلي"}
            </button>
          )}
          <span dir="ltr" className="font-medium font-mono">
            {VIEWPORT_LABEL_MAP[viewport]}
          </span>
        </div>
      </div>

      {/* Responsive Page Style Chrome */}
      <div className="px-4 pt-3">
        {isClassicStore ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 text-[11px]"
            style={{ borderColor: "var(--theme-color-border, #e2e8f0)" }}
          >
            <div className="flex items-center gap-1.5 opacity-75">
              <span>الرئيسية</span>
              <span>/</span>
              <span>كل المنتجات</span>
              <span>/</span>
              <span className="font-bold opacity-100" style={{ color: "var(--theme-color-primary)" }}>
                {String(dataCtx.product?.title ?? product?.title ?? "المنتج")}
              </span>
            </div>
            <span className="font-black text-xs tracking-wide" style={{ color: "var(--theme-color-primary)" }}>
              ORVA STORE
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            <div
              className="flex items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-center font-bold text-[11px]"
              style={{
                backgroundColor: "color-mix(in srgb, var(--theme-color-primary, #d97706) 10%, transparent)",
                borderColor: "color-mix(in srgb, var(--theme-color-primary, #d97706) 30%, transparent)",
                color: "var(--theme-color-text, #0f172a)",
              }}
            >
              <Truck className="size-3.5" style={{ color: "var(--theme-color-primary)" }} />
              <span>التوصيل متوفر لجميع الولايات (69 ولاية) والدفع عند الاستلام</span>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <div className="flex items-center gap-1 font-extrabold text-sm">
                <span style={{ color: "var(--theme-color-primary)" }}>ORVA</span>
                <span>STORE</span>
              </div>
              <div className="flex items-center gap-1 text-[10px] opacity-75">
                <Phone className="size-3" style={{ color: "var(--theme-color-primary)" }} />
                <span>خدمة الزبائن: 0798282495</span>
              </div>
            </div>
            {countdownText && (
              <div className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1 font-bold text-[11px] text-amber-800">
                <Clock className="size-3.5" />
                <span>{countdownText}</span>
              </div>
            )}
          </div>
        )}

        {demoOrderSubmitted && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-800 text-xs">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div>
              <div className="font-bold">تمت محاكاة الطلب التجريبي بنجاح</div>
              <div className="text-[11px]">لم يتم إرسال أي طلب فعلي أو استدعاء قاعدة البيانات.</div>
            </div>
          </div>
        )}
      </div>

      {visibleSections.length === 0 ? (
        <div
          data-testid="canvas-v2-empty"
          className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center"
        >
          <div className="flex size-12 items-center justify-center rounded-2xl border-2 border-slate-300 border-dashed">
            <Layers className="size-6 text-slate-400" />
          </div>
          <div className="space-y-1">
            <p className="font-bold text-slate-800 text-sm">الصفحة فارغة حالياً</p>
            <p className="text-slate-500 text-xs">ابدأ بإضافة أول قسم من مكتبة الأقسام لتصميم صفحة المنتج.</p>
          </div>
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:opacity-90"
            >
              <Plus className="size-3.5" />
              <span>إضافة قسم من المكتبة</span>
            </button>
          )}
        </div>
      ) : (
        <div
          className="p-4"
          style={{ display: "flex", flexDirection: "column", gap: "var(--theme-spacing-section-y, 16px)" }}
        >
          {isSplitDesktop ? (
            <>
              <div className="grid grid-cols-12 items-start gap-4">
                <div className="col-span-7 min-w-0 space-y-3">
                  {splitStartSections.map((section, idx) => renderSectionItem(section, idx, splitStartSections))}
                </div>
                <div className="col-span-5 min-w-0 space-y-3">
                  {splitOrderForm ? renderSectionItem(splitOrderForm, 0, [splitOrderForm]) : null}
                </div>
              </div>
              {splitBelowSections.length > 0 && (
                <div className="space-y-3">
                  {splitBelowSections.map((section, idx) => renderSectionItem(section, idx, splitBelowSections))}
                </div>
              )}
            </>
          ) : (
            sections.map((section, idx) => renderSectionItem(section, idx, sections))
          )}
        </div>
      )}
    </div>
  );
}
