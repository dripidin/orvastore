/**
 * ORVA Store — AI Product Image Studio & Marketing Angle Engine
 *
 * Inspects uploaded product photos + metadata, suggests high-converting Algerian COD
 * visual marketing angles (including Pure White Studio background), and composes
 * commercial prompts for custom merchant ideas or Gemini image generation.
 */

export interface StudioAngleSuggestion {
  id: string;
  labelAr: string;
  badgeAr: string;
  descriptionAr: string;
  promptEn: string;
  isWhiteStudio: boolean;
}

export interface StudioAngleAnalysisResult {
  source: "gemini_vision" | "deterministic";
  detectedProductTypeAr: string;
  angles: StudioAngleSuggestion[];
  customIdeaPlaceholderAr: string;
}

export const BASE_WHITE_STUDIO_ANGLE: StudioAngleSuggestion = {
  id: "pure_white_studio",
  labelAr: "خلفية ستوديو بيضاء احترافية (#FFFFFF)",
  badgeAr: "الأكثر موثوقية للمتجر",
  descriptionAr:
    "عزل المنتج بدقة فوق خلفية بيضاء نقية مع ظل ناعم واقعي، مثالية للغلاف الرئيسي وبطاقات المتجر والمقارنة البصرية.",
  promptEn:
    "Commercial e-commerce studio photography of the exact product from the reference image on a seamless pure white (#FFFFFF) background, crisp softbox lighting, subtle natural floor contact shadow, preserve exact product colors, labels, and shape, ultra-sharp commercial catalog shot.",
  isWhiteStudio: true,
};

function cleanPlain(raw: unknown, fallback: string, maxLen = 400): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[<>]/g, "").trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

