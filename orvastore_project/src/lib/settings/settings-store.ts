/**
 * ORVA Store — Settings Types and In-Memory Fallback Store
 * Kept separate from Server Actions to satisfy Next.js 'use server' export restrictions.
 */

import { DEFAULT_IMAGE_STUDIO_CONFIG, type ImageStudioProviderConfig } from "@/lib/ai/image-studio-config";
import { DEFAULT_PROFITABILITY_SETTINGS, type ProfitabilitySettingsConfig } from "@/lib/analytics/profitability-config";
import { DEFAULT_UPSELL_SETTINGS, type UpsellSettingsConfig } from "@/lib/conversion/upsell-config";
import { DEFAULT_WHATSAPP_SETTINGS, type WhatsAppSettingsConfig } from "@/lib/conversion/whatsapp-config";
import { type AppsExtensionsConfig, DEFAULT_APPS_EXTENSIONS_CONFIG } from "@/lib/integrations/apps-extensions";
import type {
  CodFormCustomizationConfig,
  StorefrontSpreeThemeConfig,
  StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";
import { DEFAULT_COD_FORM_CONFIG, DEFAULT_SPREE_THEME_CONFIG } from "@/lib/settings/storefront-theme";

/** Official ORVA DZ store emblem & branding default URL. */
export const OFFICIAL_STORE_LOGO_URL = "/images/orva-logo.png";

/** Upgrades legacy/empty/unsafe store logo paths to a validated safe logo URL or the official ORVA DZ emblem. */
export function normalizeStoreLogoUrl(url?: string | null): string {
  const trimmed = typeof url === "string" ? url.trim() : "";
  if (!trimmed || trimmed === "/images/orva-logo.svg" || trimmed === OFFICIAL_STORE_LOGO_URL) {
    return OFFICIAL_STORE_LOGO_URL;
  }
  if (/^\/(?!\/)[A-Za-z0-9_./-]{1,256}$/.test(trimmed) && !trimmed.includes("..")) {
    return trimmed;
  }
  if (!/["'<>`\s]/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:") {
        return trimmed;
      }
    } catch {
      return OFFICIAL_STORE_LOGO_URL;
    }
  }
  return OFFICIAL_STORE_LOGO_URL;
}

export const MEDIA_MIN_UPLOAD_MB = 4;
export const MEDIA_MAX_UPLOAD_MB = 100;
export const MEDIA_DEFAULT_UPLOAD_MB = 10;

export const DEFAULT_TIKTOK_PIXEL_ID = "DC4QJAJC77U6QF2N05JG";

export function sanitizeTikTokPixelId(value: unknown): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9_-]{8,40}$/.test(trimmed) ? trimmed : "";
}

export function clampMaxUploadSizeMb(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return MEDIA_DEFAULT_UPLOAD_MB;
  return Math.min(MEDIA_MAX_UPLOAD_MB, Math.max(MEDIA_MIN_UPLOAD_MB, Math.round(num)));
}

export function clampWebpQuality(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0.85;
  return Math.min(0.95, Math.max(0.5, Math.round(num * 100) / 100));
}

