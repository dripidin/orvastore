/**
 * ORVA Store Page Builder v2 — Schema Field Definitions & Runtime Validators
 *
 * Defines the 12 inspector control field types and reusable schema builders
 * for typography, rounded strokes (borders), badges, and box spacing.
 */

import { z } from "zod";

export type FieldType =
  | "text"
  | "richtext"
  | "number"
  | "range"
  | "color"
  | "select"
  | "toggle"
  | "image"
  | "link"
  | "collection_picker"
  | "product_picker"
  | "spacing_box";

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldShowIfCondition {
  key: string;
  equals?: unknown;
  notEquals?: unknown;
}

export interface FieldSchema {
  key: string;
  label: string;
  type: FieldType;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  unit?: "px" | "%" | "rem";
  options?: FieldOption[];
  bindable?: boolean;
  responsive?: boolean;
  showIf?: FieldShowIfCondition;
}

export const fieldTypeZod = z.enum([
  "text",
  "richtext",
  "number",
  "range",
  "color",
  "select",
  "toggle",
  "image",
  "link",
  "collection_picker",
  "product_picker",
  "spacing_box",
]);

export const fieldSchemaZod: z.ZodType<FieldSchema> = z.object({
  key: z
    .string()
    .trim()
    .min(1, "Field key must not be empty")
    .regex(/^[a-zA-Z0-9_.-]+$/, "Field key must use alphanumeric, '_', '-', or '.' characters"),
  label: z.string().trim().min(1, "Field label must not be empty"),
  type: fieldTypeZod,
  default: z.unknown().optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  step: z.number().positive().finite().optional(),
  unit: z.enum(["px", "%", "rem"]).optional(),
  options: z
    .array(
      z.object({
        value: z.string(),
        label: z.string(),
      }),
    )
    .optional(),
  bindable: z.boolean().optional(),
  responsive: z.boolean().optional(),
  showIf: z
    .object({
      key: z.string().trim().min(1),
      equals: z.unknown().optional(),
      notEquals: z.unknown().optional(),
    })
    .optional(),
});

/**
 * Reusable schema fields for opt-in rounded stroke & border customization.
 * Defaults to OFF so new blocks inherit clean borderless styling unless enabled.
 */
export function createBorderStyleFields(): FieldSchema[] {
  return [
    {
      key: "style.borderEnabled",
      label: "تفعيل الإطار (Stroke)",
      type: "toggle",
      default: false,
    },
    {
      key: "style.borderWidth",
      label: "سمك الإطار",
      type: "range",
      default: 1,
      min: 1,
      max: 8,
      step: 1,
      unit: "px",
      showIf: { key: "style.borderEnabled", equals: true },
    },
    {
      key: "style.borderStyle",
      label: "نمط الإطار",
      type: "select",
      default: "solid",
      options: [
        { value: "solid", label: "متصل" },
        { value: "dashed", label: "متقطع" },
        { value: "dotted", label: "منقّط" },
      ],
      showIf: { key: "style.borderEnabled", equals: true },
    },
    {
      key: "style.borderColor",
      label: "لون الإطار",
      type: "color",
      default: "#e2e8f0",
      showIf: { key: "style.borderEnabled", equals: true },
    },
    {
      key: "style.radius",
      label: "استدارة الزوايا",
      type: "range",
      min: 0,
      max: 48,
      step: 1,
      unit: "px",
      responsive: true,
    },
  ];
}

/**
 * Reusable schema fields for editable & styleable element badges.
 */
