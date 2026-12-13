/**
 * ORVA Store Page Builder v2 — Standalone E-Commerce Micro-Block Definitions
 *
 * Registers drop-in micro-blocks (`free_shipping_notice`, `price_display`) that can
 * be inserted into sections or directly from the Section Library with live/mock
 * product data and full non-destructive style, sizing, transition, and condition controls.
 */

import { type DataContextValue, MOCK_PREVIEW_PRODUCT } from "../bindings";
import {
  COMMON_NODE_MERCHANT_DEFAULTS,
  createAlignmentFields,
  createBadgeFields,
  createBorderStyleFields,
  createConditionFields,
  createSizingFields,
  createTransitionFields,
} from "../fields";
import type { ComponentDefinition } from "../registry";
import type { Settings } from "../types";

export interface ResolvedPriceSummary {
  sellingPrice: number;
  originalPrice: number | null;
  hasDiscount: boolean;
  savingsAmount: number;
  savingsPercent: number;
  currencySymbol: string;
  priceBeforeLabel: string;
  showPriceBefore: boolean;
  showSavingsBadge: boolean;
  priceNowColor: string;
  priceBeforeColor: string;
}

export function computePriceSummary(settings: Settings, ctx: DataContextValue): ResolvedPriceSummary {
  const product = ctx.product ?? (ctx.useMockFallback ? MOCK_PREVIEW_PRODUCT : null);
  const rawSelling = Number(product?.sellingPrice ?? 4900);
  const sellingPrice = Number.isFinite(rawSelling) && rawSelling >= 0 ? Math.round(rawSelling) : 0;

  const rawOrig = product?.originalPrice != null ? Number(product.originalPrice) : null;
  const originalPrice =
    rawOrig !== null && Number.isFinite(rawOrig) && rawOrig > sellingPrice ? Math.round(rawOrig) : null;

  const hasDiscount = originalPrice !== null && originalPrice > sellingPrice;
  const savingsAmount = hasDiscount && originalPrice !== null ? originalPrice - sellingPrice : 0;
  const savingsPercent =
    hasDiscount && originalPrice !== null && originalPrice > 0
      ? Math.max(1, Math.round((savingsAmount / originalPrice) * 100))
      : 0;

  const currencySymbol =
    typeof settings.currencySymbol === "string" && settings.currencySymbol.trim()
      ? settings.currencySymbol.trim()
      : "د.ج";
  const priceBeforeLabel =
    typeof settings.priceBeforeLabel === "string" && settings.priceBeforeLabel.trim()
      ? settings.priceBeforeLabel.trim()
      : "قبل:";
  const priceNowColor =
    typeof settings.priceNowColor === "string" && settings.priceNowColor.trim()
      ? settings.priceNowColor.trim()
      : "#d97706";
  const priceBeforeColor =
    typeof settings.priceBeforeColor === "string" && settings.priceBeforeColor.trim()
      ? settings.priceBeforeColor.trim()
      : "#94a3b8";

  return {
    sellingPrice,
    originalPrice,
    hasDiscount,
    savingsAmount,
    savingsPercent,
    currencySymbol,
    priceBeforeLabel,
    showPriceBefore: settings.showPriceBefore !== false,
    showSavingsBadge: settings.showSavingsBadge !== false,
    priceNowColor,
    priceBeforeColor,
  };
}