export function maskSecret(secret?: string | null): string {
  const clean = typeof secret === "string" ? secret.trim() : "";
  if (!clean) return "";
  if (clean.length <= 8) return "•".repeat(clean.length);
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export interface MediaSettingsRecord {
  maxUploadSizeMb: number;
  webpCompressionEnabled: boolean;
  webpQuality: number;
}

export interface AdminSettingsPayload {
  metaPixel?: {
    pixelId?: string;
    capiToken?: string;
    testEventCode?: string;
    apiVersion?: string;
    usdToDzdRate?: number;
    enabled?: boolean;
    capiEnabled?: boolean;
    orderDeliveredEnabled?: boolean;
    scope?: "all" | "selected";
    pages?: string[];
    metaAppId?: string;
    metaAppSecret?: string;
    hasMetaAppSecret?: boolean;
    metaAppSecretMask?: string;
    metaAdAccountId?: string;
    metaAdsAccessToken?: string;
    connectedAdsAccountName?: string;
    adsConnectedVia?: "manual" | "meta_oauth" | "";
  };
  tiktokPixel?: {
    pixelId?: string;
    eventsApiToken?: string;
    testEventCode?: string;
    enabled?: boolean;
    scope?: "all" | "selected";
    pages?: string[];
  };
  telegram?: {
    botToken?: string;
    chatId?: string;
    enabled?: boolean;
    templates?: Record<string, unknown>;
  };
  couriers?: {
    activeProvider?: "mock" | "yalidine" | "zr_express" | string;
    yalidine?: {
      apiId?: string;
      apiToken?: string;
      defaultDeliveryType?: "DOMICILE" | "STOP_DESK";
    };
    zrExpress?: {
      apiKey?: string;
      apiSecret?: string;
    };
  };
  store?: {
    logoUrl?: string;
    brandName?: string;
    customerPhone?: string;
    language?: "ar" | "fr" | "en";
    languageMode?: "fixed" | "device";
    themeTemplate?: StoreThemeTemplateId;
    spreeTheme?: Partial<StorefrontSpreeThemeConfig>;
    codFormConfig?: Partial<CodFormCustomizationConfig>;
  };
  redex?: {
    enabled?: boolean;
    baseUrl?: string;
    apiToken?: string;
  };
  geminiAi?: {
    enabled?: boolean;
    name?: string;
    projectName?: string;
    projectNumber?: string;
    model?: string;
    apiKey?: string;
  };
  vercelAnalytics?: {
    enabled?: boolean;
    token?: string;
    projectId?: string;
    teamId?: string;
  };
  media?: {
    maxUploadSizeMb?: number;
    webpCompressionEnabled?: boolean;
    webpQuality?: number;
    bridgeSecret?: string;
  };
  whatsapp?: Partial<WhatsAppSettingsConfig>;
  upsell?: Partial<UpsellSettingsConfig>;
  profitability?: Partial<ProfitabilitySettingsConfig>;
  appsExtensions?: Partial<AppsExtensionsConfig>;
  imageStudio?: Partial<ImageStudioProviderConfig>;
  action?: string;
  integration?: string;
  field?: string;
}

export interface AdminSettingsRecord {
  metaPixel: {
    pixelId: string;
    capiToken: string;
    hasCapiToken: boolean;
    capiTokenMask: string;
    apiVersion: string;
    usdToDzdRate: number;
    testEventCode: string;
    enabled: boolean;
    capiEnabled: boolean;
    orderDeliveredEnabled?: boolean;
    scope: "all" | "selected";
    pages: string[];
    sha256DeduplicationActive: boolean;
    metaAppId?: string;
    metaAppSecret?: string;
    hasMetaAppSecret?: boolean;
    metaAppSecretMask?: string;
    metaAdAccountId?: string;
    metaAdsAccessToken?: string;
    hasMetaAdsToken?: boolean;
    metaAdsTokenMask?: string;
    connectedAdsAccountName?: string;
    adsConnectedVia?: "manual" | "meta_oauth" | "";
  };
  tiktokPixel: {
    pixelId: string;
    eventsApiToken?: string;
    hasEventsApiToken?: boolean;
    eventsApiTokenMask?: string;
    testEventCode?: string;
    enabled: boolean;
    scope: "all" | "selected";
    pages: string[];
  };
  telegram: {
    botToken: string;
    hasBotToken?: boolean;
    botTokenMask?: string;
    chatId: string;
    enabled: boolean;
    templates: Record<string, unknown>;
  };
  couriers: {
    activeProvider: string;
    yalidine: {
      apiId: string;
      apiToken: string;
      hasApiToken?: boolean;
      apiTokenMask?: string;
      defaultDeliveryType: "DOMICILE" | "STOP_DESK";
    };
    zrExpress: {
      apiKey: string;
      apiSecret: string;
      hasCredentials?: boolean;
    };
  };
  store: {
    logoUrl: string;
    brandName: string;
    customerPhone: string;
    language: "ar" | "fr" | "en";
    languageMode: "fixed" | "device";
    themeTemplate: StoreThemeTemplateId;
    spreeTheme: StorefrontSpreeThemeConfig;
    codFormConfig: CodFormCustomizationConfig;
  };
  geminiAi: {
    enabled: boolean;
    name: string;
    projectName: string;
    projectNumber: string;
    model: string;
    apiKey: string;
    hasApiKey?: boolean;
    apiKeyMask?: string;
  };
  vercelAnalytics: {
    enabled: boolean;
    token: string;
    hasToken?: boolean;
    tokenMask?: string;
    projectId: string;
    teamId: string;
  };
  media: MediaSettingsRecord;
  whatsapp: WhatsAppSettingsConfig;
  upsell: UpsellSettingsConfig;
  profitability: ProfitabilitySettingsConfig;
  appsExtensions: AppsExtensionsConfig;
  imageStudio: ImageStudioProviderConfig;
  updatedAt: string;
}

export const fallbackSettingsStore: AdminSettingsRecord = {
  metaPixel: {
    pixelId: process.env.META_PIXEL_ID || process.env.NEXT_PUBLIC_META_PIXEL_ID || "",
    capiToken: "",
    hasCapiToken: false,
    capiTokenMask: "",
    apiVersion: (process.env.META_CAPI_API_VERSION || "v25.0").trim() || "v25.0",
    usdToDzdRate: Number(process.env.META_USD_TO_DZD_RATE) > 0 ? Number(process.env.META_USD_TO_DZD_RATE) : 245,
    testEventCode: process.env.META_TEST_EVENT_CODE || "",
    enabled: true,
    capiEnabled: true,
    orderDeliveredEnabled: true,
    scope: "all",
    pages: ["/checkout", "/pack1", "/pack2", "/pack3"],
    sha256DeduplicationActive: true,
    metaAppId: (process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID || "").trim(),
    metaAppSecret: (process.env.META_APP_SECRET || "").trim(),
    hasMetaAppSecret: Boolean((process.env.META_APP_SECRET || "").trim()),
    metaAppSecretMask: maskSecret(process.env.META_APP_SECRET || ""),
    metaAdAccountId: (process.env.META_AD_ACCOUNT_ID || process.env.FB_AD_ACCOUNT_ID || "").trim(),
    metaAdsAccessToken: (process.env.META_ADS_ACCESS_TOKEN || "").trim(),
    hasMetaAdsToken: Boolean((process.env.META_ADS_ACCESS_TOKEN || "").trim()),
    metaAdsTokenMask: maskSecret(process.env.META_ADS_ACCESS_TOKEN || ""),
    connectedAdsAccountName: "",
    adsConnectedVia: "",
  },
  tiktokPixel: {
    pixelId:
      sanitizeTikTokPixelId(process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || process.env.TIKTOK_PIXEL_ID) ||
      DEFAULT_TIKTOK_PIXEL_ID,
    eventsApiToken: "",
    hasEventsApiToken: Boolean((process.env.TIKTOK_EVENTS_API_TOKEN || "").trim()),
    eventsApiTokenMask: "",
    testEventCode: (process.env.TIKTOK_TEST_EVENT_CODE || "").trim(),
    enabled: true,
    scope: "all",
    pages: ["/checkout", "/pack1", "/pack2", "/pack3"],
  },
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || "",
    hasBotToken: Boolean((process.env.TELEGRAM_BOT_TOKEN || "").trim()),
    botTokenMask: maskSecret(process.env.TELEGRAM_BOT_TOKEN),
    chatId: process.env.TELEGRAM_CHAT_ID || "",
    enabled: true,
    templates: {},
  },
  couriers: {
    activeProvider: "mock",
    yalidine: {
      apiId: process.env.YALIDINE_API_ID || "",
      apiToken: process.env.YALIDINE_API_TOKEN || "",
      hasApiToken: Boolean((process.env.YALIDINE_API_TOKEN || "").trim()),
      apiTokenMask: maskSecret(process.env.YALIDINE_API_TOKEN),
      defaultDeliveryType: "DOMICILE",
    },
    zrExpress: {
      apiKey: process.env.ZR_EXPRESS_API_KEY || "",
      apiSecret: process.env.ZR_EXPRESS_API_SECRET || "",
      hasCredentials: Boolean(
        (process.env.ZR_EXPRESS_API_KEY || "").trim() || (process.env.ZR_EXPRESS_API_SECRET || "").trim(),
      ),
    },
  },
  store: {
    logoUrl: "/images/orva-logo.png",
    brandName: "ORVA Store",
    customerPhone: "0798282495",
    language: "ar",
    languageMode: "fixed",
    themeTemplate: "orva_classic",
    spreeTheme: { ...DEFAULT_SPREE_THEME_CONFIG },
    codFormConfig: { ...DEFAULT_COD_FORM_CONFIG },
  },
  geminiAi: {
    enabled: true,
    name: process.env.GEMINI_AGENT_NAME || "Orva Agent AI",
    projectName: process.env.GEMINI_PROJECT_NAME || "projects/347934146406",
    projectNumber: process.env.GEMINI_PROJECT_NUMBER || "347934146406",
    model: process.env.GEMINI_MODEL || "auto",
    apiKey: process.env.GEMINI_API_KEY || "",
    hasApiKey: Boolean((process.env.GEMINI_API_KEY || "").trim()),
    apiKeyMask: maskSecret(process.env.GEMINI_API_KEY),
  },
  vercelAnalytics: {
    enabled: true,
    token: (process.env.VERCEL_TOKEN || process.env.VERCEL_ACCESS_TOKEN || "").trim(),
    hasToken: Boolean((process.env.VERCEL_TOKEN || process.env.VERCEL_ACCESS_TOKEN || "").trim()),
    tokenMask: maskSecret(process.env.VERCEL_TOKEN || process.env.VERCEL_ACCESS_TOKEN),
    projectId: process.env.VERCEL_PROJECT_ID || "prj_Zm7DPG2CymNdDKu0KxupUZdGp0rx",
    teamId: process.env.VERCEL_TEAM_ID || "team_cYT8gZkkTTbR60uqUXL6aRPH",
  },
  media: {
    maxUploadSizeMb: MEDIA_DEFAULT_UPLOAD_MB,
    webpCompressionEnabled: true,
    webpQuality: 0.85,
  },
  whatsapp: {
    ...DEFAULT_WHATSAPP_SETTINGS,
    templates: { ...DEFAULT_WHATSAPP_SETTINGS.templates },
  },
  upsell: { ...DEFAULT_UPSELL_SETTINGS },
  profitability: {
    ...DEFAULT_PROFITABILITY_SETTINGS,
    campaigns: { ...DEFAULT_PROFITABILITY_SETTINGS.campaigns },
  },
  appsExtensions: {
    ...DEFAULT_APPS_EXTENSIONS_CONFIG,
    extraMetaPixels: [...DEFAULT_APPS_EXTENSIONS_CONFIG.extraMetaPixels],
    extraTikTokPixels: [...DEFAULT_APPS_EXTENSIONS_CONFIG.extraTikTokPixels],
  },
  imageStudio: {
    ...DEFAULT_IMAGE_STUDIO_CONFIG,
    cloudflare: { ...DEFAULT_IMAGE_STUDIO_CONFIG.cloudflare },
    openaiCompatible: { ...DEFAULT_IMAGE_STUDIO_CONFIG.openaiCompatible },
    gemini: { ...DEFAULT_IMAGE_STUDIO_CONFIG.gemini },
  },
  updatedAt: new Date().toISOString(),
};

