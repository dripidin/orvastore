"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ChevronDown, Columns, Info, Layers, Loader2, Sparkles, Wand2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { visitorTracker } from "@/lib/analytics/visitor-tracker";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { orvaFetch } from "@/lib/orva-api";
import { getApiProductsRepository } from "@/lib/repository/api-products-repository";
import { getApiLayoutRepository, getApiStorePagesRepository } from "@/lib/repository/api-store-pages-repository";
import {
  createDefaultLayoutConfig,
  type DesktopLayoutMode,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
} from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import type { StorePage } from "@/lib/repository/store-pages-types";
import {
  type CodFormCustomizationConfig,
  DEFAULT_COD_FORM_CONFIG,
  sanitizeCodFormConfig,
} from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

import { LandingContentBuilderCard } from "../_components/landing-content-builder-card";
import { CanvasContainer } from "./_components/canvas/canvas-container";
import { getRenderedSectionOrder, getTreeSectionOrder } from "./_components/canvas/section-order";
import { DesignerShell } from "./_components/designer-shell";
import { useAutoSave } from "./_components/hooks/use-auto-save";
import { useCanvasInteraction } from "./_components/hooks/use-canvas-interaction";
import { useConfigHistory } from "./_components/hooks/use-config-history";
import { useDesignerShortcuts } from "./_components/hooks/use-designer-shortcuts";
import { InspectorPanel } from "./_components/inspector/inspector-panel";
import { LayerTree } from "./_components/layer-tree";

type SidebarSectionId = "layout" | "ai" | "content";

const SIDEBAR_SECTIONS: readonly { id: SidebarSectionId; titleAr: string; icon: React.ReactNode }[] = [
  { id: "layout", titleAr: "تخطيط الحاسوب", icon: <Columns className="size-3.5" /> },
  { id: "ai", titleAr: "مصمم الهبوط الذكي", icon: <Wand2 className="size-3.5" /> },
  { id: "content", titleAr: "بناء المحتوى", icon: <Layers className="size-3.5" /> },
];

