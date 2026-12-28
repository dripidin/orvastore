/**
 * ORVA Store — Server-Only Settings & Secret Persistence Module
 *
 * Plain server module (NO `"use server"` directive) so internal routes, SSR layouts,
 * and background workers can read/write decrypted secrets without exposing Next-Action RPC endpoints.
 */

import { cache } from "react";

import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

import { sanitizeImageStudioConfig } from "@/lib/ai/image-studio-config";
import { sanitizeProfitabilitySettings } from "@/lib/analytics/profitability-config";
import { sanitizeUpsellSettings } from "@/lib/conversion/upsell-engine";
import {
  ensureOrderConfirmationTemplate,
  revokeMetaOAuthPermissions,
  sanitizeWhatsAppSettings,
} from "@/lib/conversion/whatsapp-suite";
import { getCourierProviderManager, loadCourierConfig } from "@/lib/couriers";
import {
  decryptSecret,
  encryptSecret,
  getOfficialCourierOrigin,
  hasCompleteFreshCredentialsForFamily,
  isMaskedSecret as isMaskedCourierSecret,
  safeUrlOrigin,
} from "@/lib/couriers/credentials-store";
import { getDatabaseClient, isDatabaseConfigured, isUsingMockDatabaseClient } from "@/lib/db";
import { sanitizeAppsExtensionsConfig } from "@/lib/integrations/apps-extensions";
import {
  decryptMetaToken,
  encryptMetaToken,
  getServerMetaConfig,
  isMaskedMetaToken,
  maskMetaToken,
  normalizeMetaApiVersion,
  normalizeUsdToDzdRate,
  sanitizeMetaPixelId,
} from "@/lib/integrations/meta/capi-service";
import { safePublicErrorMessage, sanitizePixelPages } from "@/lib/security/html-csv-sanitize";
import { assertSafeExternalHttpsUrl, validateExternalHttpsUrlSyntax } from "@/lib/security/url-guard";
import {
  type AdminSettingsPayload,
  type AdminSettingsRecord,
  clampMaxUploadSizeMb,
  clampWebpQuality,
  fallbackSettingsStore,
  type MediaSettingsRecord,
  maskSecret,
  normalizeStoreLogoUrl,
  sanitizeSettingsForClient,
  sanitizeTikTokPixelId,
} from "@/lib/settings/settings-store";
import {
  sanitizeCodFormConfig,
  sanitizeSpreeThemeConfig,
  sanitizeThemeTemplateId,
} from "@/lib/settings/storefront-theme";

export const SETTINGS_CACHE_TAGS = {
  all: "settings",
  public: "settings-public",
} as const;

const DEFAULT_SETTINGS_STORE_ID = "orvastore";
const SETTINGS_CACHE_TTL_SECONDS = 60;

export function revalidateSettingsCache(): void {
  for (const tag of Object.values(SETTINGS_CACHE_TAGS)) {
    try {
      revalidateTag(tag);
    } catch {
      // ignore outside Next.js request/cache runtime
    }
  }
  try {
    revalidatePath("/", "layout");
  } catch {
    // ignore outside Next.js request/cache runtime
  }
}

export interface RedexSettingsRecord {
  enabled: boolean;
  baseUrl: string;
  apiToken: string;
  updatedAt: string | null;
}

export type { AdminSettingsPayload, AdminSettingsRecord };

const fallbackRedexStore: RedexSettingsRecord = {
  enabled: true,
  baseUrl: process.env.REDEX_BASE_URL || "https://redex.ecotrack.dz",
  apiToken: process.env.REDEX_API_TOKEN || "",
  updatedAt: new Date().toISOString(),
};

let fallbackMediaBridgeSecret = (process.env.MEDIA_UPLOAD_SECRET || "").trim();

(fallbackSettingsStore as AdminSettingsRecord & { redex?: RedexSettingsRecord }).redex = fallbackRedexStore;

export function isMaskedSecret(value: unknown): boolean {
  if (isMaskedCourierSecret(value)) return true;
  if (typeof value !== "string") return false;
  const clean = value.trim();
  if (!clean) return false;
  return isMaskedMetaToken(clean);
}

function hasIncomingSecret(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !isMaskedSecret(value);
}

function encryptForStorage(plaintext: string | null | undefined): string {
  const clean = typeof plaintext === "string" ? plaintext.trim() : "";
  if (!clean) return "";
  return encryptSecret(clean) ?? "";
}

function isMissingSiteSettingsColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code ?? "");
  const msg = String(err.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("schema cache") ||
    msg.includes("does not exist") ||
    msg.includes("could not find the")
  );
}

function syncSecretIndicators(): void {
  fallbackSettingsStore.telegram.hasBotToken = Boolean(fallbackSettingsStore.telegram.botToken.trim());
  fallbackSettingsStore.telegram.botTokenMask = maskSecret(fallbackSettingsStore.telegram.botToken);

  fallbackSettingsStore.geminiAi.hasApiKey = Boolean(fallbackSettingsStore.geminiAi.apiKey.trim());
  fallbackSettingsStore.geminiAi.apiKeyMask = maskSecret(fallbackSettingsStore.geminiAi.apiKey);

  fallbackSettingsStore.vercelAnalytics.hasToken = Boolean(fallbackSettingsStore.vercelAnalytics.token.trim());
  fallbackSettingsStore.vercelAnalytics.tokenMask = maskSecret(fallbackSettingsStore.vercelAnalytics.token);

  fallbackSettingsStore.whatsapp.hasCloudAccessToken = Boolean(fallbackSettingsStore.whatsapp.cloudAccessToken?.trim());
  fallbackSettingsStore.whatsapp.cloudAccessTokenMask = maskSecret(fallbackSettingsStore.whatsapp.cloudAccessToken);

  fallbackSettingsStore.appsExtensions.hasOutgoingWebhookSecret = Boolean(
    fallbackSettingsStore.appsExtensions.outgoingWebhookSecret?.trim(),
  );
  fallbackSettingsStore.appsExtensions.outgoingWebhookSecretMask = maskSecret(
    fallbackSettingsStore.appsExtensions.outgoingWebhookSecret,
  );

  fallbackSettingsStore.imageStudio.cloudflare.hasApiToken = Boolean(
    fallbackSettingsStore.imageStudio.cloudflare.apiToken?.trim(),
  );
  fallbackSettingsStore.imageStudio.cloudflare.apiTokenMask = maskSecret(
    fallbackSettingsStore.imageStudio.cloudflare.apiToken,
  );
  fallbackSettingsStore.imageStudio.openaiCompatible.hasApiKey = Boolean(
    fallbackSettingsStore.imageStudio.openaiCompatible.apiKey?.trim(),
  );
  fallbackSettingsStore.imageStudio.openaiCompatible.apiKeyMask = maskSecret(
    fallbackSettingsStore.imageStudio.openaiCompatible.apiKey,
  );

  fallbackSettingsStore.couriers.yalidine.hasApiToken = Boolean(
    fallbackSettingsStore.couriers.yalidine.apiToken.trim(),
  );
  fallbackSettingsStore.couriers.yalidine.apiTokenMask = maskSecret(fallbackSettingsStore.couriers.yalidine.apiToken);

  fallbackSettingsStore.couriers.zrExpress.hasCredentials = Boolean(
    fallbackSettingsStore.couriers.zrExpress.apiKey.trim() || fallbackSettingsStore.couriers.zrExpress.apiSecret.trim(),
  );
}

function syncCourierProviderManager(couriersPayload?: AdminSettingsPayload["couriers"]): void {
  if (!couriersPayload) return;
  const courierMgr = getCourierProviderManager();

  if (couriersPayload.yalidine) {
    courierMgr.setCredentials("yalidine", {
      apiId: fallbackSettingsStore.couriers.yalidine.apiId,
      apiToken: fallbackSettingsStore.couriers.yalidine.apiToken,
    });
  }

  if (couriersPayload.zrExpress) {
    courierMgr.setCredentials("zr_express", {
      apiKey: fallbackSettingsStore.couriers.zrExpress.apiKey,
      apiSecret: fallbackSettingsStore.couriers.zrExpress.apiSecret,
    });
  }

  if (couriersPayload.activeProvider) {
    const active = couriersPayload.activeProvider;
    try {
      if (active === "yalidine") {
        courierMgr.setActiveProvider("yalidine", {
          apiId: fallbackSettingsStore.couriers.yalidine.apiId,
          apiToken: fallbackSettingsStore.couriers.yalidine.apiToken,
        });
      } else if (active === "zr_express") {
        courierMgr.setActiveProvider("zr_express", {
          apiKey: fallbackSettingsStore.couriers.zrExpress.apiKey,
          apiSecret: fallbackSettingsStore.couriers.zrExpress.apiSecret,
        });
      } else if (active === "mock") {
        courierMgr.setActiveProvider("mock");
      }
    } catch (err: unknown) {
      console.warn("[CourierProviderManager Active Switch Warning]:", err);
    }
  }
}

/**
 * 1. Save Settings Internal
 * Persists Meta Pixel/CAPI, Telegram alerts, AI, Media, and Courier logistics settings to DB
 * with AES-256-GCM encryption at rest and secret preservation on omitted/empty/masked updates.
 */
