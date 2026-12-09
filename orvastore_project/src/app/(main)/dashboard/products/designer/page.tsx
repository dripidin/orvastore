"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

import Image from "next/image";
import Link from "next/link";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Columns,
  Eye,
  EyeOff,
  HelpCircle,
  Info,
  Layers,
  LayoutTemplate,
  ListOrdered,
  Loader2,
  MapPin,
  Monitor,
  Package,
  Phone,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Tablet,
  Truck,
  Wand2,
} from "lucide-react";

import { Badge as AffectBadge } from "@/components/affectui/badge";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { PromoBlocksSection } from "@/components/storefront/pack/landing-rich-blocks";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { visitorTracker } from "@/lib/analytics/visitor-tracker";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import { orvaFetch } from "@/lib/orva-api";
import { getApiProductsRepository } from "@/lib/repository/api-products-repository";
import { getApiLayoutRepository, getApiStorePagesRepository } from "@/lib/repository/api-store-pages-repository";
import {
  ALL_LAYOUT_SECTIONS,
  createDefaultLayoutConfig,
  type DesktopLayoutMode,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
} from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import type { StorePage } from "@/lib/repository/store-pages-types";

import { LandingContentBuilderCard } from "../_components/landing-content-builder-card";
import { SortableSectionList } from "../_components/sortable-section-list";

// Algerian Wilayas list for realistic preview
const ALGERIA_WILAYAS = [
  "01 - أدرار",
  "02 - الشلف",
  "03 - الأغواط",
  "04 - أم البواقي",
  "05 - باتنة",
  "06 - بجاية",
  "07 - بسكرة",
  "08 - بشار",
  "09 - البليدة",
  "10 - البويرة",
  "16 - الجزائر",
  "19 - سطيف",
  "25 - قسنطينة",
  "31 - وهران",
  "35 - بومرداس",
];

type DesignerElementToggleKey =
  | "showCommuneOfficeNotice"
  | "showTitleBadge"
  | "showTitleRating"
  | "showTitleSubtitle"
  | "showTitlePriceBox"
  | "showTitleTrustStrip"
  | "showTitleQuickCta";

const HEADER_AND_DELIVERY_TOGGLES: readonly {
  key: DesignerElementToggleKey;
  titleAr: string;
  descriptionAr: string;
}[] = [
  {
    key: "showCommuneOfficeNotice",
    titleAr: "إشعار توفر أو عدم توفر مكتب الاستلام في البلدية",
    descriptionAr: "يظهر أسفل الولاية والبلدية داخل الاستمارة لتنبيه الزبون بمكتب Stop-Desk",
  },
  {
    key: "showTitleBadge",
    titleAr: "شارة العرض في العنوان",
    descriptionAr: "الشارة العلوية البارزة أعلى اسم المنتج مثل «باقة متكاملة»",
  },
  {
    key: "showTitleRating",
    titleAr: "تقييم الزبائن والنجوم",
    descriptionAr: "عرض النجوم الذهبية ومتوسط التقييم وعدد تقييمات العملاء في العنوان",
  },
  {
    key: "showTitleSubtitle",
    titleAr: "الوصف الفرعي تحت العنوان",
    descriptionAr: "السطر التوضيحي الموجز أسفل عنوان المنتج الرئيسي",
  },
  {
    key: "showTitlePriceBox",
    titleAr: "بطاقة السعر والخصم والتوصيل في العنوان",
    descriptionAr: "السعر، السعر المشطوب، التوفير، وشارتا التوصيل والدفع عند الاستلام",
  },
  {
    key: "showTitleTrustStrip",
    titleAr: "بطاقتا المعاينة والتوصيل السريع",
    descriptionAr: "بطاقتا «المعاينة قبل الدفع» و«توصيل سريع لجميع الولايات» أسفل السعر",
  },
  {
    key: "showTitleQuickCta",
    titleAr: "زر «اطلب الآن» السريع تحت العنوان",
    descriptionAr: "الزر البرتقالي للانتقال السريع نحو استمارة الطلب",
  },
];