export default function ProductPageDesigner() {
  const productsRepo = useMemo(() => getApiProductsRepository(), []);
  const layoutRepo = useMemo(() => getApiLayoutRepository(), []);
  const storePagesRepo = useMemo(() => getApiStorePagesRepository(), []);

  // ── State: Catalog Products ───────────────────────────────────────────────
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>("global_default");
  const [currentPage, setCurrentPage] = useState<StorePage | null>(null);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  // ── State: Layout Configuration ───────────────────────────────────────────
  const [savedConfig, setSavedConfig] = useState<ProductPageLayoutConfig>(createDefaultLayoutConfig("global_default"));
  const [currentConfig, setCurrentConfig] = useState<ProductPageLayoutConfig>(
    createDefaultLayoutConfig("global_default"),
  );
  const configHistory = useConfigHistory(createDefaultLayoutConfig("global_default"));
  const configRef = useRef(currentConfig);
  configRef.current = currentConfig;

  const handleConfigChange = useCallback(
    (updater: React.SetStateAction<ProductPageLayoutConfig>) => {
      setCurrentConfig((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (JSON.stringify(next) === JSON.stringify(prev)) return prev;
        configHistory.pushSnapshot(prev);
        configHistory.syncCurrent(next);
        configRef.current = next;
        return next;
      });
    },
    [configHistory.pushSnapshot, configHistory.syncCurrent],
  );

  const handleUndo = useCallback(() => {
    const prev = configHistory.undo();
    if (prev) {
      setCurrentConfig(prev);
      configRef.current = prev;
      configHistory.syncCurrent(prev);
    }
  }, [configHistory.undo, configHistory.syncCurrent]);

  const handleRedo = useCallback(() => {
    const next = configHistory.redo();
    if (next) {
      setCurrentConfig(next);
      configRef.current = next;
      configHistory.syncCurrent(next);
    }
  }, [configHistory.redo, configHistory.syncCurrent]);
  const [globalCodFormConfig, setGlobalCodFormConfig] = useState<CodFormCustomizationConfig>({
    ...DEFAULT_COD_FORM_CONFIG,
  });

  // ── State: Preview & Editor UI ────────────────────────────────────────────
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [feedback, setFeedback] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);
  const [aiDesigning, setAiDesigning] = useState(false);
  const [aiDesignGoal, setAiDesignGoal] = useState("");
  const [activeSidebarSection, setActiveSidebarSection] = useState<SidebarSectionId | null>(null);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(true);

  // ── State: Interactive Demo Order in Preview ───────────────────────────────
  const [demoCustomerName, setDemoCustomerName] = useState<string>("");
  const [demoPhone, setDemoPhone] = useState<string>("");
  const [demoWilaya, setDemoWilaya] = useState<string>("16 - الجزائر");
  const [demoDeliveryType, setDemoDeliveryType] = useState<"home" | "desk">("home");
  const [demoOrderSubmitted, setDemoOrderSubmitted] = useState<boolean>(false);

  // Load products on mount
  useEffect(() => {
    productsRepo
      .getProducts()
      .then((list) => {
        setProducts(list);
        setSelectedProductId((current) => (list.some((p) => p.id === current) ? current : (list[0]?.id ?? current)));
      })
      .catch((err: unknown) =>
        setFeedback({ type: "error", text: err instanceof Error ? err.message : "تعذر تحميل المنتجات." }),
      );
  }, [productsRepo]);

  useEffect(() => {
    let active = true;
    void orvaFetch("/api/store-branding", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { codFormConfig?: CodFormCustomizationConfig };
      })
      .then((settings) => {
        if (active && settings?.codFormConfig) {
          setGlobalCodFormConfig(sanitizeCodFormConfig(settings.codFormConfig));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Load layout config when selected product changes
  useEffect(() => {
    if (selectedProductId.startsWith("prod_pack_")) return; // legacy mock id: wait for real products
    void layoutRepo
      .getLayoutConfig(selectedProductId)
      .then((cfg) => {
        setSavedConfig(cfg);
        setCurrentConfig(JSON.parse(JSON.stringify(cfg)));
        configRef.current = cfg;
        configHistory.syncCurrent(cfg);
        configHistory.clear();
      })
      .catch(() => undefined);
    if (selectedProductId && selectedProductId !== "global_default") {
      void visitorTracker.trackProductView(selectedProductId);
    }
    if (selectedProductId === "global_default") {
      setCurrentPage(null);
      return;
    }
    void storePagesRepo
      .getPageByProductId(selectedProductId)
      .then((p) => {
        setCurrentPage(p);
      })
      .catch(() => undefined);
  }, [layoutRepo, storePagesRepo, selectedProductId, configHistory.syncCurrent, configHistory.clear]);

  const selectedProduct = useMemo(() => {
    return products.find((p) => p.id === selectedProductId) || products[0] || null;
  }, [products, selectedProductId]);

  const isDirty = useMemo(() => {
    return JSON.stringify(currentConfig) !== JSON.stringify(savedConfig);
  }, [currentConfig, savedConfig]);

  const codFormConfig = useMemo(
    () => sanitizeCodFormConfig(currentConfig.codFormConfig, globalCodFormConfig),
    [currentConfig.codFormConfig, globalCodFormConfig],
  );

  const renderedSectionOrder = useMemo(
    () => getRenderedSectionOrder(currentConfig, viewport),
    [currentConfig, viewport],
  );
  const treeSectionOrder = useMemo(() => getTreeSectionOrder(currentConfig, viewport), [currentConfig, viewport]);

  const { selectedSectionId, hoveredSectionId, selectSection, hoverSection, clearSelection, selectAdjacent } =
    useCanvasInteraction({ sectionOrder: treeSectionOrder, navigationOrder: renderedSectionOrder });

  useEffect(() => {
    setDemoDeliveryType(codFormConfig.defaultDeliveryType === "STOP_DESK" ? "desk" : "home");
  }, [codFormConfig.defaultDeliveryType]);

  useEffect(() => {
    if (selectedSectionId) setRightCollapsed(false);
  }, [selectedSectionId]);

  const handleCodFormConfigChange = (next: CodFormCustomizationConfig) => {
    handleConfigChange((prev) => ({ ...prev, codFormConfig: sanitizeCodFormConfig(next) }));
  };

  const handleUseGlobalCodFormConfig = () => {
    handleConfigChange((prev) => {
      const next = { ...prev };
      delete next.codFormConfig;
      return next;
    });
  };

  // ── Actions: Layout Modifications ─────────────────────────────────────────

  const handleToggleDesktopMode = (mode: DesktopLayoutMode) => {
    handleConfigChange((prev) => ({ ...prev, desktopLayoutMode: mode }));
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      const saved = await layoutRepo.saveLayoutConfig(currentConfig);
      setSavedConfig(saved);
      setCurrentConfig(JSON.parse(JSON.stringify(saved)));
      configRef.current = saved;
      configHistory.syncCurrent(saved);
      configHistory.clear();
      setFeedback({
        type: "success",
        text: isAllProducts
          ? `تم حفظ مسوّدة التصميم الموحد لجميع صفحات المنتجات (${products.length}). اضغط "نشر" لتطبيقها على المتجر.`
          : `تم حفظ مسوّدة تصميم صفحة "${selectedProduct?.title || "المنتج"}". اضغط "نشر" لتطبيقها على المتجر.`,
      });
    } catch {
      setFeedback({ type: "error", text: "حدث خطأ أثناء حفظ المسودة." });
    } finally {
      setSaving(false);
    }
  };

  const isAllProducts = selectedProductId === "global_default";

  const handlePublishFromDesigner = async () => {
    if (isAllProducts) {
      setPublishing(true);
      try {
        const saved = await layoutRepo.publishLayoutConfig(currentConfig);
        setSavedConfig(saved);
        setCurrentConfig(JSON.parse(JSON.stringify(saved)));
        configRef.current = saved;
        configHistory.syncCurrent(saved);
        configHistory.clear();
        await orvaFetch("/api/store-publish", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
        setFeedback({
          type: "success",
          text: `تم تطبيق التصميم الموحد ونشره على جميع صفحات المنتجات (${products.length} صفحة).`,
        });
      } catch (err: unknown) {
        setFeedback({ type: "error", text: err instanceof Error ? err.message : "تعذر تطبيق التصميم الموحد." });
      } finally {
        setPublishing(false);
      }
      return;
    }
    if (!currentPage) return;
    setPublishing(true);
    try {
      const saved = await layoutRepo.publishLayoutConfig(currentConfig);
      setSavedConfig(saved);
      setCurrentConfig(JSON.parse(JSON.stringify(saved)));
      configRef.current = saved;
      configHistory.syncCurrent(saved);
      configHistory.clear();

      const published = await storePagesRepo.publishPage(currentPage.pageId);
      setCurrentPage(published);
      setFeedback({
        type: "success",
        text: `تم حفظ التصميم ونشر صفحة المنتج بنجاح! أصبحت متاحة للعملاء على: ${published.publicUrl}`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "حدث خطأ أثناء نشر الصفحة.",
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleResetDraft = () => {
    setCurrentConfig(JSON.parse(JSON.stringify(savedConfig)));
    configRef.current = savedConfig;
    configHistory.syncCurrent(savedConfig);
    configHistory.clear();
    setFeedback({ type: "info", text: "تم التراجع عن التغييرات غير المحفوظة." });
  };

  const handleRestoreDefaults = async () => {
    const def = await layoutRepo.restoreDefaultLayout(selectedProductId);
    setSavedConfig(def);
    setCurrentConfig(JSON.parse(JSON.stringify(def)));
    configRef.current = def;
    configHistory.syncCurrent(def);
    configHistory.clear();
    setFeedback({
      type: "success",
      text: "تمت استعادة التخطيط الأصلي الموصى به للمتجر.",
    });
  };

  const handleAiDesignPage = async () => {
    setAiDesigning(true);
    setFeedback(null);
    try {
      const targetName = selectedProduct?.title ?? "منتج ORVA الاحترافي";
      const res = await orvaFetch("/api/store-products/design-landing/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: targetName,
          subtitle: selectedProduct?.subtitle,
          priceDzd: selectedProduct?.sellingPrice,
          originalPriceDzd: selectedProduct?.originalPrice,
          highlights: selectedProduct?.highlights,
          freeShippingBadge: formatShippingBadgeAr(selectedProduct?.shippingPolicy),
          templateStyle: currentConfig.templateStyle ?? "cod_landing",
          goal: aiDesignGoal.trim() || "رفع نسبة التحويل والطلبيات اليومية مع الدفع عند الاستلام",
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        blueprint?: {
          desktopSectionOrder?: ProductPageSectionId[];
          mobileSectionOrder?: ProductPageSectionId[];
          landingBlocks?: ProductPageLayoutConfig["landingBlocks"];
          reviews?: ProductPageLayoutConfig["reviews"];
          faqItems?: ProductPageLayoutConfig["faqItems"];
          promoCountdownTextAr?: string;
          recommendedGalleryBackground?: "default" | "pure_white";
          designRationaleAr?: string;
        };
      } | null;
      if (!res.ok || !data?.success || !data.blueprint) {
        throw new Error(data?.error ?? "تعذر توليد تصميم صفحة الهبوط.");
      }
      const bp = data.blueprint;
      handleConfigChange((prev) => ({
        ...prev,
        desktopSectionOrder: bp.desktopSectionOrder ?? prev.desktopSectionOrder,
        mobileSectionOrder: bp.mobileSectionOrder ?? prev.mobileSectionOrder,
        landingBlocks: bp.landingBlocks ?? prev.landingBlocks,
        reviews: prev.reviews && prev.reviews.length > 0 ? prev.reviews : (bp.reviews ?? prev.reviews),
        faqItems: prev.faqItems && prev.faqItems.length > 0 ? prev.faqItems : (bp.faqItems ?? prev.faqItems),
        promoCountdownTextAr: bp.promoCountdownTextAr ?? prev.promoCountdownTextAr,
        galleryStudioBackground: bp.recommendedGalleryBackground ?? prev.galleryStudioBackground,
        showPromoBanner: true,
        showReviews: true,
        showFaq: true,
      }));
      setFeedback({
        type: "success",
        text: `✨ جهّز وكيل التصميم الصفحة ببلوكات متماسكة: ${bp.designRationaleAr ?? "تحقق من المعاينة ثم احفظ أو انشر."}`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "فشل تصميم الصفحة بالذكاء الاصطناعي.",
      });
    } finally {
      setAiDesigning(false);
    }
  };

  const handleDemoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoCustomerName.trim() || !demoPhone.trim()) {
      alert("يرجى ملء الاسم ورقم الهاتف في المعاينة التجريبية.");
      return;
    }
    const mockOrderId = `ORD_DEMO_${Math.floor(10000 + Math.random() * 90000)}`;
    if (selectedProductId && selectedProductId !== "global_default") {
      void visitorTracker.trackOrderCreated(selectedProductId, mockOrderId, demoWilaya, true);
    }
    setDemoOrderSubmitted(true);
    setTimeout(() => {
      setDemoOrderSubmitted(false);
    }, 6000);
  };

  useDesignerShortcuts({
    onSave: isDirty ? () => void handleSaveDraft() : undefined,
    onPublish: publishing ? undefined : () => void handlePublishFromDesigner(),
    onUndo: configHistory.canUndo ? handleUndo : undefined,
    onRedo: configHistory.canRedo ? handleRedo : undefined,
    onEscape: clearSelection,
    onSelectAdjacent: selectAdjacent,
  });

  useAutoSave(isDirty, saving, () => void handleSaveDraft());

  const renderSidebarSection = (sectionId: SidebarSectionId) => {
    switch (sectionId) {
      case "layout":
        return (
          <div className="space-y-2">
            <div>
              <div className="text-xs font-bold text-foreground">تخطيط المعرض ونموذج الطلب على الحاسوب</div>
              <div className="text-[11px] text-muted-foreground">عرض النموذج بجانب الصور أم أسفلها</div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleToggleDesktopMode("split")}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-xs font-medium transition-colors ${
                  currentConfig.desktopLayoutMode === "split"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                <Columns className="h-3.5 w-3.5" />
                قسمان متجاوران
              </button>
              <button
                type="button"
                onClick={() => handleToggleDesktopMode("stacked")}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-xs font-medium transition-colors ${
                  currentConfig.desktopLayoutMode === "stacked"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                تتالي رأسي
              </button>
            </div>
          </div>
        );

      case "ai":
        return (
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">
              يقترح الوكيل تركيبة البلوكات متناسقة مع ستايل القالب دون المساس بأمان الفورم.
            </p>
            <div className="flex flex-col gap-2">
              <Input
                value={aiDesignGoal}
                onChange={(e) => setAiDesignGoal(e.target.value)}
                placeholder="هدف إضافي (اختياري)..."
                className="h-8 bg-background text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => void handleAiDesignPage()}
                disabled={aiDesigning}
                className="h-8 gap-1.5 text-xs font-bold w-full"
              >
                {aiDesigning ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                <span>{aiDesigning ? "جاري التصميم..." : "تصميم الصفحة تلقائياً"}</span>
              </Button>
            </div>
          </div>
        );

      case "content":
        return (
          <LandingContentBuilderCard config={currentConfig} onChange={handleConfigChange} product={selectedProduct} />
        );

      default:
        return null;
    }
  };

  return (
    <>
      {/* Feedback Toast */}
      {feedback && (
        <Alert
          className={cn(
            "mb-3",
            feedback.type === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : feedback.type === "info"
                ? "border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-300"
                : "border-destructive/40 bg-destructive/10 text-destructive",
          )}
        >
          <Info className="h-4 w-4" />
          <AlertTitle className="text-xs font-bold">إشعار النظام</AlertTitle>
          <AlertDescription className="text-xs">{feedback.text}</AlertDescription>
        </Alert>
      )}

      <DesignerShell
        toolbarProps={{
          products,
          selectedProductId,
          onProductChange: setSelectedProductId,
          viewport,
          onViewportChange: setViewport,
          isDirty,
          canUndo: configHistory.canUndo,
          canRedo: configHistory.canRedo,
          onUndo: handleUndo,
          onRedo: handleRedo,
          onSave: handleSaveDraft,
          onPublish: handlePublishFromDesigner,
          onReset: handleResetDraft,
          onRestoreDefaults: () => void handleRestoreDefaults(),
          saving,
          publishing,
          pageStatus: currentPage?.status ?? null,
          publicUrl: currentPage?.publicUrl ?? null,
          previewPath: currentPage?.previewPath ?? null,
          isAllProducts,
          productCount: products.length,
        }}
        sidebarContent={
          <div className="space-y-2">
            <LayerTree
              config={currentConfig}
              codFormConfig={codFormConfig}
              viewport={viewport}
              selectedSectionId={selectedSectionId}
              hoveredSectionId={hoveredSectionId}
              onSelectSection={selectSection}
              onHoverSection={hoverSection}
              onChange={handleConfigChange}
              onCodFormChange={handleCodFormConfigChange}
            />
            {SIDEBAR_SECTIONS.map((section) => {
              const isActive = activeSidebarSection === section.id;
              return (
                <div key={section.id} className="border rounded-xl overflow-hidden shadow-sm bg-card">
                  <button
                    type="button"
                    onClick={() => setActiveSidebarSection(isActive ? null : section.id)}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold transition-colors",
                      isActive ? "bg-primary/5 text-primary" : "text-foreground hover:bg-muted/40",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex size-6 items-center justify-center rounded-lg",
                          isActive ? "bg-primary/10 text-primary" : "bg-muted/40 text-muted-foreground",
                        )}
                      >
                        {section.icon}
                      </span>
                      {section.titleAr}
                    </span>
                    <ChevronDown className={cn("size-3.5 transition-transform", isActive ? "rotate-180" : "")} />
                  </button>
                  {isActive && <div className="border-t p-3">{renderSidebarSection(section.id)}</div>}
                </div>
              );
            })}
          </div>
        }
        viewport={viewport}
        leftCollapsed={leftCollapsed}
        rightCollapsed={rightCollapsed}
        onToggleLeft={() => setLeftCollapsed((v) => !v)}
        onToggleRight={() => setRightCollapsed((v) => !v)}
        inspectorContent={
          <InspectorPanel
            sectionId={selectedSectionId}
            config={currentConfig}
            viewport={viewport}
            codFormConfig={codFormConfig}
            onChange={handleConfigChange}
            onCodFormChange={handleCodFormConfigChange}
            onOpenContentBuilder={() => {
              setLeftCollapsed(false);
              setActiveSidebarSection("content");
            }}
          />
        }
      >
        <CanvasContainer
          viewport={viewport}
          config={currentConfig}
          product={selectedProduct}
          products={products}
          codFormConfig={codFormConfig}
          demoForm={{
            name: demoCustomerName,
            setName: setDemoCustomerName,
            phone: demoPhone,
            setPhone: setDemoPhone,
            wilaya: demoWilaya,
            setWilaya: setDemoWilaya,
            delivery: demoDeliveryType,
            setDelivery: setDemoDeliveryType,
            onSubmit: handleDemoSubmit,
          }}
          demoOrderSubmitted={demoOrderSubmitted}
          onSelectProduct={setSelectedProductId}
          selectedSectionId={selectedSectionId}
          hoveredSectionId={hoveredSectionId}
          onSelectSection={selectSection}
          onHoverSection={hoverSection}
        />
      </DesignerShell>
    </>
  );
}