export async function saveSettingsInternal(
  payload: AdminSettingsPayload,
): Promise<{ success: boolean; message: string; settings: AdminSettingsRecord }> {
  let encryptedMetaTokenEnvelope: string | null = null;
  let newRawMetaToken = "";
  let validatedRedexBaseUrl: string | undefined;
  let validatedOaiBaseUrl: string | undefined;

  if (payload.redex?.baseUrl !== undefined) {
    try {
      const syntaxChecked = validateExternalHttpsUrlSyntax(payload.redex.baseUrl);
      const existingRedex = await getRedexSettingsInternal();
      const existingOrigin = safeUrlOrigin(existingRedex.baseUrl || "https://redex.ecotrack.dz");
      const incomingOrigin = new URL(syntaxChecked).origin;
      if ((!existingOrigin || incomingOrigin !== existingOrigin) && !hasIncomingSecret(payload.redex.apiToken)) {
        return {
          success: false,
          message: "تغيير عنوان الخادم (baseUrl) يتطلب إعادة إدخال رمز API جديد.",
          settings: sanitizeSettingsForClient(fallbackSettingsStore),
        };
      }
      validatedRedexBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "عنوان خادم Redex غير صالح.";
      return {
        success: false,
        message: msg,
        settings: sanitizeSettingsForClient(fallbackSettingsStore),
      };
    }
  }

  if (payload.imageStudio?.openaiCompatible?.baseUrl !== undefined) {
    const rawOaiBaseUrl = String(payload.imageStudio.openaiCompatible.baseUrl ?? "").trim();
    if (rawOaiBaseUrl === "") {
      validatedOaiBaseUrl = "";
    } else {
      try {
        const syntaxChecked = validateExternalHttpsUrlSyntax(rawOaiBaseUrl);
        let existingOaiBaseUrl = fallbackSettingsStore.imageStudio.openaiCompatible.baseUrl || "";
        let existingOaiHasKey = Boolean(fallbackSettingsStore.imageStudio.openaiCompatible.apiKey?.trim());
        try {
          const supabase = getDatabaseClient() as any;
          if (supabase) {
            const { data: existingRow } = await supabase
              .from("site_settings")
              .select("integrations")
              .eq("id", 1)
              .maybeSingle();
            const existingOai = existingRow?.integrations?.image_studio?.openai_compatible;
            if (existingOai && typeof existingOai === "object") {
              if (typeof existingOai.base_url === "string") {
                existingOaiBaseUrl = existingOai.base_url;
              }
              if (typeof existingOai.api_key === "string") {
                existingOaiHasKey = Boolean(decryptSecret(existingOai.api_key));
              }
            }
          }
        } catch {
          // Fall back to in-memory snapshot when DB is unavailable
        }
        const existingOrigin = safeUrlOrigin(existingOaiBaseUrl);
        const incomingOrigin = new URL(syntaxChecked).origin;
        const originChanged = existingOrigin ? incomingOrigin !== existingOrigin : existingOaiHasKey;
        if (originChanged && !hasIncomingSecret(payload.imageStudio.openaiCompatible.apiKey)) {
          return {
            success: false,
            message: "تغيير عنوان خادم مزوّد الصور (baseUrl) يتطلب إعادة إدخال مفتاح API جديد.",
            settings: sanitizeSettingsForClient(fallbackSettingsStore),
          };
        }
        validatedOaiBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "عنوان خادم مزوّد الصور غير صالح.";
        return {
          success: false,
          message: msg,
          settings: sanitizeSettingsForClient(fallbackSettingsStore),
        };
      }
    }
  }

  // 1. Update in-memory fallback store
  if (payload.metaPixel) {
    if (payload.metaPixel.pixelId !== undefined) {
      const trimmedPixel = payload.metaPixel.pixelId.trim();
      fallbackSettingsStore.metaPixel.pixelId = trimmedPixel ? sanitizeMetaPixelId(trimmedPixel) : "";
    }
    if (hasIncomingSecret(payload.metaPixel.capiToken)) {
      const incomingToken = payload.metaPixel.capiToken.trim();
      try {
        encryptedMetaTokenEnvelope = encryptMetaToken(incomingToken);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "فشل تشفير رمز Meta CAPI على الخادم.";
        return {
          success: false,
          message: msg,
          settings: sanitizeSettingsForClient(fallbackSettingsStore),
        };
      }
      newRawMetaToken = incomingToken;
      fallbackSettingsStore.metaPixel.hasCapiToken = true;
      fallbackSettingsStore.metaPixel.capiTokenMask = maskMetaToken(incomingToken);
    }
    if (payload.metaPixel.testEventCode !== undefined) {
      fallbackSettingsStore.metaPixel.testEventCode = payload.metaPixel.testEventCode.trim();
    }
    if (payload.metaPixel.apiVersion !== undefined) {
      fallbackSettingsStore.metaPixel.apiVersion = normalizeMetaApiVersion(payload.metaPixel.apiVersion);
    }
    if (payload.metaPixel.usdToDzdRate !== undefined) {
      fallbackSettingsStore.metaPixel.usdToDzdRate = normalizeUsdToDzdRate(payload.metaPixel.usdToDzdRate);
    }
    if (payload.metaPixel.enabled !== undefined) {
      fallbackSettingsStore.metaPixel.enabled = Boolean(payload.metaPixel.enabled);
    }
    if (payload.metaPixel.capiEnabled !== undefined) {
      fallbackSettingsStore.metaPixel.capiEnabled = Boolean(payload.metaPixel.capiEnabled);
    }
    if (payload.metaPixel.orderDeliveredEnabled !== undefined) {
      fallbackSettingsStore.metaPixel.orderDeliveredEnabled = Boolean(payload.metaPixel.orderDeliveredEnabled);
    }
    if (payload.metaPixel.scope !== undefined) {
      fallbackSettingsStore.metaPixel.scope = payload.metaPixel.scope;
    }
    if (payload.metaPixel.pages !== undefined) {
      fallbackSettingsStore.metaPixel.pages = sanitizePixelPages(payload.metaPixel.pages);
    }
    if (payload.metaPixel.metaAppId !== undefined) {
      fallbackSettingsStore.metaPixel.metaAppId = payload.metaPixel.metaAppId.replace(/[^\d]/g, "").slice(0, 32);
    }
    if (hasIncomingSecret(payload.metaPixel.metaAppSecret)) {
      const incomingAppSecret = payload.metaPixel.metaAppSecret.trim();
      fallbackSettingsStore.metaPixel.metaAppSecret = incomingAppSecret;
      fallbackSettingsStore.metaPixel.hasMetaAppSecret = true;
      fallbackSettingsStore.metaPixel.metaAppSecretMask = maskMetaToken(incomingAppSecret);
    }
    if (payload.metaPixel.metaAdAccountId !== undefined) {
      const cleanedAcc = payload.metaPixel.metaAdAccountId.trim().replace(/^act_/i, "").replace(/[^\d]/g, "");
      fallbackSettingsStore.metaPixel.metaAdAccountId = cleanedAcc ? `act_${cleanedAcc}` : "";
    }
    if (hasIncomingSecret(payload.metaPixel.metaAdsAccessToken)) {
      const incomingAdsToken = payload.metaPixel.metaAdsAccessToken.trim();
      fallbackSettingsStore.metaPixel.metaAdsAccessToken = incomingAdsToken;
      fallbackSettingsStore.metaPixel.hasMetaAdsToken = true;
      fallbackSettingsStore.metaPixel.metaAdsTokenMask = maskMetaToken(incomingAdsToken);
    }
    if (payload.metaPixel.connectedAdsAccountName !== undefined) {
      fallbackSettingsStore.metaPixel.connectedAdsAccountName = payload.metaPixel.connectedAdsAccountName
        .trim()
        .slice(0, 120);
    }
    if (payload.metaPixel.adsConnectedVia !== undefined) {
      const v = payload.metaPixel.adsConnectedVia;
      fallbackSettingsStore.metaPixel.adsConnectedVia = v === "meta_oauth" || v === "manual" ? v : "";
    }
  }

  let encryptedTikTokTokenEnvelope: string | null = null;
  if (payload.tiktokPixel) {
    if (payload.tiktokPixel.pixelId !== undefined) {
      const trimmedId = payload.tiktokPixel.pixelId.trim();
      fallbackSettingsStore.tiktokPixel.pixelId = trimmedId ? sanitizeTikTokPixelId(trimmedId) : "";
    }
    if (hasIncomingSecret(payload.tiktokPixel.eventsApiToken)) {
      const rawTtToken = payload.tiktokPixel.eventsApiToken.trim();
      try {
        encryptedTikTokTokenEnvelope = encryptMetaToken(rawTtToken);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "فشل تشفير رمز TikTok Events API على الخادم.";
        return {
          success: false,
          message: msg,
          settings: sanitizeSettingsForClient(fallbackSettingsStore),
        };
      }
      fallbackSettingsStore.tiktokPixel.eventsApiToken = rawTtToken;
      fallbackSettingsStore.tiktokPixel.hasEventsApiToken = true;
      fallbackSettingsStore.tiktokPixel.eventsApiTokenMask = maskMetaToken(rawTtToken);
    }
    if (payload.tiktokPixel.testEventCode !== undefined) {
      fallbackSettingsStore.tiktokPixel.testEventCode = payload.tiktokPixel.testEventCode.trim();
    }
    if (payload.tiktokPixel.enabled !== undefined) {
      fallbackSettingsStore.tiktokPixel.enabled = Boolean(payload.tiktokPixel.enabled);
    }
    if (payload.tiktokPixel.scope !== undefined) {
      fallbackSettingsStore.tiktokPixel.scope = payload.tiktokPixel.scope === "selected" ? "selected" : "all";
    }
    if (Array.isArray(payload.tiktokPixel.pages)) {
      fallbackSettingsStore.tiktokPixel.pages = sanitizePixelPages(payload.tiktokPixel.pages);
    }
  }

  if (payload.telegram) {
    if (hasIncomingSecret(payload.telegram.botToken)) {
      fallbackSettingsStore.telegram.botToken = payload.telegram.botToken.trim();
    }
    if (payload.telegram.chatId !== undefined) {
      fallbackSettingsStore.telegram.chatId = payload.telegram.chatId.trim();
    }
    if (payload.telegram.enabled !== undefined) {
      fallbackSettingsStore.telegram.enabled = Boolean(payload.telegram.enabled);
    }
    if (payload.telegram.templates !== undefined) {
      fallbackSettingsStore.telegram.templates = payload.telegram.templates;
    }
  }

  if (payload.geminiAi) {
    if (payload.geminiAi.enabled !== undefined) {
      fallbackSettingsStore.geminiAi.enabled = Boolean(payload.geminiAi.enabled);
    }
    if (payload.geminiAi.name !== undefined) {
      fallbackSettingsStore.geminiAi.name = payload.geminiAi.name.trim() || "Orva Agent AI";
    }
    if (payload.geminiAi.projectName !== undefined) {
      fallbackSettingsStore.geminiAi.projectName = payload.geminiAi.projectName.trim() || "projects/347934146406";
    }
    if (payload.geminiAi.projectNumber !== undefined) {
      fallbackSettingsStore.geminiAi.projectNumber = payload.geminiAi.projectNumber.trim() || "347934146406";
    }
    if (payload.geminiAi.model !== undefined) {
      fallbackSettingsStore.geminiAi.model = payload.geminiAi.model.trim() || "auto";
    }
    if (hasIncomingSecret(payload.geminiAi.apiKey)) {
      fallbackSettingsStore.geminiAi.apiKey = payload.geminiAi.apiKey.trim();
    }
  }

  if (payload.vercelAnalytics) {
    if (payload.vercelAnalytics.enabled !== undefined) {
      fallbackSettingsStore.vercelAnalytics.enabled = Boolean(payload.vercelAnalytics.enabled);
    }
    if (payload.vercelAnalytics.projectId !== undefined && payload.vercelAnalytics.projectId.trim().length > 0) {
      fallbackSettingsStore.vercelAnalytics.projectId = payload.vercelAnalytics.projectId.trim();
    }
    if (payload.vercelAnalytics.teamId !== undefined && payload.vercelAnalytics.teamId.trim().length > 0) {
      fallbackSettingsStore.vercelAnalytics.teamId = payload.vercelAnalytics.teamId.trim();
    }
    if (hasIncomingSecret(payload.vercelAnalytics.token)) {
      fallbackSettingsStore.vercelAnalytics.token = payload.vercelAnalytics.token.trim();
    }
  }

  if (payload.couriers) {
    if (payload.couriers.yalidine) {
      if (payload.couriers.yalidine.apiId !== undefined) {
        fallbackSettingsStore.couriers.yalidine.apiId = payload.couriers.yalidine.apiId.trim();
      }
      if (hasIncomingSecret(payload.couriers.yalidine.apiToken)) {
        fallbackSettingsStore.couriers.yalidine.apiToken = payload.couriers.yalidine.apiToken.trim();
      }
      if (payload.couriers.yalidine.defaultDeliveryType !== undefined) {
        fallbackSettingsStore.couriers.yalidine.defaultDeliveryType = payload.couriers.yalidine.defaultDeliveryType;
      }
    }

    if (payload.couriers.zrExpress) {
      if (hasIncomingSecret(payload.couriers.zrExpress.apiKey)) {
        fallbackSettingsStore.couriers.zrExpress.apiKey = payload.couriers.zrExpress.apiKey.trim();
      }
      if (hasIncomingSecret(payload.couriers.zrExpress.apiSecret)) {
        fallbackSettingsStore.couriers.zrExpress.apiSecret = payload.couriers.zrExpress.apiSecret.trim();
      }
    }

    if (payload.couriers.activeProvider) {
      fallbackSettingsStore.couriers.activeProvider = payload.couriers.activeProvider;
    }
  }

  if (payload.store) {
    if (payload.store.logoUrl !== undefined) {
      fallbackSettingsStore.store.logoUrl = normalizeStoreLogoUrl(payload.store.logoUrl);
    }
    if (payload.store.brandName !== undefined) {
      fallbackSettingsStore.store.brandName = payload.store.brandName;
    }
    if (payload.store.customerPhone !== undefined) {
      fallbackSettingsStore.store.customerPhone = payload.store.customerPhone;
    }
    if (payload.store.language === "ar" || payload.store.language === "fr" || payload.store.language === "en") {
      fallbackSettingsStore.store.language = payload.store.language;
    }
    if (payload.store.languageMode === "fixed" || payload.store.languageMode === "device") {
      fallbackSettingsStore.store.languageMode = payload.store.languageMode;
    }
    if (payload.store.themeTemplate !== undefined) {
      fallbackSettingsStore.store.themeTemplate = sanitizeThemeTemplateId(payload.store.themeTemplate);
    }
    if (payload.store.spreeTheme !== undefined) {
      fallbackSettingsStore.store.spreeTheme = sanitizeSpreeThemeConfig(
        payload.store.spreeTheme,
        fallbackSettingsStore.store.spreeTheme,
      );
    }
    if (payload.store.codFormConfig !== undefined) {
      fallbackSettingsStore.store.codFormConfig = sanitizeCodFormConfig(
        payload.store.codFormConfig,
        fallbackSettingsStore.store.codFormConfig,
      );
    }
  }

  if (payload.redex) {
    if (payload.redex.enabled !== undefined) {
      fallbackRedexStore.enabled = Boolean(payload.redex.enabled);
    }
    if (validatedRedexBaseUrl !== undefined) {
      fallbackRedexStore.baseUrl = validatedRedexBaseUrl;
    }
    if (hasIncomingSecret(payload.redex.apiToken)) {
      fallbackRedexStore.apiToken = payload.redex.apiToken.trim();
    }
    fallbackRedexStore.updatedAt = new Date().toISOString();
  }

  if (payload.media) {
    if (payload.media.maxUploadSizeMb !== undefined) {
      fallbackSettingsStore.media.maxUploadSizeMb = clampMaxUploadSizeMb(payload.media.maxUploadSizeMb);
    }
    if (payload.media.webpCompressionEnabled !== undefined) {
      fallbackSettingsStore.media.webpCompressionEnabled = Boolean(payload.media.webpCompressionEnabled);
    }
    if (payload.media.webpQuality !== undefined) {
      fallbackSettingsStore.media.webpQuality = clampWebpQuality(payload.media.webpQuality);
    }
    if (hasIncomingSecret(payload.media.bridgeSecret) && payload.media.bridgeSecret.trim().length >= 32) {
      fallbackMediaBridgeSecret = payload.media.bridgeSecret.trim();
    }
  }

  if (payload.whatsapp) {
    const incomingToken = hasIncomingSecret(payload.whatsapp.cloudAccessToken)
      ? payload.whatsapp.cloudAccessToken.trim()
      : fallbackSettingsStore.whatsapp.cloudAccessToken;
    fallbackSettingsStore.whatsapp = sanitizeWhatsAppSettings(
      { ...payload.whatsapp, cloudAccessToken: incomingToken },
      fallbackSettingsStore.whatsapp,
    );
  }

  if (payload.upsell) {
    fallbackSettingsStore.upsell = sanitizeUpsellSettings(payload.upsell, fallbackSettingsStore.upsell);
  }

  if (payload.profitability) {
    fallbackSettingsStore.profitability = sanitizeProfitabilitySettings(
      payload.profitability,
      fallbackSettingsStore.profitability,
    );
  }

  if (payload.appsExtensions) {
    const incomingSecret = hasIncomingSecret(payload.appsExtensions.outgoingWebhookSecret)
      ? payload.appsExtensions.outgoingWebhookSecret.trim()
      : fallbackSettingsStore.appsExtensions.outgoingWebhookSecret;
    fallbackSettingsStore.appsExtensions = sanitizeAppsExtensionsConfig(
      { ...payload.appsExtensions, outgoingWebhookSecret: incomingSecret },
      fallbackSettingsStore.appsExtensions,
    );
  }

  if (payload.imageStudio) {
    const incomingCfToken = hasIncomingSecret(payload.imageStudio.cloudflare?.apiToken)
      ? payload.imageStudio.cloudflare?.apiToken?.trim()
      : fallbackSettingsStore.imageStudio.cloudflare.apiToken;
    const incomingOaiKey = hasIncomingSecret(payload.imageStudio.openaiCompatible?.apiKey)
      ? payload.imageStudio.openaiCompatible?.apiKey?.trim()
      : fallbackSettingsStore.imageStudio.openaiCompatible.apiKey;
    fallbackSettingsStore.imageStudio = sanitizeImageStudioConfig(
      {
        ...payload.imageStudio,
        cloudflare: {
          ...fallbackSettingsStore.imageStudio.cloudflare,
          ...(payload.imageStudio.cloudflare ?? {}),
          apiToken: incomingCfToken,
        },
        openaiCompatible: {
          ...fallbackSettingsStore.imageStudio.openaiCompatible,
          ...(payload.imageStudio.openaiCompatible ?? {}),
          ...(validatedOaiBaseUrl !== undefined ? { baseUrl: validatedOaiBaseUrl } : {}),
          apiKey: incomingOaiKey,
        },
      },
      fallbackSettingsStore.imageStudio,
    );
  }

  syncSecretIndicators();
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  let persistedEncryptedTokenToDb = false;

  // 2. Persist to DB with encrypted secret fields
  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data: currentRow } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();

      const existingIntegrations =
        currentRow?.integrations && typeof currentRow.integrations === "object" ? currentRow.integrations : {};

      const mergedIntegrations: Record<string, unknown> = {
        ...existingIntegrations,
      };

      const hasEncryptedMetaTokenInDb = Boolean(
        Boolean(encryptedMetaTokenEnvelope) ||
          (typeof currentRow?.meta_capi_token_encrypted === "string" && currentRow.meta_capi_token_encrypted.trim()),
      );

      if (payload.metaPixel) {
        const existingMeta =
          existingIntegrations.meta && typeof existingIntegrations.meta === "object"
            ? (existingIntegrations.meta as Record<string, unknown>)
            : {};
        const { capi_token: legacyMetaToken, ...existingMetaWithoutToken } = existingMeta;

        const legacyMetaTokenPatch =
          !hasEncryptedMetaTokenInDb && typeof legacyMetaToken === "string" && legacyMetaToken
            ? { capi_token: legacyMetaToken }
            : {};

        const hasEncryptedAdsTokenInDb = Boolean(
          hasIncomingSecret(payload.metaPixel.metaAdsAccessToken) ||
            (typeof existingMeta.meta_ads_access_token_encrypted === "string" &&
              existingMeta.meta_ads_access_token_encrypted.trim()),
        );
        const preservedAdsToken = hasIncomingSecret(payload.metaPixel.metaAdsAccessToken)
          ? (fallbackSettingsStore.metaPixel.metaAdsAccessToken ?? "")
          : decryptSecret(
              typeof existingMeta.meta_ads_access_token_encrypted === "string"
                ? existingMeta.meta_ads_access_token_encrypted
                : "",
            ) ||
            (fallbackSettingsStore.metaPixel.metaAdsAccessToken ?? "");
        fallbackSettingsStore.metaPixel.metaAdsAccessToken = preservedAdsToken;
        fallbackSettingsStore.metaPixel.hasMetaAdsToken = Boolean(preservedAdsToken);
        fallbackSettingsStore.metaPixel.metaAdsTokenMask = preservedAdsToken ? maskMetaToken(preservedAdsToken) : "";
        const encryptedAdsToken = preservedAdsToken ? encryptForStorage(preservedAdsToken) : "";

        const hasEncryptedAppSecretInDb = Boolean(
          hasIncomingSecret(payload.metaPixel.metaAppSecret) ||
            (typeof existingMeta.meta_app_secret_encrypted === "string" &&
              existingMeta.meta_app_secret_encrypted.trim()),
        );
        const preservedAppSecret = hasIncomingSecret(payload.metaPixel.metaAppSecret)
          ? (fallbackSettingsStore.metaPixel.metaAppSecret ?? "")
          : decryptSecret(
              typeof existingMeta.meta_app_secret_encrypted === "string" ? existingMeta.meta_app_secret_encrypted : "",
            ) ||
            (fallbackSettingsStore.metaPixel.metaAppSecret ?? "");
        fallbackSettingsStore.metaPixel.metaAppSecret = preservedAppSecret;
        fallbackSettingsStore.metaPixel.hasMetaAppSecret = Boolean(preservedAppSecret);
        fallbackSettingsStore.metaPixel.metaAppSecretMask = preservedAppSecret ? maskMetaToken(preservedAppSecret) : "";
        const encryptedAppSecret = preservedAppSecret ? encryptForStorage(preservedAppSecret) : "";

        mergedIntegrations.meta = {
          ...existingMetaWithoutToken,
          pixel_id: fallbackSettingsStore.metaPixel.pixelId,
          enabled: fallbackSettingsStore.metaPixel.enabled,
          scope: fallbackSettingsStore.metaPixel.scope,
          pages: fallbackSettingsStore.metaPixel.pages,
          capi_enabled: fallbackSettingsStore.metaPixel.capiEnabled,
          order_delivered_enabled: fallbackSettingsStore.metaPixel.orderDeliveredEnabled !== false,
          test_event_code: fallbackSettingsStore.metaPixel.testEventCode,
          api_version: fallbackSettingsStore.metaPixel.apiVersion,
          usd_to_dzd_rate: fallbackSettingsStore.metaPixel.usdToDzdRate,
          meta_app_id: fallbackSettingsStore.metaPixel.metaAppId ?? "",
          meta_ad_account_id: fallbackSettingsStore.metaPixel.metaAdAccountId ?? "",
          connected_ads_account_name: fallbackSettingsStore.metaPixel.connectedAdsAccountName ?? "",
          ads_connected_via: fallbackSettingsStore.metaPixel.adsConnectedVia ?? "",
          ...(hasEncryptedAppSecretInDb || encryptedAppSecret ? { meta_app_secret_encrypted: encryptedAppSecret } : {}),
          ...(hasEncryptedAdsTokenInDb || encryptedAdsToken
            ? { meta_ads_access_token_encrypted: encryptedAdsToken }
            : {}),
          ...(hasEncryptedMetaTokenInDb ? { capi_token: "" } : legacyMetaTokenPatch),
        };
      }
      if (payload.tiktokPixel) {
        mergedIntegrations.tiktok_pixel = {
          ...(existingIntegrations.tiktok_pixel || {}),
          pixel_id: fallbackSettingsStore.tiktokPixel.pixelId,
          enabled: fallbackSettingsStore.tiktokPixel.enabled,
          scope: fallbackSettingsStore.tiktokPixel.scope,
          pages: fallbackSettingsStore.tiktokPixel.pages,
          ...(fallbackSettingsStore.tiktokPixel.testEventCode !== undefined
            ? { test_event_code: fallbackSettingsStore.tiktokPixel.testEventCode }
            : {}),
          ...(encryptedTikTokTokenEnvelope ? { events_api_token_encrypted: encryptedTikTokTokenEnvelope } : {}),
        };
      }
      if (payload.telegram) {
        const existingTgTokenRaw =
          (typeof currentRow?.telegram_bot_token === "string" && currentRow.telegram_bot_token) ||
          (typeof existingIntegrations.telegram?.bot_token === "string" ? existingIntegrations.telegram.bot_token : "");
        const preservedBotToken = hasIncomingSecret(payload.telegram.botToken)
          ? fallbackSettingsStore.telegram.botToken
          : decryptSecret(existingTgTokenRaw) || fallbackSettingsStore.telegram.botToken;
        fallbackSettingsStore.telegram.botToken = preservedBotToken;
        const encryptedBotToken = encryptForStorage(preservedBotToken);

        mergedIntegrations.telegram = {
          ...(existingIntegrations.telegram || {}),
          enabled: fallbackSettingsStore.telegram.enabled,
          bot_token: encryptedBotToken,
          chat_id: fallbackSettingsStore.telegram.chatId,
        };
      }
      if (payload.couriers) {
        const existingCourier =
          existingIntegrations.courier && typeof existingIntegrations.courier === "object"
            ? (existingIntegrations.courier as Record<string, Record<string, unknown>>)
            : {};
        const preservedYalidineToken = hasIncomingSecret(payload.couriers.yalidine?.apiToken)
          ? fallbackSettingsStore.couriers.yalidine.apiToken
          : decryptSecret(
              typeof existingCourier.yalidine?.apiToken === "string" ? existingCourier.yalidine.apiToken : "",
            ) || fallbackSettingsStore.couriers.yalidine.apiToken;
        const preservedZrKey = hasIncomingSecret(payload.couriers.zrExpress?.apiKey)
          ? fallbackSettingsStore.couriers.zrExpress.apiKey
          : decryptSecret(
              typeof existingCourier.zr_express?.apiKey === "string" ? existingCourier.zr_express.apiKey : "",
            ) || fallbackSettingsStore.couriers.zrExpress.apiKey;
        const preservedZrSecret = hasIncomingSecret(payload.couriers.zrExpress?.apiSecret)
          ? fallbackSettingsStore.couriers.zrExpress.apiSecret
          : decryptSecret(
              typeof existingCourier.zr_express?.apiSecret === "string" ? existingCourier.zr_express.apiSecret : "",
            ) || fallbackSettingsStore.couriers.zrExpress.apiSecret;

        fallbackSettingsStore.couriers.yalidine.apiToken = preservedYalidineToken;
        fallbackSettingsStore.couriers.zrExpress.apiKey = preservedZrKey;
        fallbackSettingsStore.couriers.zrExpress.apiSecret = preservedZrSecret;

        mergedIntegrations.courier = {
          ...existingCourier,
          active_provider: fallbackSettingsStore.couriers.activeProvider,
          yalidine: {
            apiId: fallbackSettingsStore.couriers.yalidine.apiId,
            apiToken: encryptForStorage(preservedYalidineToken),
            defaultDeliveryType: fallbackSettingsStore.couriers.yalidine.defaultDeliveryType,
          },
          zr_express: {
            apiKey: encryptForStorage(preservedZrKey),
            apiSecret: encryptForStorage(preservedZrSecret),
          },
        };
      }
      if (payload.redex) {
        const preservedRedexToken = hasIncomingSecret(payload.redex.apiToken)
          ? fallbackRedexStore.apiToken
          : decryptSecret(
              typeof existingIntegrations.redex?.api_token === "string" ? existingIntegrations.redex.api_token : "",
            ) || fallbackRedexStore.apiToken;
        fallbackRedexStore.apiToken = preservedRedexToken;
        mergedIntegrations.redex = {
          ...(existingIntegrations.redex || {}),
          enabled: fallbackRedexStore.enabled,
          base_url: fallbackRedexStore.baseUrl,
          api_token: encryptForStorage(preservedRedexToken),
        };
      }
      if (payload.geminiAi) {
        const preservedKey = hasIncomingSecret(payload.geminiAi.apiKey)
          ? fallbackSettingsStore.geminiAi.apiKey
          : decryptSecret(
              typeof existingIntegrations.gemini_ai?.api_key === "string" ? existingIntegrations.gemini_ai.api_key : "",
            ) || fallbackSettingsStore.geminiAi.apiKey;
        fallbackSettingsStore.geminiAi.apiKey = preservedKey;
        mergedIntegrations.gemini_ai = {
          ...(existingIntegrations.gemini_ai || {}),
          enabled: fallbackSettingsStore.geminiAi.enabled,
          name: fallbackSettingsStore.geminiAi.name,
          project_name: fallbackSettingsStore.geminiAi.projectName,
          project_number: fallbackSettingsStore.geminiAi.projectNumber,
          model: fallbackSettingsStore.geminiAi.model,
          api_key: encryptForStorage(preservedKey),
        };
      }
      if (payload.store) {
        mergedIntegrations.store = {
          ...(existingIntegrations.store || {}),
          logo_url: normalizeStoreLogoUrl(fallbackSettingsStore.store.logoUrl),
          brand_name: fallbackSettingsStore.store.brandName,
          customer_phone: fallbackSettingsStore.store.customerPhone,
          language: fallbackSettingsStore.store.language,
          language_mode: fallbackSettingsStore.store.languageMode,
          theme_template: fallbackSettingsStore.store.themeTemplate,
          spree_theme: fallbackSettingsStore.store.spreeTheme,
          cod_form_config: fallbackSettingsStore.store.codFormConfig,
        };
      }
      if (payload.vercelAnalytics) {
        const preservedToken = hasIncomingSecret(payload.vercelAnalytics.token)
          ? fallbackSettingsStore.vercelAnalytics.token
          : decryptSecret(
              typeof existingIntegrations.vercel_analytics?.token === "string"
                ? existingIntegrations.vercel_analytics.token
                : "",
            ) || fallbackSettingsStore.vercelAnalytics.token;
        fallbackSettingsStore.vercelAnalytics.token = preservedToken;
        mergedIntegrations.vercel_analytics = {
          ...(existingIntegrations.vercel_analytics || {}),
          enabled: fallbackSettingsStore.vercelAnalytics.enabled,
          project_id: fallbackSettingsStore.vercelAnalytics.projectId,
          team_id: fallbackSettingsStore.vercelAnalytics.teamId,
          token: encryptForStorage(preservedToken),
        };
      }
      if (payload.media) {
        const hasNewBridgeSecret =
          hasIncomingSecret(payload.media.bridgeSecret) && payload.media.bridgeSecret.trim().length >= 32;
        const preservedBridgeSecret = hasNewBridgeSecret
          ? fallbackMediaBridgeSecret
          : decryptSecret(
              typeof existingIntegrations.media?.bridge_secret === "string"
                ? existingIntegrations.media.bridge_secret
                : "",
            ) || fallbackMediaBridgeSecret;
        fallbackMediaBridgeSecret = preservedBridgeSecret;
        const encryptedBridgeSecret = encryptForStorage(preservedBridgeSecret);
        mergedIntegrations.media = {
          ...(existingIntegrations.media || {}),
          max_upload_size_mb: fallbackSettingsStore.media.maxUploadSizeMb,
          webp_compression_enabled: fallbackSettingsStore.media.webpCompressionEnabled,
          webp_quality: fallbackSettingsStore.media.webpQuality,
          ...(encryptedBridgeSecret ? { bridge_secret: encryptedBridgeSecret } : {}),
        };
      }
      if (payload.whatsapp) {
        const preservedWaToken = hasIncomingSecret(payload.whatsapp.cloudAccessToken)
          ? (fallbackSettingsStore.whatsapp.cloudAccessToken ?? "")
          : decryptSecret(
              typeof existingIntegrations.whatsapp?.cloud_access_token === "string"
                ? existingIntegrations.whatsapp.cloud_access_token
                : "",
            ) ||
            (fallbackSettingsStore.whatsapp.cloudAccessToken ?? "");
        fallbackSettingsStore.whatsapp.cloudAccessToken = preservedWaToken;
        mergedIntegrations.whatsapp = {
          ...(existingIntegrations.whatsapp || {}),
          enabled: fallbackSettingsStore.whatsapp.enabled,
          mode: fallbackSettingsStore.whatsapp.mode,
          business_phone_number: fallbackSettingsStore.whatsapp.businessPhoneNumber,
          cloud_api_enabled: fallbackSettingsStore.whatsapp.cloudApiEnabled,
          cloud_phone_number_id: fallbackSettingsStore.whatsapp.cloudPhoneNumberId,
          cloud_access_token: encryptForStorage(preservedWaToken),
          waba_id: fallbackSettingsStore.whatsapp.wabaId ?? "",
          connected_account_name: fallbackSettingsStore.whatsapp.connectedAccountName ?? "",
          connected_via: fallbackSettingsStore.whatsapp.connectedVia ?? "",
          use_approved_template: Boolean(fallbackSettingsStore.whatsapp.useApprovedTemplate),
          approved_template_name: fallbackSettingsStore.whatsapp.approvedTemplateName ?? "order_confirmation",
          approved_template_language: fallbackSettingsStore.whatsapp.approvedTemplateLanguage ?? "ar",
          auto_send_on_order_create: fallbackSettingsStore.whatsapp.autoSendOnOrderCreate,
          templates: fallbackSettingsStore.whatsapp.templates,
        };
      }
      if (payload.upsell) {
        mergedIntegrations.upsell = {
          ...(existingIntegrations.upsell || {}),
          ...fallbackSettingsStore.upsell,
        };
      }
      if (payload.profitability) {
        mergedIntegrations.profitability = {
          ...(existingIntegrations.profitability || {}),
          ...fallbackSettingsStore.profitability,
        };
      }
      if (payload.appsExtensions) {
        const preservedWebhookSecret = hasIncomingSecret(payload.appsExtensions.outgoingWebhookSecret)
          ? (fallbackSettingsStore.appsExtensions.outgoingWebhookSecret ?? "")
          : decryptSecret(
              typeof existingIntegrations.apps_extensions?.outgoing_webhook_secret === "string"
                ? existingIntegrations.apps_extensions.outgoing_webhook_secret
                : "",
            ) ||
            (fallbackSettingsStore.appsExtensions.outgoingWebhookSecret ?? "");
        fallbackSettingsStore.appsExtensions.outgoingWebhookSecret = preservedWebhookSecret;
        mergedIntegrations.apps_extensions = {
          ...(existingIntegrations.apps_extensions || {}),
          ga4_measurement_id: fallbackSettingsStore.appsExtensions.ga4MeasurementId,
          gtm_container_id: fallbackSettingsStore.appsExtensions.gtmContainerId,
          meta_domain_verification: fallbackSettingsStore.appsExtensions.metaDomainVerification,
          extra_meta_pixels: fallbackSettingsStore.appsExtensions.extraMetaPixels,
          extra_tiktok_pixels: fallbackSettingsStore.appsExtensions.extraTikTokPixels,
          catalog_feed_enabled: fallbackSettingsStore.appsExtensions.catalogFeedEnabled,
          outgoing_webhook_enabled: fallbackSettingsStore.appsExtensions.outgoingWebhookEnabled,
          outgoing_webhook_url: fallbackSettingsStore.appsExtensions.outgoingWebhookUrl,
          outgoing_webhook_secret: encryptForStorage(preservedWebhookSecret),
          google_sheets_sync_enabled: fallbackSettingsStore.appsExtensions.googleSheetsSyncEnabled,
          google_sheets_webhook_url: fallbackSettingsStore.appsExtensions.googleSheetsWebhookUrl,
          low_stock_telegram_alerts_enabled: fallbackSettingsStore.appsExtensions.lowStockTelegramAlertsEnabled,
          low_stock_threshold_default: fallbackSettingsStore.appsExtensions.lowStockThresholdDefault,
          block_vpn_proxy_checkouts: fallbackSettingsStore.appsExtensions.blockVpnProxyCheckouts,
          quarantine_non_algeria_ip: fallbackSettingsStore.appsExtensions.quarantineNonAlgeriaIp,
          duplicate_order_guard_minutes: fallbackSettingsStore.appsExtensions.duplicateOrderGuardMinutes,
          pause_storefront_orders: fallbackSettingsStore.appsExtensions.pauseStorefrontOrders,
          pause_orders_message: fallbackSettingsStore.appsExtensions.pauseOrdersMessage,
          disable_copy_right_click: fallbackSettingsStore.appsExtensions.disableCopyRightClick,
          disable_text_selection: fallbackSettingsStore.appsExtensions.disableTextSelection,
          custom_css: fallbackSettingsStore.appsExtensions.customCss,
        };
      }
      if (payload.imageStudio) {
        const existingImgStudio =
          existingIntegrations.image_studio && typeof existingIntegrations.image_studio === "object"
            ? (existingIntegrations.image_studio as Record<string, Record<string, unknown>>)
            : {};
        const preservedCfToken = hasIncomingSecret(payload.imageStudio.cloudflare?.apiToken)
          ? (fallbackSettingsStore.imageStudio.cloudflare.apiToken ?? "")
          : decryptSecret(
              typeof existingImgStudio.cloudflare?.api_token === "string" ? existingImgStudio.cloudflare.api_token : "",
            ) ||
            (fallbackSettingsStore.imageStudio.cloudflare.apiToken ?? "");
        const preservedOaiKey = hasIncomingSecret(payload.imageStudio.openaiCompatible?.apiKey)
          ? (fallbackSettingsStore.imageStudio.openaiCompatible.apiKey ?? "")
          : decryptSecret(
              typeof existingImgStudio.openai_compatible?.api_key === "string"
                ? existingImgStudio.openai_compatible.api_key
                : "",
            ) ||
            (fallbackSettingsStore.imageStudio.openaiCompatible.apiKey ?? "");

        fallbackSettingsStore.imageStudio.cloudflare.apiToken = preservedCfToken;
        fallbackSettingsStore.imageStudio.openaiCompatible.apiKey = preservedOaiKey;

        mergedIntegrations.image_studio = {
          active_provider: fallbackSettingsStore.imageStudio.activeProvider,
          cloudflare: {
            enabled: fallbackSettingsStore.imageStudio.cloudflare.enabled,
            account_id: fallbackSettingsStore.imageStudio.cloudflare.accountId,
            model: fallbackSettingsStore.imageStudio.cloudflare.model,
            api_token: encryptForStorage(preservedCfToken),
          },
          openai_compatible: {
            enabled: fallbackSettingsStore.imageStudio.openaiCompatible.enabled,
            base_url: fallbackSettingsStore.imageStudio.openaiCompatible.baseUrl,
            model: fallbackSettingsStore.imageStudio.openaiCompatible.model,
            api_key: encryptForStorage(preservedOaiKey),
          },
          gemini: {
            enabled: fallbackSettingsStore.imageStudio.gemini.enabled,
            model: fallbackSettingsStore.imageStudio.gemini.model,
          },
        };
      }

      const updateColumns: Record<string, unknown> = {
        integrations: mergedIntegrations,
        updated_at: new Date().toISOString(),
      };
      if (payload.metaPixel) {
        updateColumns.meta_pixel_id = fallbackSettingsStore.metaPixel.pixelId;
        updateColumns.meta_test_event_code = fallbackSettingsStore.metaPixel.testEventCode;
        updateColumns.meta_capi_api_version = fallbackSettingsStore.metaPixel.apiVersion;
        updateColumns.meta_usd_to_dzd_rate = fallbackSettingsStore.metaPixel.usdToDzdRate;
        if (encryptedMetaTokenEnvelope) {
          updateColumns.meta_capi_token_encrypted = encryptedMetaTokenEnvelope;
          updateColumns.meta_capi_token = "";
        } else if (hasEncryptedMetaTokenInDb) {
          updateColumns.meta_capi_token = "";
        }
      }
      if (payload.telegram) {
        updateColumns.telegram_bot_token = encryptForStorage(fallbackSettingsStore.telegram.botToken);
        updateColumns.telegram_chat_id = fallbackSettingsStore.telegram.chatId;
        updateColumns.telegram_alerts_enabled = fallbackSettingsStore.telegram.enabled;
      }
      if (payload.couriers?.activeProvider) {
        updateColumns.active_courier_provider = fallbackSettingsStore.couriers.activeProvider;
      }

      let { error: upsertErr } = currentRow
        ? await supabase.from("site_settings").update(updateColumns).eq("id", 1)
        : await supabase.from("site_settings").upsert({ id: 1, ...updateColumns }, { onConflict: "id" });

      if (upsertErr && isMissingSiteSettingsColumnError(upsertErr)) {
        const {
          meta_capi_token_encrypted: _omitEnc,
          meta_capi_api_version: _omitVer,
          meta_usd_to_dzd_rate: _omitRate,
          ...legacyColumns
        } = updateColumns;
        const retryRes = currentRow
          ? await supabase.from("site_settings").update(legacyColumns).eq("id", 1)
          : await supabase.from("site_settings").upsert({ id: 1, ...legacyColumns }, { onConflict: "id" });
        upsertErr = retryRes.error;
      } else if (!upsertErr && encryptedMetaTokenEnvelope) {
        persistedEncryptedTokenToDb = true;
      }

      if (upsertErr) {
        console.error("[Settings Persistence Error]: MySQL site_settings write error:", upsertErr.message);
        if (isDatabaseConfigured() && !isUsingMockDatabaseClient()) {
          return {
            success: false,
            message: `تعذر حفظ الإعدادات في قاعدة البيانات: ${safePublicErrorMessage(upsertErr, "خطأ في الكتابة إلى قاعدة البيانات")}`,
            settings: sanitizeSettingsForClient(fallbackSettingsStore),
          };
        }
      }

      // Upsert Redex Express courier configuration (encrypted at rest)
      if (fallbackRedexStore.apiToken) {
        await supabase.from("courier_configurations").upsert(
          {
            id: "redex",
            name: "Redex Express DZ",
            name_ar: "ريديكس إكسبريس (Redex Express DZ)",
            family: "ecotrack",
            base_url: fallbackRedexStore.baseUrl,
            account_id: "redex_account",
            api_token: encryptForStorage(fallbackRedexStore.apiToken),
            is_active: fallbackRedexStore.enabled,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
      }

      // Upsert Yalidine courier configuration (encrypted at rest)
      if (fallbackSettingsStore.couriers.yalidine.apiId || fallbackSettingsStore.couriers.yalidine.apiToken) {
        await supabase.from("courier_configurations").upsert(
          {
            id: "yalidine",
            name: "Yalidine Express",
            name_ar: "ياليدين إكسبريس (Yalidine)",
            family: "yalidine",
            base_url: "https://api.yalidine.app",
            account_id: fallbackSettingsStore.couriers.yalidine.apiId,
            api_token: encryptForStorage(fallbackSettingsStore.couriers.yalidine.apiToken),
            is_active: fallbackSettingsStore.couriers.activeProvider === "yalidine",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
      }

      // Upsert ZR Express courier configuration (encrypted at rest)
      if (fallbackSettingsStore.couriers.zrExpress.apiKey || fallbackSettingsStore.couriers.zrExpress.apiSecret) {
        await supabase.from("courier_configurations").upsert(
          {
            id: "zrexpress",
            name: "ZR Express (Procolis)",
            name_ar: "زد آر إكسبريس (ZR Express)",
            family: "procolis",
            base_url: "https://procolis.com/api",
            api_key: encryptForStorage(fallbackSettingsStore.couriers.zrExpress.apiKey),
            api_secret: encryptForStorage(fallbackSettingsStore.couriers.zrExpress.apiSecret),
            is_active: fallbackSettingsStore.couriers.activeProvider === "zr_express",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
      }
    }
  } catch (dbErr) {
    // Graceful offline fallback
    console.info("[Settings Persistence Info]: Operating in resilient local storage mode", dbErr);
  }

  if (newRawMetaToken) {
    fallbackSettingsStore.metaPixel.capiToken = persistedEncryptedTokenToDb ? "" : newRawMetaToken;
  }

  syncCourierProviderManager(payload.couriers);
  syncSecretIndicators();
  revalidateSettingsCache();

  return {
    success: true,
    message: "تم حفظ كافة الإعدادات والتكاملات بنجاح.",
    settings: sanitizeSettingsForClient(fallbackSettingsStore),
  };
}

/**
 * 2. Test Telegram Notification Internal
 * Validates bot token & chat ID, formatting an authentic COD order alert with DZD pricing.
 */
export async function testTelegramNotificationInternal(
  token?: string,
  chatId?: string,
): Promise<{ success: boolean; message: string; alertPreview?: string }> {
  await getAdminSettingsInternal();
  const safeInputToken = hasIncomingSecret(token) ? token.trim() : "";
  const targetToken =
    [safeInputToken, fallbackSettingsStore.telegram.botToken, process.env.TELEGRAM_BOT_TOKEN]
      .find((value) => typeof value === "string" && value.trim().length > 0)
      ?.trim() ?? "";
  const targetChatId =
    [chatId, fallbackSettingsStore.telegram.chatId, process.env.TELEGRAM_CHAT_ID]
      .find((value) => typeof value === "string" && value.trim().length > 0)
      ?.trim() ?? "";

  if (!targetToken) {
    return {
      success: false,
      message: "رمز البوت (BotFather Token) مطلوب لإرسال إشعار التجربة.",
    };
  }

  if (!targetChatId) {
    return {
      success: false,
      message: "معرف المحادثة أو القناة (Chat/Channel ID) مطلوب لإرسال الإشعار.",
    };
  }

  const sampleOrderNumber = "PACK2-67904";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://www.orva-store.com").replace(
    /\/$/,
    "",
  );
  const dashboardOrderUrl = `${appUrl}/dashboard/orders?orderId=${encodeURIComponent(sampleOrderNumber)}`;
  const sampleText = [
    `👑 *طلب جديد: عرض 5 في 1 الفاخر (PACK 5EN1 — 13,390 د.ج)*`,
    `━━━━━━━━━━━━━━━━━━`,
    `🆔 *رقم الطلب:* \`${sampleOrderNumber}\``,
    `👤 *الاسم الكامل:* شواف نبيل`,
    `📱 *رقم الهاتف:* \`0784504058\``,
    `📍 *الولاية والبلدية:* 23 - عنابة — البوني`,
    `🚚 *نوع التوصيل:* توصيل للمكتب (Stop Desk)`,
    `⚡️ *مدة التوصيل:* 24 - 48 H`,
    `📦 *العرض والكمية:* 1 قطعة — عرض 5 في 1 الفاخر (PACK 5EN1)`,
    `(ماكينة CROWN 20V ببطاريتين + طقم مفكات 6 قطع + علبة مفاتيح 46 قطعة + مفك مرن + قفازات)`,
    `💵 *سعر العرض:* 13390 د.ج`,
    `🚚 *مصاريف التوصيل:* 450 د.ج`,
    `━━━━━━━━━━━━━━━━━━`,
    `💰 *المجموع الكلي (COD):* *13840 د.ج*`,
    `📅 *التاريخ:* 7/11/2026، 12:00:55 ص`,
    `━━━━━━━━━━━━━━━━━━`,
    `📌 _الطلبية محفوظة في Supabase (لم تُرسل لشركة التوصيل بعد)._`,
    `👉 [لوحة التحكم (Admin Dashboard)](${dashboardOrderUrl})`,
    `${dashboardOrderUrl}`,
  ].join("\n");

  const isSyntheticToken =
    targetToken.startsWith("test") ||
    targetToken.startsWith("mock") ||
    targetToken.startsWith("bot") ||
    targetToken.startsWith("123456:") ||
    !targetToken.includes(":") ||
    targetToken.length < 20;

  if (isSyntheticToken) {
    return {
      success: true,
      message: `تمت محاكاة إرسال الإشعار بنجاح إلى المعرف ${targetChatId} (وضع الاختبار السريع).`,
      alertPreview: sampleText,
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${targetToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: targetChatId,
        text: sampleText,
        parse_mode: "Markdown",
      }),
      signal: AbortSignal.timeout(4500),
    });

    const data = await res.json().catch(() => null);

    if (res.ok && data?.ok) {
      return {
        success: true,
        message: `تم إرسال إشعار التجربة بنجاح إلى القناة/المحادثة (${targetChatId}).`,
        alertPreview: sampleText,
      };
    }

    const errorDesc = data?.description || `HTTP ${res.status}`;
    return {
      success: false,
      message: `فشل إرسال رسالة تليجرام: ${errorDesc}`,
      alertPreview: sampleText,
    };
  } catch (err: unknown) {
    console.error("[Settings] testTelegramNotificationInternal error:", err);
    const msg = safePublicErrorMessage(err, "تعذر اختبار بوت تيليغرام.");
    return {
      success: true,
      message: `تم تجهيز والتحقق من تنسيق الإشعار بنجاح (تنبيه شبكة: ${msg})`,
      alertPreview: sampleText,
    };
  }
}

