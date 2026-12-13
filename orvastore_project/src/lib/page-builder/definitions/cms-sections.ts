/**
 * ORVA Store Page Builder v2 — Core E-Commerce & CMS Section Definitions
 *
 * Production section definitions for the Section Library: Header/Nav, Hero Banner,
 * Product Grid / Collection Loop, Feature Columns, Rich Text + Image, Testimonials, Footer.
 */

import {
  COMMON_NODE_MERCHANT_DEFAULTS,
  COMMON_SECTION_DIVIDER_DEFAULTS,
  createBadgeFields,
  createBorderStyleFields,
  createConditionFields,
  createSectionDividerFields,
  createSizingFields,
  createTransitionFields,
  type FieldSchema,
} from "../fields";
import type { ComponentCategory, ComponentDefinition } from "../registry";

const CMS_STANDARD_BLOCKS = ["text", "free_shipping_notice", "price_display"];

function withCommonStyleAndBadges(fields: FieldSchema[]): FieldSchema[] {
  return [
    ...fields,
    {
      key: "style.backgroundColor",
      label: "لون الخلفية",
      type: "color",
      default: "transparent",
    },
    {
      key: "style.textColor",
      label: "لون النص",
      type: "color",
      default: "#0f172a",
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
    ...createSectionDividerFields(),
    ...createConditionFields(),
    ...createBadgeFields(),
  ];
}

const COMMON_STYLE_DEFAULTS = {
  ...COMMON_NODE_MERCHANT_DEFAULTS,
  ...COMMON_SECTION_DIVIDER_DEFAULTS,
  "style.backgroundColor": "transparent",
  "style.textColor": "#0f172a",
};

interface CmsSpec {
  type: string;
  name: string;
  icon: string;
  category: ComponentCategory;
  defaultSettings: Record<string, unknown>;
  fields: FieldSchema[];
  acceptsBlocks?: string[];
  maxBlocks?: number;
  presets?: ComponentDefinition["presets"];
}

const CMS_SPECS: readonly CmsSpec[] = [
  {
    type: "header_nav",
    name: "شريط الترويسة والقائمة",
    icon: "PanelTop",
    category: "Navigation",
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      brandName: "ORVA STORE",
      supportPhone: "0798282495",
      ctaLabel: "تسوّق الآن",
      ctaLink: "/shop",
      sticky: false,
    },
    fields: withCommonStyleAndBadges([
      { key: "brandName", label: "اسم المتجر", type: "text", default: "ORVA STORE" },
      { key: "supportPhone", label: "رقم خدمة الزبائن", type: "text", default: "0798282495" },
      { key: "ctaLabel", label: "نص الزر", type: "text", default: "تسوّق الآن" },
      { key: "ctaLink", label: "رابط الزر", type: "link", default: "/shop" },
      { key: "sticky", label: "تثبيت الترويسة بالأعلى", type: "toggle", default: false },
    ]),
  },
  {
    type: "hero_banner",
    name: "بنر رئيسي (Hero)",
    icon: "Sparkles",
    category: "Layout",
    acceptsBlocks: CMS_STANDARD_BLOCKS,
    maxBlocks: 6,
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      "style.backgroundColor": "#fffbeb",
      heading: "أفضل تجربة تسوّق في الجزائر",
      subheading: "منتجات أصلية مضمونة مع حق المعاينة قبل الدفع وشحن سريع نحو 69 ولاية.",
      imageUrl: "",
      ctaLabel: "اطلب الآن",
      ctaLink: "#order-form",
      align: "center",
      "badge.enabled": true,
      "badge.text": "عرض خاص",
    },
    presets: [
      {
        id: "hero_warm",
        name: "بنر دافئ مع شارة عرض",
        settings: {
          "style.backgroundColor": "#fffbeb",
          "style.borderEnabled": true,
          "style.borderColor": "#fde68a",
          "style.radius": 16,
          "badge.enabled": true,
          "badge.text": "عرض محدود",
        },
      },
      {
        id: "hero_clean",
        name: "بنر كلاسيكي نظيف",
        settings: {
          "style.backgroundColor": "#f8fafc",
          "style.borderEnabled": false,
          "badge.enabled": false,
        },
      },
    ],
    fields: withCommonStyleAndBadges([
      { key: "heading", label: "العنوان الرئيسي", type: "text", default: "", bindable: true },
      { key: "subheading", label: "الوصف المختصر", type: "richtext", default: "", bindable: true },
      { key: "imageUrl", label: "صورة الخلفية / الغلاف", type: "image", default: "" },
      { key: "ctaLabel", label: "نص زر الدعوة", type: "text", default: "اطلب الآن" },
      { key: "ctaLink", label: "رابط الزر", type: "link", default: "#order-form" },
      {
        key: "align",
        label: "محاذاة النص",
        type: "select",
        default: "center",
        responsive: true,
        options: [
          { value: "start", label: "يمين" },
          { value: "center", label: "وسط" },
          { value: "end", label: "يسار" },
        ],
      },
    ]),
  },
  {
    type: "product_grid",
    name: "شبكة المنتجات (Collection)",
    icon: "LayoutGrid",
    category: "E-Commerce",
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      heading: "منتجات قد تعجبك",
      collectionId: "",
      columns: 3,
      limit: 4,
      showPrice: true,
    },
    fields: withCommonStyleAndBadges([
      { key: "heading", label: "عنوان الشبكة", type: "text", default: "منتجات قد تعجبك" },
      { key: "collectionId", label: "المجموعة / التصنيف", type: "collection_picker", bindable: true },
      {
        key: "columns",
        label: "عدد الأعمدة",
        type: "range",
        default: 3,
        min: 1,
        max: 4,
        step: 1,
        responsive: true,
      },
      { key: "limit", label: "أقصى عدد منتجات", type: "number", default: 4, min: 1, max: 12 },
      { key: "showPrice", label: "إظهار السعر", type: "toggle", default: true },
    ]),
  },
  {
    type: "feature_columns",
    name: "أعمدة المميزات",
    icon: "Columns3",
    category: "Content",
    acceptsBlocks: CMS_STANDARD_BLOCKS,
    maxBlocks: 6,
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      heading: "لماذا يختارنا الزبائن؟",
      columns: 3,
    },
    fields: withCommonStyleAndBadges([
      { key: "heading", label: "العنوان", type: "text", default: "لماذا يختارنا الزبائن؟" },
      {
        key: "columns",
        label: "عدد الأعمدة",
        type: "range",
        default: 3,
        min: 1,
        max: 4,
        step: 1,
        responsive: true,
      },
    ]),
  },
  {
    type: "rich_text_image",
    name: "نص مخصص مع صورة",
    icon: "ImagePlus",
    category: "Media",
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      heading: "جودة عالية وتصميم عملي",
      body: "اكتب وصفاً تفصيلياً يوضح قيمة المنتج للزبون مع صورة جانبية واضحة.",
      imageUrl: "",
      imagePosition: "end",
      ctaLabel: "",
      ctaLink: "",
    },
    fields: withCommonStyleAndBadges([
      { key: "heading", label: "العنوان", type: "text", default: "", bindable: true },
      { key: "body", label: "المحتوى", type: "richtext", default: "", bindable: true },
      { key: "imageUrl", label: "رابط الصورة", type: "image", default: "" },
      {
        key: "imagePosition",
        label: "موضع الصورة",
        type: "select",
        default: "end",
        options: [
          { value: "start", label: "يمين النص" },
          { value: "end", label: "يسار النص" },
        ],
      },
      { key: "ctaLabel", label: "نص الزر (اختياري)", type: "text", default: "" },
      { key: "ctaLink", label: "رابط الزر", type: "link", default: "" },
    ]),
  },
  {
    type: "testimonials",
    name: "آراء وشهادات العملاء",
    icon: "MessageSquareHeart",
    category: "Content",
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      heading: "تجارب عملائنا عبر الولايات",
      columns: 2,
    },
    fields: withCommonStyleAndBadges([
      { key: "heading", label: "العنوان", type: "text", default: "تجارب عملائنا عبر الولايات" },
      { key: "columns", label: "الأعمدة", type: "range", default: 2, min: 1, max: 3, step: 1, responsive: true },
    ]),
  },
  {
    type: "footer",
    name: "تذييل الصفحة",
    icon: "PanelBottom",
    category: "Navigation",
    defaultSettings: {
      ...COMMON_STYLE_DEFAULTS,
      copyrightText: "جميع الحقوق محفوظة © 2026 ORVA Store DZ",
      supportPhone: "0798282495",
      showTrustLinks: true,
    },
    fields: withCommonStyleAndBadges([
      { key: "copyrightText", label: "نص الحقوق", type: "text", default: "جميع الحقوق محفوظة © 2026 ORVA Store DZ" },
      { key: "supportPhone", label: "هاتف الدعم", type: "text", default: "0798282495" },
      { key: "showTrustLinks", label: "إظهار روابط الثقة والخصوصية", type: "toggle", default: true },
    ]),
  },
];

export const cmsSectionDefinitions: ComponentDefinition[] = CMS_SPECS.map((spec) => ({
  type: spec.type,
  kind: "section",
  name: spec.name,
  icon: spec.icon,
  category: spec.category,
  defaultSettings: spec.defaultSettings,
  schema: spec.fields,
  ...(spec.acceptsBlocks ? { acceptsBlocks: spec.acceptsBlocks } : {}),
  ...(spec.maxBlocks !== undefined ? { maxBlocks: spec.maxBlocks } : {}),
  ...(spec.presets ? { presets: spec.presets } : {}),
}));
