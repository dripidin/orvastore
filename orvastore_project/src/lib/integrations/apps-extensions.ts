/**
 * ORVA Store — Unified Apps & Extensions Configuration, Sanitizers & Security Guards
 *
 * Supports GA4, GTM, Meta Domain Verification, Multi-Pixel IDs, Catalog XML Feed,
 * SSRF-guarded Outgoing Webhooks & Google Sheets Live Sync, Low-Stock Telegram Alerts,
 * VPN/Proxy & Non-DZ Risk Signals, Duplicate Order Guard, Storefront Pause Mode,
 * Mobile + Desktop copy-protection guardrails, and sanitized Custom CSS.
 * Raw arbitrary <script> injection is explicitly excluded.
 */

export interface AppsExtensionsConfig {
  ga4MeasurementId: string;
  gtmContainerId: string;
  metaDomainVerification: string;
  extraMetaPixels: string[];
  extraTikTokPixels: string[];
  catalogFeedEnabled: boolean;
  outgoingWebhookEnabled: boolean;
  outgoingWebhookUrl: string;
  outgoingWebhookSecret?: string;
  hasOutgoingWebhookSecret?: boolean;
  outgoingWebhookSecretMask?: string;
  googleSheetsSyncEnabled: boolean;
  googleSheetsWebhookUrl: string;
  lowStockTelegramAlertsEnabled: boolean;
  lowStockThresholdDefault: number;
  blockVpnProxyCheckouts: boolean;
  quarantineNonAlgeriaIp: boolean;
  duplicateOrderGuardMinutes: number;
  pauseStorefrontOrders: boolean;
  pauseOrdersMessage: string;
  disableCopyRightClick: boolean;
  disableTextSelection: boolean;
  customCss: string;
}

export const DEFAULT_PAUSE_ORDERS_MESSAGE =
  "تم إيقاف استقبال الطلبيات مؤقتاً بسبب جرد المخزون. يرجى المحاولة لاحقاً أو التواصل معنا عبر واتساب.";

export const DEFAULT_APPS_EXTENSIONS_CONFIG: AppsExtensionsConfig = {
  ga4MeasurementId: "",
  gtmContainerId: "",
  metaDomainVerification: "",
  extraMetaPixels: [],
  extraTikTokPixels: [],
  catalogFeedEnabled: true,
  outgoingWebhookEnabled: false,
  outgoingWebhookUrl: "",
  outgoingWebhookSecret: "",
  hasOutgoingWebhookSecret: false,
  outgoingWebhookSecretMask: "",
  googleSheetsSyncEnabled: false,
  googleSheetsWebhookUrl: "",
  lowStockTelegramAlertsEnabled: false,
  lowStockThresholdDefault: 5,
  blockVpnProxyCheckouts: false,
  quarantineNonAlgeriaIp: false,
  duplicateOrderGuardMinutes: 15,
  pauseStorefrontOrders: false,
  pauseOrdersMessage: DEFAULT_PAUSE_ORDERS_MESSAGE,
  disableCopyRightClick: false,
  disableTextSelection: false,
  customCss: "",
};

const GA4_ID_RE = /^G-[A-Z0-9]{6,20}$/;
const GTM_ID_RE = /^GTM-[A-Z0-9]{4,16}$/;
const META_DOMAIN_RE = /^[A-Za-z0-9_-]{8,80}$/;
const META_PIXEL_RE = /^\d{10,22}$/;
const TIKTOK_PIXEL_RE = /^[A-Za-z0-9]{8,40}$/;

export function sanitizeGa4Id(raw: unknown): string {
  const clean = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return GA4_ID_RE.test(clean) ? clean : "";
}

export function sanitizeGtmId(raw: unknown): string {
  const clean = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return GTM_ID_RE.test(clean) ? clean : "";
}

export function sanitizeMetaDomainToken(raw: unknown): string {
  const clean = typeof raw === "string" ? raw.trim() : "";
  return META_DOMAIN_RE.test(clean) ? clean : "";
}