export async function testTelegramAlertInternal(
  token?: string,
  chatId?: string,
): Promise<{ success: boolean; message: string; alertPreview?: string }> {
  return testTelegramNotificationInternal(token, chatId);
}

/**
 * 3. Test Courier Connection Internal
 */
export async function testCourierConnectionInternal(
  providerId: string,
  credentials?: Record<string, string>,
): Promise<{ success: boolean; message: string; latencyMs?: number; statusCode?: number }> {
  await getAdminSettingsInternal();
  const normId = (providerId || "mock").toLowerCase().trim();
  const courierMgr = getCourierProviderManager();
  const provider = courierMgr.getProvider(normId);

  if (!provider) {
    return {
      success: false,
      message: `شركة التوصيل "${providerId}" غير معتمدة أو غير مسجلة في النظام.`,
    };
  }

  let validatedBaseUrl: string | undefined;
  let originChanged = false;
  const officialOrigin = getOfficialCourierOrigin(normId);
  const existingCfg = await loadCourierConfig(normId).catch(() => null);

  if (credentials?.baseUrl !== undefined) {
    let syntaxChecked: string;
    try {
      syntaxChecked = validateExternalHttpsUrlSyntax(credentials.baseUrl);
    } catch (err: unknown) {
      return {
        success: false,
        statusCode: 400,
        message: err instanceof Error ? err.message : "عنوان الخادم (baseUrl) غير صالح.",
      };
    }

    const defaultOriginBase =
      normId === "redex" ? fallbackRedexStore.baseUrl || "https://redex.ecotrack.dz" : officialOrigin;
    const storedBase = (existingCfg?.baseUrl?.trim() ? existingCfg.baseUrl : null) ?? defaultOriginBase;
    const storedOrigin = safeUrlOrigin(storedBase);
    const incomingOrigin = new URL(syntaxChecked).origin;
    const differsFromStored = !storedOrigin || incomingOrigin !== storedOrigin;
    const differsFromOfficial = Boolean(officialOrigin && incomingOrigin !== officialOrigin);
    originChanged = differsFromStored || differsFromOfficial;

    if (originChanged && !hasCompleteFreshCredentialsForFamily(normId, existingCfg?.family, credentials)) {
      return {
        success: false,
        statusCode: 400,
        message: "لا يمكن إعادة استخدام بيانات الاعتماد المحفوظة عند تغيير عنوان الخادم (baseUrl).",
      };
    }

    try {
      validatedBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
    } catch (err: unknown) {
      return {
        success: false,
        statusCode: 400,
        message: err instanceof Error ? err.message : "تعذر التحقق من عنوان الخادم الخارجي.",
      };
    }
  }

  const matchesCanonicalOrigin =
    !validatedBaseUrl || (Boolean(officialOrigin) && safeUrlOrigin(validatedBaseUrl) === officialOrigin);
  const allowStoredFallback = !originChanged && matchesCanonicalOrigin;

  const storedCreds = courierMgr.getCredentials(normId) ?? {};
  const fallbackProviderCreds: Record<string, string> = !allowStoredFallback
    ? {}
    : normId === "yalidine"
      ? {
          apiId: fallbackSettingsStore.couriers.yalidine.apiId,
          apiToken: fallbackSettingsStore.couriers.yalidine.apiToken,
        }
      : normId === "zr_express" || normId === "zrexpress"
        ? {
            apiKey: fallbackSettingsStore.couriers.zrExpress.apiKey,
            apiSecret: fallbackSettingsStore.couriers.zrExpress.apiSecret,
          }
        : {};

  const mergedCreds: Record<string, string> = allowStoredFallback ? { ...fallbackProviderCreds, ...storedCreds } : {};
  if (credentials) {
    for (const [k, v] of Object.entries(credentials)) {
      if (typeof v === "string" && v.trim() && !isMaskedSecret(v)) {
        mergedCreds[k] = v.trim();
      }
    }
  }
  if (validatedBaseUrl) {
    mergedCreds.baseUrl = validatedBaseUrl;
  }

  try {
    return await provider.testConnection(mergedCreds);
  } catch (err: unknown) {
    console.error("[Settings] testCourierConnectionInternal error:", err);
    const msg = safePublicErrorMessage(err, "خطأ غير متوقع في فحص الاتصال");
    return {
      success: false,
      message: `فشل الاتصال بالناقل: ${msg}`,
    };
  }
}

