/**
 * ORVA Store Page Builder v2 — Product Page Standard Section Definitions
 *
 * Registers schema definitions for the remaining product page sections so every
 * element supports schema-driven inspection, opt-in rounded stroke, and editable badges.
 */

import {
  COMMON_NODE_MERCHANT_DEFAULTS,
  COMMON_SECTION_DIVIDER_DEFAULTS,
  createAlignmentFields,
  createBadgeFields,
  createBorderStyleFields,
  createConditionFields,
  createSectionDividerFields,
  createSizingFields,
  createTransitionFields,
  type FieldSchema,
} from "../fields";
import type { ComponentCategory, ComponentDefinition } from "../registry";

interface SimpleSectionSpec {
  type: string;
  name: string;
  icon: string;
  category: ComponentCategory;
  acceptsBlocks?: string[];
  maxBlocks?: number;
  defaultSettings?: Record<string, unknown>;
  extraFields?: FieldSchema[];
}

const STANDARD_CONTENT_BLOCKS = ["text", "free_shipping_notice", "price_display"];

const PRODUCT_SECTION_SPECS: readonly SimpleSectionSpec[] = [
  {
    type: "title",
    name: "عنوان المنتج الرئيسي",
    icon: "Heading",
    category: "E-Commerce",
    acceptsBlocks: STANDARD_CONTENT_BLOCKS,
    defaultSettings: {
      showBadge: true,
      showRating: true,
      showSubtitle: true,
      showPriceBox: true,
      showTrustStrip: true,
      showQuickCta: true,
    },
    extraFields: [
      { key: "showBadge", label: "إظهار شارة العرض", type: "toggle", default: true },
      { key: "showRating", label: "إظهار التقييم والنجوم", type: "toggle", default: true },
      { key: "showSubtitle", label: "إظهار الوصف الفرعي", type: "toggle", default: true },
      { key: "showPriceBox", label: "إظهار صندوق السعر والتوصيل", type: "toggle", default: true },
      { key: "showTrustStrip", label: "إظهار بطاقتي المعاينة والتوصيل", type: "toggle", default: true },
      { key: "showQuickCta", label: "إظهار زر الطلب السريع", type: "toggle", default: true },
    ],
  },
  {
    type: "subtitle",
    name: "الشارة والوصف الفرعي",
    icon: "Tag",
    category: "Content",
    extraFields: [{ key: "text", label: "النص الفرعي", type: "text", default: "", bindable: true }],
  },
  {
    type: "gallery",
    name: "معرض الصور وصورة الغلاف",
    icon: "Image",
    category: "Media",
    defaultSettings: {
      studioBackground: "default",
      "gallery.dotsEnabled": true,
      "gallery.dotStyle": "dots",
      "gallery.dotPosition": "overlay_bottom",
      "gallery.dotActiveColor": "#d97706",
      "gallery.dotInactiveColor": "#cbd5e1",
      "gallery.showThumbnails": true,
    },
    extraFields: [
      {
        key: "studioBackground",
        label: "خلفية الصور",
        type: "select",
        default: "default",
        options: [
          { value: "default", label: "خلفية المتجر" },
          { value: "pure_white", label: "أبيض ناصع" },
        ],
      },
      {
        key: "gallery.dotsEnabled",
        label: "تفعيل نقاط التنقل (Gallery Dots)",
        type: "toggle",
        default: true,
      },
      {
        key: "gallery.dotStyle",
        label: "شكل النقاط",
        type: "select",
        default: "dots",
        options: [
          { value: "dots", label: "دوائر كلاسيكية (Dots)" },
          { value: "pills", label: "كبسولات متمددة (Pills)" },
          { value: "bars", label: "أشرطة أفقية (Bars)" },
        ],
        showIf: { key: "gallery.dotsEnabled", equals: true },
      },
      {
        key: "gallery.dotPosition",
        label: "موضع النقاط",
        type: "select",
        default: "overlay_bottom",
        options: [
          { value: "overlay_bottom", label: "أسفل الصورة (داخل الإطار)" },
          { value: "below_stage", label: "أسفل المعرض (خارج الصورة)" },
        ],
        showIf: { key: "gallery.dotsEnabled", equals: true },
      },
      {
        key: "gallery.dotActiveColor",
        label: "لون النقطة النشطة",
        type: "color",
        default: "#d97706",
        showIf: { key: "gallery.dotsEnabled", equals: true },
      },
      {
        key: "gallery.dotInactiveColor",
        label: "لون النقاط غير النشطة",
        type: "color",
        default: "#cbd5e1",
        showIf: { key: "gallery.dotsEnabled", equals: true },
      },
      {
        key: "gallery.showThumbnails",
        label: "إظهار الصور المصغرة بالأسفل",
        type: "toggle",
        default: true,
      },
    ],
  },
  {
    type: "orderForm",
    name: "نموذج الطلب السريع",
    icon: "ShoppingCart",
    category: "E-Commerce",
    extraFields: [
      { key: "headerTitleAr", label: "عنوان الاستمارة", type: "text", default: "اطلب الآن — الدفع عند الاستلام" },
      { key: "submitButtonTextAr", label: "نص زر الإرسال", type: "text", default: "تأكيد الطلب الآن" },
      {
        key: "showCommuneOfficeNotice",
        label: "إظهار إشعار مكتب الاستلام بالبلدية",
        type: "toggle",
        default: true,
      },
    ],
  },
  {
    type: "description",
    name: "الوصف التفصيلي للمنتج",
    icon: "FileText",
    category: "Content",
    acceptsBlocks: STANDARD_CONTENT_BLOCKS,
    extraFields: [{ key: "heading", label: "عنوان الوصف", type: "text", default: "تفاصيل المنتج", bindable: true }],
  },
  {
    type: "features",
    name: "قائمة المميزات والقطع المرفقة",
    icon: "ListChecks",
    category: "Content",
    acceptsBlocks: STANDARD_CONTENT_BLOCKS,
  },
  {
    type: "specs",
    name: "جدول المواصفات المخصّص",
    icon: "Table",
    category: "E-Commerce",
  },
  {
    type: "promoBanner",
    name: "بلوكات العرض وصور الهبوط",
    icon: "Megaphone",
    category: "Content",
    acceptsBlocks: STANDARD_CONTENT_BLOCKS,
    maxBlocks: 14,
    extraFields: [
      {
        key: "countdownTextAr",
        label: "نص شريط الندرة والعد التنازلي",
        type: "text",
        default: "",
      },
    ],
  },
  {
    type: "benefits",
    name: "بطاقات الضمان ومزايا الشراء",
    icon: "ShieldCheck",
    category: "E-Commerce",
  },
  {
    type: "reviews",
    name: "آراء وتقييمات الزبائن",
    icon: "Star",
    category: "Content",
  },
  {
    type: "relatedProducts",
    name: "المنتجات المقترحة",
    icon: "Package",
    category: "E-Commerce",
    extraFields: [{ key: "collectionId", label: "تصنيف المنتجات", type: "collection_picker" }],
  },
];

export const productSectionDefinitions: ComponentDefinition[] = PRODUCT_SECTION_SPECS.map((spec) => ({
  type: spec.type,
  kind: "section",
  name: spec.name,
  icon: spec.icon,
  category: spec.category,
  ...(spec.acceptsBlocks ? { acceptsBlocks: spec.acceptsBlocks } : {}),
  ...(spec.maxBlocks !== undefined ? { maxBlocks: spec.maxBlocks } : {}),
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    ...COMMON_SECTION_DIVIDER_DEFAULTS,
    "style.backgroundColor": "transparent",
    "style.textColor": "",
    ...(spec.defaultSettings ?? {}),
  },
  schema: [
    ...(spec.extraFields ?? []),
    ...createAlignmentFields(),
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
      default: "",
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
  ],
}));