function sanitizeIdList(raw: unknown, regex: RegExp, maxItems = 5): string[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === "string") {
    arr = raw.split(/[\s,،]+/);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of arr) {
    const clean = String(entry ?? "").trim();
    if (!regex.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeHttpsWebhookSyntax(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "127.0.0.1" ||
      host === "::1"
    ) {
      return "";
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return "";
  }
}

/**
 * Strips potentially dangerous CSS directives (`</style>`, `expression()`, `javascript:`,
 * `@import`, `behavior:`, external `url(data:...)`) so admin CSS overrides stay safe.
 */
export function sanitizeStorefrontCss(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const stripped = raw
    .replace(/<\/?\s*style[^>]*>/gi, "")
    .replace(/<\/?\s*script[^>]*>/gi, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .replace(/behavior\s*:[^;]*;?/gi, "")
    .replace(/-moz-binding\s*:[^;]*;?/gi, "")
    .replace(/url\s*\(\s*['"]?\s*data\s*:/gi, "url(blocked:")
    .trim();
  return stripped.slice(0, 4000);
}

/**
 * Checks whether `{` and `}` braces are balanced in custom CSS for live editor feedback.
 */
export function validateStorefrontCssSyntax(css: string): { valid: boolean; issue?: string } {
  const clean = css.trim();
  if (!clean) return { valid: true };
  let depth = 0;
  for (const ch of clean) {
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth < 0) {
        return { valid: false, issue: "يوجد قوس إغلاق `}` زائد قبل فتحه." };
      }
    }
  }
  if (depth !== 0) {
    return { valid: false, issue: `يوجد ${depth} قوس '{' غير مغلق في كود CSS.` };
  }
  return { valid: true };
}

function sanitizePauseOrdersMessage(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 260);
  return cleaned || fallback;
}

export function sanitizeAppsExtensionsConfig(
  raw: unknown,
  fallback: AppsExtensionsConfig = DEFAULT_APPS_EXTENSIONS_CONFIG,
): AppsExtensionsConfig {
  if (!raw || typeof raw !== "object") {
    return {
      ...fallback,
      extraMetaPixels: [...fallback.extraMetaPixels],
      extraTikTokPixels: [...fallback.extraTikTokPixels],
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawThreshold = Number(obj.lowStockThresholdDefault);
  const lowStockThresholdDefault =
    Number.isFinite(rawThreshold) && rawThreshold >= 1 && rawThreshold <= 100
      ? Math.round(rawThreshold)
      : fallback.lowStockThresholdDefault;

  const rawDupMinutes = Number(obj.duplicateOrderGuardMinutes);
  const duplicateOrderGuardMinutes =
    obj.duplicateOrderGuardMinutes !== undefined &&
    Number.isFinite(rawDupMinutes) &&
    rawDupMinutes >= 0 &&
    rawDupMinutes <= 180
      ? Math.round(rawDupMinutes)
      : fallback.duplicateOrderGuardMinutes;

  return {
    ga4MeasurementId:
      obj.ga4MeasurementId !== undefined ? sanitizeGa4Id(obj.ga4MeasurementId) : fallback.ga4MeasurementId,
    gtmContainerId: obj.gtmContainerId !== undefined ? sanitizeGtmId(obj.gtmContainerId) : fallback.gtmContainerId,
    metaDomainVerification:
      obj.metaDomainVerification !== undefined
        ? sanitizeMetaDomainToken(obj.metaDomainVerification)
        : fallback.metaDomainVerification,
    extraMetaPixels:
      obj.extraMetaPixels !== undefined
        ? sanitizeIdList(obj.extraMetaPixels, META_PIXEL_RE, 5)
        : [...fallback.extraMetaPixels],
    extraTikTokPixels:
      obj.extraTikTokPixels !== undefined
        ? sanitizeIdList(obj.extraTikTokPixels, TIKTOK_PIXEL_RE, 5)
        : [...fallback.extraTikTokPixels],
    catalogFeedEnabled:
      obj.catalogFeedEnabled !== undefined ? Boolean(obj.catalogFeedEnabled) : fallback.catalogFeedEnabled,
    outgoingWebhookEnabled:
      obj.outgoingWebhookEnabled !== undefined ? Boolean(obj.outgoingWebhookEnabled) : fallback.outgoingWebhookEnabled,
    outgoingWebhookUrl:
      obj.outgoingWebhookUrl !== undefined
        ? sanitizeHttpsWebhookSyntax(obj.outgoingWebhookUrl)
        : fallback.outgoingWebhookUrl,
    outgoingWebhookSecret:
      typeof obj.outgoingWebhookSecret === "string"
        ? obj.outgoingWebhookSecret.trim().slice(0, 200)
        : fallback.outgoingWebhookSecret,
    hasOutgoingWebhookSecret: Boolean(
      typeof obj.outgoingWebhookSecret === "string"
        ? obj.outgoingWebhookSecret.trim()
        : fallback.hasOutgoingWebhookSecret,
    ),
    outgoingWebhookSecretMask:
      typeof obj.outgoingWebhookSecretMask === "string"
        ? obj.outgoingWebhookSecretMask
        : fallback.outgoingWebhookSecretMask,
    googleSheetsSyncEnabled:
      obj.googleSheetsSyncEnabled !== undefined
        ? Boolean(obj.googleSheetsSyncEnabled)
        : fallback.googleSheetsSyncEnabled,
    googleSheetsWebhookUrl:
      obj.googleSheetsWebhookUrl !== undefined
        ? sanitizeHttpsWebhookSyntax(obj.googleSheetsWebhookUrl)
        : fallback.googleSheetsWebhookUrl,
    lowStockTelegramAlertsEnabled:
      obj.lowStockTelegramAlertsEnabled !== undefined
        ? Boolean(obj.lowStockTelegramAlertsEnabled)
        : fallback.lowStockTelegramAlertsEnabled,
    lowStockThresholdDefault,
    blockVpnProxyCheckouts:
      obj.blockVpnProxyCheckouts !== undefined ? Boolean(obj.blockVpnProxyCheckouts) : fallback.blockVpnProxyCheckouts,
    quarantineNonAlgeriaIp:
      obj.quarantineNonAlgeriaIp !== undefined ? Boolean(obj.quarantineNonAlgeriaIp) : fallback.quarantineNonAlgeriaIp,
    duplicateOrderGuardMinutes,
    pauseStorefrontOrders:
      obj.pauseStorefrontOrders !== undefined ? Boolean(obj.pauseStorefrontOrders) : fallback.pauseStorefrontOrders,
    pauseOrdersMessage:
      obj.pauseOrdersMessage !== undefined
        ? sanitizePauseOrdersMessage(obj.pauseOrdersMessage, DEFAULT_PAUSE_ORDERS_MESSAGE)
        : fallback.pauseOrdersMessage,
    disableCopyRightClick:
      obj.disableCopyRightClick !== undefined ? Boolean(obj.disableCopyRightClick) : fallback.disableCopyRightClick,
    disableTextSelection:
      obj.disableTextSelection !== undefined ? Boolean(obj.disableTextSelection) : fallback.disableTextSelection,
    customCss: obj.customCss !== undefined ? sanitizeStorefrontCss(obj.customCss) : fallback.customCss,
  };
}

export function escapeXml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface VpnSignalResult {
  flagged: boolean;
  reasons: string[];
}

export interface VpnSignalOptions {
  blockVpnProxy?: boolean;
  quarantineNonAlgeriaIp?: boolean;
}

/**
 * Inspects safe reverse-proxy/CDN edge headers for explicit VPN / Tor / anonymizer indicators
 * and optional non-Algeria geo-IP mismatch without blocking legitimate Algerian cellular ISPs.
 */
export function detectVpnProxySignals(
  headers: Pick<Headers, "get"> | null | undefined,
  options: VpnSignalOptions = { blockVpnProxy: true, quarantineNonAlgeriaIp: false },
): VpnSignalResult {
  if (!headers) return { flagged: false, reasons: [] };
  const reasons: string[] = [];
  const checkVpn = options.blockVpnProxy !== false;

  const cfCountry = (headers.get("cf-ipcountry") ?? "").trim().toUpperCase();
  const geoCountry = (
    cfCountry ||
    headers.get("x-vercel-ip-country") ||
    headers.get("cloudfront-viewer-country") ||
    headers.get("x-country-code") ||
    ""
  )
    .trim()
    .toUpperCase();

  if (checkVpn) {
    if (cfCountry === "T1") {
      reasons.push("مرور الطلب عبر عقدة Tor / شبكة تخفي مجهولة (T1)");
    }

    const explicitVpn = (headers.get("x-vpn") ?? headers.get("x-tor-exit") ?? "").trim().toLowerCase();
    if (explicitVpn === "1" || explicitVpn === "true" || explicitVpn === "yes") {
      reasons.push("رصد مؤشر اتصال VPN أو Proxy صريح في ترويسات الطلب");
    }

    const viaProxy = `${headers.get("via") ?? ""} ${headers.get("forwarded") ?? ""}`.toLowerCase();
    if (/\b(tor|privoxy|anonymizer|socks5|squid-anon)\b/.test(viaProxy)) {
      reasons.push("رصد خادم وسيط مجهول (Anonymizing Proxy) في مسار الاتصال");
    }

    const forwardedChain = (headers.get("x-forwarded-for") ?? "").split(",").filter((s) => s.trim().length > 0);
    if (forwardedChain.length >= 5) {
      reasons.push("سلسلة تمرير Proxy غير معتادة متعددة القفزات");
    }
  }

  if (
    options.quarantineNonAlgeriaIp &&
    /^[A-Z]{2}$/.test(geoCountry) &&
    geoCountry !== "DZ" &&
    geoCountry !== "XX" &&
    geoCountry !== "T1"
  ) {
    reasons.push(`طلب قادم من عنوان IP خارج الجزائر (${geoCountry})`);
  }

  return { flagged: reasons.length > 0, reasons };
}