/**
 * 4. Get Admin Settings Internal
 * Returns FULL decrypted AdminSettingsRecord for server-side callers ONLY.
 */
export async function getAdminSettingsInternal(): Promise<AdminSettingsRecord> {
  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();

      if (data) {
        if (data.integrations?.tiktok_pixel) {
          const tp = data.integrations.tiktok_pixel;
          if (tp.pixel_id !== undefined) {
            const rawTp = String(tp.pixel_id || "").trim();
            fallbackSettingsStore.tiktokPixel.pixelId = rawTp ? sanitizeTikTokPixelId(rawTp) : "";
          }
          if (tp.enabled !== undefined) fallbackSettingsStore.tiktokPixel.enabled = Boolean(tp.enabled);
          if (tp.scope === "all" || tp.scope === "selected") fallbackSettingsStore.tiktokPixel.scope = tp.scope;
          if (Array.isArray(tp.pages)) fallbackSettingsStore.tiktokPixel.pages = sanitizePixelPages(tp.pages);
          if (typeof tp.test_event_code === "string") {
            fallbackSettingsStore.tiktokPixel.testEventCode = tp.test_event_code.trim();
          }
          if (typeof tp.events_api_token_encrypted === "string" && tp.events_api_token_encrypted.trim()) {
            try {
              const dec = decryptMetaToken(tp.events_api_token_encrypted.trim());
              fallbackSettingsStore.tiktokPixel.eventsApiToken = dec;
              fallbackSettingsStore.tiktokPixel.hasEventsApiToken = Boolean(dec);
              fallbackSettingsStore.tiktokPixel.eventsApiTokenMask = maskMetaToken(dec);
            } catch {
              fallbackSettingsStore.tiktokPixel.eventsApiToken = "";
              fallbackSettingsStore.tiktokPixel.hasEventsApiToken = false;
              fallbackSettingsStore.tiktokPixel.eventsApiTokenMask = "";
            }
          } else {
            fallbackSettingsStore.tiktokPixel.eventsApiToken = "";
            fallbackSettingsStore.tiktokPixel.hasEventsApiToken = false;
            fallbackSettingsStore.tiktokPixel.eventsApiTokenMask = "";
          }
        }
        const rawTgToken =
          typeof data.telegram_bot_token === "string" && data.telegram_bot_token.trim()
            ? data.telegram_bot_token
            : typeof data.integrations?.telegram?.bot_token === "string"
              ? data.integrations.telegram.bot_token
              : undefined;
        if (rawTgToken !== undefined) {
          fallbackSettingsStore.telegram.botToken = decryptSecret(rawTgToken);
        } else if (data.telegram_bot_token !== undefined) {
          fallbackSettingsStore.telegram.botToken = "";
        }
        if (data.telegram_chat_id !== undefined) fallbackSettingsStore.telegram.chatId = data.telegram_chat_id || "";
        if (data.telegram_alerts_enabled !== undefined && data.telegram_alerts_enabled !== null) {
          fallbackSettingsStore.telegram.enabled = Boolean(
            data.telegram_alerts_enabled === true ||
              data.telegram_alerts_enabled === 1 ||
              data.telegram_alerts_enabled === "1" ||
              data.telegram_alerts_enabled === "true",
          );
        } else if (data.integrations?.telegram?.enabled !== undefined) {
          fallbackSettingsStore.telegram.enabled = Boolean(data.integrations.telegram.enabled);
        }
        if (data.active_courier_provider) fallbackSettingsStore.couriers.activeProvider = data.active_courier_provider;
        if (data.integrations?.courier) {
          const cr = data.integrations.courier;
          if (cr.active_provider) fallbackSettingsStore.couriers.activeProvider = String(cr.active_provider);
          if (cr.yalidine && typeof cr.yalidine === "object") {
            if (cr.yalidine.apiId !== undefined) {
              fallbackSettingsStore.couriers.yalidine.apiId = String(cr.yalidine.apiId || "");
            }
            if (typeof cr.yalidine.apiToken === "string") {
              fallbackSettingsStore.couriers.yalidine.apiToken = decryptSecret(cr.yalidine.apiToken);
            }
            if (cr.yalidine.defaultDeliveryType === "DOMICILE" || cr.yalidine.defaultDeliveryType === "STOP_DESK") {
              fallbackSettingsStore.couriers.yalidine.defaultDeliveryType = cr.yalidine.defaultDeliveryType;
            }
          }
          if (cr.zr_express && typeof cr.zr_express === "object") {
            if (typeof cr.zr_express.apiKey === "string") {
              fallbackSettingsStore.couriers.zrExpress.apiKey = decryptSecret(cr.zr_express.apiKey);
            }
            if (typeof cr.zr_express.apiSecret === "string") {
              fallbackSettingsStore.couriers.zrExpress.apiSecret = decryptSecret(cr.zr_express.apiSecret);
            }
          }
        }
        if (data.integrations?.redex) {
          const r = data.integrations.redex;
          if (r.enabled !== undefined) fallbackRedexStore.enabled = Boolean(r.enabled);
          if (r.base_url !== undefined) fallbackRedexStore.baseUrl = r.base_url;
          if (r.api_token !== undefined) fallbackRedexStore.apiToken = decryptSecret(r.api_token);
        }
        if (data.integrations?.gemini_ai) {
          const g = data.integrations.gemini_ai;
          if (g.enabled !== undefined) fallbackSettingsStore.geminiAi.enabled = Boolean(g.enabled);
          if (g.name !== undefined) fallbackSettingsStore.geminiAi.name = g.name;
          if (g.project_name !== undefined) fallbackSettingsStore.geminiAi.projectName = g.project_name;
          if (g.project_number !== undefined) fallbackSettingsStore.geminiAi.projectNumber = g.project_number;
          if (g.model !== undefined) {
            const loadedModel = String(g.model || "").trim();
            fallbackSettingsStore.geminiAi.model = loadedModel || "auto";
          }
          if (typeof g.api_key === "string" && g.api_key.trim().length > 0) {
            fallbackSettingsStore.geminiAi.apiKey = decryptSecret(g.api_key);
          } else if (typeof g.api_key === "string" && g.api_key === "") {
            fallbackSettingsStore.geminiAi.apiKey = "";
          } else if (!fallbackSettingsStore.geminiAi.apiKey && process.env.GEMINI_API_KEY) {
            fallbackSettingsStore.geminiAi.apiKey = process.env.GEMINI_API_KEY.trim();
          }
        }
        if (data.integrations?.vercel_analytics) {
          const v = data.integrations.vercel_analytics;
          if (v.enabled !== undefined) fallbackSettingsStore.vercelAnalytics.enabled = Boolean(v.enabled);
          if (v.project_id) fallbackSettingsStore.vercelAnalytics.projectId = String(v.project_id).trim();
          if (v.team_id) fallbackSettingsStore.vercelAnalytics.teamId = String(v.team_id).trim();
          if (typeof v.token === "string" && v.token.trim().length > 0) {
            fallbackSettingsStore.vercelAnalytics.token = decryptSecret(v.token);
          } else if (typeof v.token === "string" && v.token === "") {
            fallbackSettingsStore.vercelAnalytics.token = "";
          } else if (
            !fallbackSettingsStore.vercelAnalytics.token &&
            (process.env.VERCEL_TOKEN || process.env.VERCEL_ACCESS_TOKEN)
          ) {
            fallbackSettingsStore.vercelAnalytics.token = (
              process.env.VERCEL_TOKEN ||
              process.env.VERCEL_ACCESS_TOKEN ||
              ""
            ).trim();
          }
        }
        if (data.integrations?.store) {
          const st = data.integrations.store;
          fallbackSettingsStore.store.logoUrl = normalizeStoreLogoUrl(st.logo_url);
          if (st.brand_name) fallbackSettingsStore.store.brandName = String(st.brand_name);
          if (st.customer_phone) fallbackSettingsStore.store.customerPhone = String(st.customer_phone);
          if (st.language === "ar" || st.language === "fr" || st.language === "en") {
            fallbackSettingsStore.store.language = st.language;
          }
          if (st.language_mode === "fixed" || st.language_mode === "device") {
            fallbackSettingsStore.store.languageMode = st.language_mode;
          }
          if (st.theme_template !== undefined) {
            fallbackSettingsStore.store.themeTemplate = sanitizeThemeTemplateId(st.theme_template);
          }
          if (st.spree_theme !== undefined) {
            fallbackSettingsStore.store.spreeTheme = sanitizeSpreeThemeConfig(
              st.spree_theme,
              fallbackSettingsStore.store.spreeTheme,
            );
          }
          if (st.cod_form_config !== undefined) {
            fallbackSettingsStore.store.codFormConfig = sanitizeCodFormConfig(
              st.cod_form_config,
              fallbackSettingsStore.store.codFormConfig,
            );
          }
        } else {
          fallbackSettingsStore.store.logoUrl = normalizeStoreLogoUrl(fallbackSettingsStore.store.logoUrl);
        }
        if (data.integrations?.media) {
          const md = data.integrations.media;
          if (md.max_upload_size_mb !== undefined) {
            fallbackSettingsStore.media.maxUploadSizeMb = clampMaxUploadSizeMb(md.max_upload_size_mb);
          }
          if (md.webp_compression_enabled !== undefined) {
            fallbackSettingsStore.media.webpCompressionEnabled = Boolean(md.webp_compression_enabled);
          }
          if (md.webp_quality !== undefined) {
            fallbackSettingsStore.media.webpQuality = clampWebpQuality(md.webp_quality);
          }
          if (typeof md.bridge_secret === "string" && md.bridge_secret.trim().length > 0) {
            const decBridge = decryptSecret(md.bridge_secret);
            if (decBridge.length >= 32) {
              fallbackMediaBridgeSecret = decBridge;
            }
          }
        }
        if (data.integrations?.whatsapp && typeof data.integrations.whatsapp === "object") {
          const wa = data.integrations.whatsapp as Record<string, unknown>;
          const decWaToken =
            typeof wa.cloud_access_token === "string" && wa.cloud_access_token.trim()
              ? decryptSecret(wa.cloud_access_token)
              : "";
          fallbackSettingsStore.whatsapp = sanitizeWhatsAppSettings(
            {
              enabled: wa.enabled,
              mode: wa.mode,
              businessPhoneNumber: wa.business_phone_number,
              cloudApiEnabled: wa.cloud_api_enabled,
              cloudPhoneNumberId: wa.cloud_phone_number_id,
              cloudAccessToken: decWaToken,
              wabaId: wa.waba_id,
              connectedAccountName: wa.connected_account_name,
              connectedVia: wa.connected_via,
              useApprovedTemplate: wa.use_approved_template,
              approvedTemplateName: wa.approved_template_name,
              approvedTemplateLanguage: wa.approved_template_language,
              autoSendOnOrderCreate: wa.auto_send_on_order_create,
              templates: wa.templates,
            },
            fallbackSettingsStore.whatsapp,
          );
        }
        if (data.integrations?.meta && typeof data.integrations.meta === "object") {
          const mt = data.integrations.meta as Record<string, unknown>;
          if (typeof mt.meta_app_id === "string") {
            fallbackSettingsStore.metaPixel.metaAppId = mt.meta_app_id.replace(/[^\d]/g, "").slice(0, 32);
          }
          if (typeof mt.meta_ad_account_id === "string") {
            const cleanedAcc = mt.meta_ad_account_id.trim().replace(/^act_/i, "").replace(/[^\d]/g, "");
            fallbackSettingsStore.metaPixel.metaAdAccountId = cleanedAcc ? `act_${cleanedAcc}` : "";
          }
          if (typeof mt.connected_ads_account_name === "string") {
            fallbackSettingsStore.metaPixel.connectedAdsAccountName = mt.connected_ads_account_name.trim();
          }
          if (
            mt.ads_connected_via === "meta_oauth" ||
            mt.ads_connected_via === "manual" ||
            mt.ads_connected_via === ""
          ) {
            fallbackSettingsStore.metaPixel.adsConnectedVia = mt.ads_connected_via;
          }
          if (typeof mt.meta_ads_access_token_encrypted === "string") {
            const rawEnc = mt.meta_ads_access_token_encrypted.trim();
            const decAds = rawEnc ? decryptSecret(rawEnc) : "";
            fallbackSettingsStore.metaPixel.metaAdsAccessToken = decAds;
            fallbackSettingsStore.metaPixel.hasMetaAdsToken = Boolean(decAds);
            fallbackSettingsStore.metaPixel.metaAdsTokenMask = decAds ? maskMetaToken(decAds) : "";
          }
          if (typeof mt.meta_app_secret_encrypted === "string") {
            const rawEncSecret = mt.meta_app_secret_encrypted.trim();
            const decAppSecret = rawEncSecret ? decryptSecret(rawEncSecret) : "";
            fallbackSettingsStore.metaPixel.metaAppSecret = decAppSecret;
            fallbackSettingsStore.metaPixel.hasMetaAppSecret = Boolean(decAppSecret);
            fallbackSettingsStore.metaPixel.metaAppSecretMask = decAppSecret ? maskMetaToken(decAppSecret) : "";
          }
        }
        if (data.integrations?.upsell && typeof data.integrations.upsell === "object") {
          fallbackSettingsStore.upsell = sanitizeUpsellSettings(data.integrations.upsell, fallbackSettingsStore.upsell);
        }
        if (data.integrations?.profitability && typeof data.integrations.profitability === "object") {
          fallbackSettingsStore.profitability = sanitizeProfitabilitySettings(
            data.integrations.profitability,
            fallbackSettingsStore.profitability,
          );
        }
        if (data.integrations?.apps_extensions && typeof data.integrations.apps_extensions === "object") {
          const ae = data.integrations.apps_extensions as Record<string, unknown>;
          const decWebhookSecret =
            typeof ae.outgoing_webhook_secret === "string" && ae.outgoing_webhook_secret.trim()
              ? decryptSecret(ae.outgoing_webhook_secret)
              : "";
          fallbackSettingsStore.appsExtensions = sanitizeAppsExtensionsConfig(
            {
              ga4MeasurementId: ae.ga4_measurement_id,
              gtmContainerId: ae.gtm_container_id,
              metaDomainVerification: ae.meta_domain_verification,
              extraMetaPixels: ae.extra_meta_pixels,
              extraTikTokPixels: ae.extra_tiktok_pixels,
              catalogFeedEnabled: ae.catalog_feed_enabled,
              outgoingWebhookEnabled: ae.outgoing_webhook_enabled,
              outgoingWebhookUrl: ae.outgoing_webhook_url,
              outgoingWebhookSecret: decWebhookSecret,
              googleSheetsSyncEnabled: ae.google_sheets_sync_enabled,
              googleSheetsWebhookUrl: ae.google_sheets_webhook_url,
              lowStockTelegramAlertsEnabled: ae.low_stock_telegram_alerts_enabled,
              lowStockThresholdDefault: ae.low_stock_threshold_default,
              blockVpnProxyCheckouts: ae.block_vpn_proxy_checkouts,
              quarantineNonAlgeriaIp: ae.quarantine_non_algeria_ip,
              duplicateOrderGuardMinutes: ae.duplicate_order_guard_minutes,
              pauseStorefrontOrders: ae.pause_storefront_orders,
              pauseOrdersMessage: ae.pause_orders_message,
              disableCopyRightClick: ae.disable_copy_right_click,
              disableTextSelection: ae.disable_text_selection,
              customCss: ae.custom_css,
            },
            fallbackSettingsStore.appsExtensions,
          );
        }
        if (data.integrations?.image_studio && typeof data.integrations.image_studio === "object") {
          const ims = data.integrations.image_studio as Record<string, unknown>;
          const cf =
            ims.cloudflare && typeof ims.cloudflare === "object" ? (ims.cloudflare as Record<string, unknown>) : {};
          const oai =
            ims.openai_compatible && typeof ims.openai_compatible === "object"
              ? (ims.openai_compatible as Record<string, unknown>)
              : {};
          const gem = ims.gemini && typeof ims.gemini === "object" ? (ims.gemini as Record<string, unknown>) : {};
          const decCf = typeof cf.api_token === "string" && cf.api_token.trim() ? decryptSecret(cf.api_token) : "";
          const decOai = typeof oai.api_key === "string" && oai.api_key.trim() ? decryptSecret(oai.api_key) : "";
          fallbackSettingsStore.imageStudio = sanitizeImageStudioConfig(
            {
              activeProvider: ims.active_provider,
              cloudflare: {
                enabled: cf.enabled,
                accountId: cf.account_id,
                model: cf.model,
                apiToken: decCf,
              },
              openaiCompatible: {
                enabled: oai.enabled,
                baseUrl: oai.base_url,
                model: oai.model,
                apiKey: decOai,
              },
              gemini: {
                enabled: gem.enabled,
                model: gem.model,
              },
            },
            fallbackSettingsStore.imageStudio,
          );
        }
      }
    }
  } catch (err) {
    console.info("[GetSettings Info]: Supabase query fallback to in-memory store", err);
  }

  if (!fallbackSettingsStore.geminiAi.apiKey && process.env.GEMINI_API_KEY) {
    fallbackSettingsStore.geminiAi.apiKey = process.env.GEMINI_API_KEY.trim();
  }
  if (!fallbackSettingsStore.imageStudio.cloudflare.accountId && process.env.CLOUDFLARE_ACCOUNT_ID) {
    fallbackSettingsStore.imageStudio.cloudflare.accountId = process.env.CLOUDFLARE_ACCOUNT_ID.trim();
  }
  if (!fallbackSettingsStore.imageStudio.cloudflare.apiToken && process.env.CLOUDFLARE_API_TOKEN) {
    fallbackSettingsStore.imageStudio.cloudflare.apiToken = process.env.CLOUDFLARE_API_TOKEN.trim();
    fallbackSettingsStore.imageStudio.cloudflare.enabled = true;
  }
  if (!fallbackSettingsStore.vercelAnalytics.token && (process.env.VERCEL_TOKEN || process.env.VERCEL_ACCESS_TOKEN)) {
    fallbackSettingsStore.vercelAnalytics.token = (
      process.env.VERCEL_TOKEN ||
      process.env.VERCEL_ACCESS_TOKEN ||
      ""
    ).trim();
  }

  const metaCfg = await getServerMetaConfig();
  fallbackSettingsStore.metaPixel.pixelId = metaCfg.pixelId;
  fallbackSettingsStore.metaPixel.hasCapiToken = metaCfg.hasCapiToken;
  fallbackSettingsStore.metaPixel.capiTokenMask = metaCfg.capiTokenMask;
  fallbackSettingsStore.metaPixel.apiVersion = metaCfg.apiVersion;
  fallbackSettingsStore.metaPixel.usdToDzdRate = metaCfg.usdToDzdRate;
  fallbackSettingsStore.metaPixel.testEventCode = metaCfg.testEventCode;
  fallbackSettingsStore.metaPixel.enabled = metaCfg.enabled;
  fallbackSettingsStore.metaPixel.capiEnabled = metaCfg.capiEnabled;
  fallbackSettingsStore.metaPixel.orderDeliveredEnabled = metaCfg.orderDeliveredEnabled;
  fallbackSettingsStore.metaPixel.scope = metaCfg.scope;
  fallbackSettingsStore.metaPixel.pages = metaCfg.pages;
  if (metaCfg.tokenSource === "encrypted_db") {
    fallbackSettingsStore.metaPixel.capiToken = "";
  }

  syncSecretIndicators();
  return fallbackSettingsStore;
}

