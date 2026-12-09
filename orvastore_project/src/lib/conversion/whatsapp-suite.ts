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

export async function sendWhatsAppCloudMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  message: string;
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

  const endpoint = `https://graph.facebook.com/v21.0/${cleanId}/messages`;
  await assertSafeExternalHttpsUrl(endpoint);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient,
        type: "text",
        text: {
          preview_url: false,
          body: params.message.trim().slice(0, 1500),
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        success: false,
        error: data.error?.message ?? `WhatsApp Cloud HTTP ${res.status}`,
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
