/**
 * ORVA Store — Dual WhatsApp Suite (`wa.me` Instant Links + Optional Meta WhatsApp Cloud API)
 *
 * Always free via `wa.me` templates; optionally supports automated/server-side WhatsApp Cloud API
 * messaging without locking ORVA behind any subscription gates. Scoped cleanly for EcoDrip reuse.
 */

import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";

import { normalizeAlgerianPhoneForWhatsApp } from "./whatsapp-config";

export {
  buildWhatsAppMeUrl,
  DEFAULT_WHATSAPP_SETTINGS,
  DEFAULT_WHATSAPP_TEMPLATES,
  isWhatsappCloudConfigured,
  normalizeAlgerianPhoneForWhatsApp,
  renderWhatsAppTemplate,
  sanitizeWhatsAppSettings,
  type WhatsAppMode,
  type WhatsAppSettingsConfig,
  type WhatsAppTemplateKey,
  type WhatsAppTemplateVariables,
} from "./whatsapp-config";

export interface WhatsAppCloudSendResult {
  success: boolean;
  providerMessageId?: string;
  error?: string;
  httpStatus?: number;
}

export function buildWhatsAppCloudMessagePayload(params: {
  recipient: string;
  message: string;
  templateName?: string;
  templateLanguage?: string;
  templateBodyParams?: string[];
}) {
  const cleanTemplateName = typeof params.templateName === "string" ? params.templateName.trim() : "";
  const cleanLang = (typeof params.templateLanguage === "string" ? params.templateLanguage.trim() : "") || "ar";
  const bodyParams = Array.isArray(params.templateBodyParams)
    ? params.templateBodyParams.map((val) => String(val ?? "").trim() || "—").slice(0, 8)
    : [];

  if (cleanTemplateName) {
    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: params.recipient,
      type: "template" as const,
      template: {
        name: cleanTemplateName,
        language: { code: cleanLang },
        ...(bodyParams.length > 0
          ? {
              components: [
                {
                  type: "body",
                  parameters: bodyParams.map((text) => ({ type: "text", text })),
                },
              ],
            }
          : {}),
      },
    };
  }

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: params.recipient,
    type: "text" as const,
    text: {
      preview_url: false,
      body: params.message.trim().slice(0, 1500),
    },
  };
}

export async function sendWhatsAppCloudMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  message: string;
  templateName?: string;
  templateLanguage?: string;
  templateBodyParams?: string[];
}): Promise<WhatsAppCloudSendResult> {
  const cleanId = params.phoneNumberId.replace(/[^\d]/g, "");
  if (!/^\d{6,30}$/.test(cleanId)) {
    return { success: false, error: "معرّف رقم WhatsApp Cloud غير صالح.", httpStatus: 400 };
  }
  const token = params.accessToken.trim();
  if (!token) {
    return { success: false, error: "رمز WhatsApp Cloud API غير مضبوط.", httpStatus: 400 };
  }
  const recipient = normalizeAlgerianPhoneForWhatsApp(params.toPhone);
  if (!recipient) {
    return { success: false, error: "رقم هاتف العميل غير صالح للإرسال عبر واتساب.", httpStatus: 400 };
  }

  const endpoint = `https://graph.facebook.com/v25.0/${cleanId}/messages`;
  await assertSafeExternalHttpsUrl(endpoint);

  const payload = buildWhatsAppCloudMessagePayload({
    recipient,
    message: params.message,
    templateName: params.templateName,
    templateLanguage: params.templateLanguage,
    templateBodyParams: params.templateBodyParams,
  });

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { code?: number; message?: string };
    };

    if (!res.ok) {
      const code = data.error?.code;
      let friendlyError = data.error?.message ?? `WhatsApp Cloud HTTP ${res.status}`;
      if (code === 131047) {
        friendlyError =
          "تعذر إرسال نص حر خارج نافذة الـ 24 ساعة في WhatsApp Cloud API — فعّل إرسال قالب Meta المعتمد أو استخدم رابط wa.me.";
      } else if (code === 132001) {
        friendlyError =
          "قالب Meta المحدد غير موجود أو لم يُعتمد بعد بهذا الاسم/اللغة — اضغط «تجهيز قالب التأكيد» من الإعدادات.";
      } else if (code === 190) {
        friendlyError = "انتهت صلاحية رمز WhatsApp Cloud Access Token أو أنه غير صالح.";
      }
      return {
        success: false,
        error: friendlyError,
        httpStatus: res.status,
      };
    }

    return {
      success: true,
      providerMessageId: data.messages?.[0]?.id,
      httpStatus: res.status,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "تعذر الاتصال بخدمة WhatsApp Cloud API",
      httpStatus: 502,
    };
  }
}

