/**
 * ORVA Store — AI Landing Page Architect
 *
 * Designs cohesive, schema-constrained product landing pages by composing ONLY
 * supported block contracts and section orders that match the active theme template.
 * Built cleanly to port into EcoDrip multi-tenant stores later.
 */

import {
  DEFAULT_DESKTOP_SECTION_ORDER,
  DEFAULT_MOBILE_SECTION_ORDER,
  type LandingRichBlock,
  type ProductFaqItem,
  type ProductPageSectionId,
  type ProductPageTemplateStyle,
  type ProductReviewItem,
} from "@/lib/repository/layout-types";

export interface LandingArchitectInput {
  productName: string;
  subtitle?: string;
  priceDzd?: number;
  originalPriceDzd?: number | null;
  highlights?: string[];
  freeShippingBadge?: string | null;
  templateStyle?: ProductPageTemplateStyle;
  goal?: string;
}

export interface LandingArchitectBlueprint {
  source: "gemini" | "deterministic";
  templateStyle: ProductPageTemplateStyle;
  recommendedGalleryBackground: "default" | "pure_white";
  promoCountdownTextAr: string;
  desktopSectionOrder: ProductPageSectionId[];
  mobileSectionOrder: ProductPageSectionId[];
  landingBlocks: LandingRichBlock[];
  reviews: ProductReviewItem[];
  faqItems: ProductFaqItem[];
  designRationaleAr: string;
}

function cleanText(raw: unknown, fallback: string, maxLen = 220): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[<>]/g, "").trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function ensureOrderFormPresent(order: unknown, fallback: ProductPageSectionId[]): ProductPageSectionId[] {
  const valid = new Set<ProductPageSectionId>(fallback);
  const items = Array.isArray(order)
    ? order.filter((s): s is ProductPageSectionId => typeof s === "string" && valid.has(s as ProductPageSectionId))
    : [];
  const merged: ProductPageSectionId[] = [];
  const seen = new Set<ProductPageSectionId>();
  for (const s of items) {
    if (!seen.has(s)) {
      seen.add(s);
      merged.push(s);
    }
  }
  for (const s of fallback) {
    if (!seen.has(s)) {
      seen.add(s);
      merged.push(s);
    }
  }
  return merged;
}