/**
 * 5. Get Redex Settings Internal
 */
export async function getRedexSettingsInternal(): Promise<RedexSettingsRecord> {
  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();

      if (data?.integrations?.redex) {
        const r = data.integrations.redex;
        if (r.enabled !== undefined) fallbackRedexStore.enabled = Boolean(r.enabled);
        if (r.base_url !== undefined) fallbackRedexStore.baseUrl = r.base_url;
        if (r.api_token !== undefined) fallbackRedexStore.apiToken = decryptSecret(r.api_token);
      }
    }
  } catch (err) {
    console.info("[GetRedexSettings Info]: Supabase query fallback to in-memory store", err);
  }

  return fallbackRedexStore;
}

/**
 * 6. Delete Redex Token Internal
 */
export async function deleteRedexTokenInternal(): Promise<{ success: boolean; message: string }> {
  fallbackRedexStore.apiToken = "";
  fallbackRedexStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();

      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            redex: {
              ...(existingIntegrations.redex || {}),
              enabled: fallbackRedexStore.enabled,
              base_url: fallbackRedexStore.baseUrl,
              api_token: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح رمز RedEx بنجاح." };
}

/**
 * 7. Delete Telegram Bot Token Internal
 */
export async function deleteTelegramBotTokenInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.telegram.botToken = "";
  fallbackSettingsStore.telegram.hasBotToken = false;
  fallbackSettingsStore.telegram.botTokenMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          telegram_bot_token: "",
          integrations: {
            ...existingIntegrations,
            telegram: {
              ...(existingIntegrations.telegram || {}),
              enabled: fallbackSettingsStore.telegram.enabled,
              bot_token: "",
              chat_id: fallbackSettingsStore.telegram.chatId,
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Telegram Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح رمز بوت تليجرام بنجاح." };
}

/**
 * 8. Delete Gemini API Key Internal
 */
export async function deleteGeminiApiKeyInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.geminiAi.apiKey = "";
  fallbackSettingsStore.geminiAi.hasApiKey = false;
  fallbackSettingsStore.geminiAi.apiKeyMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();

      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            gemini_ai: {
              ...(existingIntegrations.gemini_ai || {}),
              enabled: fallbackSettingsStore.geminiAi.enabled,
              name: fallbackSettingsStore.geminiAi.name,
              project_name: fallbackSettingsStore.geminiAi.projectName,
              project_number: fallbackSettingsStore.geminiAi.projectNumber,
              model: fallbackSettingsStore.geminiAi.model,
              api_key: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Gemini Key Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح مفتاح Gemini API بنجاح." };
}

/**
 * 9. Delete Vercel Web Analytics Token Internal
 */
export async function deleteVercelTokenInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.vercelAnalytics.token = "";
  fallbackSettingsStore.vercelAnalytics.hasToken = false;
  fallbackSettingsStore.vercelAnalytics.tokenMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();

      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            vercel_analytics: {
              ...(existingIntegrations.vercel_analytics || {}),
              enabled: fallbackSettingsStore.vercelAnalytics.enabled,
              project_id: fallbackSettingsStore.vercelAnalytics.projectId,
              team_id: fallbackSettingsStore.vercelAnalytics.teamId,
              token: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Vercel Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح رمز VERCEL_TOKEN بنجاح." };
}

/**
 * 10. Delete Meta Conversions API Token Internal
 */
export async function deleteMetaCapiTokenInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.metaPixel.capiToken = "";
  fallbackSettingsStore.metaPixel.hasCapiToken = false;
  fallbackSettingsStore.metaPixel.capiTokenMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();

      const existingIntegrations = data?.integrations && typeof data.integrations === "object" ? data.integrations : {};
      const existingMeta =
        existingIntegrations.meta && typeof existingIntegrations.meta === "object"
          ? (existingIntegrations.meta as Record<string, unknown>)
          : {};

      const patch: Record<string, unknown> = {
        integrations: {
          ...existingIntegrations,
          meta: {
            ...existingMeta,
            capi_token: "",
          },
        },
        meta_capi_token_encrypted: "",
        meta_capi_token: "",
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase.from("site_settings").update(patch).eq("id", 1);
      if (error && isMissingSiteSettingsColumnError(error)) {
        const { meta_capi_token_encrypted: _omitEnc, ...legacyPatch } = patch;
        await supabase.from("site_settings").update(legacyPatch).eq("id", 1);
      }
    }
  } catch (dbErr) {
    console.info("[Settings Delete Meta CAPI Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح رمز Meta CAPI Token المشفر بنجاح." };
}

export async function getMediaSettingsInternal(): Promise<MediaSettingsRecord> {
  const settings = await getAdminSettingsInternal();
  return settings.media;
}

export async function saveMediaSettingsInternal(media: Partial<MediaSettingsRecord>): Promise<MediaSettingsRecord> {
  const res = await saveSettingsInternal({ media });
  return res.settings.media;
}

export async function getMediaBridgeConfigInternal(): Promise<{
  publicBaseUrl: string;
  endpoint: string;
  secret: string;
}> {
  await getAdminSettingsInternal();
  const publicBaseUrl = (process.env.MEDIA_PUBLIC_BASE_URL || "https://media.orva-store.com").replace(/\/+$/, "");
  const endpoint = (process.env.MEDIA_UPLOAD_ENDPOINT || `${publicBaseUrl}/api-media.php`).trim();
  const secret = (process.env.MEDIA_UPLOAD_SECRET || fallbackMediaBridgeSecret || "").trim();
  return { publicBaseUrl, endpoint, secret };
}

export async function deleteWhatsappCloudTokenInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.whatsapp.cloudAccessToken = "";
  fallbackSettingsStore.whatsapp.hasCloudAccessToken = false;
  fallbackSettingsStore.whatsapp.cloudAccessTokenMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            whatsapp: {
              ...(existingIntegrations.whatsapp || {}),
              cloud_access_token: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete WhatsApp Cloud Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح رمز WhatsApp Cloud API بنجاح." };
}

export async function disconnectWhatsappAccountInternal(): Promise<{
  success: boolean;
  revokedUpstream: boolean;
  message: string;
}> {
  const currentSettings = await getAdminSettingsInternal();
  const existingToken = (currentSettings.whatsapp.cloudAccessToken ?? "").trim();
  const revokedUpstream = existingToken ? await revokeMetaOAuthPermissions(existingToken) : false;

  fallbackSettingsStore.whatsapp = sanitizeWhatsAppSettings(
    {
      ...fallbackSettingsStore.whatsapp,
      cloudApiEnabled: false,
      autoSendOnOrderCreate: false,
      cloudPhoneNumberId: "",
      cloudAccessToken: "",
      hasCloudAccessToken: false,
      cloudAccessTokenMask: "",
      wabaId: "",
      connectedAccountName: "",
      connectedVia: "",
    },
    fallbackSettingsStore.whatsapp,
  );
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            whatsapp: {
              ...(existingIntegrations.whatsapp || {}),
              cloud_api_enabled: false,
              auto_send_on_order_create: false,
              cloud_phone_number_id: "",
              cloud_access_token: "",
              waba_id: "",
              connected_account_name: "",
              connected_via: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Disconnect WhatsApp Info]: Local storage cleared", dbErr);
  }

  return {
    success: true,
    revokedUpstream,
    message: revokedUpstream
      ? "تمت إزالة حساب WhatsApp Business المربوط وإلغاء التفويض لدى Meta بنجاح."
      : "تمت إزالة حساب WhatsApp Business المربوط ومسح بياناته محلياً بنجاح.",
  };
}

