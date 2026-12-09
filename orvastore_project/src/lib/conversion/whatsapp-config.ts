/**
 * ORVA Store — Client-Safe WhatsApp Configuration, Phone Normalization & Templates
 *
 * Kept free of Node.js networking/DNS guards so client bundles and shared settings stores
 * never pull `node:dns` or `node:net`. Server Cloud API dispatch lives in `whatsapp-suite.ts`.
 */

export type WhatsAppMode = "wa_me" | "cloud_api" | "hybrid";
export type WhatsAppTemplateKey = "confirm" | "followup" | "tracking" | "abandoned";

export interface WhatsAppSettingsConfig {
  enabled: boolean;
  mode: WhatsAppMode;
  businessPhoneNumber: string;
  cloudApiEnabled: boolean;
  cloudPhoneNumberId: string;
  cloudAccessToken?: string;
  hasCloudAccessToken?: boolean;
  cloudAccessTokenMask?: string;
  autoSendOnOrderCreate: boolean;
  templates: Record<WhatsAppTemplateKey, string>;
}

export const DEFAULT_WHATSAPP_TEMPLATES: Record<WhatsAppTemplateKey, string> = {
  confirm:
    "السلام عليكم {customerName}، شكراً لطلبك من متجر ORVA!\nرقم الطلبية: {orderId}\nالمنتج: {productName}\nالمبلغ عند الاستلام: {totalDzd} د.ج ({wilayaName}).\nيرجى تأكيد أن المعلومات صحيحة لنشحن طردك اليوم.",
  followup:
    "مرحباً {customerName}، حاولنا الاتصال بك بخصوص طلبيتك رقم {orderId} ({productName}). متى يناسبك استلام المكالمة أو التوصيل لولاية {wilayaName}؟",
  tracking:
    "مرحباً {customerName}، تم إرسال طردك رقم {orderId} نحو {wilayaName}!\nرمز التتبع: {trackingCode}\nالمبلغ عند الاستلام: {totalDzd} د.ج.",
  abandoned:
    "السلام عليكم {customerName}، لاحظنا أنك لم تكمل طلب {productName} في متجر ORVA. هل تحتاج مساعدة أو ترغب في تأكيد الطلب الآن مع الدفع عند الاستلام؟",
};

export const DEFAULT_WHATSAPP_SETTINGS: WhatsAppSettingsConfig = {
  enabled: true,
  mode: "hybrid",
  businessPhoneNumber: "213798282495",
  cloudApiEnabled: false,
  cloudPhoneNumberId: "",
  cloudAccessToken: "",
  hasCloudAccessToken: false,
  cloudAccessTokenMask: "",
  autoSendOnOrderCreate: false,
  templates: { ...DEFAULT_WHATSAPP_TEMPLATES },
};

function cleanTemplateText(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code === 10 || code === 13 || (code >= 32 && code !== 127);
    })
    .join("")
    .trim();
  return cleaned ? cleaned.slice(0, 1200) : fallback;
}

export function normalizeAlgerianPhoneForWhatsApp(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  let digits = rawPhone.replace(/[^\d]/g, "");
  if (digits.startsWith("00213")) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("0") && digits.length === 10) {
    digits = `213${digits.slice(1)}`;
  } else if (digits.length === 9 && /^[567]/.test(digits)) {
    digits = `213${digits}`;
  }
  if (/^213[567]\d{8}$/.test(digits)) {
    return digits;
  }
  return null;
}

export function sanitizeWhatsAppSettings(
  raw: unknown,
  fallback: WhatsAppSettingsConfig = DEFAULT_WHATSAPP_SETTINGS,
): WhatsAppSettingsConfig {
  if (!raw || typeof raw !== "object") {
    return {
      ...fallback,
      templates: { ...fallback.templates },
    };
  }
  const obj = raw as Record<string, unknown>;
  const modeRaw = typeof obj.mode === "string" ? obj.mode.trim() : fallback.mode;
  let mode: WhatsAppMode = fallback.mode;
  if (modeRaw === "wa_me" || modeRaw === "cloud_api" || modeRaw === "hybrid") {
    mode = modeRaw;
  }

  const businessDigits = String(obj.businessPhoneNumber ?? fallback.businessPhoneNumber)
    .replace(/[^\d]/g, "")
    .slice(0, 18);
  const cloudPhoneNumberId = String(obj.cloudPhoneNumberId ?? fallback.cloudPhoneNumberId)
    .replace(/[^\d]/g, "")
    .slice(0, 32);

  const rawTemplates =
    obj.templates && typeof obj.templates === "object" ? (obj.templates as Record<string, unknown>) : {};

  return {
    enabled: obj.enabled !== undefined ? Boolean(obj.enabled) : fallback.enabled,
    mode,
    businessPhoneNumber: businessDigits || fallback.businessPhoneNumber,
    cloudApiEnabled: obj.cloudApiEnabled !== undefined ? Boolean(obj.cloudApiEnabled) : fallback.cloudApiEnabled,
    cloudPhoneNumberId,
    cloudAccessToken:
      typeof obj.cloudAccessToken === "string" ? obj.cloudAccessToken.trim() : fallback.cloudAccessToken,
    hasCloudAccessToken: Boolean(
      typeof obj.cloudAccessToken === "string" ? obj.cloudAccessToken.trim() : fallback.hasCloudAccessToken,
    ),
    cloudAccessTokenMask:
      typeof obj.cloudAccessTokenMask === "string" ? obj.cloudAccessTokenMask : fallback.cloudAccessTokenMask,
    autoSendOnOrderCreate:
      obj.autoSendOnOrderCreate !== undefined ? Boolean(obj.autoSendOnOrderCreate) : fallback.autoSendOnOrderCreate,
    templates: {
      confirm: cleanTemplateText(rawTemplates.confirm, fallback.templates.confirm),
      followup: cleanTemplateText(rawTemplates.followup, fallback.templates.followup),
      tracking: cleanTemplateText(rawTemplates.tracking, fallback.templates.tracking),
      abandoned: cleanTemplateText(rawTemplates.abandoned, fallback.templates.abandoned),
    },
  };
}

export interface WhatsAppTemplateVariables {
  customerName?: string;
  orderId?: string;
  productName?: string;
  totalDzd?: number | string;
  wilayaName?: string;
  trackingCode?: string;
}

export function renderWhatsAppTemplate(template: string, vars: WhatsAppTemplateVariables): string {
  const formattedTotal =
    typeof vars.totalDzd === "number"
      ? new Intl.NumberFormat("fr-DZ").format(Math.round(vars.totalDzd))
      : String(vars.totalDzd ?? "—");

  return template
    .replaceAll("{customerName}", (vars.customerName ?? "عميلنا الكريم").trim() || "عميلنا الكريم")
    .replaceAll("{orderId}", (vars.orderId ?? "").trim() || "—")
    .replaceAll("{productName}", (vars.productName ?? "").trim() || "منتج ORVA")
    .replaceAll("{totalDzd}", formattedTotal)
    .replaceAll("{wilayaName}", (vars.wilayaName ?? "").trim() || "ولايتك")
    .replaceAll("{trackingCode}", (vars.trackingCode ?? "").trim() || "قيد التجهيز");
}

export function buildWhatsAppMeUrl(params: { phone: string; message: string }): string | null {
  const normalized = normalizeAlgerianPhoneForWhatsApp(params.phone);
  if (!normalized) return null;
  const cleanMessage = params.message.trim().slice(0, 1500);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(cleanMessage)}`;
}