export function createBadgeFields(): FieldSchema[] {
  return [
    {
      key: "badge.enabled",
      label: "إظهار الشارة",
      type: "toggle",
      default: false,
    },
    {
      key: "badge.text",
      label: "نص الشارة",
      type: "text",
      default: "",
      bindable: true,
      showIf: { key: "badge.enabled", equals: true },
    },
    {
      key: "badge.shape",
      label: "شكل الشارة",
      type: "select",
      default: "pill",
      options: [
        { value: "pill", label: "كبسولة (دائري كامل)" },
        { value: "rounded", label: "حواف ناعمة" },
        { value: "square", label: "مربع" },
      ],
      showIf: { key: "badge.enabled", equals: true },
    },
    {
      key: "badge.backgroundColor",
      label: "لون خلفية الشارة",
      type: "color",
      default: "#fef3c7",
      showIf: { key: "badge.enabled", equals: true },
    },
    {
      key: "badge.textColor",
      label: "لون نص الشارة",
      type: "color",
      default: "#92400e",
      showIf: { key: "badge.enabled", equals: true },
    },
    {
      key: "badge.borderColor",
      label: "لون إطار الشارة",
      type: "color",
      default: "#fde68a",
      showIf: { key: "badge.enabled", equals: true },
    },
  ];
}

export const ALIGNMENT_OPTIONS: FieldOption[] = [
  { value: "auto", label: "تلقائي" },
  { value: "right", label: "يمين" },
  { value: "center", label: "وسط" },
  { value: "left", label: "يسار" },
];

/**
 * Reusable alignment control for every block & section (Right / Center / Left / Auto).
 */
export function createAlignmentFields(defaultAlign: "auto" | "right" | "center" | "left" = "auto"): FieldSchema[] {
  return [
    {
      key: "style.align",
      label: "المحاذاة (يمين / وسط / يسار)",
      type: "select",
      default: defaultAlign,
      responsive: true,
      options: ALIGNMENT_OPTIONS,
    },
  ];
}

/**
 * Reusable non-destructive sizing controls (leave auto unless customized).
 */
export function createSizingFields(): FieldSchema[] {
  return [
    {
      key: "style.widthMode",
      label: "العرض (Width)",
      type: "select",
      default: "auto",
      responsive: true,
      options: [
        { value: "auto", label: "تلقائي (حسب التصميم)" },
        { value: "full", label: "كامل المساحة (100%)" },
        { value: "custom", label: "عرض مخصص (px)" },
      ],
    },
    {
      key: "style.widthPx",
      label: "العرض بالبكسل",
      type: "range",
      default: 360,
      min: 120,
      max: 1200,
      step: 10,
      unit: "px",
      responsive: true,
      showIf: { key: "style.widthMode", equals: "custom" },
    },
    {
      key: "style.maxWidthPx",
      label: "أقصى عرض (0 = تلقائي)",
      type: "range",
      default: 0,
      min: 0,
      max: 1400,
      step: 20,
      unit: "px",
      responsive: true,
    },
    {
      key: "style.minHeightPx",
      label: "أدنى ارتفاع (0 = تلقائي)",
      type: "range",
      default: 0,
      min: 0,
      max: 800,
      step: 10,
      unit: "px",
      responsive: true,
    },
  ];
}

/**
 * Reusable CSS entrance and hover transition controls.
 */
export function createTransitionFields(): FieldSchema[] {
  return [
    {
      key: "style.transitionPreset",
      label: "الحركة والانتقال (Transition)",
      type: "select",
      default: "none",
      options: [
        { value: "none", label: "بدون حركة" },
        { value: "fade", label: "ظهور ناعم (Fade)" },
        { value: "slide_up", label: "انزلاق للأعلى (Slide Up)" },
        { value: "hover_lift", label: "ارتفاع عند التمرير (Hover Lift)" },
        { value: "subtle_pulse", label: "نبض خفيف (Pulse)" },
      ],
    },
    {
      key: "style.transitionDurationMs",
      label: "مدة الحركة (ms)",
      type: "range",
      default: 250,
      min: 100,
      max: 1000,
      step: 50,
      showIf: { key: "style.transitionPreset", notEquals: "none" },
    },
  ];
}

/**
 * Reusable declarative display condition field.
 */
