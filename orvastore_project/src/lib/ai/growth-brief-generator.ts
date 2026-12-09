/**
 * ORVA Store — 9:16 Social Video Motion Brief & SEO Copy Generator
 *
 * Structures vertical TikTok / Instagram Reels ad scripts & EffectCraft composition blueprints
 * (`1080x1920`, `30fps`) alongside SEO title/description tags for Algerian COD campaigns.
 */

export interface VideoGrowthBriefInput {
  productName: string;
  subtitle?: string;
  priceDzd?: number;
  freeShippingBadge?: string | null;
  highlights?: string[];
}

export interface VideoMotionBeat {
  timeRange: string;
  sceneTitle: string;
  visualDirectionAr: string;
  onScreenTextAr: string;
  voiceoverAr: string;
}

export interface VideoGrowthBriefResult {
  seoTitle: string;
  seoDescription: string;
  adHooksAr: string[];
  effectCraftPrompt: string;
  motionBeats: VideoMotionBeat[];
  usedAiEnhancement: boolean;
}

export function buildDeterministicVideoGrowthBrief(input: VideoGrowthBriefInput): VideoGrowthBriefResult {
  const title = input.productName.trim() || "باك أدوات ORVA";
  const subtitle = (input.subtitle ?? "").trim();
  const priceText =
    input.priceDzd && input.priceDzd > 0
      ? `${new Intl.NumberFormat("fr-DZ").format(Math.round(input.priceDzd))} د.ج`
      : "سعر ترويجي";
  const shippingHook = input.freeShippingBadge?.trim() || "توصيل لـ 69 ولاية والدفع عند الاستلام";
  const topHighlight = input.highlights?.[0]?.trim() || "جودة أصلية مع حق الفحص والمعاينة قبل الدفع";
  const secondHighlight = input.highlights?.[1]?.trim() || "جاهز للشحن الفوري للمنزل أو مكتب الاستلام";

  const seoTitle = `${title} — ${priceText} | ${shippingHook} | ORVA Store DZ`.slice(0, 70);
  const seoDescription =
    `${title}${subtitle ? ` — ${subtitle}` : ""}. اطلب الآن بسعر ${priceText} واستفد من ${shippingHook} وحق المعاينة يداً بيد قبل الدفع.`.slice(
      0,
      160,
    );

  const motionBeats: VideoMotionBeat[] = [
    {
      timeRange: "0.0s – 3.0s",
      sceneTitle: "Hook بصري سريع (Kinetic Headline)",
      visualDirectionAr:
        "لقطة مقربة (Close-up) للمنتج على خلفية Obsidian داكنة مع شارة ذهبية متحركة (Scale spring من 0.85 إلى 1.0) ونص Thmanyah عريض.",
      onScreenTextAr: `مازال تشري بالطريقة القديمة؟ شوف ${title}!`,
      voiceoverAr: `إذا كنت تحوّس على حاجة صحيحة تدوم معاك، شوف عرض ${title} اليوم.`,
    },
    {
      timeRange: "3.0s – 12.0s",
      sceneTitle: "استعراض المميزات والباقة",
      visualDirectionAr:
        "انزلاق سريع للبطاقات (Slide cards RTL) مع تكبير لمكونات العلبة وعرض أبرز نقطتين بالتتابع مع إضاءة Light Sweep خفيفة.",
      onScreenTextAr: `${topHighlight} • ${secondHighlight}`,
      voiceoverAr: `${topHighlight}، ومعاه ${secondHighlight}، وتفتح الطرد وتعَايْنو قبل ما تخلص سنتيم.`,
    },
    {
      timeRange: "12.0s – 18.0s",
      sceneTitle: "السعر + دعوة الطلب COD",
      visualDirectionAr:
        "ظهور كبسولة السعر (Badge) باللون الذهبي + شارة خضراء للتوصيل مع سهم متحرك يشير لأسفل نحو زر الطلب.",
      onScreenTextAr: `${priceText} فقط • ${shippingHook}`,
      voiceoverAr: `السعر راه ${priceText} برك، و${shippingHook}. اضغط اطلب الآن وسجّل رقمك.`,
    },
  ];

  const effectCraftPrompt = [
    `Vertical 9:16 (1080x1920), 30fps, duration 18s, RTL Arabic kinetic typography using Thmanyah Bold.`,
    `Scene 1 (0-3s): Dark slate background (#0F172A) with subtle grid, product hero cutout zoom-in + amber badge pill "#F59E0B".`,
    `Scene 2 (3-12s): Clean split showcase cards highlighting "${topHighlight}" and "${secondHighlight}" with crisp emerald checkmarks.`,
    `Scene 3 (12-18s): High-contrast CTA card showing "${priceText}" and "${shippingHook}" with directional CTA pulse.`,
  ].join(" ");

  return {
    seoTitle,
    seoDescription,
    adHooksAr: [
      `أخيراً متوفر في الجزائر: ${title} بسعر ${priceText} ومعاينة قبل الدفع!`,
      `${shippingHook} — لا تضيع فرصة عرض ${title} والكمية محدودة.`,
      `احمِ خدمتك بعتاد أصلي: ${topHighlight}.`,
    ],
    effectCraftPrompt,
    motionBeats,
    usedAiEnhancement: false,
  };
}
