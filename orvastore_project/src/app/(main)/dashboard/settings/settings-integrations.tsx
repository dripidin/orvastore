"use client";

import * as React from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import {
  BarChart3,
  Bot,
  Cable,
  Globe,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Tag,
  Truck,
  Webhook,
} from "lucide-react";

import { confirmAction } from "@/components/confirm-action-host";
import { MediaPickerDialog } from "@/components/media/media-picker-dialog";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RAINBOW_BUTTON_CLASS } from "@/components/ui/rainbow-button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileDropzone } from "@/components/uploads/file-dropzone";
import { DEFAULT_IMAGE_STUDIO_CONFIG, type ImageStudioProviderConfig } from "@/lib/ai/image-studio-config";
import { DEFAULT_UPSELL_SETTINGS, type UpsellSettingsConfig } from "@/lib/conversion/upsell-config";
import { DEFAULT_WHATSAPP_SETTINGS, type WhatsAppSettingsConfig } from "@/lib/conversion/whatsapp-config";
import { type AppsExtensionsConfig, DEFAULT_APPS_EXTENSIONS_CONFIG } from "@/lib/integrations/apps-extensions";
import { prepareImageForUpload } from "@/lib/media/client-image-compress";
import { gatewayHref, isLegacyGatewayRouteParam, resolveGatewayIdFromQuery } from "@/lib/navigation/gateways";
import { getAppRepositoryMode, orvaFetch } from "@/lib/orva-api";
import {
  DEFAULT_SPREE_THEME_CONFIG,
  type StorefrontSpreeThemeConfig,
  type StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";

import { AiGatewayPanel, type GeminiTestSnapshot } from "./_components/ai-gateway-panel";
import { AppsExtensionsHub } from "./_components/apps-extensions-hub";
import { type GatewayCardItem, type GatewayId, GatewaysMatrixHub } from "./_components/gateways-matrix-hub";
import { MetaGatewayPanel } from "./_components/meta-gateway-panel";
import type {
  MetaActionFeedback,
  MetaInspectorDiagnostics,
  MetaOutboxRow,
  MetaTestDiagnostic,
} from "./_components/meta-settings-section";
import { MultiCourierManagerCard } from "./_components/multi-courier-manager-card";
import { StoreProtectionCard } from "./_components/store-protection-card";
import { TelegramGatewayPanel } from "./_components/telegram-gateway-panel";
import { ThemeFormCustomizerCard } from "./_components/theme-form-customizer-card";
import { TikTokGatewayPanel } from "./_components/tiktok-gateway-panel";
import { UpsellSettingsPanel } from "./_components/upsell-settings-panel";
import { WhatsAppGatewayPanel } from "./_components/whatsapp-gateway-panel";
import {
  deriveTikTokConnectionUiState,
  TIKTOK_API_ENDPOINTS,
  type TikTokConnectionBadgeSummary,
} from "./tiktok-leads-types";

const STORE_LANGUAGE_OPTIONS = [
  { value: "ar", label: "العربية" },
  { value: "fr", label: "Français" },
  { value: "en", label: "English" },
];

/** Rejects empty strings and browser-autofilled / masked bullet placeholders from triggering dirty state or overwrites. */
function hasFreshSecretInput(value: string): boolean {
  const clean = value.trim();
  if (!clean) return false;
  return !clean.includes("•••") && !clean.includes("***") && !/^[•*]+$/.test(clean);
}

const STORE_LANGUAGE_MODE_OPTIONS = [
  { value: "fixed", label: "الإبقاء على لغة المتجر" },
  { value: "device", label: "حسب لغة جهاز الزبون" },
];

interface PublicSettingsPayload {
  redex?: {
    enabled: boolean;
    baseUrl: string;
    isConfigured: boolean;
    tokenSource: string;
    updatedAt: string | null;
    status: string;
  };
  ecotrack?: {
    enabled: boolean;
    baseUrl: string;
    isConfigured: boolean;
    tokenSource: string;
    updatedAt: string | null;
    status: string;
  };
  telegram?: {
    enabled: boolean;
    chatId: string;
    hasBotToken?: boolean;
    botTokenMask?: string;
    isConfigured: boolean;
    tokenSource: string;
    updatedAt: string | null;
    status: string;
    templates?: Record<string, unknown>;
  };
  metaPixel?: {
    enabled: boolean;
    pixelId: string;
    isConfigured: boolean;
    hasCapiToken: boolean;
    capiTokenMask?: string;
    metaAppId?: string;
    hasMetaAppSecret?: boolean;
    metaAppSecretMask?: string;
    metaAdAccountId?: string;
    hasMetaAdsToken?: boolean;
    metaAdsTokenMask?: string;
    connectedAdsAccountName?: string;
    adsConnectedVia?: "manual" | "meta_oauth" | "";
    apiVersion?: string;
    usdToDzdRate?: number;
    testEventCode?: string;
    capiEnabled?: boolean;
    orderDeliveredEnabled?: boolean;
    tokenSource: string;
    scope: string;
    pages: string[];
    updatedAt: string | null;
    status: string;
  };
  tiktokPixel?: {
    enabled: boolean;
    pixelId: string;
    hasEventsApiToken?: boolean;
    eventsApiTokenMask?: string;
    isConfigured: boolean;
    scope: "all" | "selected" | string;
    pages: string[];
    updatedAt: string | null;
    status: string;
  };
  store?: {
    logoUrl?: string;
    brandName?: string;
    language?: "ar" | "fr" | "en";
    languageMode?: "fixed" | "device";
    themeTemplate?: StoreThemeTemplateId;
    spreeTheme?: StorefrontSpreeThemeConfig;
    updatedAt?: string | null;
  };
  media?: {
    maxUploadSizeMb: number;
    webpCompressionEnabled: boolean;
    webpQuality: number;
  };
  geminiAi?: {
    enabled: boolean;
    name: string;
    projectName: string;
    projectNumber: string;
    model: string;
    apiKey?: string;
    hasApiKey?: boolean;
    apiKeyMask?: string;
    isConfigured: boolean;
    tokenSource: string;
    updatedAt: string | null;
    status: string;
  };
  whatsapp?: WhatsAppSettingsConfig;
  upsell?: UpsellSettingsConfig;
  appsExtensions?: AppsExtensionsConfig;
  imageStudio?: ImageStudioProviderConfig;
}

type ActionFeedback = MetaActionFeedback;

type StoreTabId = "general" | "theme" | "conversion" | "security";

function resolveStoreTabId(tabParam: string | null): StoreTabId {
  if (tabParam === "theme" || tabParam === "spree" || tabParam === "themes") return "theme";
  if (tabParam === "conversion" || tabParam === "upsell") return "conversion";
  if (tabParam === "security") return "security";
  return "general";
}

function resolveLegacyGatewayTarget(tabParam: string | null, gwParam: string | null): GatewayId | null {
  const fromGw = resolveGatewayIdFromQuery(gwParam);
  if (fromGw) return fromGw;
  return resolveGatewayIdFromQuery(tabParam);
}

export function SettingsIntegrations({ mode = "settings" }: { mode?: "settings" | "gateways" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const requestedGw = searchParams.get("gw");
  const [activeStoreTab, setActiveStoreTab] = React.useState<StoreTabId>(() => resolveStoreTabId(requestedTab));
  const [activeGateway, setActiveGateway] = React.useState<GatewayId | null>(() =>
    resolveLegacyGatewayTarget(requestedTab, requestedGw),
  );
  const [tiktokStatusSummary, setTiktokStatusSummary] = React.useState<TikTokConnectionBadgeSummary>({
    state: "not_connected",
    badgeStatus: "not_connected",
    labelAr: "غير متصل",
    descriptionAr: "",
    requiresReconnect: false,
  });
  const _repoMode = typeof window !== "undefined" ? getAppRepositoryMode() : "mock";

  React.useEffect(() => {
    if (mode === "settings") {
      if (isLegacyGatewayRouteParam(requestedTab, requestedGw)) {
        const targetGw = resolveLegacyGatewayTarget(requestedTab, requestedGw);
        const nextParams = new URLSearchParams();
        if (targetGw) nextParams.set("gw", targetGw);
        const metaOAuth = searchParams.get("meta_oauth");
        const metaReason = searchParams.get("meta_oauth_reason");
        if (metaOAuth) nextParams.set("meta_oauth", metaOAuth);
        if (metaReason) nextParams.set("meta_oauth_reason", metaReason);
        const qs = nextParams.toString();
        router.replace(qs ? `/dashboard/gateways?${qs}` : "/dashboard/gateways");
        return;
      }
      setActiveStoreTab(resolveStoreTabId(requestedTab));
      return;
    }

    setActiveGateway(resolveLegacyGatewayTarget(requestedTab, requestedGw));
  }, [mode, requestedTab, requestedGw, router, searchParams]);

  // Dynamic Settings State loaded from server
  const [loading, setLoading] = React.useState<boolean>(false);
  const [serverSettings, setServerSettings] = React.useState<PublicSettingsPayload | null>(null);

  // RedEx Form State (Sole active shipping configuration)
  const [redexEnabled, setRedexEnabled] = React.useState<boolean>(true);
  const [redexBaseUrl, setRedexBaseUrl] = React.useState<string>("https://redex.ecotrack.dz");
  const [redexToken, setRedexToken] = React.useState<string>("");
  const [_redexSaving, setRedexSaving] = React.useState<boolean>(false);
  const [_redexTesting, setRedexTesting] = React.useState<boolean>(false);
  const [_redexFeedback, setRedexFeedback] = React.useState<ActionFeedback | null>(null);

  // Telegram Form State (ORVA Store Telegram Bot Order Alerts)
  const [tgEnabled, setTgEnabled] = React.useState<boolean>(true);
  const [tgChatId, setTgChatId] = React.useState<string>("");
  const [tgBotToken, setTgBotToken] = React.useState<string>("");
  const [tgSaving, setTgSaving] = React.useState<boolean>(false);
  const [tgTesting, setTgTesting] = React.useState<boolean>(false);
  const [tgSendingTestAlert, setTgSendingTestAlert] = React.useState<boolean>(false);
  const [tgAlertPreview, setTgAlertPreview] = React.useState<string | null>(null);
  const [tgVerifiedReadyToSave, setTgVerifiedReadyToSave] = React.useState<boolean>(false);
  const [tgFeedback, setTgFeedback] = React.useState<ActionFeedback | null>(null);

  // Meta Pixel & Conversions API Form State
  const STOREFRONT_PAGE_OPTIONS: { path: string; label: string }[] = [
    { path: "/", label: "الصفحة الرئيسية (/)" },
    { path: "/pack1", label: "Pack 1 Pro 4-in-1 (/pack1)" },
    { path: "/pack2", label: "Pack 2 Crown Elite (/pack2)" },
    { path: "/pack3", label: "Pack 3 Soudure Pro (/pack3)" },
    { path: "/checkout/confirmation", label: "تأكيد الطلب (/checkout/confirmation)" },
  ];
  const [metaEnabled, setMetaEnabled] = React.useState<boolean>(true);
  const [metaCapiEnabled, setMetaCapiEnabled] = React.useState<boolean>(true);
  const [metaOrderDeliveredEnabled, setMetaOrderDeliveredEnabled] = React.useState<boolean>(true);
  const [metaPixelId, setMetaPixelId] = React.useState<string>("");
  const [metaCapiToken, setMetaCapiToken] = React.useState<string>("");
  const [metaAppId, setMetaAppId] = React.useState<string>("");
  const [metaAppSecret, setMetaAppSecret] = React.useState<string>("");
  const [metaAdAccountId, setMetaAdAccountId] = React.useState<string>("");
  const [metaAdsToken, setMetaAdsToken] = React.useState<string>("");
  const [adsOAuthBusy, setAdsOAuthBusy] = React.useState<boolean>(false);
  const [metaTestEventCode, setMetaTestEventCode] = React.useState<string>("");
  const [metaUsdToDzdRate, setMetaUsdToDzdRate] = React.useState<string>("245");
  const [showMetaToken, setShowMetaToken] = React.useState<boolean>(false);
  const [metaScope, setMetaScope] = React.useState<"all" | "selected">("all");
  const [metaPages, setMetaPages] = React.useState<string[]>(STOREFRONT_PAGE_OPTIONS.map((p) => p.path));
  const [metaSaving, setMetaSaving] = React.useState<boolean>(false);
  const [metaTesting, setMetaTesting] = React.useState<boolean>(false);
  const [_metaVerifiedReadyToSave, setMetaVerifiedReadyToSave] = React.useState<boolean>(false);
  const [metaFeedback, setMetaFeedback] = React.useState<ActionFeedback | null>(null);
  const [metaTestDiagnostic, setMetaTestDiagnostic] = React.useState<MetaTestDiagnostic | null>(null);
  const [metaOutboxEvents, setMetaOutboxEvents] = React.useState<MetaOutboxRow[]>([]);
  const [metaInspectorDiag, setMetaInspectorDiag] = React.useState<MetaInspectorDiagnostics | null>(null);
  const [metaOutboxLoading, setMetaOutboxLoading] = React.useState<boolean>(false);
  const [metaOutboxBusyId, setMetaOutboxBusyId] = React.useState<string | null>(null);
  const [metaOutboxFeedback, setMetaOutboxFeedback] = React.useState<ActionFeedback | null>(null);

  // TikTok Pixel State
  const [ttPixelEnabled, setTtPixelEnabled] = React.useState<boolean>(true);
  const [ttPixelId, setTtPixelId] = React.useState<string>("DC4QJAJC77U6QF2N05JG");
  const [ttEventsApiToken, setTtEventsApiToken] = React.useState<string>("");
  const [ttPixelScope, setTtPixelScope] = React.useState<"all" | "selected">("all");
  const [ttPixelPages, setTtPixelPages] = React.useState<string[]>(STOREFRONT_PAGE_OPTIONS.map((p) => p.path));
  const [ttPixelSaving, setTtPixelSaving] = React.useState<boolean>(false);
  const [ttPixelTesting, setTtPixelTesting] = React.useState<boolean>(false);
  const [ttPixelFeedback, setTtPixelFeedback] = React.useState<ActionFeedback | null>(null);

  // Store Logo State
  const [storeLogoUrl, setStoreLogoUrl] = React.useState<string>("/images/orva-logo.png");
  const [brandName, setBrandName] = React.useState("ORVA Store");
  const [storeLanguage, setStoreLanguage] = React.useState<"ar" | "fr" | "en">("ar");
  const [languageMode, setLanguageMode] = React.useState<"fixed" | "device">("fixed");
  const [storeLogoSaving, setStoreLogoSaving] = React.useState<boolean>(false);
  const [logoUploading, setLogoUploading] = React.useState(false);
  const [logoFeedback, setLogoFeedback] = React.useState<ActionFeedback | null>(null);
  const [logoPickerOpen, setLogoPickerOpen] = React.useState<boolean>(false);

  // Storefront Theme Customizer State
  const [themeTemplate, setThemeTemplate] = React.useState<StoreThemeTemplateId>("orva_classic");
  const [spreeTheme, setSpreeTheme] = React.useState<StorefrontSpreeThemeConfig>(DEFAULT_SPREE_THEME_CONFIG);
  const [themeSaving, setThemeSaving] = React.useState<boolean>(false);
  const [themeFeedback, setThemeFeedback] = React.useState<{ type: "success" | "error"; message: string } | null>(null);

  // WhatsApp Dual Suite & 1-Click Upsell State
  const [whatsappConfig, setWhatsappConfig] = React.useState<WhatsAppSettingsConfig>(DEFAULT_WHATSAPP_SETTINGS);
  const [upsellConfig, setUpsellConfig] = React.useState<UpsellSettingsConfig>(DEFAULT_UPSELL_SETTINGS);
  const [waUpsellSaving, setWaUpsellSaving] = React.useState<boolean>(false);
  const [waUpsellFeedback, setWaUpsellFeedback] = React.useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  // Unified Apps & Extensions Hub State
  const [appsConfig, setAppsConfig] = React.useState<AppsExtensionsConfig>(DEFAULT_APPS_EXTENSIONS_CONFIG);
  const [appsSaving, setAppsSaving] = React.useState<boolean>(false);
  const [appsWebhookTesting, setAppsWebhookTesting] = React.useState<boolean>(false);
  const [appsFeedback, setAppsFeedback] = React.useState<{ type: "success" | "error"; message: string } | null>(null);

  // Multi-Provider AI Image Studio State
  const [imageStudioConfig, setImageStudioConfig] =
    React.useState<ImageStudioProviderConfig>(DEFAULT_IMAGE_STUDIO_CONFIG);
  const [imageStudioSaving, setImageStudioSaving] = React.useState<boolean>(false);
  const [imageStudioFeedback, setImageStudioFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Orva Agent AI (Google Gemini) State
  const [geminiEnabled, setGeminiEnabled] = React.useState<boolean>(true);
  const [geminiName, setGeminiName] = React.useState<string>("Orva Agent AI");
  const [geminiProjectName, setGeminiProjectName] = React.useState<string>("projects/347934146406");
  const [geminiProjectNumber, setGeminiProjectNumber] = React.useState<string>("347934146406");
  const [geminiModel, setGeminiModel] = React.useState<string>("auto");
  const [geminiResolvedModel, setGeminiResolvedModel] = React.useState<string | null>(null);
  const [geminiApiKey, setGeminiApiKey] = React.useState<string>("");
  const [geminiSaving, setGeminiSaving] = React.useState<boolean>(false);
  const [geminiTesting, setGeminiTesting] = React.useState<boolean>(false);
  const [geminiFeedback, setGeminiFeedback] = React.useState<ActionFeedback | null>(null);
  const [geminiTestReport, setGeminiTestReport] = React.useState<string | null>(null);
  const [geminiTestSnapshot, setGeminiTestSnapshot] = React.useState<GeminiTestSnapshot | null>(null);
  const [copiedReport, setCopiedReport] = React.useState<boolean>(false);

  const applyServerSettings = React.useCallback((settings: PublicSettingsPayload) => {
    setServerSettings(settings);
    if (settings.redex) {
      setRedexEnabled(Boolean(settings.redex.enabled));
      setRedexBaseUrl(settings.redex.baseUrl || "https://redex.ecotrack.dz");
    }
    if (settings.telegram) {
      setTgEnabled(Boolean(settings.telegram.enabled));
      setTgChatId(settings.telegram.chatId || "");
    }
    if (settings.metaPixel) {
      setMetaEnabled(Boolean(settings.metaPixel.enabled));
      setMetaCapiEnabled(settings.metaPixel.capiEnabled !== false);
      setMetaOrderDeliveredEnabled(settings.metaPixel.orderDeliveredEnabled !== false);
      setMetaPixelId(settings.metaPixel.pixelId || "");
      setMetaAppId(settings.metaPixel.metaAppId ?? "");
      setMetaAdAccountId(settings.metaPixel.metaAdAccountId ?? "");
      setMetaTestEventCode(settings.metaPixel.testEventCode ?? "");
      setMetaUsdToDzdRate(
        String(
          settings.metaPixel.usdToDzdRate && settings.metaPixel.usdToDzdRate > 0
            ? settings.metaPixel.usdToDzdRate
            : 245,
        ),
      );
      setMetaScope(settings.metaPixel.scope === "selected" ? "selected" : "all");
      if (Array.isArray(settings.metaPixel.pages) && settings.metaPixel.pages.length) {
        setMetaPages(settings.metaPixel.pages);
      }
    }
    if (settings.tiktokPixel) {
      setTtPixelEnabled(settings.tiktokPixel.enabled !== false);
      setTtPixelId(settings.tiktokPixel.pixelId || "");
      setTtPixelScope(settings.tiktokPixel.scope === "selected" ? "selected" : "all");
      if (Array.isArray(settings.tiktokPixel.pages) && settings.tiktokPixel.pages.length) {
        setTtPixelPages(settings.tiktokPixel.pages);
      }
    }
    if (settings.store?.logoUrl) {
      setStoreLogoUrl(settings.store.logoUrl);
    }
    if (settings.store?.brandName) setBrandName(settings.store.brandName);
    if (settings.store?.language) setStoreLanguage(settings.store.language);
    if (settings.store?.languageMode) setLanguageMode(settings.store.languageMode);
    if (settings.store?.themeTemplate) setThemeTemplate(settings.store.themeTemplate);
    if (settings.store?.spreeTheme) setSpreeTheme(settings.store.spreeTheme);
    if (settings.whatsapp) setWhatsappConfig(settings.whatsapp);
    if (settings.upsell) setUpsellConfig(settings.upsell);
    if (settings.appsExtensions) setAppsConfig(settings.appsExtensions);
    if (settings.imageStudio) setImageStudioConfig(settings.imageStudio);
    if (settings.geminiAi) {
      setGeminiEnabled(Boolean(settings.geminiAi.enabled));
      setGeminiName(settings.geminiAi.name || "Orva Agent AI");
      setGeminiProjectName(settings.geminiAi.projectName || "projects/347934146406");
      setGeminiProjectNumber(settings.geminiAi.projectNumber || "347934146406");
      setGeminiModel(settings.geminiAi.model || "auto");
    }
  }, []);

  // Fetch settings from authenticated admin endpoint
  const fetchSettings = React.useCallback(async () => {
    setLoading(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };

      const res = await orvaFetch("/api/admin-settings/", {
        method: "GET",
        headers,
      });

      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.settings) {
          applyServerSettings(data.settings as PublicSettingsPayload);
          return;
        }
      }
    } catch {
      // Let admin session gate handle unauthenticated/offline states
    } finally {
      setLoading(false);
    }
  }, [applyServerSettings]);

  React.useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  React.useEffect(() => {
    const reloadAfterSystemSync = () => {
      void fetchSettings();
    };
    window.addEventListener("orva:settings-sync", reloadAfterSystemSync);
    return () => window.removeEventListener("orva:settings-sync", reloadAfterSystemSync);
  }, [fetchSettings]);

  const metaOAuthParam = searchParams.get("meta_oauth");
  const metaOAuthReason = searchParams.get("meta_oauth_reason");

  React.useEffect(() => {
    if (!metaOAuthParam) return;
    if (metaOAuthParam === "whatsapp_connected") {
      setWaUpsellFeedback({
        type: "success",
        message: metaOAuthReason
          ? `تم ربط حساب Meta بنجاح (${metaOAuthReason}). يمكنك إكمال الإعداد من الحقول أدناه.`
          : "تم ربط حساب WhatsApp Business عبر Meta بنجاح وتفعيل Cloud API.",
      });
      void fetchSettings();
    } else if (metaOAuthParam === "ads_connected") {
      setMetaFeedback({
        type: "success",
        message: "تم ربط حساب إعلانات Meta بنجاح وتحديث بيانات المصادقة.",
      });
      void fetchSettings();
    } else if (metaOAuthParam === "error") {
      const reasonMessages: Record<string, string> = {
        invalid_app_secret:
          "رفضت Meta المفتاح السري للتطبيق (META_APP_SECRET لا يطابق App ID #1192130623273217). انسخ App Secret الصحيح من App settings → Basic ثم احفظه.",
        redirect_uri_mismatch:
          "رابط العودة (Redirect URI) غير مطابق لما هو محفوظ في Facebook Login for Business → Settings.",
        authorization_code_expired: "انتهت صلاحية رمز التفويض المؤقت من Meta. اضغط «ربط» من جديد.",
        save_settings_failed: "نجحت المصادقة مع Meta لكن تعذر حفظ النتيجة في قاعدة البيانات.",
        meta_network_timeout: "انتهت مهلة الاتصال بخادم Meta. أعد المحاولة الآن.",
        oauth_denied: "تم إلغاء طلب الصلاحيات من نافذة فيسبوك.",
      };
      const reasonKey = metaOAuthReason ?? "";
      const detail = reasonMessages[reasonKey] ?? `تعذر إكمال ربط Meta OAuth (${reasonKey || "unknown_error"}).`;
      if (requestedGw === "whatsapp" || requestedTab === "telegram") {
        setWaUpsellFeedback({ type: "error", message: detail });
      } else {
        setMetaFeedback({ type: "error", message: detail });
      }
    }
  }, [metaOAuthParam, metaOAuthReason, requestedGw, requestedTab, fetchSettings]);

  // Fetch local TikTok Ads connection summary for the Quick-Jump Strip (zero external TikTok API calls)
  React.useEffect(() => {
    let cancelled = false;
    const loadTikTokQuickStatus = async () => {
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        };
        const res = await orvaFetch(TIKTOK_API_ENDPOINTS.connect, {
          method: "GET",
          headers,
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!cancelled && data?.success) {
          setTiktokStatusSummary(deriveTikTokConnectionUiState(data.readiness ?? null, data.connection ?? null));
        }
      } catch {
        // Keep honest default status without throwing
      }
    };
    void loadTikTokQuickStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  // Generic API caller (requires authenticated admin session)
  const callSettingsApi = async (body: Record<string, unknown>) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };

    const res = await orvaFetch("/api/admin-settings/", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errMsg = data?.message || data?.error || `Request failed with HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data;
  };

  const handleSaveThemeConfig = async (next: {
    themeTemplate: StoreThemeTemplateId;
    spreeTheme: StorefrontSpreeThemeConfig;
  }) => {
    setThemeSaving(true);
    setThemeFeedback(null);
    try {
      await callSettingsApi({ action: "save", store: next });
      setThemeFeedback({ type: "success", message: "تم حفظ قالب المتجر بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      setThemeFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر حفظ إعدادات القالب.",
      });
    } finally {
      setThemeSaving(false);
    }
  };

  const [upsellFeedback, setUpsellFeedback] = React.useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  const handleSaveWhatsappOnly = async (nextWhatsapp: WhatsAppSettingsConfig) => {
    setWaUpsellSaving(true);
    setWaUpsellFeedback(null);
    try {
      await callSettingsApi({ action: "save", whatsapp: nextWhatsapp });
      setWhatsappConfig(nextWhatsapp);
      setWaUpsellFeedback({
        type: "success",
        message: "تم حفظ إعدادات بوابة واتساب وقوالب الرسائل بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      setWaUpsellFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل حفظ إعدادات بوابة واتساب.",
      });
    } finally {
      setWaUpsellSaving(false);
    }
  };

  const handleSaveUpsellOnly = async (nextUpsell: UpsellSettingsConfig) => {
    setWaUpsellSaving(true);
    setUpsellFeedback(null);
    try {
      await callSettingsApi({ action: "save", upsell: nextUpsell });
      setUpsellConfig(nextUpsell);
      setUpsellFeedback({
        type: "success",
        message: "تم حفظ إعدادات العرض الإضافي بعد الشراء بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      setUpsellFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل حفظ إعدادات العرض الإضافي.",
      });
    } finally {
      setWaUpsellSaving(false);
    }
  };

  const handleSaveAppsExtensions = async (next: AppsExtensionsConfig) => {
    setAppsSaving(true);
    setAppsFeedback(null);
    try {
      await callSettingsApi({ action: "save", appsExtensions: next });
      setAppsConfig(next);
      setAppsFeedback({ type: "success", message: "تم حفظ إعدادات التطبيقات والإضافات والحماية بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      setAppsFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل حفظ إعدادات التطبيقات.",
      });
    } finally {
      setAppsSaving(false);
    }
  };

  const handleSaveImageStudioConfig = async (next: ImageStudioProviderConfig) => {
    setImageStudioSaving(true);
    setImageStudioFeedback(null);
    try {
      await callSettingsApi({ action: "save", imageStudio: next });
      setImageStudioFeedback({
        type: "success",
        message: "تم حفظ إعدادات مزوّدي صور الاستوديو بنجاح وتشفير المفاتيح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      setImageStudioFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل حفظ إعدادات مزوّدي الصور.",
      });
    } finally {
      setImageStudioSaving(false);
    }
  };

  const handleClearImageStudioSecret = async (field: "cloudflareApiToken" | "openaiCompatibleApiKey") => {
    setImageStudioSaving(true);
    setImageStudioFeedback(null);
    try {
      await callSettingsApi({ action: "delete", integration: "imageStudio", field });
      setImageStudioFeedback({ type: "success", message: "تم مسح مفتاح مزوّد الصور بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      setImageStudioFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر مسح مفتاح مزوّد الصور.",
      });
    } finally {
      setImageStudioSaving(false);
    }
  };

  const handleTestAppsWebhook = async (url: string) => {
    setAppsWebhookTesting(true);
    setAppsFeedback(null);
    try {
      const res = await callSettingsApi({ action: "test", integration: "appsWebhook", url });
      const msg = res.testResult?.message ?? "تم اختبار رابط الويب هوك بنجاح.";
      setAppsFeedback({ type: res.success ? "success" : "error", message: msg });
    } catch (err: unknown) {
      setAppsFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل اختبار الويب هوك.",
      });
    } finally {
      setAppsWebhookTesting(false);
    }
  };

  const handleClearAppsWebhookSecret = async () => {
    setAppsSaving(true);
    setAppsFeedback(null);
    try {
      await callSettingsApi({ action: "delete", integration: "appsWebhook", field: "outgoingWebhookSecret" });
      setAppsFeedback({ type: "success", message: "تم مسح مفتاح التوقيع بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      setAppsFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل مسح المفتاح.",
      });
    } finally {
      setAppsSaving(false);
    }
  };

  const handleClearWaCloudToken = async () => {
    setWaUpsellSaving(true);
    setWaUpsellFeedback(null);
    try {
      await callSettingsApi({ action: "delete", integration: "whatsapp", field: "cloudAccessToken" });
      setWaUpsellFeedback({ type: "success", message: "تم مسح رمز WhatsApp Cloud API بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      setWaUpsellFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشل مسح الرمز.",
      });
    } finally {
      setWaUpsellSaving(false);
    }
  };

  // ── Store Logo Handlers ───────────────────────────────────────────────────
  const handleSaveLogo = async (newUrl?: string) => {
    setStoreLogoSaving(true);
    setLogoFeedback(null);
    try {
      const urlToSave = (newUrl ?? storeLogoUrl).trim();
      await callSettingsApi({ action: "save", store: { logoUrl: urlToSave } });
      setLogoFeedback({ type: "success", message: "تم حفظ وتحديث شعار المتجر بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل حفظ الشعار.";
      setLogoFeedback({ type: "error", message: msg });
    } finally {
      setStoreLogoSaving(false);
    }
  };

  const prepareLogoFile = async (file: File) => {
    const mediaCfg = serverSettings?.media;
    const prepared = await prepareImageForUpload(file, {
      webpEnabled: mediaCfg?.webpCompressionEnabled ?? true,
      quality: mediaCfg?.webpQuality ?? 0.85,
    });
    return prepared.file;
  };

  // ── RedEx Handlers ──────────────────────────────────────────────────────────
  const _handleSaveRedex = async () => {
    setRedexSaving(true);
    setRedexFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        enabled: redexEnabled,
        baseUrl: redexBaseUrl.trim() || "https://redex.ecotrack.dz",
      };
      if (redexToken.trim()) {
        payload.apiToken = redexToken.trim();
      }

      await callSettingsApi({ action: "save", redex: payload });
      setRedexToken(""); // Clear cleartext from client memory
      setRedexFeedback({ type: "success", message: "تم حفظ إعدادات RedEx بنجاح وتشفيرها في خادم المتجر." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ إعدادات RedEx.";
      setRedexFeedback({ type: "error", message: msg });
    } finally {
      setRedexSaving(false);
    }
  };

  const _handleTestRedex = async () => {
    setRedexTesting(true);
    setRedexFeedback(null);
    try {
      const res = await callSettingsApi({ action: "test", integration: "redex" });
      const test = res.testResult;
      const statusText =
        test.status === "operational"
          ? "نشط وجاهز للعمل (Operational)"
          : test.status === "authenticated"
            ? "تم التحقق من الحساب (Authenticated)"
            : test.status === "reachable"
              ? "الخادم متاح ولكن يحتاج رمز صالح (Reachable)"
              : "غير مهيأ (Not Configured)";

      setRedexFeedback({
        type: test.reachable ? "success" : "error",
        message: `نتيجة الفحص الآمن: ${statusText} — HTTP ${test.httpStatus || 200}. (لم يتم إرسال أي شحنة تجريبية).`,
      });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل فحص اتصال RedEx.";
      setRedexFeedback({ type: "error", message: msg });
    } finally {
      setRedexTesting(false);
    }
  };

  const _handleClearRedex = async () => {
    const confirmed = await confirmAction({
      title: "مسح رمز RedEx API؟",
      description: "سيتم حذف رمز RedEx API Token من الخادم نهائياً وتوقّف المزامنة التلقائية.",
      confirmLabel: "مسح الرمز",
      destructive: true,
    });
    if (!confirmed) return;
    setRedexSaving(true);
    try {
      await callSettingsApi({ action: "delete", integration: "redex", field: "apiToken" });
      setRedexToken("");
      setRedexFeedback({ type: "info", message: "تم مسح رمز RedEx API Token بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر مسح الرمز.";
      setRedexFeedback({ type: "error", message: msg });
    } finally {
      setRedexSaving(false);
    }
  };

  // ── Telegram Handlers ───────────────────────────────────────────────────────
  const handleSaveTelegram = async () => {
    setTgSaving(true);
    setTgFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        enabled: tgEnabled,
        chatId: tgChatId.trim(),
      };
      if (hasFreshSecretInput(tgBotToken)) {
        payload.botToken = tgBotToken.trim();
      }

      const saveRes = await callSettingsApi({ action: "save", telegram: payload });
      if (saveRes?.success === false) {
        throw new Error(saveRes.message || "تعذر حفظ إعدادات تيليجرام.");
      }
      if (saveRes?.settings) {
        applyServerSettings(saveRes.settings as PublicSettingsPayload);
      }
      setTgBotToken("");
      setTgVerifiedReadyToSave(false);
      setTgFeedback({
        type: "success",
        message: "تم حفظ إعدادات تيليجرام بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ إعدادات تيليجرام.";
      setTgFeedback({ type: "error", message: msg });
    } finally {
      setTgSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTgTesting(true);
    setTgFeedback(null);
    try {
      const res = await callSettingsApi({
        action: "test",
        integration: "telegram",
        ...(tgBotToken.trim() ? { token: tgBotToken.trim() } : {}),
        ...(tgChatId.trim() ? { chatId: tgChatId.trim() } : {}),
      });
      const test = res.testResult;
      if (test.authenticated) {
        setTgVerifiedReadyToSave(true);
        setTgFeedback({
          type: "success",
          message:
            test.message ||
            `تم التحقق بنجاح من بوت ORVA Store @${test.botUsername || "OrvaStoreAlertsBot"} (${test.botName || "ORVA Store"}). يمكنك الآن إرسال إشعار تجريبي أو الضغط على حفظ لتثبيت المتغيرات.`,
        });
      } else {
        setTgFeedback({
          type: "error",
          message: test.message || "فشلت المصادقة مع Telegram Bot API. تأكد من صحة الرمز.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل فحص اتصال Telegram.";
      setTgFeedback({ type: "error", message: msg });
    } finally {
      setTgTesting(false);
    }
  };

  const handleSendTestTelegramAlert = async () => {
    setTgSendingTestAlert(true);
    setTgFeedback(null);
    try {
      const res = await orvaFetch("/api/admin-settings/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          action: "test_telegram",
          ...(tgBotToken.trim() ? { token: tgBotToken.trim() } : {}),
          chatId: tgChatId.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (typeof data?.alertPreview === "string" && data.alertPreview.trim()) {
        setTgAlertPreview(data.alertPreview);
      }
      if (!res.ok || !data?.success) {
        setTgFeedback({
          type: "error",
          message: data?.message || data?.error || `فشل إرسال الإشعار التجريبي (HTTP ${res.status}).`,
        });
        return;
      }
      setTgVerifiedReadyToSave(true);
      setTgFeedback({
        type: "success",
        message: `${data.message || "تم إرسال الإشعار التجريبي بنجاح."} — راجع المعاينة أدناه ثم اضغط «حفظ إعدادات تيليجرام بعد الفحص» لتثبيت المتغيرات.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر إرسال الإشعار التجريبي إلى تيليجرام.";
      setTgFeedback({ type: "error", message: msg });
    } finally {
      setTgSendingTestAlert(false);
    }
  };

  const handleClearTelegram = async () => {
    const confirmed = await confirmAction({
      title: "مسح رمز بوت تيليجرام؟",
      description: "سيتم حذف Telegram Bot Token من الخادم نهائياً وتوقّف إشعارات الطلبيات الفورية.",
      confirmLabel: "مسح الرمز",
      destructive: true,
    });
    if (!confirmed) return;
    setTgSaving(true);
    try {
      await callSettingsApi({ action: "delete", integration: "telegram", field: "botToken" });
      setTgBotToken("");
      setTgVerifiedReadyToSave(false);
      setTgFeedback({ type: "info", message: "تم مسح رمز Telegram Bot Token بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر مسح الرمز.";
      setTgFeedback({ type: "error", message: msg });
    } finally {
      setTgSaving(false);
    }
  };

  const fetchMetaOutbox = React.useCallback(async () => {
    setMetaOutboxLoading(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };
      const res = await orvaFetch("/api/integrations/meta-capi?limit=100&balanced=1&perEventLimit=35", {
        method: "GET",
        headers,
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.events)) {
        setMetaOutboxEvents(data.events as MetaOutboxRow[]);
        setMetaInspectorDiag({
          configSummary: data.configSummary,
          outboxHealth: data.outboxHealth,
          cronHealth: data.cronHealth,
        });
      }
    } catch {
      // Non-fatal in offline/demo environments
    } finally {
      setMetaOutboxLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (mode === "gateways" && activeGateway === "meta") {
      void fetchMetaOutbox();
    }
  }, [mode, activeGateway, fetchMetaOutbox]);

  // ── Meta Pixel Handlers ─────────────────────────────────────────────────────
  const handleSaveMeta = async () => {
    setMetaSaving(true);
    setMetaFeedback(null);
    setMetaTestDiagnostic(null);
    try {
      if (metaPixelId.trim() && !/^\d{12,20}$/.test(metaPixelId.trim())) {
        throw new Error("معرف Pixel ID يجب أن يتكون من 12 إلى 20 رقماً فقط.");
      }

      if (metaScope === "selected" && metaPages.length === 0) {
        throw new Error("اختر صفحة واحدة على الأقل عند تفعيل النطاق المحدّد.");
      }

      const parsedRate = Number(metaUsdToDzdRate);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        throw new Error("سعر صرف الدولار (DZD / USD) يجب أن يكون رقماً موجباً أكبر من 0.");
      }

      const payload: Record<string, unknown> = {
        enabled: metaEnabled,
        capiEnabled: metaCapiEnabled,
        orderDeliveredEnabled: metaOrderDeliveredEnabled,
        pixelId: metaPixelId.trim(),
        metaAppId: metaAppId.trim(),
        metaAdAccountId: metaAdAccountId.trim(),
        testEventCode: metaTestEventCode.trim(),
        usdToDzdRate: parsedRate,
        scope: metaScope,
        pages: metaScope === "all" ? STOREFRONT_PAGE_OPTIONS.map((p) => p.path) : metaPages,
      };
      if (hasFreshSecretInput(metaCapiToken)) {
        payload.capiToken = metaCapiToken.trim();
      }
      if (hasFreshSecretInput(metaAppSecret)) {
        payload.metaAppSecret = metaAppSecret.trim();
      }
      if (hasFreshSecretInput(metaAdsToken)) {
        payload.metaAdsAccessToken = metaAdsToken.trim();
      }

      const saveRes = await callSettingsApi({ action: "save", metaPixel: payload });
      if (saveRes?.success === false) {
        throw new Error(saveRes.message || "تعذر حفظ إعدادات Meta Pixel.");
      }
      if (saveRes?.settings) {
        applyServerSettings(saveRes.settings as PublicSettingsPayload);
      }
      setMetaCapiToken("");
      setMetaAppSecret("");
      setMetaAdsToken("");
      setMetaVerifiedReadyToSave(false);
      setMetaFeedback({
        type: "success",
        message: "تم حفظ إعدادات Meta Pixel & CAPI بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ إعدادات Meta Pixel.";
      setMetaFeedback({ type: "error", message: msg });
    } finally {
      setMetaSaving(false);
    }
  };

  const handleClearMetaPixelId = async () => {
    const confirmed = await confirmAction({
      title: "إزالة معرّف Meta Pixel؟",
      description: "سيتوقف تتبع المتصفح في جميع صفحات المتجر حتى إعادة إضافة معرّف البكسل.",
      confirmLabel: "إزالة المعرّف",
      destructive: true,
    });
    if (!confirmed) return;
    setMetaSaving(true);
    try {
      await callSettingsApi({ action: "delete", integration: "metaPixel", field: "pixelId" });
      setMetaPixelId("");
      setMetaFeedback({ type: "info", message: "تم إزالة معرّف Meta Pixel بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر إزالة معرّف البكسل.";
      setMetaFeedback({ type: "error", message: msg });
    } finally {
      setMetaSaving(false);
    }
  };

  const handleTestMeta = async () => {
    setMetaTesting(true);
    setMetaFeedback(null);
    setMetaTestDiagnostic(null);
    try {
      const parsedUsdRate = Number(metaUsdToDzdRate);
      const res = await callSettingsApi({
        action: "test",
        integration: "metaPixel",
        pixelId: metaPixelId.trim() || undefined,
        ...(metaCapiToken.trim() ? { capiToken: metaCapiToken.trim() } : {}),
        testEventCode: metaTestEventCode.trim(),
        usdToDzdRate: Number.isFinite(parsedUsdRate) && parsedUsdRate > 0 ? parsedUsdRate : 245,
      });
      const test = res.testResult;
      setMetaTestDiagnostic({
        apiVersion: test.apiVersion,
        httpStatus: test.httpStatus,
        eventsReceived: test.eventsReceived,
        fbtraceId: test.fbtraceId,
        testEventCode: test.testEventCode,
        usdToDzdRate: test.usdToDzdRate,
        sampleOrderDzd: test.sampleOrderDzd,
        sampleOrderUsd: test.sampleOrderUsd,
      });
      setMetaVerifiedReadyToSave(true);
      if (test.success) {
        setMetaFeedback({
          type: "success",
          message: `${test.message || `تم إرسال حدث الاختبار بنجاح إلى Meta (${test.pixelId || metaPixelId}).`} — المتغيرات جاهزة الآن؛ اضغط «حفظ إعدادات Meta بعد الفحص» لتثبيتها دون فقدان أي تعديل.`,
        });
      } else {
        setMetaFeedback({
          type: "error",
          message: test.message || "فشل اختبار Meta CAPI. يمكنك تعديل المتغيرات وإعادة الفحص أو حفظها الآن.",
        });
      }
      void fetchMetaOutbox();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل فحص تكوين Meta Pixel.";
      setMetaFeedback({ type: "error", message: msg });
    } finally {
      setMetaTesting(false);
    }
  };

  const handleRetryMetaOutboxEvent = async (id: string) => {
    setMetaOutboxBusyId(id);
    setMetaOutboxFeedback(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };
      const res = await orvaFetch("/api/integrations/meta-capi", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "retry", id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `فشلت إعادة الإرسال (HTTP ${res.status})`);
      }
      setMetaOutboxFeedback({
        type: "success",
        message: data.alreadySent ? "الحدث مرسل مسبقاً بنجاح." : "تمت إعادة محاولة إرسال الحدث بنجاح.",
      });
      await fetchMetaOutbox();
    } catch (err: unknown) {
      setMetaOutboxFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر إعادة إرسال الحدث.",
      });
    } finally {
      setMetaOutboxBusyId(null);
    }
  };

  const handleFlushMetaOutbox = async () => {
    setMetaOutboxBusyId("__flush__");
    setMetaOutboxFeedback(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };
      const res = await orvaFetch("/api/integrations/meta-capi", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "flush" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `فشل دفع الأحداث المعلقة (HTTP ${res.status})`);
      }
      const f = data.flushResult ?? {};
      setMetaOutboxFeedback({
        type: "success",
        message: `تمت معالجة ${f.claimed ?? 0} حدث (ناجح: ${f.sent ?? 0} · مؤجل: ${f.retried ?? 0} · فشل دائم: ${f.permanentFailed ?? 0}).`,
      });
      await fetchMetaOutbox();
    } catch (err: unknown) {
      setMetaOutboxFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر دفع الأحداث المعلقة.",
      });
    } finally {
      setMetaOutboxBusyId(null);
    }
  };

  const handleClearMetaToken = async () => {
    const confirmed = await confirmAction({
      title: "مسح رمز Meta CAPI؟",
      description: "سيتوقف إرسال أحداث الخادم (Purchase / OrderDelivered) حتى إدخال رمز جديد.",
      confirmLabel: "مسح الرمز",
      destructive: true,
    });
    if (!confirmed) return;
    setMetaSaving(true);
    try {
      await callSettingsApi({ action: "delete", integration: "metaPixel", field: "capiToken" });
      setMetaCapiToken("");
      setMetaFeedback({ type: "info", message: "تم مسح رمز Meta CAPI Token بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر مسح الرمز.";
      setMetaFeedback({ type: "error", message: msg });
    } finally {
      setMetaSaving(false);
    }
  };

  const handleConnectMetaAdsOAuth = async () => {
    setAdsOAuthBusy(true);
    setMetaFeedback(null);
    try {
      const res = await orvaFetch("/api/integrations/meta-oauth/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ action: "start", target: "ads" }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        authorizeUrl?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success || !data.authorizeUrl) {
        throw new Error(data?.error ?? "تعذر بدء ربط حساب إعلانات Meta.");
      }
      window.location.assign(data.authorizeUrl);
    } catch (err: unknown) {
      setMetaFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر بدء ربط حساب إعلانات Meta.",
      });
    } finally {
      setAdsOAuthBusy(false);
    }
  };

  const handleDisconnectMetaAds = async () => {
    const confirmed = await confirmAction({
      title: "إزالة حساب إعلانات Meta المربوط؟",
      description:
        "سيتم حذف رمز قراءة الإعلانات (ads_read) ومعرّف الحساب الإعلاني من هذا المتجر وسحب صلاحية التطبيق عند Meta دون التأثير على Pixel أو CAPI.",
      confirmLabel: "إزالة الحساب",
      destructive: true,
    });
    if (!confirmed) return;

    setAdsOAuthBusy(true);
    setMetaFeedback(null);
    try {
      const res = await orvaFetch("/api/integrations/meta-oauth/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ action: "disconnect", target: "ads" }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error ?? "تعذر إزالة حساب إعلانات Meta.");
      }
      setMetaAdAccountId("");
      setMetaAdsToken("");
      setMetaFeedback({
        type: "success",
        message: data.message ?? "تم فصل وإزالة حساب إعلانات Meta بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      setMetaFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر إزالة حساب إعلانات Meta.",
      });
    } finally {
      setAdsOAuthBusy(false);
    }
  };

  // ── TikTok Pixel Handlers ───────────────────────────────────────────────────
  const handleSaveTikTokPixel = async () => {
    setTtPixelSaving(true);
    setTtPixelFeedback(null);
    try {
      const cleanId = ttPixelId.trim();
      if (cleanId && !/^[A-Za-z0-9_-]{8,40}$/.test(cleanId)) {
        throw new Error("معرّف TikTok Pixel ID يجب أن يتكون من 8 إلى 40 حرفاً أو رقماً إنجليزياً فقط.");
      }
      if (ttPixelScope === "selected" && ttPixelPages.length === 0) {
        throw new Error("اختر صفحة واحدة على الأقل عند تفعيل النطاق المحدّد.");
      }

      const savedTtRes = await callSettingsApi({
        action: "save",
        tiktokPixel: {
          enabled: ttPixelEnabled,
          pixelId: cleanId,
          ...(hasFreshSecretInput(ttEventsApiToken) ? { eventsApiToken: ttEventsApiToken.trim() } : {}),
          scope: ttPixelScope,
          pages: ttPixelScope === "all" ? STOREFRONT_PAGE_OPTIONS.map((p) => p.path) : ttPixelPages,
        },
      });
      if (savedTtRes?.success === false) {
        throw new Error(savedTtRes.message || "تعذر حفظ إعدادات TikTok Pixel.");
      }
      if (savedTtRes?.settings) {
        applyServerSettings(savedTtRes.settings as PublicSettingsPayload);
      }
      setTtEventsApiToken("");
      setTtPixelFeedback({
        type: "success",
        message: "تم حفظ إعدادات TikTok Pixel وتحديث التتبع في <head> لصفحات المتجر بنجاح.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ إعدادات TikTok Pixel.";
      setTtPixelFeedback({ type: "error", message: msg });
    } finally {
      setTtPixelSaving(false);
    }
  };

  const handleTestTikTokPixel = async () => {
    setTtPixelTesting(true);
    setTtPixelFeedback(null);
    try {
      const res = await callSettingsApi({
        action: "test",
        integration: "tiktokPixel",
        pixelId: ttPixelId.trim(),
      });
      const test = res.testResult;
      setTtPixelFeedback({
        type: test.configured ? "success" : "error",
        message: test.message || "تعذر التحقق من معرّف TikTok Pixel.",
      });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل فحص تكوين TikTok Pixel.";
      setTtPixelFeedback({ type: "error", message: msg });
    } finally {
      setTtPixelTesting(false);
    }
  };

  const handleClearTikTokPixelId = async () => {
    const confirmed = await confirmAction({
      title: "إزالة معرّف TikTok Pixel؟",
      description: "سيتوقف حقن TikTok Pixel في صفحات المتجر حتى إعادة ضبطه.",
      confirmLabel: "إزالة المعرّف",
      destructive: true,
    });
    if (!confirmed) return;
    setTtPixelSaving(true);
    try {
      await callSettingsApi({ action: "delete", integration: "tiktokPixel", field: "pixelId" });
      setTtPixelId("");
      setTtPixelFeedback({ type: "info", message: "تمت إزالة معرّف TikTok Pixel بنجاح." });
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر إزالة معرّف TikTok Pixel.";
      setTtPixelFeedback({ type: "error", message: msg });
    } finally {
      setTtPixelSaving(false);
    }
  };

  // ── Orva Agent AI (Gemini) Handlers ─────────────────────────────────────────
  const handleSaveGeminiAi = async (override?: { enabled?: boolean; model?: string }) => {
    setGeminiSaving(true);
    setGeminiFeedback(null);
    const nextEnabled = override?.enabled ?? geminiEnabled;
    const nextModel = (override?.model ?? geminiModel).trim() || "auto";
    if (override?.enabled !== undefined) setGeminiEnabled(override.enabled);
    if (override?.model !== undefined) setGeminiModel(override.model);
    try {
      const payload: Record<string, unknown> = {
        enabled: nextEnabled,
        name: geminiName.trim() || "Orva Agent AI",
        projectName: geminiProjectName.trim() || "projects/347934146406",
        projectNumber: geminiProjectNumber.trim() || "347934146406",
        model: nextModel,
      };
      if (hasFreshSecretInput(geminiApiKey)) {
        payload.apiKey = geminiApiKey.trim();
      }

      const savedGeminiRes = await callSettingsApi({
        action: "save",
        geminiAi: payload,
      });
      if (savedGeminiRes?.success === false) {
        throw new Error(savedGeminiRes.message || "تعذر حفظ إعدادات Orva Agent AI.");
      }
      if (savedGeminiRes?.settings) {
        applyServerSettings(savedGeminiRes.settings as PublicSettingsPayload);
      }
      setGeminiApiKey("");
      setGeminiFeedback({
        type: "success",
        message: "تم حفظ إعدادات Orva Agent AI (Google Gemini API) وتحديث النظام بنجاح.",
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:gemini-settings-updated"));
      }
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر حفظ إعدادات Orva Agent AI.";
      setGeminiFeedback({ type: "error", message: msg });
    } finally {
      setGeminiSaving(false);
    }
  };

  const handleTestGeminiAiReport = async () => {
    setGeminiTesting(true);
    setGeminiFeedback(null);
    setGeminiTestReport(null);
    setGeminiTestSnapshot(null);
    setGeminiResolvedModel(null);
    try {
      const res = await callSettingsApi({
        action: "test",
        integration: "geminiAi",
        name: geminiName,
        projectName: geminiProjectName,
        projectNumber: geminiProjectNumber,
        apiKey: geminiApiKey.trim(),
        model: geminiModel || "auto",
      });
      const test = res.testResult;
      if (test?.configured && test?.authenticated) {
        if (test.model) {
          setGeminiResolvedModel(test.model);
        }
        setGeminiFeedback({
          type: "success",
          message: test.message,
        });
        if (test.reportText) {
          setGeminiTestReport(test.reportText);
        }
        if (test.snapshot) {
          setGeminiTestSnapshot({
            ...test.snapshot,
            latencyMs: test.latencyMs,
          });
        }
      } else {
        setGeminiFeedback({
          type: "error",
          message: test?.message || "تعذّر الاتصال بمحرك Google Gemini أو المفتاح غير صالح.",
        });
      }
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر إجراء اختبار التقارير عبر Gemini.";
      setGeminiFeedback({ type: "error", message: msg });
    } finally {
      setGeminiTesting(false);
    }
  };

  const handleClearGeminiKey = async () => {
    const confirmed = await confirmAction({
      title: "مسح مفتاح Gemini API؟",
      description: "سيتوقف Orva Agent AI عن توليد التقارير والردود الذكية حتى إضافة مفتاح جديد.",
      confirmLabel: "مسح المفتاح",
      destructive: true,
    });
    if (!confirmed) return;
    setGeminiSaving(true);
    setGeminiFeedback(null);
    setGeminiTestReport(null);
    setGeminiTestSnapshot(null);
    setGeminiResolvedModel(null);
    try {
      await callSettingsApi({ action: "delete", integration: "geminiAi", field: "apiKey" });
      setGeminiApiKey("");
      setGeminiFeedback({ type: "info", message: "تم مسح مفتاح Gemini API Key بنجاح." });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:gemini-settings-updated"));
      }
      await fetchSettings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر مسح مفتاح API.";
      setGeminiFeedback({ type: "error", message: msg });
    } finally {
      setGeminiSaving(false);
    }
  };

  const handleCopyReport = () => {
    if (!geminiTestReport) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(geminiTestReport);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    }
  };

  const isRedexConfigured = Boolean(serverSettings?.redex?.isConfigured);
  const isTgConfigured = Boolean(serverSettings?.telegram?.isConfigured);
  const isMetaConfigured = Boolean(serverSettings?.metaPixel?.isConfigured);
  const hasMetaCapi = Boolean(serverSettings?.metaPixel?.hasCapiToken);
  const isTikTokPixelConfigured = Boolean(serverSettings?.tiktokPixel?.isConfigured);
  const isGeminiConfigured = Boolean(serverSettings?.geminiAi?.isConfigured || geminiApiKey.trim());
  const isDeliveryReady = Boolean(isRedexConfigured || serverSettings?.ecotrack?.isConfigured);
  const isWhatsappCloudReady = Boolean(whatsappConfig.cloudApiEnabled && whatsappConfig.hasCloudAccessToken);
  const isAppsReady = Boolean(
    appsConfig.outgoingWebhookEnabled || appsConfig.catalogFeedEnabled || appsConfig.googleSheetsSyncEnabled,
  );

  const isMetaActive = isMetaConfigured && (metaEnabled || metaCapiEnabled);
  const isTikTokActive = isTikTokPixelConfigured || tiktokStatusSummary.badgeStatus === "connected";

  let waHealthState: "connected" | "warning" | "not_configured" = "not_configured";
  let waStatusLabel = "غير مهيأ";
  if (isWhatsappCloudReady) {
    waHealthState = "connected";
    waStatusLabel = "Cloud API نشط";
  } else if (whatsappConfig.enabled) {
    waHealthState = "warning";
    waStatusLabel = "wa.me مجاني";
  }

  let tgHealthState: "connected" | "paused" | "not_configured" = "not_configured";
  if (isTgConfigured) {
    tgHealthState = tgEnabled ? "connected" : "paused";
  }

  let metaHealthState: "connected" | "paused" | "not_configured" = "not_configured";
  if (isMetaActive) {
    metaHealthState = "connected";
  } else if (isMetaConfigured) {
    metaHealthState = "paused";
  }

  let ttHealthState: "connected" | "paused" | "not_configured" = "not_configured";
  if (isTikTokActive) {
    ttHealthState = "connected";
  } else if (isTikTokPixelConfigured) {
    ttHealthState = "paused";
  }

  let aiHealthState: "connected" | "paused" | "not_configured" = "not_configured";
  if (isGeminiConfigured) {
    aiHealthState = geminiEnabled ? "connected" : "paused";
  }

  const gatewayCards: GatewayCardItem[] = [
    {
      id: "whatsapp",
      title: "بوابة واتساب والأتمتة",
      subtitle: "ربط 1-Click عبر Meta OAuth، روابط wa.me المجانية، وقوالب تأكيد الطلب والمتابعة.",
      metaLabel: isWhatsappCloudReady ? "Cloud API + wa.me" : "wa.me المجاني",
      icon: MessageSquare,
      tone: "success",
      state: waHealthState,
      statusLabel: waStatusLabel,
    },
    {
      id: "telegram",
      title: "بوت إشعارات تيليجرام",
      subtitle: "تنبيهات الطلبيات الفورية، معاينة رسالة الإدارة، وفحص اتصال البوت المباشر (getMe).",
      metaLabel: isTgConfigured ? "ORVA Store Bot" : "غير مضبوط",
      icon: Webhook,
      tone: "info",
      state: tgHealthState,
    },
    {
      id: "meta",
      title: "ميتا بيكسل + CAPI",
      subtitle: "تتبع المتصفح في <head>، خادم Conversions API، ربط Ads API، وسجل التسليم.",
      metaLabel: metaPixelId.trim() ? `Pixel #${metaPixelId.trim().slice(-4)}` : "Meta Ads & CAPI",
      icon: BarChart3,
      tone: "info",
      state: metaHealthState,
    },
    {
      id: "tiktok",
      title: "تيك توك بيكسل + Leads",
      subtitle: "حقن TikTok Pixel في المتجر وربط Events API v1.3 مع مزامنة طلبات TikTok.",
      metaLabel: ttPixelId.trim() ? `TT #${ttPixelId.trim().slice(-4)}` : "Events API v1.3",
      icon: Tag,
      tone: "neutral",
      state: ttHealthState,
    },
    {
      id: "delivery",
      title: "شركات التوصيل والربط",
      subtitle: "تهيئة RedEx / EcoTrack وربط الحسابات اللوجستية لمزامنة الشحن والتسليم.",
      metaLabel: "RedEx • EcoTrack",
      icon: Truck,
      tone: "primary",
      state: isDeliveryReady ? "connected" : "not_configured",
    },
    {
      id: "ai",
      title: "الذكاء الاصطناعي واستوديو الصور",
      subtitle: "محرك Orva Agent AI (Gemini) ومزودو توليد وتحرير صور المنتجات.",
      metaLabel: geminiModel || "auto",
      icon: Bot,
      tone: "success",
      state: aiHealthState,
    },
    {
      id: "apps",
      title: "التطبيقات، Webhooks والأمان",
      subtitle: "الويب هوك الصادر، تواقيع HMAC، ملفات الكتالوج، ومزامنة Google Sheets.",
      metaLabel: isAppsReady ? "Webhooks نشطة" : "Webhooks & Feeds",
      icon: Cable,
      tone: "warning",
      state: isAppsReady ? "connected" : "not_configured",
    },
  ];

  const handleOpenGateway = (nextGateway: GatewayId | null) => {
    setActiveGateway(nextGateway);
    const nextParams = new URLSearchParams();
    if (nextGateway) nextParams.set("gw", nextGateway);
    const qs = nextParams.toString();
    router.replace(qs ? `/dashboard/gateways?${qs}` : "/dashboard/gateways", { scroll: false });
  };

  const metaGatewayNode = (
    <MetaGatewayPanel
      enabled={metaEnabled}
      onEnabledChange={setMetaEnabled}
      capiEnabled={metaCapiEnabled}
      onCapiEnabledChange={setMetaCapiEnabled}
      orderDeliveredEnabled={metaOrderDeliveredEnabled}
      onOrderDeliveredEnabledChange={setMetaOrderDeliveredEnabled}
      pixelId={metaPixelId}
      onPixelIdChange={setMetaPixelId}
      capiToken={metaCapiToken}
      onCapiTokenChange={setMetaCapiToken}
      showToken={showMetaToken}
      onToggleShowToken={() => setShowMetaToken((prev) => !prev)}
      hasSavedToken={hasMetaCapi}
      tokenMask={serverSettings?.metaPixel?.capiTokenMask}
      isPixelConfigured={isMetaConfigured}
      testEventCode={metaTestEventCode}
      onTestEventCodeChange={setMetaTestEventCode}
      usdToDzdRate={metaUsdToDzdRate}
      onUsdToDzdRateChange={setMetaUsdToDzdRate}
      scope={metaScope}
      onScopeChange={setMetaScope}
      pages={metaPages}
      onPagesChange={setMetaPages}
      pageOptions={STOREFRONT_PAGE_OPTIONS}
      saving={metaSaving}
      testing={metaTesting}
      feedback={metaFeedback}
      testDiagnostic={metaTestDiagnostic}
      outboxEvents={metaOutboxEvents}
      inspectorDiag={metaInspectorDiag}
      outboxLoading={metaOutboxLoading}
      outboxBusyId={metaOutboxBusyId}
      outboxFeedback={metaOutboxFeedback}
      onSave={() => void handleSaveMeta()}
      onTest={() => void handleTestMeta()}
      onClearPixelId={() => void handleClearMetaPixelId()}
      onClearToken={() => void handleClearMetaToken()}
      onRefreshOutbox={() => void fetchMetaOutbox()}
      onFlushOutbox={() => void handleFlushMetaOutbox()}
      onRetryOutboxEvent={(id) => void handleRetryMetaOutboxEvent(id)}
      metaAppId={metaAppId}
      onMetaAppIdChange={setMetaAppId}
      metaAppSecret={metaAppSecret}
      onMetaAppSecretChange={setMetaAppSecret}
      hasSavedAppSecret={Boolean(serverSettings?.metaPixel?.hasMetaAppSecret)}
      appSecretMask={serverSettings?.metaPixel?.metaAppSecretMask}
      metaAdAccountId={metaAdAccountId}
      onMetaAdAccountIdChange={setMetaAdAccountId}
      metaAdsToken={metaAdsToken}
      onMetaAdsTokenChange={setMetaAdsToken}
      hasSavedAdsToken={Boolean(serverSettings?.metaPixel?.hasMetaAdsToken)}
      adsTokenMask={serverSettings?.metaPixel?.metaAdsTokenMask}
      connectedAdsAccountName={serverSettings?.metaPixel?.connectedAdsAccountName}
      adsConnectedVia={serverSettings?.metaPixel?.adsConnectedVia}
      onConnectAdsOAuth={handleConnectMetaAdsOAuth}
      onDisconnectAds={handleDisconnectMetaAds}
      adsOAuthBusy={adsOAuthBusy}
      connectionDirty={Boolean(
        serverSettings?.metaPixel &&
          (metaPixelId.trim() !== (serverSettings.metaPixel.pixelId || "").trim() ||
            metaTestEventCode.trim() !== (serverSettings.metaPixel.testEventCode ?? "").trim() ||
            Number(metaUsdToDzdRate) !==
              Number(
                serverSettings.metaPixel.usdToDzdRate && serverSettings.metaPixel.usdToDzdRate > 0
                  ? serverSettings.metaPixel.usdToDzdRate
                  : 245,
              ) ||
            hasFreshSecretInput(metaCapiToken)),
      )}
      trackingDirty={Boolean(
        serverSettings?.metaPixel &&
          (metaEnabled !== Boolean(serverSettings.metaPixel.enabled) ||
            metaCapiEnabled !== (serverSettings.metaPixel.capiEnabled !== false) ||
            metaOrderDeliveredEnabled !== (serverSettings.metaPixel.orderDeliveredEnabled !== false) ||
            metaScope !== (serverSettings.metaPixel.scope === "selected" ? "selected" : "all")),
      )}
      adsDirty={Boolean(
        serverSettings?.metaPixel &&
          (metaAppId.trim() !== (serverSettings.metaPixel.metaAppId ?? "").trim() ||
            metaAdAccountId.trim() !== (serverSettings.metaPixel.metaAdAccountId ?? "").trim() ||
            hasFreshSecretInput(metaAppSecret) ||
            hasFreshSecretInput(metaAdsToken)),
      )}
    />
  );

  const tiktokGatewayNode = (
    <TikTokGatewayPanel
      enabled={ttPixelEnabled}
      onEnabledChange={setTtPixelEnabled}
      pixelId={ttPixelId}
      onPixelIdChange={setTtPixelId}
      eventsApiToken={ttEventsApiToken}
      onEventsApiTokenChange={setTtEventsApiToken}
      hasEventsApiToken={Boolean(serverSettings?.tiktokPixel?.hasEventsApiToken)}
      eventsApiTokenMask={serverSettings?.tiktokPixel?.eventsApiTokenMask}
      isConfigured={isTikTokPixelConfigured}
      scope={ttPixelScope}
      onScopeChange={setTtPixelScope}
      pages={ttPixelPages}
      onPagesChange={setTtPixelPages}
      pageOptions={STOREFRONT_PAGE_OPTIONS}
      saving={ttPixelSaving}
      testing={ttPixelTesting}
      feedback={ttPixelFeedback}
      onSave={() => void handleSaveTikTokPixel()}
      onTest={() => void handleTestTikTokPixel()}
      onClearPixelId={() => void handleClearTikTokPixelId()}
      callbackParams={searchParams}
      onStatusChange={setTiktokStatusSummary}
      isDirty={Boolean(
        serverSettings?.tiktokPixel &&
          (ttPixelEnabled !== (serverSettings.tiktokPixel.enabled !== false) ||
            ttPixelId.trim() !== (serverSettings.tiktokPixel.pixelId || "").trim() ||
            hasFreshSecretInput(ttEventsApiToken)),
      )}
    />
  );

  const telegramGatewayNode = (
    <TelegramGatewayPanel
      enabled={tgEnabled}
      onEnabledChange={setTgEnabled}
      botToken={tgBotToken}
      onBotTokenChange={setTgBotToken}
      chatId={tgChatId}
      onChatIdChange={setTgChatId}
      hasSavedBotToken={Boolean(serverSettings?.telegram?.hasBotToken)}
      botTokenMask={serverSettings?.telegram?.botTokenMask}
      isConfigured={isTgConfigured}
      status={serverSettings?.telegram?.status}
      saving={tgSaving}
      testing={tgTesting}
      sendingTestAlert={tgSendingTestAlert}
      verifiedReadyToSave={tgVerifiedReadyToSave}
      alertPreview={tgAlertPreview}
      feedback={tgFeedback}
      onSave={() => void handleSaveTelegram()}
      onTest={() => void handleTestTelegram()}
      onSendTestAlert={() => void handleSendTestTelegramAlert()}
      onClear={() => void handleClearTelegram()}
      isDirty={Boolean(
        serverSettings?.telegram &&
          (tgEnabled !== Boolean(serverSettings.telegram.enabled) ||
            tgChatId.trim() !== (serverSettings.telegram.chatId || "").trim() ||
            hasFreshSecretInput(tgBotToken)),
      )}
    />
  );

  const whatsappGatewayNode = (
    <WhatsAppGatewayPanel
      whatsapp={whatsappConfig}
      saving={waUpsellSaving}
      feedback={waUpsellFeedback}
      onSave={handleSaveWhatsappOnly}
      onClearCloudToken={handleClearWaCloudToken}
      onRefreshSettings={fetchSettings}
    />
  );

  const deliveryGatewayNode = <MultiCourierManagerCard />;

  const storeGeneralDirty = Boolean(
    serverSettings?.store &&
      (brandName !== (serverSettings.store.brandName || "ORVA Store") ||
        storeLanguage !== (serverSettings.store.language || "ar") ||
        languageMode !== (serverSettings.store.languageMode || "fixed") ||
        storeLogoUrl !== (serverSettings.store.logoUrl || "/images/orva-logo.png")),
  );

  const storeGeneralNode = (
    <Card unsaved={storeGeneralDirty}>
      <CardHeader className="items-center text-center">
        <CardTitle className="flex items-center justify-center gap-2 font-bold text-base">
          <Globe className="size-4 text-primary" />
          هوية المتجر والإعدادات العامة
        </CardTitle>
        <CardDescription className="text-xs">الاسم التجاري، الشعار، ولغة الواجهة.</CardDescription>
      </CardHeader>
      <CardContent className="mx-auto flex w-full max-w-3xl flex-col gap-5 text-xs">
        <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-3 rounded-xl border bg-card p-4 text-center">
          <Label htmlFor="store-brand-name" className="font-semibold text-muted-foreground">
            اسم المتجر
          </Label>
          <Input
            id="store-brand-name"
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className="h-8 font-bold text-sm"
          />
          <div className="grid w-full gap-2 sm:grid-cols-2">
            <Select
              items={STORE_LANGUAGE_OPTIONS}
              value={storeLanguage}
              onValueChange={(value) => {
                if (value) setStoreLanguage(value as "ar" | "fr" | "en");
              }}
            >
              <SelectTrigger aria-label="لغة المتجر" size="sm" className="w-full text-xs">
                <SelectValue placeholder="لغة المتجر" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {STORE_LANGUAGE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select
              items={STORE_LANGUAGE_MODE_OPTIONS}
              value={languageMode}
              onValueChange={(value) => {
                if (value) setLanguageMode(value as "fixed" | "device");
              }}
            >
              <SelectTrigger aria-label="وضع لغة المتجر" size="sm" className="w-full text-xs">
                <SelectValue placeholder="وضع لغة المتجر" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {STORE_LANGUAGE_MODE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              void callSettingsApi({
                action: "save",
                store: { brandName: brandName.trim() || "ORVA Store", language: storeLanguage, languageMode },
              }).then(() => fetchSettings())
            }
          >
            حفظ الاسم واللغة
          </Button>
        </div>

        <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-3 rounded-xl border bg-card p-4 text-center">
          <div className="flex items-center justify-center gap-2 font-semibold text-foreground">
            <ImageIcon className="size-4 text-primary" />
            <span>شعار المتجر</span>
            {storeLogoSaving && <Loader2 className="size-3.5 animate-spin text-primary" />}
          </div>

          {logoFeedback && (
            <Alert variant={logoFeedback.type === "error" ? "destructive" : "default"} className="py-2 text-xs">
              <AlertDescription>{logoFeedback.message}</AlertDescription>
            </Alert>
          )}

          <div className="flex w-full flex-col items-center gap-3 pt-1">
            <div className="flex h-16 w-36 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-background p-2 shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={storeLogoUrl} alt="شعار المتجر" className="h-full w-full object-contain" />
            </div>
            <div className="flex w-full flex-col items-center gap-2">
              <div className="flex w-full items-center gap-2">
                <Input
                  type="text"
                  value={storeLogoUrl}
                  onChange={(e) => setStoreLogoUrl(e.target.value)}
                  placeholder="مسار الشعار: /images/orva-logo.png أو رابط كامل"
                  className="h-8 font-mono text-xs"
                  dir="ltr"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleSaveLogo()}
                  disabled={storeLogoSaving || logoUploading}
                  className="h-8 shrink-0 text-xs"
                >
                  حفظ
                </Button>
              </div>
              <div className="flex w-full flex-col items-center gap-2">
                <div className="w-full">
                  <FileDropzone
                    target="logo"
                    folder="branding"
                    multiple={false}
                    density="compact"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    idleTitle="اسحب الشعار وأفلته هنا، أو اضغط للاختيار"
                    idleHint="PNG, JPG, WebP — يُحفظ في media.orva-store.com/branding/"
                    prepareFile={prepareLogoFile}
                    onBusyChange={setLogoUploading}
                    onUploaded={(result) => {
                      if (result.url) setStoreLogoUrl(result.url);
                      setLogoFeedback({
                        type: "success",
                        message: "تم رفع الشعار إلى media.orva-store.com/branding/ وتطبيقه بنجاح.",
                      });
                      void fetchSettings();
                    }}
                    onRemoved={() => {
                      setLogoFeedback(null);
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setLogoPickerOpen(true)}
                    disabled={storeLogoSaving || logoUploading}
                    className="h-7 gap-1.5 text-xs"
                  >
                    <ImageIcon className="size-3" />
                    <span>من مكتبة الوسائط</span>
                  </Button>
                  <a href="/dashboard/media" className="text-primary text-xs hover:underline">
                    مكتبة الوسائط ←
                  </a>
                </div>
              </div>
              <MediaPickerDialog
                open={logoPickerOpen}
                onOpenChange={setLogoPickerOpen}
                multiple={false}
                defaultFolder="branding"
                onSelect={(urls) => {
                  if (urls[0]) void handleSaveLogo(urls[0]);
                }}
              />
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  const storeThemeNode = (
    <ThemeFormCustomizerCard
      themeTemplate={themeTemplate}
      spreeTheme={spreeTheme}
      saving={themeSaving}
      feedback={themeFeedback}
      onSave={handleSaveThemeConfig}
    />
  );

  const aiGatewayNode = (
    <AiGatewayPanel
      enabled={geminiEnabled}
      onEnabledChange={setGeminiEnabled}
      name={geminiName}
      onNameChange={setGeminiName}
      projectName={geminiProjectName}
      onProjectNameChange={setGeminiProjectName}
      projectNumber={geminiProjectNumber}
      onProjectNumberChange={setGeminiProjectNumber}
      model={geminiModel}
      onModelChange={setGeminiModel}
      resolvedModel={geminiResolvedModel}
      apiKey={geminiApiKey}
      onApiKeyChange={setGeminiApiKey}
      apiKeyMask={serverSettings?.geminiAi?.apiKeyMask}
      isConfigured={isGeminiConfigured}
      saving={geminiSaving}
      testing={geminiTesting}
      feedback={geminiFeedback}
      testReport={geminiTestReport}
      testSnapshot={geminiTestSnapshot}
      copiedReport={copiedReport}
      onSave={(override) => void handleSaveGeminiAi(override)}
      onTest={() => void handleTestGeminiAiReport()}
      onClearKey={() => void handleClearGeminiKey()}
      onCopyReport={handleCopyReport}
      imageStudioConfig={imageStudioConfig}
      imageStudioSaving={imageStudioSaving}
      imageStudioFeedback={imageStudioFeedback}
      onSaveImageStudio={handleSaveImageStudioConfig}
      onClearImageStudioSecret={handleClearImageStudioSecret}
      isDirty={Boolean(
        serverSettings?.geminiAi &&
          (geminiEnabled !== Boolean(serverSettings.geminiAi.enabled) ||
            geminiName.trim() !== (serverSettings.geminiAi.name || "Orva Agent AI").trim() ||
            geminiProjectName.trim() !== (serverSettings.geminiAi.projectName || "projects/347934146406").trim() ||
            geminiProjectNumber.trim() !== (serverSettings.geminiAi.projectNumber || "347934146406").trim() ||
            geminiModel.trim() !== (serverSettings.geminiAi.model || "auto").trim() ||
            hasFreshSecretInput(geminiApiKey)),
      )}
    />
  );

  const appsGatewayNode = (
    <AppsExtensionsHub
      config={appsConfig}
      saving={appsSaving}
      testingWebhook={appsWebhookTesting}
      feedback={appsFeedback}
      onSave={handleSaveAppsExtensions}
      onTestWebhook={handleTestAppsWebhook}
      onClearWebhookSecret={handleClearAppsWebhookSecret}
      showProtectionCard={false}
    />
  );

  const renderGatewayBody = (id: GatewayId): React.ReactNode => {
    switch (id) {
      case "whatsapp":
        return whatsappGatewayNode;
      case "telegram":
        return telegramGatewayNode;
      case "meta":
        return metaGatewayNode;
      case "tiktok":
        return tiktokGatewayNode;
      case "delivery":
        return deliveryGatewayNode;
      case "ai":
        return aiGatewayNode;
      case "apps":
        return appsGatewayNode;
      default:
        return metaGatewayNode;
    }
  };

  if (mode === "gateways") {
    return (
      <div className="space-y-3 sm:space-y-4" dir="rtl">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/80 px-3 py-2 backdrop-blur-md">
          <div className="hidden text-muted-foreground text-xs md:block">بوابات الربط المستقلة.</div>
          <div className="flex w-full items-center justify-between gap-2 md:w-auto md:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchSettings}
              disabled={loading}
              className="h-7 gap-1 text-xs"
            >
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>تحديث</span>
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/settings" />}
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
            >
              ← إعدادات المتجر
            </Button>
          </div>
        </div>

        <GatewaysMatrixHub
          gateways={gatewayCards}
          activeGateway={activeGateway}
          onOpenGateway={handleOpenGateway}
          renderGatewayBody={renderGatewayBody}
        />
      </div>
    );
  }

  const storeTabs: ReadonlyArray<{ id: StoreTabId; label: string }> = [
    { id: "general", label: "هوية المتجر" },
    { id: "theme", label: "المظهر وقالب سبري" },
    { id: "conversion", label: "التحويل والعروض" },
    { id: "security", label: "البوابات والأمان" },
  ];

  const handleStoreTabChange = (value: string) => {
    const nextTab = resolveStoreTabId(value);
    setActiveStoreTab(nextTab);
    router.replace(nextTab === "general" ? "/dashboard/settings" : `/dashboard/settings?tab=${nextTab}`, {
      scroll: false,
    });
  };

  return (
    <Tabs value={activeStoreTab} onValueChange={handleStoreTabChange} className="flex flex-col gap-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <nav aria-label="أقسام إعدادات المتجر">
          <TabsList variant="line" className="flex h-auto flex-row justify-start gap-2 border-0 bg-transparent p-0">
            {storeTabs.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="flex-none justify-start gap-2 rounded-lg border-0 px-3 py-2 font-medium text-muted-foreground text-sm after:hidden data-active:bg-muted/70 data-active:text-foreground"
              >
                <span>{tab.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </nav>

        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={fetchSettings} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث الحالة</span>
          </Button>
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/gateways" />}
            size="sm"
            className={`${RAINBOW_BUTTON_CLASS} h-8 gap-1.5 rounded-lg px-3.5 text-xs`}
          >
            <Cable className="relative z-10 size-3.5" aria-hidden="true" />
            <span className="relative z-10">
              البوابات الزمنية ({gatewayCards.filter((g) => g.state === "connected").length}/7)
            </span>
          </Button>
        </div>
      </div>

      <div className="min-w-0">
        <TabsContent value="general" className="mt-0">
          {storeGeneralNode}
        </TabsContent>

        <TabsContent value="theme" className="mt-0">
          {storeThemeNode}
        </TabsContent>

        <TabsContent value="conversion" className="mt-0 space-y-4">
          <UpsellSettingsPanel
            upsell={upsellConfig}
            saving={waUpsellSaving}
            feedback={upsellFeedback}
            onSave={handleSaveUpsellOnly}
          />
          <Card className="border-dashed">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-foreground">رسائل التأكيد والواتساب الآلي</div>
                <div className="text-muted-foreground">
                  تم فصل إعدادات أتمتة واتساب و Meta Cloud API في مسارها المستقل داخل بوابات الربط لسهولة الإدارة.
                </div>
              </div>
              <Button
                nativeButton={false}
                render={<Link href="/dashboard/gateways?gw=whatsapp" />}
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
              >
                فتح بوابة واتساب ←
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="mt-0 space-y-4">
          <StoreProtectionCard
            config={appsConfig}
            saving={appsSaving}
            feedback={appsFeedback}
            onSave={handleSaveAppsExtensions}
          />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                <span>ملخص حالة البوابات والأمان</span>
              </CardTitle>
              <CardDescription className="text-xs">
                كل بوابات الربط والمفاتيح المشفرة و Webhooks معزولة في صفحة البوابات الموحدة لمنع التشتت وتكرار الحقول.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {gatewayCards.map((gw) => (
                  <Link
                    key={gw.id}
                    href={gatewayHref(gw.id)}
                    className="flex items-center justify-between rounded-xl border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/30"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-foreground">{gw.title}</div>
                      <div className="text-[11px] text-muted-foreground">{gw.metaLabel}</div>
                    </div>
                    <ReuiBadge
                      variant={
                        gw.state === "connected"
                          ? "success-light"
                          : gw.state === "not_configured"
                            ? "outline"
                            : "warning-light"
                      }
                      size="xs"
                    >
                      {gw.statusLabel ?? (gw.state === "connected" ? "متصل" : "مراجعة")}
                    </ReuiBadge>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </div>
    </Tabs>
  );
}
