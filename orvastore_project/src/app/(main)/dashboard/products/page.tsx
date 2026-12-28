"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

import Image from "next/image";
import Link from "next/link";

import {
  AlertTriangle,
  Calculator,
  Camera,
  CheckCircle2,
  DollarSign,
  Edit,
  Film,
  History,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Link2,
  MapPin,
  Megaphone,
  MoveDown,
  MoveUp,
  Package,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Truck,
} from "lucide-react";

import { PublishToStoreButton } from "@/app/(main)/dashboard/_components/publish-to-store-dialog";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { MediaPickerDialog } from "@/components/media/media-picker-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FileDropzone } from "@/components/uploads/file-dropzone";
import type { VideoGrowthBriefResult } from "@/lib/ai/growth-brief-generator";
import type { CategoryRecord } from "@/lib/categories/types";
import {
  DEFAULT_SHIPPING_POLICY,
  formatShippingBadgeAr,
  type ProductCustomField,
  type ProductOptionGroup,
  type ProductShippingPolicy,
  type ProductVariantOffer,
  sanitizeCustomFields,
  sanitizeOptionGroups,
  sanitizeShippingPolicy,
  sanitizeVariantOffers,
} from "@/lib/delivery/shipping-policy";
import type { WmsActionPayload, WmsWorkspacePayload } from "@/lib/inventory/server";
import { computeInventoryValuationKpis, computeSkuVelocityAndReorder } from "@/lib/inventory/wms-engine";
import { prepareImageForUpload } from "@/lib/media/client-image-compress";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import { orvaFetch } from "@/lib/orva-api";
import { getApiProductsRepository } from "@/lib/repository/api-products-repository";
import { getApiLayoutRepository } from "@/lib/repository/api-store-pages-repository";
import type {
  InventoryRecord,
  Product,
  ProductAnalytics,
  ProductMetaAdLink,
  ProductStatus,
} from "@/lib/repository/product-types";
import { computeEstimatedOrderProfit, computeUnitMargin, matchOrderToProduct } from "@/lib/repository/product-types";
import { serializeUnsaved } from "@/lib/ui/unsaved";
import { UploadRejectedError } from "@/lib/uploads/upload-client";
import { useOrvaOrders } from "@/lib/use-orva-orders";

import { ProductCommerceOptionsCard } from "./_components/product-commerce-options-card";
import { ProductImageStudioDialog } from "./_components/product-image-studio-dialog";
import { ProductMetaAdLinkDialog } from "./_components/product-meta-ad-link-dialog";
import { WmsGrowthAndPrintStudio } from "./_components/wms-growth-calculators-panel";
import { WmsValuationKpiStrip } from "./_components/wms-kpi-strip";
import { WmsAsnPanel, WmsLedgerPanel } from "./_components/wms-ledger-and-asn-panel";
import { WmsWarehouseGrid } from "./_components/wms-warehouse-grid";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

