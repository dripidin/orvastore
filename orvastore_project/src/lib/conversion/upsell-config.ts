/**
 * ORVA Store — Client-Safe Upsell Configuration & Sanitizer
 *
 * Kept free of Node.js built-ins and database clients so Next.js client components
 * and shared settings stores never bundle `node:crypto` or server code.
 */

export interface UpsellSettingsConfig {
  enabled: boolean;
  headlineAr: string;
  subheadlineAr: string;
  offerPackId: string;
  offerProductName: string;
  offerPriceDzd: number;
  offerOriginalPriceDzd: number;
  offerImageUrl: string;
  ctaTextAr: string;
  expiresMinutes: number;
}

export const DEFAULT_UPSELL_SETTINGS: UpsellSettingsConfig = {
  enabled: false,
  headlineAr: "عرض حصري لمرة واحدة فقط بعد طلبك!",
  subheadlineAr: "أضف هذه الإضافة لطلبك الحالي بضغطة واحدة وبنفس مصاريف التوصيل السابقة (0 د.ج شحن إضافي).",
  offerPackId: "ORVA_UPSELL_ADDON",
  offerProductName: "حقيبة تنظيم + طقم ملحقات ورشة إضافي",
  offerPriceDzd: 1950,
  offerOriginalPriceDzd: 3200,
  offerImageUrl: "/images/orva-logo.png",
  ctaTextAr: "أضف للطلبية بضغطة واحدة الآن",
  expiresMinutes: 15,
};

function cleanPlainString(raw: unknown, fallback: string, maxLen = 200): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[<>]/g, "").trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function clampPrice(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(500_000, Math.round(n));
}

export function sanitizeUpsellSettings(
  raw: unknown,
  fallback: UpsellSettingsConfig = DEFAULT_UPSELL_SETTINGS,
): UpsellSettingsConfig {
  if (!raw || typeof raw !== "object") {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const offerPriceDzd = clampPrice(obj.offerPriceDzd, fallback.offerPriceDzd);
  const rawOrig = Number(obj.offerOriginalPriceDzd);
  const offerOriginalPriceDzd =
    Number.isFinite(rawOrig) && rawOrig > offerPriceDzd ? Math.round(rawOrig) : offerPriceDzd + 1000;
  const rawExp = Number(obj.expiresMinutes);
  const expiresMinutes =
    Number.isFinite(rawExp) && rawExp >= 5 && rawExp <= 120 ? Math.round(rawExp) : fallback.expiresMinutes;

  const packId =
    typeof obj.offerPackId === "string"
      ? obj.offerPackId
          .trim()
          .replace(/[^A-Za-z0-9_-]/g, "")
          .slice(0, 64)
      : fallback.offerPackId;

  const imageUrlRaw = typeof obj.offerImageUrl === "string" ? obj.offerImageUrl.trim() : "";
  const safeImageUrl =
    imageUrlRaw.startsWith("/") || imageUrlRaw.startsWith("https://")
      ? imageUrlRaw.slice(0, 300)
      : fallback.offerImageUrl;

  return {
    enabled: obj.enabled !== undefined ? Boolean(obj.enabled) : fallback.enabled,
    headlineAr: cleanPlainString(obj.headlineAr, fallback.headlineAr, 160),
    subheadlineAr: cleanPlainString(obj.subheadlineAr, fallback.subheadlineAr, 320),
    offerPackId: packId || fallback.offerPackId,
    offerProductName: cleanPlainString(obj.offerProductName, fallback.offerProductName, 160),
    offerPriceDzd,
    offerOriginalPriceDzd,
    offerImageUrl: safeImageUrl,
    ctaTextAr: cleanPlainString(obj.ctaTextAr, fallback.ctaTextAr, 80),
    expiresMinutes,
  };
}