export function createConditionFields(): FieldSchema[] {
  return [
    {
      key: "visibility.condition",
      label: "شرط الظهور (Condition)",
      type: "select",
      default: "always",
      options: [
        { value: "always", label: "دائماً ظاهر" },
        { value: "free_shipping_only", label: "عند تفعيل الشحن المجاني فقط" },
        { value: "has_discount", label: "عند وجود تخفيض في السعر فقط" },
        { value: "in_stock_only", label: "عند توفر المنتج في المخزون فقط" },
        { value: "desktop_only", label: "على الحاسوب فقط (Desktop)" },
        { value: "mobile_only", label: "على الهاتف فقط (Mobile)" },
      ],
    },
  ];
}

const DIVIDER_SHAPE_OPTIONS = [
  { value: "none", label: "بدون فاصل" },
  { value: "wave", label: "موجة ناعمة (Wave)" },
  { value: "curve", label: "قوس انسيابي (Curve)" },
  { value: "slant", label: "ميلان عصري (Slant)" },
  { value: "triangle", label: "مثلث حاد (Triangle)" },
  { value: "gradient_fade", label: "تدرج شفاف (Gradient Fade)" },
];

/**
 * Reusable top & bottom SVG section divider controls.
 */
export function createSectionDividerFields(): FieldSchema[] {
  return [
    {
      key: "divider.topShape",
      label: "شكل الفاصل العلوي",
      type: "select",
      default: "none",
      options: DIVIDER_SHAPE_OPTIONS,
    },
    {
      key: "divider.topHeightPx",
      label: "ارتفاع الفاصل العلوي",
      type: "range",
      default: 40,
      min: 16,
      max: 140,
      step: 4,
      unit: "px",
      showIf: { key: "divider.topShape", notEquals: "none" },
    },
    {
      key: "divider.topColor",
      label: "لون الفاصل العلوي",
      type: "color",
      default: "#f8fafc",
      showIf: { key: "divider.topShape", notEquals: "none" },
    },
    {
      key: "divider.topFlip",
      label: "عكس الفاصل العلوي أفقياً",
      type: "toggle",
      default: false,
      showIf: { key: "divider.topShape", notEquals: "none" },
    },
    {
      key: "divider.bottomShape",
      label: "شكل الفاصل السفلي",
      type: "select",
      default: "none",
      options: DIVIDER_SHAPE_OPTIONS,
    },
    {
      key: "divider.bottomHeightPx",
      label: "ارتفاع الفاصل السفلي",
      type: "range",
      default: 40,
      min: 16,
      max: 140,
      step: 4,
      unit: "px",
      showIf: { key: "divider.bottomShape", notEquals: "none" },
    },
    {
      key: "divider.bottomColor",
      label: "لون الفاصل السفلي",
      type: "color",
      default: "#f8fafc",
      showIf: { key: "divider.bottomShape", notEquals: "none" },
    },
    {
      key: "divider.bottomFlip",
      label: "عكس الفاصل السفلي أفقياً",
      type: "toggle",
      default: false,
      showIf: { key: "divider.bottomShape", notEquals: "none" },
    },
  ];
}

export const COMMON_NODE_MERCHANT_DEFAULTS: Record<string, unknown> = {
  "style.align": "auto",
  "style.borderEnabled": false,
  "style.borderWidth": 1,
  "style.borderStyle": "solid",
  "style.borderColor": "#e2e8f0",
  "style.widthMode": "auto",
  "style.widthPx": 360,
  "style.maxWidthPx": 0,
  "style.minHeightPx": 0,
  "style.transitionPreset": "none",
  "style.transitionDurationMs": 250,
  "visibility.condition": "always",
  "badge.enabled": false,
  "badge.text": "",
  "badge.shape": "pill",
  "badge.backgroundColor": "#fef3c7",
  "badge.textColor": "#92400e",
  "badge.borderColor": "#fde68a",
};

export const COMMON_SECTION_DIVIDER_DEFAULTS: Record<string, unknown> = {
  "divider.topShape": "none",
  "divider.topHeightPx": 40,
  "divider.topColor": "#f8fafc",
  "divider.topFlip": false,
  "divider.bottomShape": "none",
  "divider.bottomHeightPx": 40,
  "divider.bottomColor": "#f8fafc",
  "divider.bottomFlip": false,
};