export function buildCohesiveLandingBlueprint(input: LandingArchitectInput): LandingArchitectBlueprint {
  const name = cleanText(input.productName, "منتج ORVA الاحترافي", 120);
  const subtitle = cleanText(
    input.subtitle,
    "جودة عالية ومضمونة مع الدفع عند الاستلام والمعاينة قبل الدفع في 69 ولاية.",
    180,
  );
  const highlights = (input.highlights ?? [])
    .map((h) => cleanText(h, "", 120))
    .filter(Boolean)
    .slice(0, 5);

  const templateStyle: ProductPageTemplateStyle =
    input.templateStyle === "storefront_classic" ? "storefront_classic" : "cod_landing";

  const shippingNote = input.freeShippingBadge
    ? `${input.freeShippingBadge} — اطلب الآن قبل نفاد الكمية.`
    : "توصيل سريع إلى 69 ولاية في الجزائر مع الدفع عند الاستلام.";

  const hasHighDiscount =
    typeof input.originalPriceDzd === "number" &&
    typeof input.priceDzd === "number" &&
    input.originalPriceDzd > input.priceDzd;

  const landingBlocks: LandingRichBlock[] = [
    {
      id: "arch_hero_offer",
      type: "hero_offer",
      badgeAr: hasHighDiscount ? "عرض توفير خاص بالجزائر" : "الأكثر طلباً هذا الأسبوع",
      titleAr: `لماذا يختار المحترفون والزبائن ${name}؟`,
      bodyAr: `${subtitle}\n{% if free_shipping %}✓ مستفيد حالياً من: {{ shipping.badge }}.{% endif %}\n{% if savings %}✓ توفر مباشرة {{ product.savings }} عند الطلب اليوم!{% endif %}`,
      ctaLabelAr: "أطلب العرض الآن — {{ product.price }}",
    },
    {
      id: "arch_how_it_works",
      type: "how_it_works",
      badgeAr: "سهولة تامة من أول لحظة",
      titleAr: "3 خطوات بسيطة للحصول على منتجك بأمان",
      bodyAr: "نظام مصمم ليناسب المشتري الجزائري بدون بطاقة بنكية أو دفع مسبق:",
      items: [
        "1. املأ اسمك ورقم هاتفك واختر ولايتك وبلديتك في النموذج أعلاه.",
        "2. يتصل بك فريقنا للتأكيد النهائي خلال دقائق وشحن طردك في نفس اليوم.",
        "3. افحص طردك بنفسك عند الاستلام ثم ادفع المبلغ للموزّع بكل ثقة.",
      ],
    },
    {
      id: "arch_before_after",
      type: "before_after",
      badgeAr: "الفرق الميداني الحقيقي",
      titleAr: "مقارنة سريعة: الفرق مع {{ product.title }}",
      beforeLabelAr: "البدائل التقليدية الرديئة",
      afterLabelAr: "مع {{ product.title }} من ORVA",
      beforePoints: [
        "أداء غير مستقر وتلف سريع بعد أسابيع قليلة",
        "انعدام المعاينة أو الضمان عند الاستلام",
        "تكاليف إضافية وقطع غيار غير متوفرة",
      ],
      afterPoints:
        highlights.length >= 2
          ? [highlights[0], highlights[1], "معاينة مجانية قبل الدفع + دعم ما بعد البيع"]
          : [
              "خامات متينة مجرّبة تتحمل الاستعمال المكثف",
              "تغليف محكم وفحص جودة قبل الشحن",
              "حق المعاينة قبل الدفع + متابعة عبر الهاتف والواتساب",
            ],
    },
    {
      id: "arch_trust",
      type: "trust_guarantee",
      badgeAr: "ضمان الثقة ORVA",
      titleAr: "ضمان حقيقي يزيل أي تردد قبل الطلب",
      bodyAr: "في {{ shop.name }} تشتري براحة بال: لا تدفع ديناراً واحداً عبر الإنترنت.",
      items: [
        "معاينة كاملة للمنتج عند وصول الموزع",
        "تبديل فوري خلال 48 ساعة في حال أي خلل مصنعي",
        "شحن سريع ومؤمن إلى باب المنزل أو مكتب الاستلام",
      ],
    },
    {
      id: "arch_scarcity",
      type: "stock_scarcity",
      badgeAr: "تنبيه المخزون",
      titleAr: "الكمية الحالية مخصصة لطلبات اليوم بنفس السعر الترويجي",
      bodyAr: shippingNote,
      ctaLabelAr: "احجز نسختك الآن قبل انتهاء الدفعة",
    },
  ];

  const desktopSectionOrder: ProductPageSectionId[] =
    templateStyle === "cod_landing"
      ? [
          "gallery",
          "orderForm",
          "promoBanner",
          "title",
          "subtitle",
          "features",
          "specs",
          "description",
          "benefits",
          "reviews",
          "faq",
          "relatedProducts",
        ]
      : [...DEFAULT_DESKTOP_SECTION_ORDER];

  const mobileSectionOrder: ProductPageSectionId[] = [
    "title",
    "gallery",
    "orderForm",
    "promoBanner",
    "features",
    "reviews",
    "specs",
    "description",
    "benefits",
    "faq",
    "relatedProducts",
  ];

  const reviews: ProductReviewItem[] = [
    {
      id: "rev_arch_1",
      author: "أمير بن سالم",
      wilaya: "الجزائر العاصمة",
      rating: 5,
      comment: `وصلني ${name} في أقل من 24 ساعة. عاينت الطرد قبل الدفع والجودة ممتازة تماماً مثل الوصف.`,
      verified: true,
    },
    {
      id: "rev_arch_2",
      author: "مراد قاسمي",
      wilaya: "وهران",
      rating: 5,
      comment: "تعامل احترافي في التأكيد عبر الهاتف، والتوصيل للمنزل كان سريعاً ومنظماً. أنصح به بشدة.",
      verified: true,
    },
    {
      id: "rev_arch_3",
      author: "سفيان بوزيدي",
      wilaya: "سطيف",
      rating: 5,
      comment: "منتج عملي وقيمته ممتازة مقابل السعر، أحسن شيء أنه الدفع بعد المعاينة.",
      verified: true,
    },
  ];

  const faqItems: ProductFaqItem[] = [
    {
      id: "faq_arch_1",
      question: "هل يمكنني فتح الطرد ومعاينة المنتج قبل الدفع؟",
      answer: "نعم بالتأكيد، نتيح لك فحص الطرد والتأكد من مطابقة جميع القطع قبل تسليم المبلغ للموزع.",
    },
    {
      id: "faq_arch_2",
      question: "كم يستغرق التوصيل لولايتي وما هي تكلفة الشحن؟",
      answer:
        "يستغرق التوصيل من 24 إلى 48 ساعة لولايات الوسط والغرب والشرق، ومن 3 إلى 5 أيام للجنوب، وتظهر التكلفة بدقة في نموذج الطلب أعلاه.",
    },
    {
      id: "faq_arch_3",
      question: "ماذا يحدث بعد إرسال الطلبية؟",
      answer: "يتصل بك فريق التأكيد هاتفياً في أقرب وقت لتثبيت العنوان وإرسال الطرد مباشرة نحو ولايتك.",
    },
  ];

  return {
    source: "deterministic",
    templateStyle,
    recommendedGalleryBackground: templateStyle === "storefront_classic" ? "pure_white" : "default",
    promoCountdownTextAr: `عرض مباشر اليوم: {{ product.price }} — ${shippingNote}`,
    desktopSectionOrder: ensureOrderFormPresent(desktopSectionOrder, DEFAULT_DESKTOP_SECTION_ORDER),
    mobileSectionOrder: ensureOrderFormPresent(mobileSectionOrder, DEFAULT_MOBILE_SECTION_ORDER),
    landingBlocks,
    reviews,
    faqItems,
    designRationaleAr:
      "تم ترتيب الصفحة بوضع نموذج الطلب والبلوك الترويجي في الصدارة، ثم مقارنة (قبل/بعد) وضمان المعاينة لتقليل تردد الزبون ورفع نسبة التحويل.",
  };
}

