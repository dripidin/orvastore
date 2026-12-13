/**
 * ORVA Store Page Builder v2 — Text Block Component Definition (POC #1)
 *
 * Customizable rich text block with responsive typography, optional badge,
 * and opt-in rounded stroke (border) styling.
 */

import {
  COMMON_NODE_MERCHANT_DEFAULTS,
  createBadgeFields,
  createBorderStyleFields,
  createConditionFields,
  createSizingFields,
  createTransitionFields,
} from "../fields";
import type { ComponentDefinition } from "../registry";

export const textBlockDefinition: ComponentDefinition = {
  type: "text",
  kind: "block",
  name: "بلوك نص مخصص",
  icon: "Type",
  category: "Content",
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    content: "أضف وصفاً أو فقرة نصية مخصصة لمنتجك هنا.",
    fontSize: 16,
    align: "start",
    "style.textColor": "#0f172a",
    "style.backgroundColor": "transparent",
  },
  presets: [
    {
      id: "clean_paragraph",
      name: "فقرة نظيفة بدون إطار",
      settings: {
        content: "فقرة توضيحية بخط واضح بدون حدود خارجية.",
        fontSize: 15,
        align: "start",
        "style.borderEnabled": false,
      },
    },
    {
      id: "highlighted_note_card",
      name: "بطاقة ملاحظة بإطار دائري",
      settings: {
        content: "ضمان شامل واستبدال فوري في حال وجود أي خلل.",
        fontSize: 15,
        align: "start",
        "style.backgroundColor": "#f8fafc",
        "style.borderEnabled": true,
        "style.borderWidth": 1,
        "style.borderStyle": "solid",
        "style.borderColor": "#cbd5e1",
        "style.radius": 14,
        "badge.enabled": true,
        "badge.text": "معلومة مهمة",
        "badge.shape": "pill",
      },
    },
  ],
  schema: [
    {
      key: "content",
      label: "المحتوى النصي",
      type: "richtext",
      default: "",
      bindable: true,
    },
    {
      key: "fontSize",
      label: "حجم الخط",
      type: "range",
      default: 16,
      min: 12,
      max: 48,
      step: 1,
      unit: "px",
      responsive: true,
    },
    {
      key: "align",
      label: "المحاذاة",
      type: "select",
      default: "start",
      responsive: true,
      options: [
        { value: "start", label: "بداية السطر" },
        { value: "center", label: "وسط" },
        { value: "end", label: "نهاية السطر" },
      ],
    },
    {
      key: "style.textColor",
      label: "لون النص",
      type: "color",
      default: "#0f172a",
    },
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