export async function ensureOrderConfirmationTemplate(params: {
  wabaId: string;
  accessToken: string;
  templateName?: string;
  language?: string;
  storeName?: string;
}): Promise<{ ok: boolean; status: string; templateName: string; message: string }> {
  const cleanWaba = params.wabaId.replace(/[^\d]/g, "");
  const cleanToken = params.accessToken.trim();
  const templateName = (params.templateName ?? "").trim().toLowerCase() || "order_confirmation";
  const language = (params.language ?? "").trim() || "ar";
  const storeName = (params.storeName ?? "").trim() || "ORVA Store";

  if (!/^\d{6,30}$/.test(cleanWaba) || !cleanToken) {
    return {
      ok: false,
      status: "missing_credentials",
      templateName,
      message: "معرّف WABA أو رمز WhatsApp Cloud غير متوفرين لإنشاء القالب.",
    };
  }

  const listEndpoint = `https://graph.facebook.com/v25.0/${cleanWaba}/message_templates?name=${encodeURIComponent(templateName)}`;
  await assertSafeExternalHttpsUrl(`https://graph.facebook.com/v25.0/${cleanWaba}/message_templates`);

  try {
    const existingRes = await fetch(listEndpoint, {
      headers: { Authorization: `Bearer ${cleanToken}` },
      signal: AbortSignal.timeout(8_000),
    });
    const existingJson = (await existingRes.json().catch(() => null)) as {
      data?: Array<{ name?: string; language?: string; status?: string }>;
      error?: { message?: string };
    } | null;

    if (existingRes.ok && Array.isArray(existingJson?.data)) {
      const match = existingJson.data.find((t) => t.name === templateName && t.language === language);
      if (match) {
        const statusText = String(match.status || "PENDING");
        return {
          ok: true,
          status: statusText,
          templateName,
          message:
            statusText === "APPROVED"
              ? `القالب "${templateName}" (${language}) معتمد وجاهز للإرسال التلقائي.`
              : `القالب "${templateName}" (${language}) مسجّل لدى Meta وحالته الحالية: ${statusText}.`,
        };
      }
    }

    const createEndpoint = `https://graph.facebook.com/v25.0/${cleanWaba}/message_templates`;
    await assertSafeExternalHttpsUrl(createEndpoint);
    const createRes = await fetch(createEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: templateName,
        category: "UTILITY",
        language,
        components: [
          {
            type: "BODY",
            text: `السلام عليكم {{1}}، تم تسجيل طلبيتك رقم {{2}} من متجر ${storeName} ({{3}}) بمبلغ {{4}} د.ج عند الاستلام.`,
            example: {
              body_text: [["أمين بن علي", "ORVA-1042", "باك كومبريسار و المفاتيح 4 في 1", "5450"]],
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const createJson = (await createRes.json().catch(() => null)) as {
      status?: string;
      error?: { message?: string; error_user_msg?: string };
    } | null;

    if (!createRes.ok) {
      return {
        ok: false,
        status: "error",
        templateName,
        message:
          createJson?.error?.error_user_msg ?? createJson?.error?.message ?? `تعذر إنشاء القالب (${createRes.status}).`,
      };
    }

    const createdStatus = String(createJson?.status ?? "PENDING");
    return {
      ok: true,
      status: createdStatus,
      templateName,
      message: `تم إرسال قالب "${templateName}" (${language}) للموافقة التلقائية لدى Meta (الحالة: ${createdStatus}).`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: "network_error",
      templateName,
      message: err instanceof Error ? err.message : "تعذر الاتصال بـ Meta Templates API.",
    };
  }
}

export async function revokeMetaOAuthPermissions(accessToken: string | null | undefined): Promise<boolean> {
  const token = String(accessToken ?? "").trim();
  if (!token) return false;
  const endpoint = "https://graph.facebook.com/v25.0/me/permissions";
  try {
    await assertSafeExternalHttpsUrl(endpoint);
    const res = await fetch(endpoint, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
