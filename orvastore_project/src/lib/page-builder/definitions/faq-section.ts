/**
 * ORVA Store Page Builder v2 — FAQ Section & Item Definitions (POC #2)
 *
 * Proves section-level customization, repeatable child blocks (`faq_item`),
 * editable section badge, and opt-in rounded stroke border controls.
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
} from "../fields";
import type { ComponentDefinition } from "../registry";

export const faqItemBlockDefinition: ComponentDefinition = {
  type: "faq_item",
  kind: "block",
  name: "سؤال شائع",
  icon: "MessageSquareQuote",
  category: "Content",
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    question: "هل التوصيل متوفر لجميع الولايات؟",
    answer: "نعم، نوفر التوصيل السريع نحو 69 ولاية مع الدفع عند الاستلام.",
  },
  schema: [
    {
      key: "question",
      label: "السؤال",
      type: "text",
      default: "",
      bindable: true,
    },
    {
      key: "answer",
      label: "الإجابة",
      type: "richtext",
      default: "",
      bindable: true,
    },
    ...createAlignmentFields(),
    ...createBorderStyleFields(),
    ...createSizingFields(),
    ...createTransitionFields(),
    ...createConditionFields(),
    ...createBadgeFields(),
  ],
};

export const faqSectionDefinition: ComponentDefinition = {
  type: "faq",
  kind: "section",
  name: "الأسئلة الشائعة للمنتج",
  icon: "HelpCircle",
  category: "Content",
  acceptsBlocks: ["faq_item"],
  maxBlocks: 20,
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
    ...COMMON_SECTION_DIVIDER_DEFAULTS,
    heading: "الأسئلة الشائعة",
    layout: "accordion",
    "style.backgroundColor": "transparent",
    "style.textColor": "#0f172a",
    "badge.text": "إجابات سريعة",
  },
  schema: [
    {
      key: "heading",
      label: "عنوان القسم",
      type: "text",
      default: "الأسئلة الشائعة",
      bindable: true,
    },
    {
      key: "layout",
      label: "نمط العرض",
      type: "select",
      default: "accordion",
      options: [
        { value: "accordion", label: "قائمة قابلة للطي (Accordion)" },
        { value: "cards", label: "بطاقات مفتوحة" },
      ],
    },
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
  ],
};