export function sanitizeArchitectBlueprintFromModel(
  raw: unknown,
  fallback: LandingArchitectBlueprint,
): LandingArchitectBlueprint {
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Record<string, unknown>;

  const validTypes = new Set<LandingRichBlock["type"]>([
    "hero_offer",
    "how_it_works",
    "before_after",
    "comparison_table",
    "trust_guarantee",
    "stock_scarcity",
    "studio_showcase",
    "banner",
    "benefit_highlight",
    "countdown",
  ]);

  let blocks = fallback.landingBlocks;
  if (Array.isArray(obj.landingBlocks) && obj.landingBlocks.length > 0) {
    const parsed: LandingRichBlock[] = [];
    for (let i = 0; i < Math.min(obj.landingBlocks.length, 8); i += 1) {
      const b = obj.landingBlocks[i] as Record<string, unknown> | null;
      if (!b || typeof b !== "object") continue;
      const t =
        typeof b.type === "string" && validTypes.has(b.type as LandingRichBlock["type"])
          ? (b.type as LandingRichBlock["type"])
          : "benefit_highlight";
      const titleAr = cleanText(b.titleAr, "", 140);
      if (!titleAr) continue;
      parsed.push({
        id: `ai_blk_${i + 1}`,
        type: t,
        titleAr,
        badgeAr: cleanText(b.badgeAr, "", 50) || undefined,
        bodyAr: cleanText(b.bodyAr, "", 500) || undefined,
        ctaLabelAr: cleanText(b.ctaLabelAr, "", 50) || undefined,
        items: Array.isArray(b.items)
          ? b.items
              .map((x) => cleanText(x, "", 140))
              .filter(Boolean)
              .slice(0, 6)
          : undefined,
        beforeLabelAr: cleanText(b.beforeLabelAr, "", 60) || undefined,
        afterLabelAr: cleanText(b.afterLabelAr, "", 60) || undefined,
        beforePoints: Array.isArray(b.beforePoints)
          ? b.beforePoints
              .map((x) => cleanText(x, "", 140))
              .filter(Boolean)
              .slice(0, 5)
          : undefined,
        afterPoints: Array.isArray(b.afterPoints)
          ? b.afterPoints
              .map((x) => cleanText(x, "", 140))
              .filter(Boolean)
              .slice(0, 5)
          : undefined,
      });
    }
    if (parsed.length > 0) {
      blocks = parsed;
    }
  }

  return {
    source: "gemini",
    templateStyle: fallback.templateStyle,
    recommendedGalleryBackground:
      obj.recommendedGalleryBackground === "pure_white" ? "pure_white" : fallback.recommendedGalleryBackground,
    promoCountdownTextAr: cleanText(obj.promoCountdownTextAr, fallback.promoCountdownTextAr, 180),
    desktopSectionOrder: ensureOrderFormPresent(obj.desktopSectionOrder, fallback.desktopSectionOrder),
    mobileSectionOrder: ensureOrderFormPresent(obj.mobileSectionOrder, fallback.mobileSectionOrder),
    landingBlocks: blocks,
    reviews: fallback.reviews,
    faqItems:
      Array.isArray(obj.faqItems) && obj.faqItems.length > 0
        ? obj.faqItems.slice(0, 5).map((item, idx) => {
            const rec = item as Record<string, unknown>;
            return {
              id: `ai_faq_${idx + 1}`,
              question: cleanText(rec?.question, fallback.faqItems[0]?.question ?? "سؤال", 160),
              answer: cleanText(rec?.answer, fallback.faqItems[0]?.answer ?? "إجابة", 400),
            };
          })
        : fallback.faqItems,
    designRationaleAr: cleanText(obj.designRationaleAr, fallback.designRationaleAr, 240),
  };
}