function resolveSanitizedFlagAndMask(rawSecret: unknown, existingHas?: boolean, existingMask?: string) {
  const clean = typeof rawSecret === "string" ? rawSecret.trim() : "";
  const hasSecret = Boolean(clean || existingHas);
  let mask = "";
  if (clean) {
    mask = maskSecret(clean);
  } else if (hasSecret) {
    mask = existingMask ?? "";
  }
  return { hasSecret, mask };
}

/** Strips server-only secrets before returning settings to client/API callers. */
export function sanitizeSettingsForClient(record: AdminSettingsRecord): AdminSettingsRecord {
  const metaMeta = resolveSanitizedFlagAndMask(
    record.metaPixel.capiToken,
    record.metaPixel.hasCapiToken,
    record.metaPixel.capiTokenMask,
  );
  const metaAdsMeta = resolveSanitizedFlagAndMask(
    record.metaPixel.metaAdsAccessToken,
    record.metaPixel.hasMetaAdsToken,
    record.metaPixel.metaAdsTokenMask,
  );
  const metaAppSecretMeta = resolveSanitizedFlagAndMask(
    record.metaPixel.metaAppSecret,
    record.metaPixel.hasMetaAppSecret,
    record.metaPixel.metaAppSecretMask,
  );
  const ttMeta = resolveSanitizedFlagAndMask(
    record.tiktokPixel.eventsApiToken,
    record.tiktokPixel.hasEventsApiToken,
    record.tiktokPixel.eventsApiTokenMask,
  );
  const tgMeta = resolveSanitizedFlagAndMask(
    record.telegram.botToken,
    record.telegram.hasBotToken,
    record.telegram.botTokenMask,
  );
  const geminiMeta = resolveSanitizedFlagAndMask(
    record.geminiAi.apiKey,
    record.geminiAi.hasApiKey,
    record.geminiAi.apiKeyMask,
  );
  const vercelMeta = resolveSanitizedFlagAndMask(
    record.vercelAnalytics.token,
    record.vercelAnalytics.hasToken,
    record.vercelAnalytics.tokenMask,
  );
  const waMeta = resolveSanitizedFlagAndMask(
    record.whatsapp.cloudAccessToken,
    record.whatsapp.hasCloudAccessToken,
    record.whatsapp.cloudAccessTokenMask,
  );
  const appsWebhookMeta = resolveSanitizedFlagAndMask(
    record.appsExtensions.outgoingWebhookSecret,
    record.appsExtensions.hasOutgoingWebhookSecret,
    record.appsExtensions.outgoingWebhookSecretMask,
  );
  const cfImageMeta = resolveSanitizedFlagAndMask(
    record.imageStudio.cloudflare.apiToken,
    record.imageStudio.cloudflare.hasApiToken,
    record.imageStudio.cloudflare.apiTokenMask,
  );
  const oaiImageMeta = resolveSanitizedFlagAndMask(
    record.imageStudio.openaiCompatible.apiKey,
    record.imageStudio.openaiCompatible.hasApiKey,
    record.imageStudio.openaiCompatible.apiKeyMask,
  );
  const yalidineMeta = resolveSanitizedFlagAndMask(
    record.couriers.yalidine.apiToken,
    record.couriers.yalidine.hasApiToken,
    record.couriers.yalidine.apiTokenMask,
  );
  const zrHasCreds = Boolean(
    record.couriers.zrExpress.apiKey?.trim() ||
      record.couriers.zrExpress.apiSecret?.trim() ||
      record.couriers.zrExpress.hasCredentials,
  );

  const rawRecordWithExtras = record as AdminSettingsRecord & {
    redex?: { enabled?: boolean; baseUrl?: string; apiToken?: string; updatedAt?: string | null };
  };
  const { redex: attachedRedex, media, ...restRecord } = rawRecordWithExtras;
  const { bridgeSecret: _omitBridgeSecret, ...sanitizedMedia } = media as MediaSettingsRecord & {
    bridgeSecret?: string;
  };

  const sanitized: AdminSettingsRecord = {
    ...restRecord,
    media: sanitizedMedia,
    metaPixel: {
      ...record.metaPixel,
      capiToken: "",
      hasCapiToken: metaMeta.hasSecret,
      capiTokenMask: metaMeta.mask,
      metaAdsAccessToken: "",
      hasMetaAdsToken: metaAdsMeta.hasSecret,
      metaAdsTokenMask: metaAdsMeta.mask,
      metaAppSecret: "",
      hasMetaAppSecret: metaAppSecretMeta.hasSecret,
      metaAppSecretMask: metaAppSecretMeta.mask,
    },
    tiktokPixel: {
      ...record.tiktokPixel,
      eventsApiToken: "",
      hasEventsApiToken: ttMeta.hasSecret,
      eventsApiTokenMask: ttMeta.mask,
    },
    telegram: {
      ...record.telegram,
      botToken: "",
      hasBotToken: tgMeta.hasSecret,
      botTokenMask: tgMeta.mask,
    },
    couriers: {
      ...record.couriers,
      yalidine: {
        ...record.couriers.yalidine,
        apiToken: "",
        hasApiToken: yalidineMeta.hasSecret,
        apiTokenMask: yalidineMeta.mask,
      },
      zrExpress: {
        ...record.couriers.zrExpress,
        apiKey: "",
        apiSecret: "",
        hasCredentials: zrHasCreds,
      },
    },
    geminiAi: {
      ...record.geminiAi,
      apiKey: "",
      hasApiKey: geminiMeta.hasSecret,
      apiKeyMask: geminiMeta.mask,
    },
    vercelAnalytics: {
      ...record.vercelAnalytics,
      token: "",
      hasToken: vercelMeta.hasSecret,
      tokenMask: vercelMeta.mask,
    },
    whatsapp: {
      ...record.whatsapp,
      templates: { ...record.whatsapp.templates },
      cloudAccessToken: "",
      hasCloudAccessToken: waMeta.hasSecret,
      cloudAccessTokenMask: waMeta.mask,
    },
    upsell: { ...record.upsell },
    profitability: {
      ...record.profitability,
      campaigns: { ...(record.profitability?.campaigns ?? {}) },
    },
    appsExtensions: {
      ...record.appsExtensions,
      extraMetaPixels: [...record.appsExtensions.extraMetaPixels],
      extraTikTokPixels: [...record.appsExtensions.extraTikTokPixels],
      outgoingWebhookSecret: "",
      hasOutgoingWebhookSecret: appsWebhookMeta.hasSecret,
      outgoingWebhookSecretMask: appsWebhookMeta.mask,
    },
    imageStudio: {
      activeProvider: record.imageStudio.activeProvider,
      cloudflare: {
        ...record.imageStudio.cloudflare,
        apiToken: "",
        hasApiToken: cfImageMeta.hasSecret,
        apiTokenMask: cfImageMeta.mask,
      },
      openaiCompatible: {
        ...record.imageStudio.openaiCompatible,
        apiKey: "",
        hasApiKey: oaiImageMeta.hasSecret,
        apiKeyMask: oaiImageMeta.mask,
      },
      gemini: { ...record.imageStudio.gemini },
    },
  };

  if (attachedRedex && typeof attachedRedex === "object") {
    const redexObj = attachedRedex as {
      apiToken?: string;
      hasApiToken?: boolean;
      apiTokenMask?: string;
    };
    const redexMeta = resolveSanitizedFlagAndMask(redexObj.apiToken, redexObj.hasApiToken, redexObj.apiTokenMask);
    (sanitized as unknown as { redex?: Record<string, unknown> }).redex = {
      ...attachedRedex,
      apiToken: "",
      hasApiToken: redexMeta.hasSecret,
      apiTokenMask: redexMeta.mask,
    };
  }

  return sanitized;
}