export function buildDeterministicStudioAngles(input: {
  productName?: string;
  subtitle?: string;
}): StudioAngleAnalysisResult {
  const joined = `${input.productName ?? ""} ${input.subtitle ?? ""}`.toLowerCase();
  const displayName = cleanPlain(input.productName, "المنتج", 100);

  let detectedProductTypeAr = "منتج تجاري متعدد الاستخدامات";
  let extraAngles: StudioAngleSuggestion[];

  if (/(مثقاب|مفك|ورشة|طقم|أدوات|صيانة|لحام|صاروخ|منشار|ضغط|بطارية|كوفري|صندوق)/.test(joined)) {
    detectedProductTypeAr = "عدة ومعدات الورش والصيانة";
    extraAngles = [
      {
        id: "workshop_action",
        labelAr: "استخدام عملي داخل ورشة حقيقية",
        badgeAr: "أعلى نقر في الإعلانات",
        descriptionAr: "يُظهر الأداة قيد التشغيل بيد حرفي لإبراز القوة والاعتمادية في الواقع الجزائري.",
        promptEn: `High-contrast commercial lifestyle photo of ${displayName} in active hand use inside a clean sunlit craftsman workshop, wooden and metal workbench background subtly blurred, sharp focus on the exact tool from the reference image.`,
        isWhiteStudio: false,
      },
      {
        id: "flatlay_kit",
        labelAr: "تفريغ كامل المحتويات (Unboxing Flat-Lay)",
        badgeAr: "يزيل شك المشتري",
        descriptionAr: "عرض الصندوق وكل القطع والملحقات مرتبة بزاوية علوية واضحة ليطمئن الزبون لما سيستلمه.",
        promptEn: `Top-down flat-lay studio composition showing ${displayName} opened with all included accessories and carrying case neatly arranged on a neutral light concrete studio surface, crisp studio rim lighting.`,
        isWhiteStudio: false,
      },
      {
        id: "durability_macro",
        labelAr: "لقطة مقربة للمتانة والتفاصيل",
        badgeAr: "تبرز جودة الصنع",
        descriptionAr: "إبراز معدن الأداة أو الملمس المحكم مع إضاءة جانبية احترافية.",
        promptEn: `Macro commercial product photograph highlighting build durability, textured grip, and metal finish of the exact product from reference image against a clean matte dark-slate backdrop with golden key light.`,
        isWhiteStudio: false,
      },
    ];
  } else if (/(كريم|سيروم|عطر|تجميل|بشرة|شعر|ماكياج|زيوت)/.test(joined)) {
    detectedProductTypeAr = "منتج عناية وجمال";
    extraAngles = [
      {
        id: "clean_marble_spa",
        labelAr: "حامل رخامي نظيف بإضاءة ناعمة",
        badgeAr: "مظهر فخم",
        descriptionAr: "إبراز العبوة فوق رخام فاتح مع انعكاس ضوئي ناعم يعطي ثقة وجودة.",
        promptEn: `Luxury cosmetic photography of the exact bottle from the reference image resting on pale travertine marble with soft natural window shadows, clean warm neutral backdrop, sharp label details.`,
        isWhiteStudio: false,
      },
      {
        id: "texture_and_result",
        labelAr: "لقطة مع قطرات/مكونات طبيعية",
        badgeAr: "جاذبية بصرية",
        descriptionAr: "إضافة عناصر ناعمة حول المنتج توضح نعومة التركيبة وجودتها.",
        promptEn: `Commercial beauty shot of the exact product alongside delicate natural botanical water droplets and silky texture swatch on a clean white-cream studio surface.`,
        isWhiteStudio: false,
      },
    ];
  } else if (/(ساعة|هاتف|سماعة|كاميرا|تلفاز|شاحن|إلكترون|مصباح|جهاز)/.test(joined)) {
    detectedProductTypeAr = "إلكترونيات وأجهزة ذكية";
    extraAngles = [
      {
        id: "desk_minimal_setup",
        labelAr: "لقطة على مكتب عصري مرتب",
        badgeAr: "إعلان سوشيال ميديا",
        descriptionAr: "وضع الجهاز في بيئة استخدام يومي أنيقة تسهل على الزبون تخيّل اقتنائه.",
        promptEn: `Minimalist modern lifestyle studio photo showing the exact device from the reference image on a clean oak desk setup, subtle daylight gradients, authentic tech ad aesthetic.`,
        isWhiteStudio: false,
      },
      {
        id: "feature_spotlight",
        labelAr: "بؤرة إضاءة على التفاصيل والمداخل",
        badgeAr: "توضح المزايا",
        descriptionAr: "زاوية ثلاثية الأبعاد تبرز أزرار التحكم والشاشة أو المنافذ بوضوح.",
        promptEn: `Three-quarter angled studio product photograph on crisp light-grey gradient backdrop emphasizing ports, screen clarity, and build polish of the exact item from reference image.`,
        isWhiteStudio: false,
      },
    ];
  } else {
    extraAngles = [
      {
        id: "cod_unboxing_showcase",
        labelAr: "عرض شامل جاهز للتسليم والفتح",
        badgeAr: "مناسب للإعلانات",
        descriptionAr: "صورة دعائية نظيفة تبرز حجم المنتج الحقيقي ومحتوياته بوضوح تام.",
        promptEn: `Clean lifestyle unboxing showcase of the exact product from the reference image on a modern light-wood surface with crisp daylight and authentic everyday scale context.`,
        isWhiteStudio: false,
      },
      {
        id: "social_ad_gradient",
        labelAr: "صورة إعلان احترافية بخلفية هادئة",
        badgeAr: "جاهزة لحملات Meta",
        descriptionAr: "تباين لوني مرتفع مع مساحة نظيفة أعلى الصورة مناسبة لنصوص الإعلان والعروض.",
        promptEn: `High-converting paid social ad studio image of the exact product centered with clean breathing space on top, crisp studio softbox lighting, neutral soft gradient background.`,
        isWhiteStudio: false,
      },
    ];
  }

  return {
    source: "deterministic",
    detectedProductTypeAr,
    angles: [BASE_WHITE_STUDIO_ANGLE, ...extraAngles],
    customIdeaPlaceholderAr:
      "مثال: صوّر المنتج فوق طاولة عمل نظيفة بضوء نهار مع إظهار القطع الإضافية بجانبه، أو على خلفية بيضاء مع ظل خفيف...",
  };
}

export function buildImageGenerationPrompt(params: {
  productName: string;
  angleId: string;
  customIdeaAr?: string;
  availableAngles: StudioAngleSuggestion[];
}): { promptText: string; angleUsed: StudioAngleSuggestion } {
  const cleanName = cleanPlain(params.productName, "Product", 120);
  const customIdea = cleanPlain(params.customIdeaAr, "", 500);
  const matched =
    params.availableAngles.find((a) => a.id === params.angleId) ??
    (params.angleId === "pure_white_studio" ? BASE_WHITE_STUDIO_ANGLE : params.availableAngles[0]) ??
    BASE_WHITE_STUDIO_ANGLE;

  if (customIdea) {
    return {
      angleUsed: matched,
      promptText: [
        `Edit and photograph the exact product (${cleanName}) visible in the provided reference image.`,
        "CRITICAL: Preserve the exact geometry, text, logos, colors, and proportions of the real product without distorting it.",
        matched.isWhiteStudio
          ? "Set the scene on a pure seamless #FFFFFF studio background with subtle grounded shadow."
          : `Base visual style: ${matched.promptEn}`,
        `Apply the merchant's creative marketing direction cleanly: "${customIdea}".`,
        "Do NOT add fake watermarks or illegible gibberish text.",
      ].join(" "),
    };
  }

  return {
    angleUsed: matched,
    promptText: [
      matched.promptEn,
      `Product reference name: ${cleanName}.`,
      "CRITICAL: Keep the product design 100% faithful to the attached image. Do NOT hallucinate random text or watermarks.",
    ].join(" "),
  };
}
