"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ChevronDown, Columns, Info, Layers, Loader2, Plus, Sparkles, Wand2 } from "lucide-react";

import { DataContextProvider } from "@/components/page-builder/data-context";
import { ThemeProvider } from "@/components/page-builder/theme-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { visitorTracker } from "@/lib/analytics/visitor-tracker";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { orvaFetch } from "@/lib/orva-api";
import {
  type DataContextValue,
  type DynamicBinding,
  defaultRegistry,
  findNodeById,
  MOCK_PREVIEW_POST,
  MOCK_PREVIEW_PRODUCT,
  mergeLegacyConfigIntoSchema,
  migrateLayoutV3,
  type PageSchema,
  readSchemaDesktopLayoutMode,
  readSchemaPromoCountdown,
  readSchemaTemplateStyle,
  type Settings,
  syncSchemaToLegacyConfig,
  type ThemeOverrides,
  writeSchemaPageStyle,
} from "@/lib/page-builder";
import { getApiProductsRepository } from "@/lib/repository/api-products-repository";
import { getApiLayoutRepository, getApiStorePagesRepository } from "@/lib/repository/api-store-pages-repository";
import {
  createDefaultLayoutConfig,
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
import { CanvasV2 } from "./_components/canvas/canvas-v2";
import { DesignerShell } from "./_components/designer-shell";
import { useDesignerShortcuts } from "./_components/hooks/use-designer-shortcuts";
import { usePageBuilderSelector, usePageBuilderStoreController } from "./_components/hooks/use-page-builder-store";
import { InspectorPanel } from "./_components/inspector/inspector-panel";
import type { PageStyleUpdatePatch } from "./_components/inspector/inspector-theme-tab";
import { LayerTreeV2 } from "./_components/layer-tree-v2";
import { SectionLibraryModal } from "./_components/section-library-modal";

type SidebarSectionId = "layout" | "ai" | "content";

const SIDEBAR_SECTIONS: readonly { id: SidebarSectionId; titleAr: string; icon: React.ReactNode }[] = [
  { id: "layout", titleAr: "أسلوب وتخطيط الصفحة", icon: <Columns className="size-3.5" /> },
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

  // ── State: Unified Single Source of Truth (PageSchema v4 + Synced v3) ────
  const [savedConfig, setSavedConfig] = useState<ProductPageLayoutConfig>(createDefaultLayoutConfig("global_default"));
  const [currentConfig, setCurrentConfig] = useState<ProductPageLayoutConfig>(
    createDefaultLayoutConfig("global_default"),
  );
  const initialPageSchema = useMemo(() => migrateLayoutV3(createDefaultLayoutConfig("global_default")), []);
  const pageBuilderStore = usePageBuilderStoreController(initialPageSchema);
  const pagePresent = usePageBuilderSelector(pageBuilderStore, (state) => state.present);
  const pageSelectedId = usePageBuilderSelector(pageBuilderStore, (state) => state.selectedId);
  const pageHoveredId = usePageBuilderSelector(pageBuilderStore, (state) => state.hoveredId);
  const pagePastCount = usePageBuilderSelector(pageBuilderStore, (state) => state.past.length);
  const pageFutureCount = usePageBuilderSelector(pageBuilderStore, (state) => state.future.length);
  const pageSavedSnapshot = usePageBuilderSelector(pageBuilderStore, (state) => state.savedSnapshot);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [useMockPreview, setUseMockPreview] = useState(false);
  const configRef = useRef(currentConfig);
  configRef.current = currentConfig;
  const inFlightSaveRef = useRef<Promise<unknown> | null>(null);

  const syncedConfig = useMemo(
    () => syncSchemaToLegacyConfig(pagePresent, currentConfig),
    [pagePresent, currentConfig],
  );
  const templateStyle = useMemo(
    () => readSchemaTemplateStyle(pagePresent, currentConfig.templateStyle ?? "cod_landing"),
    [pagePresent, currentConfig.templateStyle],
  );
  const desktopLayoutMode = useMemo(
    () => readSchemaDesktopLayoutMode(pagePresent, currentConfig.desktopLayoutMode ?? "split"),
    [pagePresent, currentConfig.desktopLayoutMode],
  );
  const promoCountdownTextAr = useMemo(
    () => readSchemaPromoCountdown(pagePresent, currentConfig.promoCountdownTextAr ?? ""),
    [pagePresent, currentConfig.promoCountdownTextAr],
  );

  const selectedAstNode = useMemo(() => {
    if (!pageSelectedId) return null;
    const found = findNodeById(pagePresent, pageSelectedId);
    return found ? { kind: found.kind, section: found.section, node: found.node } : null;
  }, [pagePresent, pageSelectedId]);

  const handleConfigChange = useCallback(
    (updater: React.SetStateAction<ProductPageLayoutConfig>) => {
      const prev = configRef.current;
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (JSON.stringify(next) === JSON.stringify(prev)) return;
      configRef.current = next;
      setCurrentConfig(next);
      pageBuilderStore.getState().updateDocument((doc) => mergeLegacyConfigIntoSchema(doc, next));
    },
    [pageBuilderStore],
  );

  const handlePageStyleChange = useCallback(
    (patch: PageStyleUpdatePatch) => {
      pageBuilderStore.getState().updateDocument((doc) => writeSchemaPageStyle(doc, patch), {
        debounceMs: patch.promoCountdownTextAr !== undefined ? 250 : 0,
        groupKey: "page:style",
      });
      setCurrentConfig((prev) => {
        const next: ProductPageLayoutConfig = {
          ...prev,
          ...(patch.templateStyle !== undefined ? { templateStyle: patch.templateStyle } : {}),
          ...(patch.desktopLayoutMode !== undefined ? { desktopLayoutMode: patch.desktopLayoutMode } : {}),
          ...(patch.promoCountdownTextAr !== undefined ? { promoCountdownTextAr: patch.promoCountdownTextAr } : {}),
        };
        configRef.current = next;
        return next;
      });
    },
    [pageBuilderStore],
  );

  const handleThemeChange = useCallback(
    (patch: ThemeOverrides, groupKey?: string) => {
      pageBuilderStore.getState().updateThemeOverrides(patch, { debounceMs: 250, groupKey });
    },
    [pageBuilderStore],
  );

  const handleResetTheme = useCallback(() => {
    pageBuilderStore.getState().updateDocument((doc) => ({ ...doc, themeOverrides: {} }));
  }, [pageBuilderStore]);

  const handleUndo = useCallback(() => {
    pageBuilderStore.getState().undo();
  }, [pageBuilderStore]);

  const handleRedo = useCallback(() => {
    pageBuilderStore.getState().redo();
  }, [pageBuilderStore]);

  const [globalCodFormConfig, setGlobalCodFormConfig] = useState<CodFormCustomizationConfig>({
    ...DEFAULT_COD_FORM_CONFIG,
  });

  // ── State: Preview & Editor UI ────────────────────────────────────────────
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");

  const handleAstSettingChange = useCallback(
    (nodeId: string, key: string, value: unknown, options?: { debounceMs?: number; groupKey?: string }) => {
      pageBuilderStore.getState().setNodeSetting(nodeId, key, value, viewport, options);
    },
    [pageBuilderStore, viewport],
  );

  const handleAstResetOverride = useCallback(
    (nodeId: string, key: string) => {
      if (viewport === "desktop") return;
      pageBuilderStore.getState().clearNodeOverride(nodeId, key, viewport);
    },
    [pageBuilderStore, viewport],
  );

  const handleAstBindingChange = useCallback(
    (nodeId: string, key: string, binding: DynamicBinding | null) => {
      pageBuilderStore.getState().setNodeBinding(nodeId, key, binding);
    },
    [pageBuilderStore],
  );

  const handleResetNodeSettings = useCallback(
    (nodeId: string, type: string) => {
      const def = defaultRegistry.get(type);
      if (!def) return;
      pageBuilderStore.getState().updateDocument((doc) => ({
        ...doc,
        sections: doc.sections.map((section) => {
          if (section.id === nodeId) {
            return {
              ...section,
              settings: { ...def.defaultSettings },
              responsive: {},
            };
          }
          return {
            ...section,
            blocks: section.blocks.map((blk) =>
              blk.id === nodeId ? { ...blk, settings: { ...def.defaultSettings } } : blk,
            ),
          };
        }),
      }));
    },
    [pageBuilderStore],
  );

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

  useEffect(() => {
    productsRepo
      .getProducts()
      .then((list) => {
        setProducts(list);
        setSelectedProductId((current) =>
          current === "global_default" || list.some((p) => p.id === current)
            ? current
            : (list[0]?.id ?? "global_default"),
        );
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

  // Load layout config & v4 pageSchema when selected product changes
  useEffect(() => {
    if (selectedProductId.startsWith("prod_pack_")) return;
    let active = true;
    void layoutRepo
      .getUnifiedDesign(selectedProductId)
      .then(({ config: cfg, schema }) => {
        if (!active) return;
        setSavedConfig(cfg);
        const clonedCfg = JSON.parse(JSON.stringify(cfg)) as ProductPageLayoutConfig;
        setCurrentConfig(clonedCfg);
        configRef.current = clonedCfg;
        pageBuilderStore.getState().initDocument(schema, { markSaved: true });
      })
      .catch(() => undefined);
    if (selectedProductId && selectedProductId !== "global_default") {
      void visitorTracker.trackProductView(selectedProductId);
    }
    if (selectedProductId === "global_default") {
      setCurrentPage(null);
      return () => {
        active = false;
      };
    }
    void storePagesRepo
      .getPageByProductId(selectedProductId)
      .then((p) => {
        if (active) setCurrentPage(p);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [layoutRepo, storePagesRepo, selectedProductId, pageBuilderStore]);

  const selectedProduct = useMemo(() => {
    return products.find((p) => p.id === selectedProductId) || products[0] || null;
  }, [products, selectedProductId]);

  const dataContextValue = useMemo<DataContextValue>(
    () => ({
      product: useMockPreview ? MOCK_PREVIEW_PRODUCT : selectedProduct,
      collection: {
        id: selectedProduct?.categoryId ?? "all",
        name: selectedProduct?.categoryName ?? "تشكيلة المتجر",
        products,
      },
      post: MOCK_PREVIEW_POST,
      settings: { storeName: "ORVA STORE" },
      useMockFallback: true,
    }),
    [products, selectedProduct, useMockPreview],
  );

  const isDirty = useMemo(() => {
    if (pageSavedSnapshot !== null && JSON.stringify(pagePresent) !== JSON.stringify(pageSavedSnapshot)) {
      return true;
    }
    return JSON.stringify(syncedConfig) !== JSON.stringify(savedConfig);
  }, [pagePresent, pageSavedSnapshot, syncedConfig, savedConfig]);

  useEffect(() => {
    pageBuilderStore.getState().setViewport(viewport);
  }, [pageBuilderStore, viewport]);

  const codFormConfig = useMemo(
    () => sanitizeCodFormConfig(syncedConfig.codFormConfig, globalCodFormConfig),
    [syncedConfig.codFormConfig, globalCodFormConfig],
  );

  useEffect(() => {
    setDemoDeliveryType(codFormConfig.defaultDeliveryType === "STOP_DESK" ? "desk" : "home");
  }, [codFormConfig.defaultDeliveryType]);

  const handleCodFormConfigChange = useCallback(
    (next: CodFormCustomizationConfig) => {
      const sanitized = sanitizeCodFormConfig(next);
      setCurrentConfig((prev) => {
        const nextCfg = { ...prev, codFormConfig: sanitized };
        configRef.current = nextCfg;
        return nextCfg;
      });
      pageBuilderStore.getState().updateDocument((doc) => writeSchemaPageStyle(doc, { codFormConfig: sanitized }));
    },
    [pageBuilderStore],
  );

  const isAllProducts = selectedProductId === "global_default";

  const handleSaveDraft = async () => {
    if (publishing || inFlightSaveRef.current) return;
    setSaving(true);
    const baselineSchema = pageBuilderStore.getState().present;
    const baselineConfigSnapshot = JSON.stringify(configRef.current);
    const schemaToSave: PageSchema = {
      ...baselineSchema,
      status: "draft",
    };
    const configToSave = syncSchemaToLegacyConfig(schemaToSave, configRef.current);
    const savePromise = layoutRepo.saveUnifiedDesign(selectedProductId, configToSave, schemaToSave, false);
    inFlightSaveRef.current = savePromise;
    try {
      const { config: saved, schema: savedSchema } = await savePromise;
      setSavedConfig(saved);
      if (JSON.stringify(configRef.current) === baselineConfigSnapshot) {
        const cloned = JSON.parse(JSON.stringify(saved)) as ProductPageLayoutConfig;
        setCurrentConfig(cloned);
        configRef.current = cloned;
      }
      pageBuilderStore.getState().markSaved(savedSchema, baselineSchema);
      toast.add({
        title: "تم حفظ المسودة",
        description: isAllProducts
          ? `تم حفظ مسوّدة التصميم الموحد لجميع صفحات المنتجات (${products.length}). اضغط "نشر" لتطبيقها على المتجر.`
          : `تم حفظ مسوّدة تصميم صفحة "${selectedProduct?.title || "المنتج"}". اضغط "نشر" لتطبيقها على المتجر.`,
        type: "success",
      });
    } catch (err: unknown) {
      toast.add({
        title: "تعذر حفظ المسودة",
        description: err instanceof Error ? err.message : "حدث خطأ أثناء حفظ المسودة.",
        type: "error",
      });
    } finally {
      if (inFlightSaveRef.current === savePromise) {
        inFlightSaveRef.current = null;
      }
      setSaving(false);
    }
  };

  const handlePublishFromDesigner = async () => {
    if (publishing) return;
    setPublishing(true);
    if (inFlightSaveRef.current) {
      await inFlightSaveRef.current.catch(() => undefined);
    }
    const baselineSchema = pageBuilderStore.getState().present;
    const baselineConfigSnapshot = JSON.stringify(configRef.current);
    const schemaToPublish: PageSchema = {
      ...baselineSchema,
      status: "published",
    };
    const configToPublish = syncSchemaToLegacyConfig(schemaToPublish, configRef.current);
    const publishPromise = layoutRepo.saveUnifiedDesign(selectedProductId, configToPublish, schemaToPublish, true);
    inFlightSaveRef.current = publishPromise;

    try {
      const { config: saved, schema: publishedSchema } = await publishPromise;
      setSavedConfig(saved);
      if (JSON.stringify(configRef.current) === baselineConfigSnapshot) {
        const cloned = JSON.parse(JSON.stringify(saved)) as ProductPageLayoutConfig;
        setCurrentConfig(cloned);
        configRef.current = cloned;
      }
      pageBuilderStore.getState().markPublished(publishedSchema, baselineSchema);

      if (isAllProducts) {
        await orvaFetch("/api/store-publish", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
        toast.add({
          title: "تم نشر التصميم الموحد",
          description: `تم تطبيق التصميم الموحد ونشره على جميع صفحات المنتجات (${products.length} صفحة).`,
          type: "success",
        });
      } else if (currentPage) {
        const published = await storePagesRepo.publishPage(currentPage.pageId);
        setCurrentPage(published);
        toast.add({
          title: "تم نشر الصفحة",
          description: `تم حفظ التصميم ونشر صفحة المنتج بنجاح! أصبحت متاحة للعملاء على: ${published.publicUrl}`,
          type: "success",
        });
      } else {
        await orvaFetch("/api/store-publish", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
        toast.add({
          title: "تم نشر التصميم",
          description: `تم حفظ التصميم ونشره للمنتج بنجاح!${selectedProduct?.publicUrl ? ` (${selectedProduct.publicUrl})` : ""}`,
          type: "success",
        });
      }
    } catch (err: unknown) {
      let fallbackError = isAllProducts ? "تعذر تطبيق التصميم الموحد." : "حدث خطأ أثناء نشر الصفحة.";
      if (err instanceof Error && err.message) {
        fallbackError = err.message;
      }
      toast.add({
        title: "تعذر النشر",
        description: fallbackError,
        type: "error",
      });
    } finally {
      if (inFlightSaveRef.current === publishPromise) {
        inFlightSaveRef.current = null;
      }
      setPublishing(false);
    }
  };

  const handleResetDraft = () => {
    const cloned = JSON.parse(JSON.stringify(savedConfig)) as ProductPageLayoutConfig;
    setCurrentConfig(cloned);
    configRef.current = cloned;
    if (pageSavedSnapshot) {
      pageBuilderStore.getState().initDocument(pageSavedSnapshot, { markSaved: true });
    }
    setFeedback({ type: "info", text: "تم التراجع عن التغييرات غير المحفوظة." });
  };

  const handleRestoreDefaults = async () => {
    if (publishing || inFlightSaveRef.current) return;
    setPublishing(true);
    try {
      const { config: def, schema: freshSchema } = await layoutRepo.restoreUnifiedDefaultDesign(selectedProductId);
      setSavedConfig(def);
      const cloned = JSON.parse(JSON.stringify(def)) as ProductPageLayoutConfig;
      setCurrentConfig(cloned);
      configRef.current = cloned;
      pageBuilderStore.getState().initDocument(freshSchema, { markSaved: true });
      await orvaFetch("/api/store-publish", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
      setFeedback({
        type: "success",
        text: "تمت استعادة التخطيط الأصلي الموصى به للمتجر ونشره.",
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "تعذر استعادة التخطيط الافتراضي.",
      });
    } finally {
      setPublishing(false);
    }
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
          templateStyle,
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
      toast.add({
        title: "بيانات المعاينة ناقصة",
        description: "يرجى ملء الاسم ورقم الهاتف في المعاينة التجريبية.",
        type: "warning",
      });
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

  const selectAdjacentSection = useCallback(
    (direction: "next" | "previous") => {
      const list =
        viewport === "mobile" &&
        Array.isArray(pagePresent.mobileSectionOrder) &&
        pagePresent.mobileSectionOrder.length > 0
          ? pagePresent.mobileSectionOrder
          : pagePresent.sections.map((s) => s.id);
      if (list.length === 0) return;

      const currentSecId = selectedAstNode?.section.id ?? pageSelectedId;
      const idx = currentSecId ? list.indexOf(currentSecId) : -1;
      let targetIdx = 0;
      if (idx === -1) {
        targetIdx = direction === "next" ? 0 : list.length - 1;
      } else {
        targetIdx = direction === "next" ? Math.min(list.length - 1, idx + 1) : Math.max(0, idx - 1);
      }
      const nextId = list[targetIdx];
      if (nextId) {
        pageBuilderStore.getState().selectNode(nextId);
        setRightCollapsed(false);
      }
    },
    [pageBuilderStore, pagePresent.mobileSectionOrder, pagePresent.sections, pageSelectedId, selectedAstNode, viewport],
  );

  useDesignerShortcuts({
    onSave: isDirty ? () => void handleSaveDraft() : undefined,
    onPublish: publishing ? undefined : () => void handlePublishFromDesigner(),
    onUndo: pagePastCount > 0 ? handleUndo : undefined,
    onRedo: pageFutureCount > 0 ? handleRedo : undefined,
    onDelete: pageSelectedId ? () => pageBuilderStore.getState().deleteNode(pageSelectedId) : undefined,
    onDuplicate: pageSelectedId ? () => pageBuilderStore.getState().duplicateNode(pageSelectedId) : undefined,
    onEscape: () => {
      pageBuilderStore.getState().selectNode(null);
    },
    onSelectAdjacent: selectAdjacentSection,
  });

  // Warn on tab close/navigation when unsaved edits exist instead of auto-saving mid-edit and reverting fast changes.
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const activeSectionOrder =
    viewport === "mobile" && Array.isArray(pagePresent.mobileSectionOrder) && pagePresent.mobileSectionOrder.length > 0
      ? pagePresent.mobileSectionOrder
      : pagePresent.sections.map((s) => s.id);
  const selectedSectionIndex =
    selectedAstNode?.kind === "section" ? activeSectionOrder.indexOf(selectedAstNode.section.id) : -1;
  const canReorderActiveViewport = !(viewport === "desktop" && desktopLayoutMode === "split");

  const renderSidebarSection = (sectionId: SidebarSectionId) => {
    switch (sectionId) {
      case "layout":
        return (
          <div className="space-y-3">
            <div>
              <div className="font-bold text-foreground text-xs">أسلوب الصفحة</div>
              <div className="text-[11px] text-muted-foreground">اختر طابع التصميم بين صفحة هبوط COD والمتجر</div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePageStyleChange({ templateStyle: "cod_landing" })}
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
                  onClick={() => handlePageStyleChange({ templateStyle: "storefront_classic" })}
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

            <div className="border-t pt-2.5">
              <div className="font-bold text-foreground text-xs">تخطيط المعرض ونموذج الطلب على الحاسوب</div>
              <div className="text-[11px] text-muted-foreground">عرض النموذج بجانب الصور أم أسفلها</div>
              <div className="grid grid-cols-2 gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => handlePageStyleChange({ desktopLayoutMode: "split" })}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 font-medium text-xs transition-colors",
                    desktopLayoutMode === "split"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  <Columns className="h-3.5 w-3.5" />
                  قسمان متجاوران
                </button>
                <button
                  type="button"
                  onClick={() => handlePageStyleChange({ desktopLayoutMode: "stacked" })}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 font-medium text-xs transition-colors",
                    desktopLayoutMode === "stacked"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  <Layers className="h-3.5 w-3.5" />
                  تتالي رأسي
                </button>
              </div>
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
                className="h-8 w-full gap-1.5 font-bold text-xs"
              >
                {aiDesigning ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                <span>{aiDesigning ? "جاري التصميم..." : "تصميم الصفحة تلقائياً"}</span>
              </Button>
            </div>
          </div>
        );

      case "content":
        return (
          <LandingContentBuilderCard config={syncedConfig} onChange={handleConfigChange} product={selectedProduct} />
        );

      default:
        return null;
    }
  };

  let feedbackAlertClass = "border-destructive/40 bg-destructive/10 text-destructive";
  if (feedback?.type === "success") {
    feedbackAlertClass = "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300";
  } else if (feedback?.type === "info") {
    feedbackAlertClass = "border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-300";
  }

  return (
    <>
      {feedback && (
        <Alert className={cn("mb-3", feedbackAlertClass)}>
          <Info className="h-4 w-4" />
          <AlertTitle className="font-bold text-xs">إشعار النظام</AlertTitle>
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
          canUndo: pagePastCount > 0,
          canRedo: pageFutureCount > 0,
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
            <LayerTreeV2
              doc={pagePresent}
              viewport={viewport}
              selectedId={pageSelectedId}
              hoveredId={pageHoveredId}
              desktopLayoutMode={desktopLayoutMode}
              codFormConfig={codFormConfig}
              onSelect={(nodeId) => {
                pageBuilderStore.getState().selectNode(nodeId);
                setRightCollapsed(false);
              }}
              onHover={(nodeId) => pageBuilderStore.getState().hoverNode(nodeId)}
              onReorderSections={(fromIndex, toIndex) =>
                pageBuilderStore.getState().reorderSections(fromIndex, toIndex, viewport)
              }
              onToggleVisibility={(secId) => pageBuilderStore.getState().toggleSectionVisibility(secId)}
              onToggleLock={(secId) => pageBuilderStore.getState().toggleSectionLock(secId)}
              onDuplicate={(nodeId) => pageBuilderStore.getState().duplicateNode(nodeId)}
              onDelete={(nodeId) => pageBuilderStore.getState().deleteNode(nodeId)}
              onAddBlock={(secId, blockType) => {
                const node = defaultRegistry.createNode(blockType);
                if ("visible" in node) return;
                pageBuilderStore.getState().addBlock(secId, node);
                pageBuilderStore.getState().selectNode(node.id);
                setRightCollapsed(false);
              }}
              onReorderBlocks={(secId, fromIndex, toIndex) =>
                pageBuilderStore.getState().reorderBlocks(secId, fromIndex, toIndex)
              }
              onToggleSectionSetting={(secId, key, next) =>
                pageBuilderStore.getState().setNodeSetting(secId, key, next, "desktop")
              }
              onCodFormChange={handleCodFormConfigChange}
              onOpenLibrary={() => setLibraryOpen(true)}
            />

            {SIDEBAR_SECTIONS.map((section) => {
              const isActive = activeSidebarSection === section.id;
              return (
                <div key={section.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
                  <button
                    type="button"
                    onClick={() => setActiveSidebarSection(isActive ? null : section.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 px-3 py-2.5 font-semibold text-xs transition-colors",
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
            selectedAstNode={selectedAstNode}
            sectionIndex={selectedSectionIndex}
            sectionCount={activeSectionOrder.length}
            canReorderActiveViewport={canReorderActiveViewport}
            config={syncedConfig}
            viewport={viewport}
            products={products}
            codFormConfig={codFormConfig}
            themeOverrides={pagePresent.themeOverrides}
            templateStyle={templateStyle}
            desktopLayoutMode={desktopLayoutMode}
            promoCountdownTextAr={promoCountdownTextAr}
            onCodFormChange={handleCodFormConfigChange}
            onAstSettingChange={handleAstSettingChange}
            onAstBindingChange={handleAstBindingChange}
            onAstResetOverride={handleAstResetOverride}
            onThemeChange={handleThemeChange}
            onResetTheme={handleResetTheme}
            onPageStyleChange={handlePageStyleChange}
            onSelectNode={(nodeId) => {
              pageBuilderStore.getState().selectNode(nodeId);
              if (nodeId) setRightCollapsed(false);
            }}
            onMoveSection={(secId, delta) => pageBuilderStore.getState().moveSectionByDelta(secId, delta, viewport)}
            onToggleSectionVisibility={(secId) => pageBuilderStore.getState().toggleSectionVisibility(secId)}
            onToggleSectionLock={(secId) => pageBuilderStore.getState().toggleSectionLock(secId)}
            onDuplicateNode={(nodeId) => pageBuilderStore.getState().duplicateNode(nodeId)}
            onDeleteNode={(nodeId) => pageBuilderStore.getState().deleteNode(nodeId)}
            onResetNodeSettings={handleResetNodeSettings}
            onOpenContentBuilder={() => {
              setLeftCollapsed(false);
              setActiveSidebarSection("content");
            }}
          />
        }
      >
        <div className="mb-2 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-dashed bg-background px-2.5 py-1 font-medium text-[11px] text-primary hover:bg-primary/5"
          >
            <Plus className="size-3" />
            <span>إضافة قسم / مكوّن</span>
          </button>
        </div>

        <ThemeProvider themeOverrides={pagePresent.themeOverrides}>
          <DataContextProvider value={dataContextValue}>
            <CanvasV2
              doc={pagePresent}
              viewport={viewport}
              selectedId={pageSelectedId}
              hoveredId={pageHoveredId}
              product={selectedProduct}
              products={products}
              config={syncedConfig}
              codFormConfig={codFormConfig}
              templateStyle={templateStyle}
              desktopLayoutMode={desktopLayoutMode}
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
              onSelect={(nodeId) => {
                pageBuilderStore.getState().selectNode(nodeId);
                if (nodeId) setRightCollapsed(false);
              }}
              onHover={(nodeId) => pageBuilderStore.getState().hoverNode(nodeId)}
              onInlineEdit={(nodeId, key, val) => handleAstSettingChange(nodeId, key, val)}
              onMoveSection={(secId, delta) => pageBuilderStore.getState().moveSectionByDelta(secId, delta, viewport)}
              onDuplicate={(nodeId) => pageBuilderStore.getState().duplicateNode(nodeId)}
              onToggleLock={(secId) => pageBuilderStore.getState().toggleSectionLock(secId)}
              onDelete={(nodeId) => pageBuilderStore.getState().deleteNode(nodeId)}
              onOpenLibrary={() => setLibraryOpen(true)}
              useMockPreview={useMockPreview}
              onToggleMockPreview={setUseMockPreview}
            />
          </DataContextProvider>
        </ThemeProvider>
      </DesignerShell>

      <SectionLibraryModal
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        onSelectSection={(type, presetSettings?: Settings) => {
          const node = defaultRegistry.createNode(type, presetSettings);
          const state = pageBuilderStore.getState();
          if ("visible" in node) {
            state.addSection(node);
          } else {
            const selectedFound = state.selectedId ? findNodeById(state.present, state.selectedId) : null;
            const targetDef = selectedFound ? defaultRegistry.get(selectedFound.section.type) : undefined;
            const acceptsHere = Boolean(
              selectedFound &&
                !selectedFound.section.locked &&
                targetDef?.acceptsBlocks?.includes(node.type) &&
                (selectedFound.section.maxBlocks === undefined ||
                  selectedFound.section.blocks.length < selectedFound.section.maxBlocks),
            );
            if (acceptsHere && selectedFound) {
              state.addBlock(selectedFound.section.id, node);
              state.selectNode(node.id);
            } else {
              const wrapper = defaultRegistry.createNode("promoBanner", { heading: "" });
              if ("visible" in wrapper) {
                wrapper.label = defaultRegistry.get(node.type)?.name ?? node.type;
                wrapper.blocks = [node];
                state.addSection(wrapper);
                state.selectNode(node.id);
              }
            }
          }
          setRightCollapsed(false);
        }}
      />
    </>
  );
}