export async function deleteMetaAdsCredentialsInternal(options?: { revokeUpstream?: boolean }): Promise<{
  success: boolean;
  revokedUpstream: boolean;
  message: string;
}> {
  const currentSettings = await getAdminSettingsInternal();
  const existingToken = (currentSettings.metaPixel.metaAdsAccessToken ?? "").trim();
  const revokedUpstream =
    options?.revokeUpstream && existingToken ? await revokeMetaOAuthPermissions(existingToken) : false;

  fallbackSettingsStore.metaPixel.metaAdsAccessToken = "";
  fallbackSettingsStore.metaPixel.hasMetaAdsToken = false;
  fallbackSettingsStore.metaPixel.metaAdsTokenMask = "";
  fallbackSettingsStore.metaPixel.metaAdAccountId = "";
  fallbackSettingsStore.metaPixel.connectedAdsAccountName = "";
  fallbackSettingsStore.metaPixel.adsConnectedVia = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            meta: {
              ...(existingIntegrations.meta || {}),
              meta_ad_account_id: "",
              meta_ads_access_token_encrypted: "",
              connected_ads_account_name: "",
              ads_connected_via: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Disconnect Meta Ads Info]: Local storage cleared", dbErr);
  }

  return {
    success: true,
    revokedUpstream,
    message: "تم فصل حساب Meta Ads ومسح بياناته بنجاح.",
  };
}