export default function ProductPageDesigner() {
  const productsRepo = useMemo(() => getApiProductsRepository(), []);
  const layoutRepo = useMemo(() => getApiLayoutRepository(), []);
  const storePagesRepo = useMemo(() => getApiStorePagesRepository(), []);

  // ── State: Catalog Products ───────────────────────────────────────────────
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>("prod_pack_1_pro");
  const [currentPage, setCurrentPage] = useState<StorePage | null>(null);
  const [publishing, setPublishing] = useState<boolean>(false);

  // ── State: Layout Configuration ───────────────────────────────────────────
  const [savedConfig, setSavedConfig] = useState<ProductPageLayoutConfig>(createDefaultLayoutConfig("prod_pack_1_pro"));
  const [currentConfig, setCurrentConfig] = useState<ProductPageLayoutConfig>(
    createDefaultLayoutConfig("prod_pack_1_pro"),
  );

  // ── State: Preview & Editor UI ────────────────────────────────────────────
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [activeOrderTab, setActiveOrderTab] = useState<"desktop" | "mobile">("desktop");
  const [feedback, setFeedback] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);
  const [aiDesigning, setAiDesigning] = useState(false);
  const [aiDesignGoal, setAiDesignGoal] = useState("");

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

  // Load layout config when selected product changes
  useEffect(() => {
    if (selectedProductId.startsWith("prod_pack_")) return; // legacy mock id: wait for real products
    void layoutRepo
      .getLayoutConfig(selectedProductId)
      .then((cfg) => {
        setSavedConfig(cfg);
        setCurrentConfig(JSON.parse(JSON.stringify(cfg)));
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
  }, [layoutRepo, storePagesRepo, selectedProductId]);

  const selectedProduct = useMemo(() => {
    return products.find((p) => p.id === selectedProductId) || products[0] || null;
  }, [products, selectedProductId]);

  const isDirty = useMemo(() => {
    return JSON.stringify(currentConfig) !== JSON.stringify(savedConfig);
  }, [currentConfig, savedConfig]);

  // ── Actions: Layout Modifications ─────────────────────────────────────────

  const handleMoveSection = (index: number, direction: "up" | "down", mode: "desktop" | "mobile") => {
    const targetOrder =
      mode === "desktop" ? [...currentConfig.desktopSectionOrder] : [...currentConfig.mobileSectionOrder];

    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= targetOrder.length) return;

    const temp = targetOrder[index];
    targetOrder[index] = targetOrder[targetIndex];
    targetOrder[targetIndex] = temp;

    if (mode === "desktop") {
      setCurrentConfig((prev) => ({ ...prev, desktopSectionOrder: targetOrder }));
    } else {
      setCurrentConfig((prev) => ({ ...prev, mobileSectionOrder: targetOrder }));
    }
  };

  const handleToggleDesktopMode = (mode: DesktopLayoutMode) => {
    setCurrentConfig((prev) => ({ ...prev, desktopLayoutMode: mode }));
  };

  const handleSaveDraft = async () => {
    try {
      const saved = await layoutRepo.saveLayoutConfig(currentConfig);
      setSavedConfig(saved);
      setCurrentConfig(JSON.parse(JSON.stringify(saved)));
      setFeedback({
        type: "success",
        text: isAllProducts
          ? `تم حفظ مسوّدة التصميم الموحد لجميع صفحات المنتجات (${products.length}). اضغط "نشر" لتطبيقها على المتجر.`
          : `تم حفظ مسوّدة تصميم صفحة "${selectedProduct?.title || "المنتج"}". اضغط "نشر" لتطبيقها على المتجر.`,
      });
    } catch {
      setFeedback({ type: "error", text: "حدث خطأ أثناء حفظ المسودة." });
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
    setFeedback({ type: "info", text: "تم التراجع عن التغييرات غير المحفوظة." });
  };

  const handleRestoreDefaults = async () => {
    const def = await layoutRepo.restoreDefaultLayout(selectedProductId);
    setSavedConfig(def);
    setCurrentConfig(JSON.parse(JSON.stringify(def)));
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
      setCurrentConfig((prev) => ({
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

  // Section visibility helper
  const isSectionVisible = (sectionId: ProductPageSectionId): boolean => {
    switch (sectionId) {
      case "relatedProducts":
        return currentConfig.showRelatedProducts;
      case "description":
        return currentConfig.showDescription;
      case "features":
        return currentConfig.showFeatures;
      case "benefits":
        return currentConfig.showBenefits;
      case "specs":
        return currentConfig.showSpecs !== false;
      case "promoBanner":
        return currentConfig.showPromoBanner !== false;
      case "reviews":
        return currentConfig.showReviews !== false;
      case "faq":
        return currentConfig.showFaq !== false;
      default:
        return true;
    }
  };

  const activeSectionOrder =
    viewport === "desktop" ? currentConfig.desktopSectionOrder : currentConfig.mobileSectionOrder;

  return (
    <div className="space-y-6" dir="rtl">
      {/* ── المنطقة الحارة: العنوان وحالة النشر وإجراءات التنفيذ ─────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/products"
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              العودة إلى المنتجات
            </Link>
          </div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2 mt-1">
            <LayoutTemplate className="h-6 w-6 text-primary" />
            مصمم صفحات الهبوط
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            رتّب أقسام صفحة المنتج ومعرض الصور ونموذج الطلب مع معاينة فورية.
          </p>
        </div>

        {/* شريط الإجراءات العام */}
        <div className="flex items-center flex-wrap gap-2">
          {currentPage?.status === "published" && (
            <ReuiBadge variant="success-light" size="sm">
              منشور الآن
            </ReuiBadge>
          )}
          {currentPage?.status === "preview_ready" && (
            <ReuiBadge variant="info-light" size="sm">
              جاهز للمعاينة
            </ReuiBadge>
          )}

          {isDirty && (
            <AffectBadge tone="warning" dot live size="md">
              تغييرات غير محفوظة
            </AffectBadge>
          )}

          {currentPage && (
            <Button
              variant="outline"
              size="sm"
              className="text-xs gap-1"
              nativeButton={false}
              render={
                <a
                  href={
                    currentPage.status === "published" && currentPage.publicUrl
                      ? currentPage.publicUrl
                      : currentPage.previewPath
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <Eye className="h-3.5 w-3.5 text-blue-500" />
              <span>{currentPage.status === "published" ? "عرض الصفحة العامة" : "معاينة الرابط"}</span>
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handleRestoreDefaults}
            className="gap-1.5 text-xs"
            title="استعادة الترتيب القياسي المعتمد"
          >
            <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />
            الافتراضي
          </Button>

          {isDirty && (
            <Button variant="ghost" size="sm" onClick={handleResetDraft} className="text-xs text-muted-foreground">
              تراجع
            </Button>
          )}

          <Button size="sm" onClick={handleSaveDraft} disabled={!isDirty} className="gap-1.5 text-xs font-semibold">
            <Save className="h-3.5 w-3.5" />
            حفظ المسودة
          </Button>

          {(currentPage || isAllProducts) && (
            <Button
              size="sm"
              onClick={handlePublishFromDesigner}
              disabled={publishing}
              className="text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              <CheckCircle2 className={`h-3.5 w-3.5 ${publishing ? "animate-spin" : ""}`} />
              <span>{isAllProducts ? `نشر على جميع الصفحات (${products.length})` : "نشر الصفحة للعملاء"}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Polaris-style Sticky Contextual Save Bar when Unsaved Changes Exist */}
      {isDirty && (
        <div className="sticky top-14 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/70 bg-amber-50 px-4 py-2.5 text-amber-950 shadow-md dark:border-amber-600/60 dark:bg-amber-950/90 dark:text-amber-100">
          <div className="flex items-center gap-2 text-xs font-bold">
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
            <span>لديك تغييرات غير محفوظة في تصميم صفحة الهبوط</span>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={handleResetDraft} className="h-7 text-xs">
              تراجع
            </Button>
            <Button type="button" size="sm" onClick={handleSaveDraft} className="h-7 gap-1 text-xs font-bold">
              <Save className="size-3.5" />
              حفظ التغييرات الآن
            </Button>
          </div>
        </div>
      )}

      {/* Feedback Toast */}
      {feedback && (
        <Alert
          className={
            feedback.type === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : feedback.type === "info"
                ? "border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-300"
                : "border-destructive/40 bg-destructive/10 text-destructive"
          }
        >
          <Info className="h-4 w-4" />
          <AlertTitle className="text-xs font-bold">إشعار النظام</AlertTitle>
          <AlertDescription className="text-xs">{feedback.text}</AlertDescription>
        </Alert>
      )}

      {/* ── Toolbar: Product Selector & Responsive Switcher ────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-card p-3 rounded-xl border shadow-sm">
        {/* Product Picker */}
        <div className="lg:col-span-6 flex items-center gap-3">
          <Label htmlFor="product-select" className="text-xs font-semibold whitespace-nowrap text-muted-foreground">
            المنتج المراد تصميمه:
          </Label>
          <select
            id="product-select"
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="w-full bg-background border rounded-lg px-3 py-1.5 text-xs font-medium focus:ring-1 focus:ring-primary focus:outline-none"
          >
            <option value="global_default">🌐 جميع صفحات المنتجات دفعة واحدة (تصميم موحد)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                📦 {p.title} ({p.sku}) — {new Intl.NumberFormat("fr-DZ").format(p.sellingPrice)} د.ج
              </option>
            ))}
          </select>
        </div>

        {/* مبدل حجم الشاشة */}
        <div className="lg:col-span-6 flex flex-wrap items-center justify-start lg:justify-end gap-2">
          <span className="text-xs text-muted-foreground">المعاينة:</span>
          <SegmentedControl<"desktop" | "tablet" | "mobile">
            kind="radio"
            variant="tray"
            size="sm"
            value={viewport}
            onChange={setViewport}
            aria-label="حجم المعاينة"
            options={[
              { value: "desktop", label: "حاسوب", icon: <Monitor className="size-3.5" /> },
              { value: "tablet", label: "لوحي", icon: <Tablet className="size-3.5" /> },
              { value: "mobile", label: "هاتف", icon: <Smartphone className="size-3.5" /> },
            ]}
          />
        </div>
      </div>

      {/* ── Main Workspace: Two Columns (Controls | Preview) ────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ── Column 1: Configuration Controls (5 Cols) ────────────────────── */}
        <div className="min-w-0 lg:col-span-5 space-y-5">
          <Card className="border shadow-sm">
            <CardHeader className="pb-3 border-b">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <ListOrdered className="h-4 w-4 text-primary" />
                    ترتيب عناصر الصفحة
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    تحريك الأقسام للأعلى والأسفل وتحديد الترتيب المستقل لكل جهاز
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              {/* تبويب ترتيب الحاسوب مقابل الهاتف */}
              <SegmentedControl<"desktop" | "mobile">
                kind="tabs"
                variant="tray"
                size="sm"
                fullWidth
                value={activeOrderTab}
                onChange={setActiveOrderTab}
                aria-label="ترتيب العناصر حسب الجهاز"
                options={[
                  { value: "desktop", label: "سطح المكتب", icon: <Monitor className="size-3.5" /> },
                  { value: "mobile", label: "الهاتف واللوحي", icon: <Smartphone className="size-3.5" /> },
                ]}
              />

              {/* تخطيط الحاسوب */}
              {activeOrderTab === "desktop" && (
                <div className="bg-muted/40 p-3 rounded-lg border space-y-2">
                  <div>
                    <div className="text-xs font-bold text-foreground">تخطيط المعرض ونموذج الطلب على الحاسوب</div>
                    <div className="text-xs text-muted-foreground">عرض النموذج بجانب الصور أم أسفلها</div>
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
              )}

              {/* وكيل تصميم الهبوط الذكي */}
              <div className="rounded-xl border border-amber-300/70 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                    <Wand2 className="size-3.5 text-amber-600" />
                    <span>مصمم الهبوط الذكي</span>
                  </div>
                  <ReuiBadge variant="outline" size="xs">
                    بلوكات متماسكة
                  </ReuiBadge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  يقترح الوكيل تركيبة البلوكات (العرض، قبل/بعد، خطوات الطلب، الضمان، والأسئلة) متناسقة مع ستايل القالب
                  دون المساس بأمان الفورم.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={aiDesignGoal}
                    onChange={(e) => setAiDesignGoal(e.target.value)}
                    placeholder="هدف إضافي (اختياري): مثلاً التركيز على المعاينة أو خصم القطعتين..."
                    className="h-8 flex-1 bg-background text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAiDesignPage()}
                    disabled={aiDesigning}
                    className="h-8 gap-1.5 text-xs font-bold shrink-0"
                  >
                    {aiDesigning ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                    <span>{aiDesigning ? "جاري التصميم..." : "تصميم الصفحة تلقائياً"}</span>
                  </Button>
                </div>
              </div>

              {/* Section Ordering List (Drag & Drop + Accessible Buttons) */}
              <SortableSectionList
                order={
                  activeOrderTab === "desktop" ? currentConfig.desktopSectionOrder : currentConfig.mobileSectionOrder
                }
                isVisible={isSectionVisible}
                onReorder={(nextOrder) =>
                  setCurrentConfig((prev) =>
                    activeOrderTab === "desktop"
                      ? { ...prev, desktopSectionOrder: nextOrder }
                      : { ...prev, mobileSectionOrder: nextOrder },
                  )
                }
                onMove={(idx, dir) => handleMoveSection(idx, dir, activeOrderTab)}
              />

              {/* ── Section Visibility Toggles ──────────────────────────────── */}
              <div className="border-t pt-4 space-y-3">
                <div className="text-xs font-bold text-foreground">التحكم في ظهور الأقسام الاختيارية:</div>

                {/* Show/Hide Related Products */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">المنتجات المقترحة (Related Products)</div>
                    <div className="text-[10px] text-muted-foreground">عرض منتجات بديلة في نهاية الصفحة</div>
                  </div>
                  <Switch
                    checked={currentConfig.showRelatedProducts}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showRelatedProducts: val }))}
                  />
                </div>

                {/* Show/Hide Description */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">الوصف التفصيلي (Description)</div>
                    <div className="text-[10px] text-muted-foreground">عرض نص الشرح الكامل للباقة</div>
                  </div>
                  <Switch
                    checked={currentConfig.showDescription}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showDescription: val }))}
                  />
                </div>

                {/* Show/Hide Features */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">قائمة المميزات والقطع (Features)</div>
                    <div className="text-[10px] text-muted-foreground">عرض تفاصيل الأدوات المرفقة</div>
                  </div>
                  <Switch
                    checked={currentConfig.showFeatures}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showFeatures: val }))}
                  />
                </div>

                {/* Show/Hide Benefits */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">بطاقات الضمان والمزايا (Benefits)</div>
                    <div className="text-[10px] text-muted-foreground">حق المعاينة والدفع عند الاستلام</div>
                  </div>
                  <Switch
                    checked={currentConfig.showBenefits}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showBenefits: val }))}
                  />
                </div>

                {/* Show/Hide Specs */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">جدول المواصفات (Specs)</div>
                    <div className="text-[10px] text-muted-foreground">الخصائص الفنية المضافة للمنتج</div>
                  </div>
                  <Switch
                    checked={currentConfig.showSpecs !== false}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showSpecs: Boolean(val) }))}
                  />
                </div>

                {/* Show/Hide Promo Banner */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">بلوكات وصور الهبوط (Promo Blocks)</div>
                    <div className="text-[10px] text-muted-foreground">شريط الندرة والبانرات الترويجية</div>
                  </div>
                  <Switch
                    checked={currentConfig.showPromoBanner !== false}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showPromoBanner: Boolean(val) }))}
                  />
                </div>

                {/* Show/Hide Reviews */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">تقييمات الزبائن (Reviews)</div>
                    <div className="text-[10px] text-muted-foreground">شهادات وتجارب العملاء</div>
                  </div>
                  <Switch
                    checked={currentConfig.showReviews !== false}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showReviews: Boolean(val) }))}
                  />
                </div>

                {/* Show/Hide FAQ */}
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/20 border text-xs">
                  <div>
                    <div className="font-medium">الأسئلة الشائعة (FAQ)</div>
                    <div className="text-[10px] text-muted-foreground">أسئلة المنتج أو الأسئلة الافتراضية</div>
                  </div>
                  <Switch
                    checked={currentConfig.showFaq !== false}
                    onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, showFaq: Boolean(val) }))}
                  />
                </div>

                {/* Header Elements & Delivery Availability Notice Toggles */}
                <div className="border-t pt-3 space-y-2.5">
                  <div className="text-xs font-bold text-foreground">إشعار التوصيل ومكونات عنوان المنتج:</div>
                  {HEADER_AND_DELIVERY_TOGGLES.map((toggle) => (
                    <div
                      key={toggle.key}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/20 border text-xs"
                    >
                      <Label htmlFor={`designer-toggle-${toggle.key}`} className="block cursor-pointer space-y-0.5">
                        <span className="block font-medium">{toggle.titleAr}</span>
                        <span className="block text-[10px] font-normal text-muted-foreground">
                          {toggle.descriptionAr}
                        </span>
                      </Label>
                      <Switch
                        id={`designer-toggle-${toggle.key}`}
                        aria-label={toggle.titleAr}
                        checked={currentConfig[toggle.key] !== false}
                        onCheckedChange={(val) => setCurrentConfig((prev) => ({ ...prev, [toggle.key]: Boolean(val) }))}
                      />
                    </div>
                  ))}
                </div>

                {/* Checkout Protection Notice */}
                <div className="bg-emerald-500/10 border border-emerald-500/30 p-2.5 rounded-lg flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4 flex-shrink-0 mt-0.5 text-emerald-600" />
                  <div>
                    <span className="font-bold">حماية مسار الطلب (Checkout Safety):</span>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-0.5">
                      نموذج الطلب عنصر أساسي مؤمّن لا يمكن إخفاؤه لضمان عدم تعطل مبيعات المتجر عند تعديل المظهر.
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <LandingContentBuilderCard config={currentConfig} onChange={setCurrentConfig} product={selectedProduct} />
        </div>

        {/* ── Column 2: Live Responsive Preview (7 Cols) ───────────────────── */}
        <div className="min-w-0 lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between px-1">
            <div className="text-xs font-bold text-muted-foreground flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 text-primary" />
              المعاينة الحية للمتجر — {viewport.toUpperCase()}
            </div>
            <div className="text-[11px] text-muted-foreground">معاينة فورية معزولة لا تُرسل أي طلبات حقيقية</div>
          </div>

          {/* Browser Mockup Window */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-lg bg-slate-100 text-slate-900 flex flex-col items-center">
            {/* Top Browser Chrome Bar */}
            <div className="w-full bg-slate-200 border-b border-slate-300 px-4 py-2.5 flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-red-500/80 inline-block" />
                <span className="size-2.5 rounded-full bg-amber-500/80 inline-block" />
                <span className="size-2.5 rounded-full bg-emerald-500/80 inline-block" />
              </div>
              <div className="flex-1 bg-white rounded-md px-3 py-1 text-[11px] font-mono text-slate-600 flex items-center justify-center gap-1 truncate border border-slate-300">
                <span className="text-emerald-600 font-semibold">https://</span>orvastore.dz/products/
                <span className="text-slate-900">{selectedProduct?.sku.toLowerCase() || "pack1"}</span>
              </div>
            </div>

            {/* Inner Canvas Container */}
            <div
              className="w-full bg-white text-slate-900 p-4 transition-all duration-300 overflow-y-auto max-h-[780px]"
              style={{
                maxWidth: viewport === "mobile" ? "375px" : viewport === "tablet" ? "768px" : "100%",
                fontFamily: "var(--font-sans)",
                direction: "rtl",
              }}
            >
              {/* 1. Top Reassurance Notice Bar */}
              <div className="bg-amber-50 text-amber-900 text-[11px] font-bold py-1.5 px-3 rounded-md text-center mb-3 flex items-center justify-center gap-2 border border-amber-200">
                <Truck className="h-3.5 w-3.5 text-amber-600" />
                <span>التوصيل متوفر لجميع الولايات (69 ولاية) والدفع عند الاستلام.</span>
              </div>

              {/* 2. Brand Mini Header */}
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

              {/* Interactive Demo Order Success Toast in Preview */}
              {demoOrderSubmitted && (
                <div className="mb-4 p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs flex items-start gap-2 animate-in fade-in zoom-in-95">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">✅ محاكاة طلب تجريبي ناجحة!</div>
                    <div className="text-[11px] mt-0.5 text-emerald-700">
                      شكراً {demoCustomerName}، تم اختبار إرسال الطلب للمنتج &quot;{selectedProduct?.title}&quot; بنجاح
                      دون استدعاء /api/orders أو المساس بقاعدة البيانات.
                    </div>
                  </div>
                </div>
              )}

              {/* ── Render Sections based on active layout order ──────────── */}
              {viewport === "desktop" && currentConfig.desktopLayoutMode === "split" ? (
                /* ── Desktop Split View: Gallery & Order Form side-by-side ── */
                <div className="space-y-5">
                  <div className="grid grid-cols-12 gap-5 items-start">
                    {/* Left/Right Column A: Gallery */}
                    <div className="col-span-6 min-w-0 space-y-3">
                      {isSectionVisible("gallery") &&
                        renderGallerySection(selectedProduct, currentConfig.galleryStudioBackground)}
                      {isSectionVisible("title") && renderTitleSection(selectedProduct, currentConfig)}
                      {isSectionVisible("subtitle") && renderSubtitleSection(selectedProduct)}
                      {isSectionVisible("description") && renderDescriptionSection(selectedProduct)}
                    </div>

                    {/* Left/Right Column B: Order Form */}
                    <div className="col-span-6 min-w-0 space-y-3">
                      {renderOrderFormSection(
                        selectedProduct,
                        demoCustomerName,
                        setDemoCustomerName,
                        demoPhone,
                        setDemoPhone,
                        demoWilaya,
                        setDemoWilaya,
                        demoDeliveryType,
                        setDemoDeliveryType,
                        handleDemoSubmit,
                        currentConfig,
                      )}
                    </div>
                  </div>

                  {/* Other sequential sections below the split */}
                  {isSectionVisible("specs") && renderSpecsPreviewSection(selectedProduct)}
                  {isSectionVisible("promoBanner") && renderPromoBlocksPreview(currentConfig, selectedProduct)}
                  {isSectionVisible("features") && renderFeaturesSection(selectedProduct)}
                  {isSectionVisible("benefits") && renderBenefitsSection()}
                  {isSectionVisible("reviews") && renderReviewsPreview(currentConfig)}
                  {isSectionVisible("faq") && renderFaqPreview(currentConfig)}
                  {isSectionVisible("relatedProducts") &&
                    renderRelatedProductsSection(products, selectedProduct, setSelectedProductId)}
                </div>
              ) : (
                /* ── Stacked Mode (Mobile, Tablet, or Desktop Stacked) ────── */
                <div className="space-y-4">
                  {activeSectionOrder.map((secId) => {
                    if (!isSectionVisible(secId)) return null;

                    switch (secId) {
                      case "title":
                        return (
                          <React.Fragment key={secId}>
                            {renderTitleSection(selectedProduct, currentConfig)}
                          </React.Fragment>
                        );
                      case "subtitle":
                        return <React.Fragment key={secId}>{renderSubtitleSection(selectedProduct)}</React.Fragment>;
                      case "gallery":
                        return (
                          <React.Fragment key={secId}>
                            {renderGallerySection(selectedProduct, currentConfig.galleryStudioBackground)}
                          </React.Fragment>
                        );
                      case "orderForm":
                        return (
                          <React.Fragment key={secId}>
                            {renderOrderFormSection(
                              selectedProduct,
                              demoCustomerName,
                              setDemoCustomerName,
                              demoPhone,
                              setDemoPhone,
                              demoWilaya,
                              setDemoWilaya,
                              demoDeliveryType,
                              setDemoDeliveryType,
                              handleDemoSubmit,
                              currentConfig,
                            )}
                          </React.Fragment>
                        );
                      case "description":
                        return <React.Fragment key={secId}>{renderDescriptionSection(selectedProduct)}</React.Fragment>;
                      case "specs":
                        return (
                          <React.Fragment key={secId}>{renderSpecsPreviewSection(selectedProduct)}</React.Fragment>
                        );
                      case "promoBanner":
                        return (
                          <React.Fragment key={secId}>
                            {renderPromoBlocksPreview(currentConfig, selectedProduct)}
                          </React.Fragment>
                        );
                      case "features":
                        return <React.Fragment key={secId}>{renderFeaturesSection(selectedProduct)}</React.Fragment>;
                      case "benefits":
                        return <React.Fragment key={secId}>{renderBenefitsSection()}</React.Fragment>;
                      case "reviews":
                        return <React.Fragment key={secId}>{renderReviewsPreview(currentConfig)}</React.Fragment>;
                      case "faq":
                        return <React.Fragment key={secId}>{renderFaqPreview(currentConfig)}</React.Fragment>;
                      case "relatedProducts":
                        return (
                          <React.Fragment key={secId}>
                            {renderRelatedProductsSection(products, selectedProduct, setSelectedProductId)}
                          </React.Fragment>
                        );
                      default:
                        return null;
                    }
                  })}
                </div>
              )}

              {/* Storefront Footer */}
              <div className="mt-8 pt-4 border-t border-slate-200 text-center text-[10px] text-slate-500">
                <div>جميع الحقوق محفوظة © 2026 ORVA Store DZ</div>
                <div className="text-[9px] text-slate-500 mt-0.5">معاينة تجريبية مؤمنة داخل الداشبورد</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Render Helpers for Storefront Preview Sections ──────────────────────────

function renderTitleSection(product: Product | null, config?: ProductPageLayoutConfig) {
  if (!product) return null;
  const showBadge = config?.showTitleBadge !== false;
  const showRating = config?.showTitleRating !== false;
  const showSubtitle = config?.showTitleSubtitle !== false;
  const showPriceBox = config?.showTitlePriceBox !== false;
  const showTrustStrip = config?.showTitleTrustStrip !== false;
  const showQuickCta = config?.showTitleQuickCta !== false;

  return (
    <div className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-2.5 text-right">
      {(showBadge || showRating) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showBadge && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              باقة متكاملة
            </span>
          )}
          {showRating && (
            <div className="flex items-center gap-1 text-[10px] text-slate-500">
              <div className="flex text-amber-500">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <Star key={idx} className="size-3 fill-amber-500 text-amber-500" />
                ))}
              </div>
              <span className="font-bold text-slate-900 font-mono">4.9 / 5</span>
              <span>(142 تقييم)</span>
            </div>
          )}
        </div>
      )}

      <h2 className="text-lg font-black text-slate-900 leading-snug">{product.title}</h2>

      {showSubtitle && product.subtitle && <p className="text-[11px] text-slate-600">{product.subtitle}</p>}

      {showPriceBox && (
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-lg font-black text-amber-600 font-mono">
              {new Intl.NumberFormat("fr-DZ").format(product.sellingPrice)} د.ج
            </span>
            <span className="text-[11px] line-through text-slate-400 font-mono">
              {new Intl.NumberFormat("fr-DZ").format(product.sellingPrice + 4500)} د.ج
            </span>
            <span className="text-[10px] bg-red-50 text-red-600 border border-red-200 px-1.5 py-0.5 rounded font-bold">
              توفير 4500 د.ج
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              <Truck className="size-3" />
              توصيل سريع
            </span>
            <span className="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
              الدفع عند الاستلام
            </span>
          </div>
        </div>
      )}

      {showTrustStrip && (
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-[10px]">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <ShieldCheck className="size-3.5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
              <div className="text-slate-500 text-[9px]">افحص محتوى الطرد يداً بيد</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <Truck className="size-3.5 text-amber-600 shrink-0" />
            <div>
              <div className="font-bold text-slate-900">توصيل سريع لجميع الولايات</div>
              <div className="text-slate-500 text-[9px]">خلال 24 إلى 48 ساعة</div>
            </div>
          </div>
        </div>
      )}

      {showQuickCta && (
        <div className="rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-3 py-2 text-center text-[11px] font-black text-slate-950">
          اطلب الآن — الدفع عند الاستلام ({new Intl.NumberFormat("fr-DZ").format(product.sellingPrice)} د.ج)
        </div>
      )}
    </div>
  );
}