export const freeShippingNoticeBlockDefinition: ComponentDefinition = {
  type: "free_shipping_notice",
  kind: "block",
  name: "إشعار التوصيل المجاني",
  icon: "Truck",
  category: "E-Commerce",
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    text: "توصيل مجاني لجميع الولايات (69 ولاية)",
    subtext: "مع حق المعاينة قبل الدفع عند الاستلام",
    icon: "Truck",
    "style.textColor": "#065f46",
    "style.backgroundColor": "#ecfdf5",
    "style.radius": 12,
  },
  presets: [
    {
      id: "free_shipping_emerald",
      name: "بطاقة توصيل مجاني خضراء",
      settings: {
        text: "توصيل مجاني لجميع الولايات (69 ولاية)",
        subtext: "توصيل سريع إلى باب المنزل أو المكتب",
        icon: "Truck",
        "style.textColor": "#065f46",
        "style.backgroundColor": "#ecfdf5",
        "style.borderEnabled": true,
        "style.borderColor": "#a7f3d0",
        "style.radius": 12,
      },
    },
    {
      id: "free_shipping_clean_line",
      name: "سطر توصيل نظيف بدون خلفية",
      settings: {
        text: "التوصيل مجاني لهذا العرض",
        subtext: "",
        icon: "Check",
        "style.textColor": "#0f172a",
        "style.backgroundColor": "transparent",
        "style.borderEnabled": false,
      },
    },
  ],
  schema: [
    {
      key: "text",
      label: "النص الرئيسي",
      type: "text",
      default: "توصيل مجاني لجميع الولايات (69 ولاية)",
      bindable: true,
    },
    {
      key: "subtext",
      label: "نص إضافي (اختياري)",
      type: "text",
      default: "",
      bindable: true,
    },
    {
      key: "icon",
      label: "الأيقونة",
      type: "select",
      default: "Truck",
      options: [
        { value: "Truck", label: "شاحنة التوصيل" },
        { value: "ShieldCheck", label: "درع الضمان" },
        { value: "Gift", label: "هدية / عرض" },
        { value: "Check", label: "علامة صح" },
      ],
    },
    ...createAlignmentFields(),
    {
      key: "style.textColor",
      label: "لون النص والأيقونة",
      type: "color",
      default: "#065f46",
    },
    {
      key: "style.backgroundColor",
      label: "لون الخلفية",
      type: "color",
      default: "#ecfdf5",
    },
    ...createBorderStyleFields(),
    ...createSizingFields(),
    ...createTransitionFields(),
    {
      key: "style.padding",
      label: "الهوامش الداخلية",
      type: "spacing_box",
      responsive: true,
    },
    ...createConditionFields(),
    ...createBadgeFields(),
  ],
};

export const priceDisplayBlockDefinition: ComponentDefinition = {
  type: "price_display",
  kind: "block",
  name: "السعر قبل وبعد والخصم",
  icon: "BadgePercent",
  category: "E-Commerce",
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    priceBeforeLabel: "قبل:",
    showPriceBefore: true,
    showSavingsBadge: true,
    currencySymbol: "د.ج",
    priceNowColor: "#d97706",
    priceBeforeColor: "#94a3b8",
    fontSize: 24,
    "style.backgroundColor": "transparent",
  },
  presets: [
    {
      id: "price_promo_pill",
      name: "عرض السعر والخصم المبرز",
      settings: {
        priceBeforeLabel: "بدلاً من:",
        showPriceBefore: true,
        showSavingsBadge: true,
        priceNowColor: "#b45309",
        priceBeforeColor: "#94a3b8",
        "style.backgroundColor": "#fffbeb",
        "style.borderEnabled": true,
        "style.borderColor": "#fde68a",
        "style.radius": 14,
      },
    },
  ],
  schema: [
    {
      key: "priceBeforeLabel",
      label: "عبارة السعر القديم",
      type: "text",
      default: "قبل:",
    },
    {
      key: "showPriceBefore",
      label: "إظهار السعر قبل الخصم",
      type: "toggle",
      default: true,
    },
    {
      key: "showSavingsBadge",
      label: "إظهار نسبة التوفير (%)",
      type: "toggle",
      default: true,
    },
    {
      key: "currencySymbol",
      label: "العملة",
      type: "text",
      default: "د.ج",
    },
    {
      key: "fontSize",
      label: "حجم السعر الحالي",
      type: "range",
      default: 24,
      min: 14,
      max: 48,
      step: 1,
      unit: "px",
      responsive: true,
    },
    {
      key: "priceNowColor",
      label: "لون السعر الحالي",
      type: "color",
      default: "#d97706",
    },
    {
      key: "priceBeforeColor",
      label: "لون السعر السابق",
      type: "color",
      default: "#94a3b8",
    },
    ...createAlignmentFields(),
    {
      key: "style.backgroundColor",
      label: "لون الخلفية",
      type: "color",
      default: "transparent",
    },
    ...createBorderStyleFields(),
    ...createSizingFields(),
    ...createTransitionFields(),
    {
      key: "style.padding",
      label: "الهوامش الداخلية",
      type: "spacing_box",
      responsive: true,
    },
    ...createConditionFields(),
    ...createBadgeFields(),
  ],
};

export const ecommerceBlockDefinitions: ComponentDefinition[] = [
  freeShippingNoticeBlockDefinition,
  priceDisplayBlockDefinition,
];