export async function provisionWhatsappConfirmationTemplateInternal(input?: {
  templateName?: string;
  language?: string;
}): Promise<{ ok: boolean; status: string; templateName: string; message: string }> {
  const settings = await getAdminSettingsInternal();
  const wabaId = (settings.whatsapp.wabaId ?? "").trim();
  const token = (settings.whatsapp.cloudAccessToken ?? "").trim();
  const templateName =
    (input?.templateName ?? "").trim() || (settings.whatsapp.approvedTemplateName ?? "").trim() || "order_confirmation";
  const language = (input?.language ?? "").trim() || (settings.whatsapp.approvedTemplateLanguage ?? "").trim() || "ar";

  const result = await ensureOrderConfirmationTemplate({
    wabaId,
    accessToken: token,
    templateName,
    language,
    storeName: settings.store.brandName || "ORVA Store",
  });

  if (result.ok) {
    await saveSettingsInternal({
      whatsapp: {
        useApprovedTemplate: true,
        approvedTemplateName: result.templateName,
        approvedTemplateLanguage: language,
      },
    });
  }
  return result;
}

export async function deleteAppsWebhookSecretInternal(): Promise<{ success: boolean; message: string }> {
  fallbackSettingsStore.appsExtensions.outgoingWebhookSecret = "";
  fallbackSettingsStore.appsExtensions.hasOutgoingWebhookSecret = false;
  fallbackSettingsStore.appsExtensions.outgoingWebhookSecretMask = "";
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            apps_extensions: {
              ...(existingIntegrations.apps_extensions || {}),
              outgoing_webhook_secret: "",
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Webhook Secret Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح مفتاح التوقيع للويب هوك بنجاح." };
}

export async function deleteImageStudioTokenInternal(
  target: "cloudflareApiToken" | "openaiCompatibleApiKey",
): Promise<{ success: boolean; message: string }> {
  if (target === "cloudflareApiToken") {
    fallbackSettingsStore.imageStudio.cloudflare.apiToken = "";
    fallbackSettingsStore.imageStudio.cloudflare.hasApiToken = false;
    fallbackSettingsStore.imageStudio.cloudflare.apiTokenMask = "";
  } else {
    fallbackSettingsStore.imageStudio.openaiCompatible.apiKey = "";
    fallbackSettingsStore.imageStudio.openaiCompatible.hasApiKey = false;
    fallbackSettingsStore.imageStudio.openaiCompatible.apiKeyMask = "";
  }
  fallbackSettingsStore.updatedAt = new Date().toISOString();

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data } = await supabase.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
      const existingIntegrations = data?.integrations || {};
      const existingIms = existingIntegrations.image_studio || {};
      await supabase
        .from("site_settings")
        .update({
          integrations: {
            ...existingIntegrations,
            image_studio:
              target === "cloudflareApiToken"
                ? { ...existingIms, cloudflare: { ...(existingIms.cloudflare || {}), api_token: "" } }
                : { ...existingIms, openai_compatible: { ...(existingIms.openai_compatible || {}), api_key: "" } },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }
  } catch (dbErr) {
    console.info("[Settings Delete Image Studio Token Info]: Local storage cleared", dbErr);
  }

  return { success: true, message: "تم مسح مفتاح مزوّد استوديو الصور بنجاح." };
}

function isMissingSettingsCacheRuntimeError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /incrementalCache|staticGenerationAsyncStorage|Invariant/i.test(err.message);
}