function renderSubtitleSection(product: Product | null) {
  if (!product) return null;
  return (
    <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-relaxed">
      <span className="inline-block bg-amber-100 text-amber-900 border border-amber-300 text-[10px] px-2 py-0.5 rounded-full font-bold me-1.5">
        باقة متكاملة
      </span>
      {product.subtitle}
    </div>
  );
}

function renderGallerySection(product: Product | null, studioBackground: "default" | "pure_white" = "default") {
  const cover = product?.images[0] ?? "/placeholder.svg";
  const isPureWhite = studioBackground === "pure_white";
  return (
    <div className="space-y-2">
      <div
        className={`relative aspect-4/3 w-full rounded-xl overflow-hidden border flex items-center justify-center ${
          isPureWhite ? "border-slate-200/70 bg-white p-4 ring-1 ring-slate-100" : "border-slate-200 bg-slate-50"
        }`}
      >
        <Image
          src={cover}
          alt={product?.title ?? "Product"}
          fill
          className={isPureWhite ? "object-contain p-4" : "object-cover"}
          unoptimized={shouldUseUnoptimizedImage(cover)}
        />
        <div className="absolute top-2 right-2 bg-white/95 backdrop-blur-xs text-amber-800 text-[10px] px-2 py-0.5 rounded-md font-bold border border-slate-200 shadow-2xs">
          {isPureWhite ? "خلفية ستوديو بيضاء" : "ضمان المعاينة"}
        </div>
      </div>
      {/* Thumbnail indicators */}
      {product && product.images.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {product.images.map((img, i) => (
            <div
              key={i}
              className={`relative size-12 rounded-lg overflow-hidden border ${
                i === 0 ? "border-amber-500 ring-1 ring-amber-500" : "border-slate-200 opacity-70"
              }`}
            >
              <Image src={img} alt="Thumb" fill className="object-cover" unoptimized={shouldUseUnoptimizedImage(img)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function renderOrderFormSection(
  product: Product | null,
  name: string,
  setName: (v: string) => void,
  phone: string,
  setPhone: (v: string) => void,
  wilaya: string,
  setWilaya: (v: string) => void,
  delivery: "home" | "desk",
  setDelivery: (v: "home" | "desk") => void,
  onSubmit: (e: React.FormEvent) => void,
  config?: ProductPageLayoutConfig,
) {
  const price = product?.sellingPrice ?? 4950;
  const shipping = delivery === "home" ? 500 : 350;
  const total = price + shipping;

  return (
    <div className="bg-white border-2 border-amber-500 rounded-xl p-4 shadow-sm space-y-3">
      <div className="text-center pb-2 border-b border-slate-200">
        <div className="text-sm font-black text-slate-900">إستمارة تأكيد الطلب السريع</div>
        <div className="text-[10px] text-slate-500 mt-0.5">الدفع عند الاستلام بعد معاينة السلعة</div>
      </div>

      <form onSubmit={onSubmit} className="space-y-2.5">
        <div>
          <label htmlFor="designer-demo-name" className="text-[11px] font-semibold text-slate-700 block mb-1">
            الاسم واللقب الكريم <span className="text-red-500">*</span>
          </label>
          <input
            id="designer-demo-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: كريم بن علي"
            className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
            required
          />
        </div>

        <div>
          <label htmlFor="designer-demo-phone" className="text-[11px] font-semibold text-slate-700 block mb-1">
            رقم الهاتف للتواصل <span className="text-red-500">*</span>
          </label>
          <input
            id="designer-demo-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="05 / 06 / 07 XX XX XX XX"
            className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 text-left font-mono focus:outline-none focus:border-amber-500 focus:bg-white"
            required
          />
        </div>

        <div>
          <label htmlFor="designer-demo-wilaya" className="text-[11px] font-semibold text-slate-700 block mb-1">
            الولاية (69 ولاية) <span className="text-red-500">*</span>
          </label>
          <select
            id="designer-demo-wilaya"
            value={wilaya}
            onChange={(e) => setWilaya(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500 focus:bg-white"
          >
            {ALGERIA_WILAYAS.map((w) => (
              <option key={w} value={w} className="bg-white text-slate-900">
                {w}
              </option>
            ))}
          </select>
        </div>

        {config?.showCommuneOfficeNotice !== false && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-[10px] text-emerald-900 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white">
                <MapPin className="size-2.5" />
                مكتب استلام متوفر في بلديتك
              </span>
              <span className="font-bold">بلدية الجزائر الوسطى</span>
            </div>
            <p className="text-emerald-800/90 leading-relaxed">
              تتوفر البلدية على مكتب استلام مباشر (Stop-Desk) بسعر أقل أو التوصيل لباب المنزل.
            </p>
          </div>
        )}

        <div>
          <span className="text-[11px] font-semibold text-slate-700 block mb-1">مكان الاستلام:</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDelivery("home")}
              className={`p-2 rounded-lg border text-right transition-all ${
                delivery === "home"
                  ? "bg-amber-50 border-amber-500 text-amber-950 font-bold"
                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <div className="text-[11px]">توصيل للمنزل</div>
              <div className="text-[9px] text-slate-500 font-mono">500 د.ج</div>
            </button>
            <button
              type="button"
              onClick={() => setDelivery("desk")}
              className={`p-2 rounded-lg border text-right transition-all ${
                delivery === "desk"
                  ? "bg-amber-50 border-amber-500 text-amber-950 font-bold"
                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <div className="text-[11px]">مكتب الشحن</div>
              <div className="text-[9px] text-slate-500 font-mono">350 د.ج</div>
            </button>
          </div>
        </div>

        {/* Transparent Price Summary */}
        <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 space-y-1 text-[11px]">
          <div className="flex justify-between text-slate-600">
            <span>سعر الباقة:</span>
            <span className="font-mono text-slate-900">{new Intl.NumberFormat("fr-DZ").format(price)} د.ج</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>مصاريف الشحن:</span>
            <span className="font-mono text-slate-900">{shipping} د.ج</span>
          </div>
          <div className="border-t border-slate-200 pt-1 mt-1 flex justify-between font-bold text-slate-900">
            <span>المجموع عند الاستلام:</span>
            <span className="font-mono text-sm text-amber-600">{new Intl.NumberFormat("fr-DZ").format(total)} د.ج</span>
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs transition-colors flex items-center justify-center gap-1.5 shadow-md active:scale-98 cursor-pointer"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>تأكيد الطلب التجريبي الآن</span>
        </button>
      </form>
    </div>
  );
}

function renderDescriptionSection(product: Product | null) {
  if (!product) return null;
  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 text-xs">
      <div className="font-bold text-slate-900 text-xs flex items-center gap-1">
        <Package className="h-3.5 w-3.5 text-amber-600" />
        تفاصيل ومواصفات المنتج:
      </div>
      <p className="text-slate-600 leading-relaxed text-[11px]">{product.description}</p>
    </div>
  );
}

function renderFeaturesSection(product: Product | null) {
  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs">
      <div className="font-bold text-slate-900 text-xs">أهم المميزات والأدوات المرفقة:</div>
      <ul className="space-y-1.5 text-[11px] text-slate-600">
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>تصميم احترافي متين للأشغال الشاقة والاستخدام اليومي</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>حقيبة حفظ متكاملة ومقاومة للصدمات والرطوبة</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>ضمان أصلي لمدة عام مع توفر قطع الغيار والدعم</span>
        </li>
      </ul>
    </div>
  );
}

function renderBenefitsSection() {
  return (
    <div className="grid grid-cols-2 gap-2 text-[10px]">
      <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-start gap-1.5 shadow-xs">
        <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
        <div>
          <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
          <div className="text-slate-500 text-[9px]">افحص محتوى الطرد أولاً</div>
        </div>
      </div>
      <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-start gap-1.5 shadow-xs">
        <Truck className="h-4 w-4 text-amber-600 flex-shrink-0" />
        <div>
          <div className="font-bold text-slate-900">توصيل سريع</div>
          <div className="text-slate-500 text-[9px]">خلال 24 إلى 48 ساعة</div>
        </div>
      </div>
    </div>
  );
}

function renderRelatedProductsSection(
  products: Product[],
  currentProduct: Product | null,
  onSelect: (id: string) => void,
) {
  const others = products.filter((p) => p.id !== currentProduct?.id).slice(0, 2);
  if (others.length === 0) return null;

  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
      <div className="text-xs font-bold text-slate-900">منتجات وعروض مقترحة:</div>
      <div className="space-y-2">
        {others.map((prod) => (
          <div
            key={prod.id}
            className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 text-xs shadow-xs"
          >
            <div>
              <div className="font-bold text-slate-900 text-[11px]">{prod.title}</div>
              <div className="text-[10px] text-amber-600 font-mono font-bold">
                {new Intl.NumberFormat("fr-DZ").format(prod.sellingPrice)} د.ج
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelect(prod.id)}
              className="text-[10px] px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors border border-slate-200 cursor-pointer"
            >
              معاينة هذا العرض
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function renderSpecsPreviewSection(product: Product | null) {
  const fields = product?.customFields ?? [];
  if (fields.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 text-[11px] text-slate-500">
        جدول المواصفات المخصص: يظهر تلقائياً عند إضافة خصائص في محرر المنتج.
      </div>
    );
  }
  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
      <div className="font-bold text-slate-900">جدول المواصفات المخصصة ({fields.length})</div>
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        {fields.slice(0, 4).map((f) => (
          <div key={f.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
            <span className="text-slate-500">{f.label}:</span>
            <span className="font-bold text-slate-900">{f.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function renderPromoBlocksPreview(config: ProductPageLayoutConfig, product: Product | null = null) {
  const hasBlocks = (config.landingBlocks?.length ?? 0) > 0;
  const hasCountdown = Boolean(config.promoCountdownTextAr?.trim());
  if (!hasBlocks && !hasCountdown) return null;
  const isSpreeVisual = config.templateStyle === "storefront_classic";
  return (
    <div className="-mx-4 sm:-mx-6">
      <PromoBlocksSection
        blocks={config.landingBlocks}
        countdownTextAr={config.promoCountdownTextAr}
        isSpreeVisual={isSpreeVisual}
        liquidContext={{
          productTitle: product?.title ?? "منتج ORVA",
          productPriceDzd: product?.sellingPrice ?? 4500,
          shippingBadgeAr: formatShippingBadgeAr(product?.shippingPolicy) ?? undefined,
          hasFreeShipping: Boolean(product?.shippingPolicy && product.shippingPolicy.mode !== "standard"),
        }}
      />
    </div>
  );
}

function renderReviewsPreview(config: ProductPageLayoutConfig) {
  const reviews = config.reviews ?? [];
  if (reviews.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
      <div className="font-bold text-slate-900">آراء وتقييمات الزبائن ({reviews.length})</div>
      {reviews.slice(0, 2).map((rev) => (
        <div key={rev.id} className="rounded bg-slate-50 p-2 text-[11px]">
          <div className="font-bold text-slate-900">
            {rev.author} {rev.wilaya ? `• ${rev.wilaya}` : ""} ({rev.rating}/5 ★)
          </div>
          <div className="text-slate-600">{rev.comment}</div>
        </div>
      ))}
    </div>
  );
}

function renderFaqPreview(config: ProductPageLayoutConfig) {
  const count = config.faqItems?.length ?? 0;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px]">
      <div className="font-bold text-slate-900">
        {count > 0 ? `الأسئلة الشائعة المخصصة (${count})` : "الأسئلة الشائعة الافتراضية لمتجر أورفا"}
      </div>
    </div>
  );
}