export default function ProductsManagementPage() {
  const { orders } = useOrvaOrders();
  const repo = useMemo(() => getApiProductsRepository(), []);

  // ── State: Products & Inventory ───────────────────────────────────────────
  const [products, setProducts] = useState<Product[]>([]);
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [analytics, setAnalytics] = useState<Map<string, ProductAnalytics>>(new Map());
  const [wmsWorkspace, setWmsWorkspace] = useState<WmsWorkspacePayload | null>(null);
  const [wmsBusy, setWmsBusy] = useState(false);
  const [activeInventoryTab, setActiveInventoryTab] = useState<"warehouse" | "ledger" | "asn" | "growth">("warehouse");
  const [isLoading, setIsLoading] = useState(true);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(
    null,
  );
  const [feedbackProgress, setFeedbackProgress] = useState(100);

  // ── State: Form ───────────────────────────────────────────────────────────
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formSubtitle, setFormSubtitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formSku, setFormSku] = useState("");
  const [formSellingPrice, setFormSellingPrice] = useState<number | "">("");
  const [formOriginalPrice, setFormOriginalPrice] = useState<number | "">("");
  const [formHighlights, setFormHighlights] = useState("");
  const [formShowOutOfStock, setFormShowOutOfStock] = useState(false);
  const [formShippingPolicy, setFormShippingPolicy] = useState<ProductShippingPolicy>({ ...DEFAULT_SHIPPING_POLICY });
  const [formOptionGroups, setFormOptionGroups] = useState<ProductOptionGroup[]>([]);
  const [formVariants, setFormVariants] = useState<ProductVariantOffer[]>([]);
  const [formCustomFields, setFormCustomFields] = useState<ProductCustomField[]>([]);
  const [formPurchaseCost, setFormPurchaseCost] = useState<number | "">("");
  const [formMarketingCost, setFormMarketingCost] = useState<number | "">("");
  const [formMetaAdsLink, setFormMetaAdsLink] = useState<ProductMetaAdLink | null>(null);
  const [formMetaAdsLinks, setFormMetaAdsLinks] = useState<ProductMetaAdLink[]>([]);
  const [isFormAdLinkDialogOpen, setIsFormAdLinkDialogOpen] = useState(false);
  const [quickAdLinkProduct, setQuickAdLinkProduct] = useState<Product | null>(null);
  const [formStockQuantity, setFormStockQuantity] = useState<number | "">("");
  const [formLowStockThreshold, setFormLowStockThreshold] = useState<number | "">(5);
  const [formStatus, setFormStatus] = useState<ProductStatus>("active");
  const [formCategoryId, setFormCategoryId] = useState<string>("");
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [formImages, setFormImages] = useState<string[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [isImageStudioOpen, setIsImageStudioOpen] = useState(false);
  const [imageStudioSourceUrl, setImageStudioSourceUrl] = useState<string>("/images/orva-logo.png");
  const [mediaSettings, setMediaSettings] = useState<{
    maxUploadSizeMb: number;
    webpCompressionEnabled: boolean;
    webpQuality: number;
  }>({
    maxUploadSizeMb: 10,
    webpCompressionEnabled: true,
    webpQuality: 0.85,
  });
  const [aiBrief, setAiBrief] = useState("");
  const [isGeneratingCopy, setIsGeneratingCopy] = useState(false);
  const [isGeneratingVideoBrief, setIsGeneratingVideoBrief] = useState(false);
  const [videoBrief, setVideoBrief] = useState<VideoGrowthBriefResult | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [productFormTab, setProductFormTab] = useState<"basic" | "pricing" | "options">("basic");
  const formSectionRef = useRef<HTMLDivElement>(null);

  const currentFormSnapshot = useMemo(
    () =>
      serializeUnsaved({
        editingId,
        formTitle,
        formSubtitle,
        formDescription,
        formSku,
        formSellingPrice,
        formOriginalPrice,
        formHighlights,
        formShowOutOfStock,
        formShippingPolicy,
        formOptionGroups,
        formVariants,
        formCustomFields,
        formPurchaseCost,
        formMarketingCost,
        formMetaAdsLink,
        formMetaAdsLinks,
        formStockQuantity,
        formLowStockThreshold,
        formStatus,
        formCategoryId,
        formImages,
      }),
    [
      editingId,
      formTitle,
      formSubtitle,
      formDescription,
      formSku,
      formSellingPrice,
      formOriginalPrice,
      formHighlights,
      formShowOutOfStock,
      formShippingPolicy,
      formOptionGroups,
      formVariants,
      formCustomFields,
      formPurchaseCost,
      formMarketingCost,
      formMetaAdsLink,
      formMetaAdsLinks,
      formStockQuantity,
      formLowStockThreshold,
      formStatus,
      formCategoryId,
      formImages,
    ],
  );
  const [formBaselineSnapshot, setFormBaselineSnapshot] = useState<string>(() =>
    serializeUnsaved({
      editingId: null,
      formTitle: "",
      formSubtitle: "",
      formDescription: "",
      formSku: "",
      formSellingPrice: "",
      formOriginalPrice: "",
      formHighlights: "",
      formShowOutOfStock: false,
      formShippingPolicy: { ...DEFAULT_SHIPPING_POLICY },
      formOptionGroups: [],
      formVariants: [],
      formCustomFields: [],
      formPurchaseCost: "",
      formMarketingCost: "",
      formMetaAdsLink: null,
      formMetaAdsLinks: [],
      formStockQuantity: "",
      formLowStockThreshold: 5,
      formStatus: "active",
      formCategoryId: "",
      formImages: [],
    }),
  );
  const isProductFormDirty = currentFormSnapshot !== formBaselineSnapshot;

  // ── State: Dialogs ────────────────────────────────────────────────────────
  const [priceDialogProduct, setPriceDialogProduct] = useState<Product | null>(null);
  const [newPriceValue, setNewPriceValue] = useState<number | "">("");

  const [stockDialogProduct, setStockDialogProduct] = useState<Product | null>(null);
  const [stockAdjustmentChange, setStockAdjustmentChange] = useState<number | "">("");
  const [stockAdjustmentReason, setStockAdjustmentReason] = useState("توريد شحنة جديدة");

  const formTopRef = useRef<HTMLDivElement>(null);

  // ── Load Data ─────────────────────────────────────────────────────────────
  const loadData = async () => {
    setIsLoading(true);
    try {
      const [prods, invs, anList, catRes, wmsRes] = await Promise.all([
        repo.getProducts(),
        repo.getInventory(),
        repo.getAllProductsAnalytics(),
        orvaFetch("/api/product-categories", { credentials: "same-origin", cache: "no-store" })
          .then((r) => r.json())
          .catch(() => null),
        orvaFetch("/api/store-products/inventory", { credentials: "same-origin", cache: "no-store" })
          .then((r) => r.json())
          .catch(() => null),
      ]);
      if (catRes?.success && Array.isArray(catRes.data)) {
        setCategories(catRes.data as CategoryRecord[]);
      }
      if (wmsRes?.success && wmsRes.data) {
        setWmsWorkspace(wmsRes.data as WmsWorkspacePayload);
      }

      // Ensure canonical Arabic pack titles are respected even if prior session had legacy English titles cached
      let needsSync = false;
      const updatedProds = prods.map((p) => {
        if (p.id === "prod_pack_1_pro" && p.title.startsWith("Pack 1")) {
          p.title = "باك منفاخ تويوتا وطقم المفاتيح";
          p.sellingPrice = 4950;
          p.status = "active";
          needsSync = true;
        } else if (p.id === "prod_pack_2_elite" && p.title.startsWith("Pack 2")) {
          p.title = "باك ماكينة كراون CROWN 20V الأصلية";
          p.sellingPrice = 12950;
          p.status = "active";
          needsSync = true;
        } else if (p.id === "prod_pack_3_ultra" && p.title.startsWith("Pack 3")) {
          p.title = "باك الأشغال الشاقة CROWN و Starcle Pro";
          p.sellingPrice = 15950;
          p.status = "active";
          needsSync = true;
        }
        return p;
      });

      if (needsSync) {
        for (const p of updatedProds) {
          await repo.updateProduct(p.id, { title: p.title, sellingPrice: p.sellingPrice, status: p.status });
        }
      }

      setProducts(updatedProds);
      setInventory(invs);
      const anMap = new Map<string, ProductAnalytics>();
      for (const a of anList) {
        anMap.set(a.productId, a);
      }
      setAnalytics(anMap);
    } catch (e) {
      console.error("Failed to load products/inventory", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!feedbackMessage) {
      setFeedbackProgress(100);
      return;
    }
    if (feedbackMessage.type === "error") return;
    setFeedbackProgress(100);
    const duration = 7000;
    const interval = 50;
    const step = (interval / duration) * 100;
    const timer = window.setInterval(() => {
      setFeedbackProgress((prev) => {
        const next = prev - step;
        if (next <= 0) {
          window.clearInterval(timer);
          setFeedbackMessage(null);
          return 0;
        }
        return next;
      });
    }, interval);
    return () => window.clearInterval(timer);
  }, [feedbackMessage]);

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener("orva:products-updated", handleUpdate);
    return () => window.removeEventListener("orva:products-updated", handleUpdate);
  }, [repo]);

  useEffect(() => {
    orvaFetch("/api/media/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.success && j.settings) {
          setMediaSettings(j.settings);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (products.length === 0) return;
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (editId) {
      const target = products.find((p) => p.id === editId || p.slug === editId);
      if (target) {
        window.history.replaceState(null, "", window.location.pathname);
        startEditProduct(target);
      }
    }
  }, [products]);

  // Quick Create → "منتج جديد" opens the empty product form (/dashboard/products?create=1)
  useEffect(() => {
    const openNew = () => {
      setEditingId(null);
      setIsFormOpen(true);
      setTimeout(() => formSectionRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    };
    if (new URLSearchParams(window.location.search).get("create") === "1") {
      window.history.replaceState(null, "", window.location.pathname);
      openNew();
    }
    window.addEventListener("orva:new-product", openNew);
    return () => window.removeEventListener("orva:new-product", openNew);
  }, []);

  // ── Form Handlers ─────────────────────────────────────────────────────────
  const resetForm = () => {
    setEditingId(null);
    setFormTitle("");
    setFormSubtitle("");
    setFormDescription("");
    setFormSku("");
    setFormSellingPrice("");
    setFormOriginalPrice("");
    setFormHighlights("");
    setFormShowOutOfStock(false);
    setFormShippingPolicy({ ...DEFAULT_SHIPPING_POLICY });
    setFormOptionGroups([]);
    setFormVariants([]);
    setFormCustomFields([]);
    setFormPurchaseCost("");
    setFormMarketingCost("");
    setFormMetaAdsLink(null);
    setFormMetaAdsLinks([]);
    setFormStockQuantity("");
    setFormLowStockThreshold(5);
    setFormStatus("active");
    setFormCategoryId("");
    setFormImages([]);
    setAiBrief("");
    setVideoBrief(null);
    setFormBaselineSnapshot(
      serializeUnsaved({
        editingId: null,
        formTitle: "",
        formSubtitle: "",
        formDescription: "",
        formSku: "",
        formSellingPrice: "",
        formOriginalPrice: "",
        formHighlights: "",
        formShowOutOfStock: false,
        formShippingPolicy: { ...DEFAULT_SHIPPING_POLICY },
        formOptionGroups: [],
        formVariants: [],
        formCustomFields: [],
        formPurchaseCost: "",
        formMarketingCost: "",
        formMetaAdsLink: null,
        formMetaAdsLinks: [],
        formStockQuantity: "",
        formLowStockThreshold: 5,
        formStatus: "active",
        formCategoryId: "",
        formImages: [],
      }),
    );
  };

  const startEditProduct = (prod: Product) => {
    const nextShipping = sanitizeShippingPolicy(prod.shippingPolicy);
    const nextOptions = sanitizeOptionGroups(prod.optionGroups);
    const nextVariants = sanitizeVariantOffers(prod.variants);
    const nextCustomFields = sanitizeCustomFields(prod.customFields);
    const nextHighlights = (prod.highlights ?? []).join("\n");
    const nextOriginalPrice = prod.originalPrice ?? "";
    const nextShowOutOfStock = prod.showOutOfStock === true;
    const nextMetaLink = prod.metaAdsLink ?? null;
    const nextMetaLinks = prod.metaAdsLinks ?? (prod.metaAdsLink ? [prod.metaAdsLink] : []);
    const nextCategoryId = prod.categoryId ?? "";
    const nextImages = [...prod.images];
    setEditingId(prod.id);
    setFormTitle(prod.title);
    setFormSubtitle(prod.subtitle);
    setFormDescription(prod.description);
    setFormSku(prod.sku);
    setFormSellingPrice(prod.sellingPrice);
    setFormOriginalPrice(nextOriginalPrice);
    setFormHighlights(nextHighlights);
    setFormShowOutOfStock(nextShowOutOfStock);
    setFormShippingPolicy(nextShipping);
    setFormOptionGroups(nextOptions);
    setFormVariants(nextVariants);
    setFormCustomFields(nextCustomFields);
    setFormPurchaseCost(prod.purchaseCost);
    setFormMarketingCost(prod.marketingCostPerOrder);
    setFormMetaAdsLink(nextMetaLink);
    setFormMetaAdsLinks(nextMetaLinks);
    setFormStockQuantity(prod.stockQuantity);
    setFormLowStockThreshold(prod.lowStockThreshold);
    setFormStatus(prod.status);
    setFormCategoryId(nextCategoryId);
    setFormImages(nextImages);
    setFormBaselineSnapshot(
      serializeUnsaved({
        editingId: prod.id,
        formTitle: prod.title,
        formSubtitle: prod.subtitle,
        formDescription: prod.description,
        formSku: prod.sku,
        formSellingPrice: prod.sellingPrice,
        formOriginalPrice: nextOriginalPrice,
        formHighlights: nextHighlights,
        formShowOutOfStock: nextShowOutOfStock,
        formShippingPolicy: nextShipping,
        formOptionGroups: nextOptions,
        formVariants: nextVariants,
        formCustomFields: nextCustomFields,
        formPurchaseCost: prod.purchaseCost,
        formMarketingCost: prod.marketingCostPerOrder,
        formMetaAdsLink: nextMetaLink,
        formMetaAdsLinks: nextMetaLinks,
        formStockQuantity: prod.stockQuantity,
        formLowStockThreshold: prod.lowStockThreshold,
        formStatus: prod.status,
        formCategoryId: nextCategoryId,
        formImages: nextImages,
      }),
    );
    setIsFormOpen(true);
    setTimeout(() => {
      formSectionRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  };

  const prepareProductImage = async (file: File) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      throw new UploadRejectedError(`الملف ${file.name} غير مدعوم. الصيغ المقبولة: JPG, PNG, WebP, GIF, AVIF فقط.`);
    }
    const prepared = await prepareImageForUpload(file, {
      webpEnabled: mediaSettings.webpCompressionEnabled,
      quality: mediaSettings.webpQuality,
    });
    const maxBytes = mediaSettings.maxUploadSizeMb * 1024 * 1024;
    if (prepared.file.size > maxBytes) {
      throw new UploadRejectedError(
        `حجم الصورة ${prepared.file.name} (${(prepared.file.size / (1024 * 1024)).toFixed(2)} MB) يتجاوز الحد المضبوط (${mediaSettings.maxUploadSizeMb} MB).`,
      );
    }
    return prepared.file;
  };

  const handleAddImageUrl = () => {
    const rawUrl = imageUrlInput.trim();
    if (!rawUrl) return;
    if (!/^https?:\/\/.+|^\/[a-z0-9_.\-/]+/i.test(rawUrl)) {
      setFeedbackMessage({
        type: "error",
        text: "يرجى إدخال رابط صورة صالح يبدأ بـ https:// أو /images/...",
      });
      return;
    }
    if (/supabase\.co\/storage/i.test(rawUrl)) {
      setFeedbackMessage({
        type: "error",
        text: "تحذير: روابط Supabase Storage تستهلك حصة Cached Egress. استخدم رابط Hostinger (media.orva-store.com) أو رابطاً خارجياً.",
      });
      return;
    }
    setFormImages((prev) => (prev.includes(rawUrl) ? prev : [...prev, rawUrl]));
    setImageUrlInput("");
    setFeedbackMessage({
      type: "success",
      text: "تمت إضافة رابط الصورة المباشر بنجاح.",
    });
  };

  const generateProductCopy = async () => {
    if (!aiBrief.trim()) {
      setFeedbackMessage({ type: "error", text: "اكتب وصفاً مختصراً للمنتج حتى يتمكن الوكيل من إعداد بيانات دقيقة." });
      return;
    }
    setIsGeneratingCopy(true);
    try {
      const response = await orvaFetch("/api/store-products/generate-copy/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief: aiBrief, images: formImages }),
      });
      const result = (await response.json()) as {
        success?: boolean;
        error?: string;
        data?: { title: string; subtitle: string; description: string; highlights: string[] };
      };
      if (!response.ok || !result.success || !result.data) throw new Error(result.error || "تعذر توليد بيانات المنتج.");
      setFormTitle(result.data.title);
      setFormSubtitle(result.data.subtitle);
      setFormDescription(result.data.description);
      setFormHighlights(result.data.highlights.join("\n"));
      setFeedbackMessage({ type: "success", text: "جهّز الوكيل الاسم والوصف والمميزات. راجعها وعدّلها قبل الحفظ." });
    } catch (error) {
      setFeedbackMessage({ type: "error", text: error instanceof Error ? error.message : "تعذر توليد بيانات المنتج." });
    } finally {
      setIsGeneratingCopy(false);
    }
  };

  const generateVideoGrowthBrief = async () => {
    setIsGeneratingVideoBrief(true);
    try {
      const response = await orvaFetch("/api/store-products/generate-copy/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "video_growth_brief",
          productName: formTitle.trim() || aiBrief.trim() || "منتج ORVA",
          subtitle: formSubtitle.trim() || aiBrief.trim(),
          priceDzd: Number(formSellingPrice) || 0,
          freeShippingBadge: formatShippingBadgeAr(formShippingPolicy),
          highlights: formHighlights
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
        }),
      });
      const result = (await response.json()) as {
        success?: boolean;
        growthBrief?: VideoGrowthBriefResult;
        error?: string;
      };
      if (!response.ok || !result.success || !result.growthBrief) {
        throw new Error(result.error ?? "تعذر توليد خطة الفيديو 9:16.");
      }
      setVideoBrief(result.growthBrief);
      setFeedbackMessage({
        type: "success",
        text: "تم توليد سكريبت إعلان فيديو 9:16 + وسوم SEO و EffectCraft Prompt بنجاح.",
      });
    } catch (error) {
      setFeedbackMessage({
        type: "error",
        text: error instanceof Error ? error.message : "تعذر توليد خطة الفيديو.",
      });
    } finally {
      setIsGeneratingVideoBrief(false);
    }
  };

  const moveImage = (index: number, direction: "up" | "down") => {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= formImages.length) return;
    const updated = [...formImages];
    const temp = updated[index];
    updated[index] = updated[targetIdx];
    updated[targetIdx] = temp;
    setFormImages(updated);
  };

  const setCoverImage = (index: number) => {
    if (index === 0) return;
    const updated = [...formImages];
    const [selected] = updated.splice(index, 1);
    updated.unshift(selected);
    setFormImages(updated);
  };

  const removeImage = async (index: number) => {
    setFormImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveProduct = async (statusOverride?: ProductStatus) => {
    if (!formTitle.trim()) {
      setFeedbackMessage({ type: "error", text: "يرجى إدخال اسم المنتج." });
      return;
    }
    if (!formSku.trim()) {
      setFeedbackMessage({ type: "error", text: "يرجى تحديد رمز المخزون SKU." });
      return;
    }

    const sellingPrice = Number(formSellingPrice) || 0;
    const purchaseCost = Number(formPurchaseCost) || 0;
    const marketingCost = Number(formMarketingCost) || 0;
    const stockQuantity = Number(formStockQuantity) || 0;
    const lowStockThreshold = Number(formLowStockThreshold) || 5;

    if (sellingPrice < 0 || purchaseCost < 0 || marketingCost < 0 || stockQuantity < 0) {
      setFeedbackMessage({ type: "error", text: "لا يُسمح بإدخال قيم أو مبالغ سالبة." });
      return;
    }

    const status = statusOverride ?? formStatus;

    try {
      if (editingId) {
        await repo.updateProduct(editingId, {
          title: formTitle.trim(),
          subtitle: formSubtitle.trim(),
          description: formDescription.trim(),
          sku: formSku.trim(),
          sellingPrice,
          purchaseCost,
          marketingCostPerOrder: marketingCost,
          metaAdsLink: formMetaAdsLink,
          metaAdsLinks: formMetaAdsLinks,
          stockQuantity,
          lowStockThreshold,
          status,
          categoryId: formCategoryId || null,
          images: formImages.length > 0 ? formImages : ["/placeholder.svg"],
          originalPrice: Number(formOriginalPrice) > sellingPrice ? Number(formOriginalPrice) : null,
          highlights: formHighlights
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
          showOutOfStock: formShowOutOfStock,
          shippingPolicy: sanitizeShippingPolicy(formShippingPolicy),
          optionGroups: sanitizeOptionGroups(formOptionGroups),
          variants: sanitizeVariantOffers(formVariants),
          customFields: sanitizeCustomFields(formCustomFields),
        });
        setFeedbackMessage({ type: "success", text: `تم تحديث المنتج "${formTitle}" بنجاح.` });
      } else {
        await repo.createProduct({
          title: formTitle.trim(),
          subtitle: formSubtitle.trim(),
          description: formDescription.trim(),
          sku: formSku.trim(),
          sellingPrice,
          purchaseCost,
          marketingCostPerOrder: marketingCost,
          metaAdsLink: formMetaAdsLink,
          metaAdsLinks: formMetaAdsLinks,
          stockQuantity,
          lowStockThreshold,
          status,
          categoryId: formCategoryId || null,
          images: formImages.length > 0 ? formImages : ["/placeholder.svg"],
          originalPrice: Number(formOriginalPrice) > sellingPrice ? Number(formOriginalPrice) : null,
          highlights: formHighlights
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
          showOutOfStock: formShowOutOfStock,
          shippingPolicy: sanitizeShippingPolicy(formShippingPolicy),
          optionGroups: sanitizeOptionGroups(formOptionGroups),
          variants: sanitizeVariantOffers(formVariants),
          customFields: sanitizeCustomFields(formCustomFields),
        });
        setFeedbackMessage({ type: "success", text: `تم إضافة المنتج الجديد "${formTitle}" إلى الكتالوج.` });
      }
      resetForm();
      setIsFormOpen(false);
      loadData();
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message || "حدث خطأ أثناء حفظ المنتج." });
    }
  };

  // ── Table Actions Handlers ────────────────────────────────────────────────
  const handleArchive = async (id: string) => {
    try {
      await repo.archiveProduct(id);
      setFeedbackMessage({ type: "success", text: "تم نقل المنتج إلى الأرشيف." });
      loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e.message });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await repo.deleteProduct(id, orders);
      if (res.actionTaken === "archived") {
        setFeedbackMessage({
          type: "info",
          text: `حماية السجلات: ${res.message}`,
        });
      } else {
        setFeedbackMessage({ type: "success", text: res.message });
      }
      loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e.message });
    }
  };

  const handleQuickPriceChange = async () => {
    if (!priceDialogProduct || newPriceValue === "") return;
    const val = Number(newPriceValue);
    if (val < 0) {
      setFeedbackMessage({ type: "error", text: "لا يمكن أن يكون سعر البيع سالباً." });
      return;
    }
    try {
      await repo.updateProduct(priceDialogProduct.id, { sellingPrice: val });
      setFeedbackMessage({
        type: "success",
        text: `تم تحديث سعر بيع "${priceDialogProduct.title}" إلى ${new Intl.NumberFormat("fr-DZ").format(val)} د.ج`,
      });
      setPriceDialogProduct(null);
      loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e.message });
    }
  };

  const runWmsAction = async (payload: WmsActionPayload): Promise<void> => {
    setWmsBusy(true);
    try {
      const res = await orvaFetch("/api/store-products/inventory", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: WmsWorkspacePayload;
        error?: string;
      } | null;
      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || `تعذر تنفيذ العملية المخزنية (HTTP ${res.status})`);
      }
      setWmsWorkspace(json.data);
      setFeedbackMessage({ type: "success", text: "تم تحديث رصيد المستودع وتوثيق الحركة بنجاح." });
      await loadData();
    } catch (err) {
      const message = err instanceof Error ? err.message : "تعذر تنفيذ العملية المخزنية";
      setFeedbackMessage({ type: "error", text: message });
      throw err;
    } finally {
      setWmsBusy(false);
    }
  };

  const handleStockAdjustment = async () => {
    if (!stockDialogProduct || stockAdjustmentChange === "") return;
    const change = Number(stockAdjustmentChange);
    if (isNaN(change)) return;

    try {
      await runWmsAction({
        action: "adjust",
        productId: stockDialogProduct.id,
        delta: change,
        reason: stockAdjustmentReason || "تعديل يدوي من الداشبورد",
      });
      setFeedbackMessage({
        type: "success",
        text: `تم تعديل مخزون "${stockDialogProduct.title}" بمقدار (${change > 0 ? `+${change}` : change}) وتسجيله في الدفتر.`,
      });
      setStockDialogProduct(null);
      setStockAdjustmentChange("");
    } catch {
      // feedback already displayed by runWmsAction
    }
  };

  // ── Calculation Helpers ───────────────────────────────────────────────────
  const getProductOrderCount = (product: Product) => {
    return orders.filter((o) => {
      const match = matchOrderToProduct(o.productName);
      if (match.matchedProductId === product.id) return true;
      const orderProdName = (o.productName || "").trim().toLowerCase();
      const currentTitle = product.title.trim().toLowerCase();
      return orderProdName.includes(currentTitle) || currentTitle.includes(orderProdName);
    }).length;
  };

  const getInventoryForProduct = (productId: string) => {
    return inventory.find((inv) => inv.productId === productId);
  };

  const fallbackWmsItems = useMemo(() => {
    return products.map((product) => {
      const recent30d = getProductOrderCount(product);
      const wms = product.wms;
      const reserved = wms?.reservedQuantity ?? 0;
      const frozen = wms?.frozenQuantity ?? 0;
      const asnIncoming = wms?.asnIncomingQuantity ?? 0;
      const vel = computeSkuVelocityAndReorder({
        availableQuantity: product.stockQuantity,
        asnIncomingQuantity: asnIncoming,
        recentOrdersCount: recent30d,
        leadTimeDays: wms?.leadTimeDays ?? 7,
        safetyStockDays: wms?.safetyStockDays ?? 3,
        lowStockThreshold: product.lowStockThreshold,
      });
      const onHand = product.stockQuantity + reserved + frozen;
      const unitMargin = Math.max(0, product.sellingPrice - product.purchaseCost);
      return {
        productId: product.id,
        storeId: wms?.storeId || "orva_flagship",
        sku: product.sku || product.slug || product.id,
        barcodeValue: wms?.barcodeValue || product.sku || product.id,
        productTitle: product.title,
        imageUrl: product.images[0] ?? null,
        status: product.status,
        sellingPriceDzd: product.sellingPrice,
        purchaseCostDzd: product.purchaseCost,
        marketingCostDzd: product.marketingCostPerOrder,
        availableQuantity: product.stockQuantity,
        reservedQuantity: reserved,
        frozenQuantity: frozen,
        asnIncomingQuantity: asnIncoming,
        onHandQuantity: onHand,
        lowStockThreshold: product.lowStockThreshold,
        leadTimeDays: wms?.leadTimeDays ?? 7,
        safetyStockDays: wms?.safetyStockDays ?? 3,
        recentOrders30d: recent30d,
        dailyVelocity: vel.dailyVelocity,
        daysOfCover: vel.daysOfCover,
        reorderPoint: vel.reorderPoint,
        recommendedReorderQty: vel.recommendedReorderQty,
        riskStatus: vel.riskStatus,
        inventoryCapitalDzd: onHand * product.purchaseCost,
        retailValueDzd: product.stockQuantity * product.sellingPrice,
        potentialProfitDzd: product.stockQuantity * unitMargin,
        isBundle: (wms?.bundleComponents?.length ?? 0) > 0,
        bundleEffectiveAvailable: null,
        bundleLimitingSku: null,
        bundleComponents: wms?.bundleComponents ?? [],
        lastCycleCountAt: wms?.lastCycleCountAt ?? null,
      };
    });
  }, [products, orders]);

  const activeWmsItems = wmsWorkspace?.items ?? fallbackWmsItems;
  const activeWmsKpis = useMemo(
    () => wmsWorkspace?.kpis ?? computeInventoryValuationKpis(activeWmsItems),
    [wmsWorkspace, activeWmsItems],
  );

  // ── Catalog Summary Counts ─────────────────────────────────────────────────
  const inventoryKpis = useMemo(() => {
    const totalProducts = products.length;
    const activeCount = products.filter((p) => p.status === "active").length;
    const draftCount = products.filter((p) => p.status === "draft").length;
    const archivedCount = products.filter((p) => p.status === "archived").length;
    return {
      totalProducts,
      activeCount,
      draftCount,
      archivedCount,
      avgMargin:
        products.length > 0
          ? Math.round(
              products.reduce((s, p) => s + computeUnitMargin(p.sellingPrice, p.purchaseCost), 0) / products.length,
            )
          : 0,
    };
  }, [products]);

  return (
    <div className="flex flex-col gap-6" dir="rtl" ref={formTopRef}>
      {/* ── المنطقة الحارة: العنوان، الإجراء الوحيد الرئيسي، وأدوات مساعدة ────── */}
      <header className="space-y-1 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2">
              <Package className="h-7 w-7 text-primary" />
              المنتجات
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              الكتالوج، المخزون الفعلي، والتسعير عبر المتجر.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                resetForm();
                setProductFormTab("basic");
                setIsFormOpen(true);
                setTimeout(() => {
                  formSectionRef.current?.scrollIntoView({ behavior: "smooth" });
                }, 50);
              }}
              className="gap-2 font-semibold bg-primary text-primary-foreground"
            >
              <Plus className="h-4 w-4" />
              منتج جديد
            </Button>
            <PublishToStoreButton />
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/products/demand/" />}
              size="sm"
              variant="outline"
              className="gap-1.5 font-semibold"
            >
              <MapPin className="h-4 w-4" />
              خريطة الطلب
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/products/designer" />}
              size="sm"
              variant="outline"
              className="gap-1.5 font-semibold"
            >
              <LayoutTemplate className="h-4 w-4" />
              مصمم الهبوط
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={loadData}
              disabled={isLoading}
              title="تحديث"
              aria-label="تحديث"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </header>

      {feedbackMessage && (
        <div className="relative overflow-hidden rounded-lg">
          <Alert
            variant={feedbackMessage.type === "error" ? "destructive" : "default"}
            className={
              feedbackMessage.type === "success"
                ? "border-emerald-500 text-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/20"
                : ""
            }
          >
            {feedbackMessage.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )}
            <AlertTitle>
              {feedbackMessage.type === "success"
                ? "نجحت العملية"
                : feedbackMessage.type === "error"
                  ? "تنبيه"
                  : "معلومة"}
            </AlertTitle>
            <AlertDescription className="flex items-center justify-between">
              <span>{feedbackMessage.text}</span>
              {feedbackMessage.type === "error" && (
                <Button variant="ghost" size="sm" onClick={() => setFeedbackMessage(null)}>
                  إغلاق
                </Button>
              )}
            </AlertDescription>
          </Alert>
          {feedbackMessage.type !== "error" && (
            <div className="absolute bottom-0 inset-x-0 h-0.5 bg-muted/30">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-100 ease-linear"
                style={{ width: `${feedbackProgress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* ── Section: Hot Zone WMS Valuation KPI Strip ──────────────────────── */}
      {isLoading && products.length === 0 ? (
        <div
          data-testid="orva-skeleton"
          aria-busy="true"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {(["prod-kpi-1", "prod-kpi-2", "prod-kpi-3", "prod-kpi-4"] as const).map((key) => (
            <div key={key} className="space-y-2 rounded-xl border bg-card p-4">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-36" />
            </div>
          ))}
        </div>
      ) : (
        <WmsValuationKpiStrip
          kpis={activeWmsKpis}
          totalCatalogCount={inventoryKpis.totalProducts}
          activeCount={inventoryKpis.activeCount}
          draftCount={inventoryKpis.draftCount}
          archivedCount={inventoryKpis.archivedCount}
        />
      )}

      {/* ── Section 1: Product Form ──────────────────────────────────────────── */}
      <Card ref={formSectionRef} unsaved={isProductFormDirty} className="border shadow-sm">
        <CardHeader className="bg-muted/40 border-b pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                {editingId ? <Edit className="h-5 w-5 text-amber-500" /> : <Plus className="h-5 w-5 text-primary" />}
                {editingId ? `تعديل المنتج: ${formTitle || editingId}` : "إضافة منتج جديد للكتالوج"}
              </CardTitle>
              <CardDescription>
                تحديث صور المنتج، والتسعير، والتكاليف السرية الداخلية، وحالة الإتاحة في المخزن — بنفس حقول صفحة الباقة
                الحية.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {editingId && (
                <Badge variant="outline" className="text-amber-600 border-amber-400 bg-amber-50 dark:bg-amber-950/30">
                  وضع التعديل النشط
                </Badge>
              )}
              <Button variant="outline" size="sm" onClick={() => setIsFormOpen((prev) => !prev)} className="text-xs">
                {isFormOpen ? "إخفاء النموذج" : "إظهار النموذج"}
              </Button>
            </div>
          </div>
        </CardHeader>

        {isFormOpen && (
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* ── Column 1: Product Images ─────────────────────────────────────── */}
              <div className="min-w-0 lg:col-span-5 space-y-4 lg:border-e lg:pe-6">
                <div>
                  <Label className="text-sm font-semibold flex items-center gap-2">
                    <ImageIcon className="h-4 w-4 text-primary" />
                    صور المنتج (Hostinger Media)
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    مقاسات غير مقيدة · الحد الأقصى {mediaSettings.maxUploadSizeMb} MB ·{" "}
                    {mediaSettings.webpCompressionEnabled ? "ضغط WebP مفعّل" : "الصيغة الأصلية"}. الصورة الأولى تُعتمد
                    كغلاف رئيسي.
                  </p>
                </div>

                <FileDropzone
                  target="product"
                  folder="products"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  maxBytes={mediaSettings.maxUploadSizeMb * 1024 * 1024}
                  idleTitle="اسحب الصور وأفلتها هنا، أو اضغط للاختيار"
                  idleHint="رفع مباشر إلى Hostinger (باندويث غير محدود · 0 استهلاك من Supabase)"
                  prepareFile={prepareProductImage}
                  onBusyChange={setIsUploadingImage}
                  onUploaded={(result) => {
                    const url = result.url;
                    if (!url) return;
                    setFormImages((prev) => (prev.includes(url) ? prev : [...prev, url]));
                    setFeedbackMessage({
                      type: "success",
                      text: "تم رفع الصورة إلى Hostinger (media.orva-store.com).",
                    });
                  }}
                  onRemoved={(result) => {
                    if (!result.url) return;
                    setFormImages((prev) => prev.filter((url) => url !== result.url));
                  }}
                />

                {/* Library Picker + Direct URL Paste */}
                <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setIsMediaPickerOpen(true)}
                      className="gap-1.5 text-xs"
                    >
                      <Layers className="h-3.5 w-3.5 text-primary" />
                      اختيار من مكتبة الوسائط
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setImageStudioSourceUrl(formImages[0] ?? "/images/orva-logo.png");
                        setIsImageStudioOpen(true);
                      }}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      <Camera className="h-3.5 w-3.5 text-amber-600" />
                      استوديو الصور التسويقية (AI)
                    </Button>
                    <Link href="/dashboard/media" className="text-[11px] text-primary hover:underline">
                      إدارة المكتبة وتخصيص الحجم ←
                    </Link>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      type="url"
                      dir="ltr"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      placeholder="https://media.orva-store.com/products/image.webp"
                      className="h-8 flex-1 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleAddImageUrl}
                      className="shrink-0 text-xs h-8"
                    >
                      إضافة رابط
                    </Button>
                  </div>
                </div>

                <MediaPickerDialog
                  open={isMediaPickerOpen}
                  onOpenChange={setIsMediaPickerOpen}
                  multiple
                  defaultFolder="products"
                  onSelect={(urls) => {
                    setFormImages((prev) => {
                      const set = new Set(prev);
                      for (const u of urls) set.add(u);
                      return Array.from(set);
                    });
                  }}
                />

                <ProductImageStudioDialog
                  open={isImageStudioOpen}
                  onOpenChange={setIsImageStudioOpen}
                  productName={formTitle.trim() || "منتج ORVA"}
                  subtitle={formSubtitle.trim()}
                  sourceImageUrl={imageStudioSourceUrl}
                  onAddImage={async (newUrl, opts) => {
                    setFormImages((prev) => {
                      const clean = newUrl.trim();
                      if (!clean) return prev;
                      if (prev.includes(clean)) return prev;
                      return [clean, ...prev];
                    });
                    if (opts?.enableWhiteStudio) {
                      if (editingId) {
                        try {
                          const layoutRepo = getApiLayoutRepository();
                          const existing = await layoutRepo.getLayoutConfig(editingId);
                          await layoutRepo.saveLayoutConfig({
                            ...existing,
                            galleryStudioBackground: "pure_white",
                          });
                        } catch {
                          // Best effort when saving studio background
                        }
                      }
                      setFeedbackMessage({
                        type: "success",
                        text: "تم تطبيق الصورة وخلفية الاستوديو البيضاء الاحترافية للمعرض.",
                      });
                    } else {
                      setFeedbackMessage({
                        type: "success",
                        text: "تمت إضافة الصورة المولّدة كصورة غلاف للمنتج — تذكر حفظ المنتج.",
                      });
                    }
                  }}
                />

                {/* Uploaded Images Preview & Reordering */}
                {formImages.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground">
                      الصور المختارة ({formImages.length}) — الغلاف في البداية:
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {formImages.map((imgSrc, idx) => (
                        <div
                          key={idx}
                          className={`relative group rounded-lg border overflow-hidden bg-background p-1 flex flex-col gap-1 ${
                            idx === 0 ? "ring-2 ring-primary" : ""
                          }`}
                        >
                          <div className="relative aspect-square w-full rounded overflow-hidden bg-muted/50">
                            <Image
                              src={imgSrc}
                              alt={`Preview ${idx + 1}`}
                              fill
                              className="object-cover"
                              unoptimized={shouldUseUnoptimizedImage(imgSrc)}
                            />
                            {idx === 0 && (
                              <Badge className="absolute top-1 right-1 text-[10px] px-1.5 py-0 bg-primary font-bold shadow">
                                الغلاف
                              </Badge>
                            )}
                          </div>

                          {/* Controls */}
                          <div className="flex items-center justify-between text-xs pt-1 px-1">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => moveImage(idx, "up")}
                                disabled={idx === 0}
                                className="p-1 rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
                                title="تحريك للخلف"
                              >
                                <MoveUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveImage(idx, "down")}
                                disabled={idx === formImages.length - 1}
                                className="p-1 rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
                                title="تحريك للأمام"
                              >
                                <MoveDown className="h-3 w-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setImageStudioSourceUrl(imgSrc);
                                  setIsImageStudioOpen(true);
                                }}
                                className="p-1 rounded hover:bg-muted text-primary"
                                title="تحسين / زاوية تسويقية بالذكاء الاصطناعي"
                              >
                                <Camera className="h-3 w-3" />
                              </button>
                              {idx !== 0 && (
                                <button
                                  type="button"
                                  onClick={() => setCoverImage(idx)}
                                  className="p-1 rounded hover:bg-muted text-amber-600"
                                  title="تعيين كصورة غلاف"
                                >
                                  <Star className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => removeImage(idx)}
                                className="p-1 rounded hover:bg-destructive/10 text-destructive"
                                title="حذف الصورة"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ── العمود 2: نموذج مضغوط في 3 تبويبات واضحة ───────────────────── */}
              <div className="min-w-0 lg:col-span-7 space-y-4">
                <SegmentedControl<"basic" | "pricing" | "options">
                  kind="tabs"
                  variant="tray"
                  size="sm"
                  fullWidth
                  value={productFormTab}
                  onChange={setProductFormTab}
                  aria-label="أقسام بيانات المنتج"
                  options={[
                    { value: "basic", label: "الأساسي والوصف", icon: <Package className="size-3.5" /> },
                    { value: "pricing", label: "التسعير والمخزون", icon: <DollarSign className="size-3.5" /> },
                    { value: "options", label: "الخيارات والشحن", icon: <Layers className="size-3.5" /> },
                  ]}
                />

                {productFormTab === "basic" ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="aiBrief" className="text-sm font-semibold">
                        وصف مختصر لتوليد بيانات المنتج
                      </Label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          id="aiBrief"
                          value={aiBrief}
                          onChange={(event) => setAiBrief(event.target.value)}
                          placeholder="مثال: منفاخ هواء للسيارة يعمل على 12V مع طقم مفاتيح..."
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={generateProductCopy}
                          disabled={isGeneratingCopy || isUploadingImage}
                          className="shrink-0 gap-2"
                        >
                          <RefreshCw className={`size-4 ${isGeneratingCopy ? "animate-spin" : ""}`} />
                          {isGeneratingCopy ? "الوكيل يكتب..." : "توليد بالوكيل"}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void generateVideoGrowthBrief()}
                          disabled={isGeneratingVideoBrief}
                          className="shrink-0 gap-1.5"
                        >
                          <Film className={`size-4 ${isGeneratingVideoBrief ? "animate-spin" : ""}`} />
                          {isGeneratingVideoBrief ? "جاري التجهيز..." : "فيديو 9:16 + SEO"}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        يحلل الوكيل الصور المختارة مع الوصف المقترح، أو يجهز بريف فيديو إعلاني 9:16 ووسوم SEO.
                      </p>
                      {videoBrief && (
                        <div className="mt-2 space-y-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-foreground">
                              مخطط فيديو إعلاني 9:16 + SEO (جاهز للتنفيذ)
                            </span>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              1080×1920 • 18s
                            </Badge>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="rounded-lg border bg-background p-2">
                              <div className="font-bold text-[10px] text-muted-foreground">عنوان SEO المقترح</div>
                              <div className="font-semibold text-foreground">{videoBrief.seoTitle}</div>
                            </div>
                            <div className="rounded-lg border bg-background p-2">
                              <div className="font-bold text-[10px] text-muted-foreground">وصف SEO</div>
                              <div className="text-muted-foreground">{videoBrief.seoDescription}</div>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            {videoBrief.motionBeats.map((beat) => (
                              <div key={beat.timeRange} className="rounded-lg border bg-background p-2">
                                <div className="flex items-center justify-between gap-2 font-bold">
                                  <span>{beat.sceneTitle}</span>
                                  <span className="font-mono text-[10px] text-amber-700" dir="ltr">
                                    {beat.timeRange}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-foreground">
                                  النص على الشاشة: <strong>{beat.onScreenTextAr}</strong>
                                </div>
                                <div className="text-[11px] text-muted-foreground">التعليق: {beat.voiceoverAr}</div>
                              </div>
                            ))}
                          </div>
                          <div className="rounded-lg border bg-background p-2">
                            <div className="font-bold text-[10px] text-muted-foreground">وصف الحركة البصرية</div>
                            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground" dir="ltr">
                              {videoBrief.effectCraftPrompt}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="formTitle" className="text-sm font-semibold">
                        اسم المنتج *
                      </Label>
                      <Input
                        id="formTitle"
                        value={formTitle}
                        onChange={(e) => setFormTitle(e.target.value)}
                        placeholder="مثال: طقم أدوات الصيانة للسيارة"
                      />
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="formSubtitle" className="text-sm font-semibold">
                        العنوان الفرعي الموجز
                      </Label>
                      <Input
                        id="formSubtitle"
                        value={formSubtitle}
                        onChange={(e) => setFormSubtitle(e.target.value)}
                        placeholder="مثال: حقيبة متكاملة للسيارة والمنزل"
                      />
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="formDescription" className="text-sm font-semibold">
                        الوصف التفصيلي
                      </Label>
                      <Textarea
                        id="formDescription"
                        value={formDescription}
                        onChange={(e) => setFormDescription(e.target.value)}
                        placeholder="مواصفات القطع والمحتويات والضمان..."
                        rows={3}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="formSku" className="text-sm font-semibold">
                        رمز المخزون (SKU) *
                      </Label>
                      <Input
                        id="formSku"
                        value={formSku}
                        onChange={(e) => setFormSku(e.target.value)}
                        placeholder="ORVA-P1-PRO"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="formStatus" className="text-sm font-semibold">
                        حالة المنتج
                      </Label>
                      <select
                        id="formStatus"
                        value={formStatus}
                        onChange={(e) => setFormStatus(e.target.value as ProductStatus)}
                        className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="active">نشط (معروض للبيع)</option>
                        <option value="draft">مسودة (غير معروض)</option>
                        <option value="archived">مؤرشف</option>
                      </select>
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="formCategory" className="text-sm font-semibold flex items-center justify-between">
                        <span>التصنيف في المتجر</span>
                        <Link href="/dashboard/categories" className="text-xs font-normal text-primary hover:underline">
                          إدارة التصنيفات ←
                        </Link>
                      </Label>
                      <select
                        id="formCategory"
                        value={formCategoryId}
                        onChange={(e) => setFormCategoryId(e.target.value)}
                        className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="">بدون تصنيف</option>
                        {categories.map((cat) => {
                          const parentName = cat.parent_id
                            ? categories.find((p) => p.id === cat.parent_id)?.name
                            : null;
                          return (
                            <option key={cat.id} value={cat.id}>
                              {parentName ? `${parentName} / ` : ""}
                              {cat.name}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="formHighlights" className="text-sm font-semibold">
                        مميزات المنتج في صفحة الهبوط (ميزة في كل سطر)
                      </Label>
                      <Textarea
                        id="formHighlights"
                        value={formHighlights}
                        onChange={(e) => setFormHighlights(e.target.value)}
                        placeholder={"منفاخ عجلات بعداد ضغط مدمج\nطقم مفاتيح 46 قطعة"}
                        rows={3}
                      />
                    </div>

                    <label
                      htmlFor="formShowOutOfStock"
                      className="md:col-span-2 flex cursor-pointer items-start gap-3 rounded-lg border bg-muted/30 p-3"
                    >
                      <input
                        id="formShowOutOfStock"
                        type="checkbox"
                        checked={formShowOutOfStock}
                        onChange={(e) => setFormShowOutOfStock(e.target.checked)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span>
                        <span className="block text-sm font-semibold">
                          إظهار رسالة &quot;نفدت الكمية مؤقتاً&quot; في المتجر
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          تظهر على بطاقة المنتج وفي صفحة الهبوط عند تفعيلها.
                        </span>
                      </span>
                    </label>
                  </div>
                ) : null}

                {productFormTab === "pricing" ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="formSellingPrice"
                        className="text-sm font-semibold flex items-center justify-between"
                      >
                        <span>سعر البيع للزبون (د.ج) *</span>
                        <span className="text-xs text-muted-foreground">د.ج</span>
                      </Label>
                      <Input
                        id="formSellingPrice"
                        type="number"
                        min="0"
                        value={formSellingPrice}
                        onChange={(e) => setFormSellingPrice(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="4950"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="formOriginalPrice"
                        className="text-sm font-semibold flex items-center justify-between"
                      >
                        <span>السعر قبل التخفيض (اختياري)</span>
                        <span className="text-xs text-muted-foreground">يظهر مشطوباً</span>
                      </Label>
                      <Input
                        id="formOriginalPrice"
                        type="number"
                        min="0"
                        value={formOriginalPrice}
                        onChange={(e) => setFormOriginalPrice(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="9750"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="formPurchaseCost"
                        className="text-sm font-semibold flex items-center justify-between"
                      >
                        <span className="text-amber-600 dark:text-amber-400">سعر الشراء / التكلفة (د.ج) *</span>
                        <span className="text-xs text-muted-foreground font-mono">داخلي</span>
                      </Label>
                      <Input
                        id="formPurchaseCost"
                        type="number"
                        min="0"
                        value={formPurchaseCost}
                        onChange={(e) => setFormPurchaseCost(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="2400"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="formMarketingCost"
                        className="text-sm font-semibold flex items-center justify-between gap-2"
                      >
                        <span className="text-amber-600 dark:text-amber-400">تكلفة التسويق للطلب (د.ج) *</span>
                        <button
                          type="button"
                          onClick={() => setIsFormAdLinkDialogOpen(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-500/20 dark:text-blue-300 cursor-pointer"
                        >
                          <Megaphone className="size-3" />
                          <span>{formMetaAdsLink?.enabled ? "تعديل إعلان Meta" : "ربط بإعلان Meta"}</span>
                        </button>
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="formMarketingCost"
                          type="number"
                          min="0"
                          value={formMarketingCost}
                          onChange={(e) => setFormMarketingCost(e.target.value === "" ? "" : Number(e.target.value))}
                          placeholder="850"
                          className="flex-1"
                        />
                      </div>
                      {formMetaAdsLink?.enabled && (
                        <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-blue-500/25 bg-blue-500/5 px-2.5 py-1 text-[11px]">
                          <span className="flex items-center gap-1 text-blue-700 dark:text-blue-300 font-medium">
                            <Link2 className="size-3" />
                            مربوط تلقائياً بـ:{" "}
                            <strong>{formMetaAdsLink.campaignName || formMetaAdsLink.adName || "Meta Ad"}</strong>
                          </span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            CPA: {formMetaAdsLink.computedCpaDzd} د.ج
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="formStockQuantity" className="text-sm font-semibold">
                        المخزون المتاح الأولي *
                      </Label>
                      <Input
                        id="formStockQuantity"
                        type="number"
                        min="0"
                        value={formStockQuantity}
                        onChange={(e) => setFormStockQuantity(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="45"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="formLowStockThreshold" className="text-sm font-semibold">
                        حد تنبيه نقص المخزون
                      </Label>
                      <Input
                        id="formLowStockThreshold"
                        type="number"
                        min="1"
                        value={formLowStockThreshold}
                        onChange={(e) => setFormLowStockThreshold(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="5"
                      />
                    </div>

                    {formSellingPrice !== "" && formPurchaseCost !== "" && (
                      <div className="md:col-span-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-emerald-800 dark:text-emerald-300">
                            التحليل المالي المباشر للمنتج:
                          </div>
                          <div className="text-muted-foreground text-[11px] mt-0.5 space-y-0.5">
                            <div>
                              • هامش القطعة ={" "}
                              <span className="font-bold text-foreground">
                                {new Intl.NumberFormat("fr-DZ").format(
                                  computeUnitMargin(Number(formSellingPrice), Number(formPurchaseCost)),
                                )}{" "}
                                د.ج
                              </span>
                            </div>
                            <div>
                              • صافي الربح التقديري بعد التسويق ={" "}
                              <span className="font-bold text-foreground">
                                {new Intl.NumberFormat("fr-DZ").format(
                                  computeEstimatedOrderProfit(
                                    Number(formSellingPrice),
                                    Number(formPurchaseCost),
                                    Number(formMarketingCost) || 0,
                                    1,
                                  ),
                                )}{" "}
                                د.ج
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="text-[11px] text-muted-foreground">هامش القطعة</div>
                          <div
                            className="text-base font-extrabold tabular-nums text-success-foreground dark:text-success font-mono"
                            dir="ltr"
                          >
                            +
                            {new Intl.NumberFormat("fr-DZ").format(
                              computeUnitMargin(Number(formSellingPrice), Number(formPurchaseCost)),
                            )}{" "}
                            د.ج
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}

                {productFormTab === "options" ? (
                  <ProductCommerceOptionsCard
                    shippingPolicy={formShippingPolicy}
                    onShippingPolicyChange={setFormShippingPolicy}
                    optionGroups={formOptionGroups}
                    onOptionGroupsChange={setFormOptionGroups}
                    variants={formVariants}
                    onVariantsChange={setFormVariants}
                    customFields={formCustomFields}
                    onCustomFieldsChange={setFormCustomFields}
                  />
                ) : null}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      resetForm();
                      setIsFormOpen(false);
                    }}
                  >
                    إلغاء وإعادة تعيين
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => handleSaveProduct("draft")}
                    disabled={isUploadingImage}
                  >
                    حفظ كمسودة
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleSaveProduct()}
                    disabled={isUploadingImage}
                    className="gap-2"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {editingId ? "تحديث المنتج" : "حفظ ونشر المنتج"}
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* ── Section 2: WMS Workspace Tabs (@reui/data-grid, Ledger, ASN, Growth) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            value={activeInventoryTab}
            onChange={(val) => setActiveInventoryTab(val as "warehouse" | "ledger" | "asn" | "growth")}
            aria-label="أقسام إدارة المستودع والنمو التجاري"
            options={[
              {
                value: "warehouse",
                label: "المستودع والأرصدة",
                icon: <Layers className="size-3.5" />,
              },
              {
                value: "ledger",
                label: `دفتر الحركات (${wmsWorkspace?.movements.length ?? 0})`,
                icon: <History className="size-3.5" />,
              },
              {
                value: "asn",
                label: `شحنات الموردين ASN (${wmsWorkspace?.asns.length ?? 0})`,
                icon: <Truck className="size-3.5" />,
              },
              {
                value: "growth",
                label: "الباقات والروتور والطباعة",
                icon: <Calculator className="size-3.5" />,
              },
            ]}
          />
        </div>

        {activeInventoryTab === "warehouse" ? (
          isLoading && products.length === 0 ? (
            <div data-testid="orva-skeleton" aria-busy="true" className="space-y-3 rounded-xl border bg-card p-4">
              {(["wms-sk-1", "wms-sk-2", "wms-sk-3", "wms-sk-4", "wms-sk-5"] as const).map((key) => (
                <div key={key} className="flex items-center gap-3 rounded-lg border p-3">
                  <Skeleton className="size-12 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-7 w-20" />
                  <Skeleton className="h-8 w-24" />
                </div>
              ))}
            </div>
          ) : (
            <WmsWarehouseGrid
              items={activeWmsItems}
              products={products}
              isLoading={isLoading}
              isBusy={wmsBusy}
              onRunAction={runWmsAction}
              onEditProduct={startEditProduct}
              onOpenPriceDialog={(prod) => {
                setPriceDialogProduct(prod);
                setNewPriceValue(prod.sellingPrice);
              }}
              onOpenStockDialog={(prod) => {
                setStockDialogProduct(prod);
                setStockAdjustmentChange("");
              }}
              onArchiveProduct={handleArchive}
              onDeleteProduct={handleDelete}
            />
          )
        ) : null}

        {activeInventoryTab === "ledger" ? (
          <WmsLedgerPanel
            movements={wmsWorkspace?.movements ?? []}
            items={activeWmsItems}
            isBusy={wmsBusy}
            onRunAction={runWmsAction}
          />
        ) : null}

        {activeInventoryTab === "asn" ? (
          <WmsAsnPanel
            asns={wmsWorkspace?.asns ?? []}
            items={activeWmsItems}
            isBusy={wmsBusy}
            onRunAction={runWmsAction}
          />
        ) : null}

        {activeInventoryTab === "growth" ? (
          <WmsGrowthAndPrintStudio
            items={activeWmsItems}
            frictionFindings={wmsWorkspace?.frictionFindings ?? []}
            avgReturnRatePct={wmsWorkspace?.avgReturnRatePct ?? 8.5}
            recentOrdersCount30d={wmsWorkspace?.recentOrdersCount30d ?? orders.length}
            isBusy={wmsBusy}
            onRunAction={runWmsAction}
          />
        ) : null}
      </section>

      {/* ── Dialog: Quick Price Change ───────────────────────────────────────── */}
      <Dialog open={Boolean(priceDialogProduct)} onOpenChange={(open) => !open && setPriceDialogProduct(null)}>
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle>تعديل سعر البيع السريع</DialogTitle>
            <DialogDescription>تغيير سعر بيع المنتج {priceDialogProduct?.title} مباشرة في المتجر.</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label htmlFor="dialogNewPrice">السعر الجديد بالدينار الجزائري (DZD)</Label>
            <Input
              id="dialogNewPrice"
              type="number"
              min="0"
              value={newPriceValue}
              onChange={(e) => setNewPriceValue(e.target.value === "" ? "" : Number(e.target.value))}
              placeholder="مثال: 5200"
            />
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPriceDialogProduct(null)}>
              إلغاء
            </Button>
            <Button onClick={handleQuickPriceChange}>حفظ السعر الجديد</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Stock Adjustment ─────────────────────────────────────────── */}
      <Dialog open={Boolean(stockDialogProduct)} onOpenChange={(open) => !open && setStockDialogProduct(null)}>
        <DialogContent size="md" className="max-h-[90dvh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle>تسوية المخزون وتعديل الكمية</DialogTitle>
            <DialogDescription>
              تعديل رصيد المخزون للمنتج {stockDialogProduct?.title}. يتم تدوين التعديل في سجل التدقيق المادي.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-sm">
            <div className="p-3 rounded-lg bg-muted flex items-center justify-between text-xs">
              <div>
                المخزون المتاح الحالي: <span className="font-bold">{stockDialogProduct?.stockQuantity}</span>
              </div>
              <div>
                المحجوز في طلبات:{" "}
                <span className="font-bold">
                  {getInventoryForProduct(stockDialogProduct?.id || "")?.reservedQuantity || 0}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dialogStockChange">مقدار التعديل (أدخل رقماً موجباً للزيادة أو سالباً للخصم)</Label>
              <Input
                id="dialogStockChange"
                type="number"
                value={stockAdjustmentChange}
                onChange={(e) => setStockAdjustmentChange(e.target.value === "" ? "" : Number(e.target.value))}
                placeholder="مثال: +10 أو -3"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dialogStockReason">سبب التعديل والتدقيق</Label>
              <select
                id="dialogStockReason"
                value={stockAdjustmentReason}
                onChange={(e) => setStockAdjustmentReason(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                <option value="توريد شحنة جديدة من المورد">توريد شحنة جديدة من المورد</option>
                <option value="بضاعة متضررة أثناء التخزين">بضاعة متضررة أثناء التخزين</option>
                <option value="تسوية جرد دوري فعلي">تسوية جرد دوري فعلي</option>
                <option value="مرتجع تم فحصه وإعادته للرفوف">مرتجع تم فحصه وإعادته للرفوف</option>
                <option value="تعديل إداري استثنائي">تعديل إداري استثنائي</option>
              </select>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setStockDialogProduct(null)}>
              إلغاء
            </Button>
            <Button onClick={handleStockAdjustment}>تأكيد تسوية المخزون</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Form Meta Ads Link & Auto CPA Calculator ─────────────────── */}
      <ProductMetaAdLinkDialog
        open={isFormAdLinkDialogOpen}
        onOpenChange={setIsFormAdLinkDialogOpen}
        productTitle={formTitle || "منتج جديد"}
        sellingPriceDzd={Number(formSellingPrice) || 0}
        purchaseCostDzd={Number(formPurchaseCost) || 0}
        defaultOrdersCount={
          editingId
            ? (() => {
                const target = products.find((p) => p.id === editingId);
                return target ? Math.max(1, getProductOrderCount(target)) : 10;
              })()
            : 10
        }
        currentMarketingCostDzd={Number(formMarketingCost) || 850}
        currentLink={formMetaAdsLink}
        currentLinks={formMetaAdsLinks}
        saveImmediately={false}
        onApply={(link, computedCpaDzd, _updatedProduct, allLinks) => {
          setFormMetaAdsLink(link);
          if (allLinks) setFormMetaAdsLinks(allLinks);
          setFormMarketingCost(computedCpaDzd);
        }}
      />

      {/* ── Dialog: Quick Table Row Meta Ads Link & Auto CPA Calculator ──────── */}
      <ProductMetaAdLinkDialog
        open={Boolean(quickAdLinkProduct)}
        onOpenChange={(open) => !open && setQuickAdLinkProduct(null)}
        productId={quickAdLinkProduct?.id ?? null}
        productTitle={quickAdLinkProduct?.title || ""}
        sellingPriceDzd={quickAdLinkProduct?.sellingPrice || 0}
        purchaseCostDzd={quickAdLinkProduct?.purchaseCost || 0}
        defaultOrdersCount={quickAdLinkProduct ? Math.max(1, getProductOrderCount(quickAdLinkProduct)) : 10}
        currentMarketingCostDzd={quickAdLinkProduct?.marketingCostPerOrder || 850}
        currentLink={quickAdLinkProduct?.metaAdsLink ?? null}
        currentLinks={quickAdLinkProduct?.metaAdsLinks}
        saveImmediately={true}
        onApply={(link, computedCpaDzd, updatedProduct, allLinks) => {
          if (quickAdLinkProduct) {
            setProducts((prev) =>
              prev.map((p) =>
                p.id === quickAdLinkProduct.id
                  ? (updatedProduct ?? {
                      ...p,
                      marketingCostPerOrder: computedCpaDzd,
                      metaAdsLink: link,
                      metaAdsLinks: allLinks ?? p.metaAdsLinks,
                    })
                  : p,
              ),
            );
            if (editingId === quickAdLinkProduct.id) {
              setFormMarketingCost(computedCpaDzd);
              setFormMetaAdsLink(link);
              if (allLinks) setFormMetaAdsLinks(allLinks);
            }
          }
          window.dispatchEvent(new CustomEvent("orva:catalog-updated"));
        }}
      />
    </div>
  );
}