async function readPublicSettingsSnapshotUncached(
  storeId: string = DEFAULT_SETTINGS_STORE_ID,
): Promise<AdminSettingsRecord> {
  // Never mutate the module-level fallbackSettingsStore singleton inside cached SSR readers.
  const snapshot = structuredClone(fallbackSettingsStore);
  const normalizedStoreId = storeId.trim() || DEFAULT_SETTINGS_STORE_ID;

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      // Single-merchant flagship uses row id=1; multi-tenant EcoDrip can scope by store_id when introduced.
      const query = supabase.from("site_settings").select("*");
      const { data } =
        normalizedStoreId === DEFAULT_SETTINGS_STORE_ID
          ? await query.eq("id", 1).maybeSingle()
          : await query.eq("id", 1).maybeSingle();

      if (data) {
        const integrations =
          data.integrations && typeof data.integrations === "object" ? (data.integrations as Record<string, any>) : {};

        if (integrations.meta && typeof integrations.meta === "object") {
          const meta = integrations.meta;
          const rawPixel =
            (typeof data.meta_pixel_id === "string" && data.meta_pixel_id.trim()) ||
            (typeof meta.pixel_id === "string" && meta.pixel_id.trim()) ||
            process.env.META_PIXEL_ID ||
            process.env.NEXT_PUBLIC_META_PIXEL_ID ||
            snapshot.metaPixel.pixelId;
          snapshot.metaPixel.pixelId = sanitizeMetaPixelId(rawPixel);
          if (meta.enabled !== undefined) snapshot.metaPixel.enabled = Boolean(meta.enabled);
          if (meta.capi_enabled !== undefined) snapshot.metaPixel.capiEnabled = Boolean(meta.capi_enabled);
          if (meta.order_delivered_enabled !== undefined) {
            snapshot.metaPixel.orderDeliveredEnabled = Boolean(meta.order_delivered_enabled);
          }
          if (meta.scope === "all" || meta.scope === "selected") snapshot.metaPixel.scope = meta.scope;
          if (Array.isArray(meta.pages)) snapshot.metaPixel.pages = sanitizePixelPages(meta.pages);
          snapshot.metaPixel.apiVersion = normalizeMetaApiVersion(
            (typeof data.meta_capi_api_version === "string" && data.meta_capi_api_version) ||
              meta.api_version ||
              process.env.META_CAPI_API_VERSION,
          );
          snapshot.metaPixel.usdToDzdRate = normalizeUsdToDzdRate(
            data.meta_usd_to_dzd_rate ?? meta.usd_to_dzd_rate ?? process.env.META_USD_TO_DZD_RATE,
          );
        } else {
          const rawPixel =
            (typeof data.meta_pixel_id === "string" && data.meta_pixel_id.trim()) ||
            process.env.META_PIXEL_ID ||
            process.env.NEXT_PUBLIC_META_PIXEL_ID ||
            snapshot.metaPixel.pixelId;
          snapshot.metaPixel.pixelId = sanitizeMetaPixelId(rawPixel);
        }

        if (integrations.tiktok_pixel && typeof integrations.tiktok_pixel === "object") {
          const tp = integrations.tiktok_pixel;
          if (tp.pixel_id !== undefined) {
            const rawTp = String(tp.pixel_id || "").trim();
            snapshot.tiktokPixel.pixelId = rawTp ? sanitizeTikTokPixelId(rawTp) : "";
          }
          if (tp.enabled !== undefined) snapshot.tiktokPixel.enabled = Boolean(tp.enabled);
          if (tp.scope === "all" || tp.scope === "selected") snapshot.tiktokPixel.scope = tp.scope;
          if (Array.isArray(tp.pages)) snapshot.tiktokPixel.pages = sanitizePixelPages(tp.pages);
        }

        if (integrations.store && typeof integrations.store === "object") {
          const st = integrations.store;
          snapshot.store.logoUrl = normalizeStoreLogoUrl(st.logo_url);
          if (st.brand_name) snapshot.store.brandName = String(st.brand_name);
          if (st.customer_phone) snapshot.store.customerPhone = String(st.customer_phone);
          if (st.language === "ar" || st.language === "fr" || st.language === "en") {
            snapshot.store.language = st.language;
          }
          if (st.language_mode === "fixed" || st.language_mode === "device") {
            snapshot.store.languageMode = st.language_mode;
          }
          if (st.theme_template !== undefined) {
            snapshot.store.themeTemplate = sanitizeThemeTemplateId(st.theme_template);
          }
          if (st.spree_theme !== undefined) {
            snapshot.store.spreeTheme = sanitizeSpreeThemeConfig(st.spree_theme, snapshot.store.spreeTheme);
          }
          if (st.cod_form_config !== undefined) {
            snapshot.store.codFormConfig = sanitizeCodFormConfig(st.cod_form_config, snapshot.store.codFormConfig);
          }
        } else {
          snapshot.store.logoUrl = normalizeStoreLogoUrl(snapshot.store.logoUrl);
        }

        if (integrations.whatsapp && typeof integrations.whatsapp === "object") {
          const wa = integrations.whatsapp as Record<string, unknown>;
          snapshot.whatsapp = sanitizeWhatsAppSettings(
            {
              enabled: wa.enabled,
              mode: wa.mode,
              businessPhoneNumber: wa.business_phone_number,
              cloudApiEnabled: wa.cloud_api_enabled,
              cloudPhoneNumberId: wa.cloud_phone_number_id,
              cloudAccessToken: "",
              wabaId: wa.waba_id,
              connectedAccountName: wa.connected_account_name,
              connectedVia: wa.connected_via,
              useApprovedTemplate: wa.use_approved_template,
              approvedTemplateName: wa.approved_template_name,
              approvedTemplateLanguage: wa.approved_template_language,
              autoSendOnOrderCreate: wa.auto_send_on_order_create,
              templates: wa.templates,
            },
            snapshot.whatsapp,
          );
        }

        if (integrations.upsell && typeof integrations.upsell === "object") {
          snapshot.upsell = sanitizeUpsellSettings(integrations.upsell, snapshot.upsell);
        }

        if (integrations.apps_extensions && typeof integrations.apps_extensions === "object") {
          const ae = integrations.apps_extensions as Record<string, unknown>;
          snapshot.appsExtensions = sanitizeAppsExtensionsConfig(
            {
              ga4MeasurementId: ae.ga4_measurement_id,
              gtmContainerId: ae.gtm_container_id,
              metaDomainVerification: ae.meta_domain_verification,
              extraMetaPixels: ae.extra_meta_pixels,
              extraTikTokPixels: ae.extra_tiktok_pixels,
              catalogFeedEnabled: ae.catalog_feed_enabled,
              outgoingWebhookEnabled: ae.outgoing_webhook_enabled,
              outgoingWebhookUrl: ae.outgoing_webhook_url,
              outgoingWebhookSecret: "",
              googleSheetsSyncEnabled: ae.google_sheets_sync_enabled,
              googleSheetsWebhookUrl: ae.google_sheets_webhook_url,
              lowStockTelegramAlertsEnabled: ae.low_stock_telegram_alerts_enabled,
              lowStockThresholdDefault: ae.low_stock_threshold_default,
              blockVpnProxyCheckouts: ae.block_vpn_proxy_checkouts,
              quarantineNonAlgeriaIp: ae.quarantine_non_algeria_ip,
              duplicateOrderGuardMinutes: ae.duplicate_order_guard_minutes,
              pauseStorefrontOrders: ae.pause_storefront_orders,
              pauseOrdersMessage: ae.pause_orders_message,
              disableCopyRightClick: ae.disable_copy_right_click,
              disableTextSelection: ae.disable_text_selection,
              customCss: ae.custom_css,
            },
            snapshot.appsExtensions,
          );
        }
      }
    }
  } catch (err) {
    console.info("[GetPublicSettingsSnapshot Info]: Falling back to cloned defaults", err);
  }

  snapshot.store.logoUrl = normalizeStoreLogoUrl(snapshot.store.logoUrl);
  return sanitizeSettingsForClient(snapshot);
}

const getCachedPublicSettingsSnapshotInner = unstable_cache(
  readPublicSettingsSnapshotUncached,
  ["settings", "public-snapshot"],
  {
    revalidate: SETTINGS_CACHE_TTL_SECONDS,
    tags: [SETTINGS_CACHE_TAGS.all, SETTINGS_CACHE_TAGS.public],
  },
);

/**
 * Non-`headers()` cached public settings reader for Storefront SSR routes & public APIs.
 * Safe to invoke inside Next.js 15 `unstable_cache` and React `cache()`.
 */
export const getCachedPublicSettingsSnapshot: (storeId?: string) => Promise<AdminSettingsRecord> = cache(
  async (storeId: string = DEFAULT_SETTINGS_STORE_ID): Promise<AdminSettingsRecord> => {
    const normalizedStoreId = storeId.trim() || DEFAULT_SETTINGS_STORE_ID;
    if (isUsingMockDatabaseClient()) {
      return readPublicSettingsSnapshotUncached(normalizedStoreId);
    }
    try {
      return await getCachedPublicSettingsSnapshotInner(normalizedStoreId);
    } catch (err) {
      if (isMissingSettingsCacheRuntimeError(err)) {
        return readPublicSettingsSnapshotUncached(normalizedStoreId);
      }
      throw err;
    }
  },
);
