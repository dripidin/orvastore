"use server";

import { readAttributionFromCookie } from "@/lib/analytics/attribution-tracker";
import { evaluateWilayaRiskForCheckout } from "@/lib/analytics/wilaya-risk-guardrails";
import { markAbandonedConverted } from "@/lib/conversion/abandoned-orders";
import { signReceiptEmailToken } from "@/lib/conversion/receipt-email-token";
import { signUpsellToken } from "@/lib/conversion/upsell-engine";
import { renderWhatsAppTemplate, sendWhatsAppCloudMessage } from "@/lib/conversion/whatsapp-suite";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { resolveAuthoritativeDeliveryFee, resolveCatalogSelection } from "@/lib/delivery/shipping-policy";
import { DEFAULT_PAUSE_ORDERS_MESSAGE, detectVpnProxySignals } from "@/lib/integrations/apps-extensions";
import { onOrderCreatedMetaCapi } from "@/lib/integrations/meta/capi-service";
import {
  extractFbclidFromMetaFbc,
  isMatchingMetaFbcClick,
  isValidMetaFbc,
  isValidMetaFbclid,
  isValidMetaFbp,
} from "@/lib/integrations/meta/hashing";
import { resolveServerMetaParams } from "@/lib/integrations/meta/param-builder";
import { dispatchOrderWebhooksAndSync, notifyLowStockIfNeeded } from "@/lib/integrations/outbound-webhooks";
import {
  generateOrderNumber,
  getStoredFallbackOrders,
  saveFallbackOrder,
} from "@/lib/orders-store";
import { computeCanonicalPayloadHash } from "@/lib/payload-hash";
import type { OrderRiskAssessment } from "@/lib/risk/contracts";
import { evaluateOrderRiskForCheckout, updateCustomerRiskReputation } from "@/lib/risk/order-risk-engine";
import { resolvePreferredPublicIp } from "@/lib/security/client-ip";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getAdminSettingsInternal } from "@/lib/settings/server";
import {
  type CodOrderResult,
  type CodOrderSubmission,
  calculateDeliveryTariff,
  codOrderSubmissionSchema,
  normalizeAlgerianPhone,
} from "@/lib/types/checkout";

import crypto from "node:crypto";

// ── Non-Blocking Telegram Alert ─────────────────────────────────────────────

interface PackNotificationMeta {
  headerTitle: string;
  packDisplayName: string;
  packContents: string;
}

function getPackNotificationMeta(
  packId: string | undefined,
  productName: string,
  productPrice: number,
): PackNotificationMeta {
  const priceFormatted = productPrice.toLocaleString();
  const cleanPack = (packId ?? "").toUpperCase().trim();

  if (cleanPack === "PACK1") {
    return {
      headerTitle: `عرض 4 في 1 المتكامل (PACK 4EN1 — ${priceFormatted} د.ج)`,
      packDisplayName: `عرض 4 في 1 المتكامل (PACK 4EN1)`,
      packContents: `(منفاخ عجلات TOYOTA + علبة مفاتيح 46 قطعة STARCLE PRO + مفك مرن 11 قطعة + طقم 6 مفكات)`,
    };
  }

  if (cleanPack === "PACK2") {
    return {
      headerTitle: `عرض 5 في 1 الفاخر (PACK 5EN1 — ${priceFormatted} د.ج)`,
      packDisplayName: `عرض 5 في 1 الفاخر (PACK 5EN1)`,
      packContents: `(ماكينة CROWN 20V ببطاريتين + طقم مفكات 6 قطع + علبة مفاتيح 46 قطعة + مفك مرن + قفازات)`,
    };
  }

  if (cleanPack === "PACK3") {
    return {
      headerTitle: `عرض ماكينة اللحام والورشة (PACK 3 — ${priceFormatted} د.ج)`,
      packDisplayName: `عرض ماكينة اللحام والورشة (PACK 3)`,
      packContents: `(ماكينة لحام CROWN MMA-200 MINI + قفازات حماية GILAN + قناع لحام + كوابل نحاسية + طقم مفكات 6 قطع)`,
    };
  }

  return {
    headerTitle: `${productName} (${priceFormatted} د.ج)`,
    packDisplayName: productName,
    packContents: "",
  };
}

async function triggerTelegramAlert(params: {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerPhone2?: string | null;
  wilaya: string;
  commune: string;
  deliveryType: string;
  deliveryAddress?: string | null;
  productName: string;
  packId?: string;
  productPrice?: number;
  shippingFee?: number;
  quantity?: number;
  total: number;
  attributionSource?: string;
  utmCampaign?: string;
  wilayaWarningLine?: string | null;
  spamReviewScore?: number | null;
  spamReviewReason?: string | null;
}) {
  try {
    let token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
    let chatId = (process.env.TELEGRAM_CHAT_ID || "").trim();
    let enabled = true;

    // Only query database settings if environment variables are missing
    if (!token || !chatId) {
      try {
        const settings = await getAdminSettingsInternal();
        if (settings?.telegram) {
          token = token || (settings.telegram.botToken || "").trim();
          chatId = chatId || (settings.telegram.chatId || "").trim();
          enabled = settings.telegram.enabled !== false;
        }
      } catch (settingsErr) {
        console.warn("[Telegram Settings Read Error]:", settingsErr);
      }
    }

    if (!enabled || !token || !chatId) return;

    // Normalize -100 prefix for supergroups/channels (10 to 14 digit IDs)
    if (/^\d{10,14}$/.test(chatId)) {
      chatId = `-100${chatId}`;
    }

    const escapeHtml = (text: string) =>
      String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://www.orva-store.com").replace(
      /\/$/,
      "",
    );
    const dashboardOrderUrl =
      params.spamReviewScore != null
        ? `${appUrl}/dashboard/spams?search=${encodeURIComponent(params.orderNumber)}`
        : `${appUrl}/dashboard/orders?orderId=${encodeURIComponent(params.orderNumber)}`;

    const meta = getPackNotificationMeta(params.packId, params.productName, params.productPrice ?? params.total);

    const formattedDate = new Date().toLocaleString("ar-DZ", {
      timeZone: "Africa/Algiers",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });

    const headerLine =
      params.spamReviewScore != null
        ? `⚠️ <b>[مراجعة سبام — ${params.spamReviewScore} نقطة]: ${escapeHtml(meta.headerTitle)}</b>`
        : `👑 <b>طلب جديد: ${escapeHtml(meta.headerTitle)}</b>`;

    const lines: string[] = [
      headerLine,
      `━━━━━━━━━━━━━━━━━━`,
      `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(params.orderNumber)}</code>`,
      `👤 <b>الاسم الكامل:</b> ${escapeHtml(params.customerName)}`,
      `📱 <b>رقم الهاتف:</b> <code>${escapeHtml(params.customerPhone)}</code>`,
    ];

    if (params.customerPhone2) {
      lines.push(`📱 <b>رقم الهاتف 2:</b> <code>${escapeHtml(params.customerPhone2)}</code>`);
    }

    lines.push(`📍 <b>الولاية والبلدية:</b> ${escapeHtml(params.wilaya)} — ${escapeHtml(params.commune)}`);

    if (params.deliveryAddress && params.deliveryAddress !== "Bureau Stop-Desk") {
      lines.push(`🏠 <b>العنوان:</b> ${escapeHtml(params.deliveryAddress)}`);
    }

    lines.push(`🚚 <b>نوع التوصيل:</b> ${escapeHtml(params.deliveryType)}`);
    lines.push(`⚡️ <b>مدة التوصيل:</b> 24 - 48 H`);
    lines.push(`📦 <b>العرض والكمية:</b> ${params.quantity ?? 1} قطعة — ${escapeHtml(meta.packDisplayName)}`);

    if (meta.packContents) {
      lines.push(escapeHtml(meta.packContents));
    }

    if (params.productPrice !== undefined) {
      lines.push(`💵 <b>سعر العرض:</b> ${params.productPrice} د.ج`);
    }
    if (params.shippingFee !== undefined) {
      lines.push(`🚚 <b>مصاريف التوصيل:</b> ${params.shippingFee} د.ج`);
    }

    lines.push(`━━━━━━━━━━━━━━━━━━`);
    lines.push(`💰 <b>المجموع الكلي (COD):</b> <b>${params.total} د.ج</b>`);
    if (params.attributionSource || params.utmCampaign) {
      const sourceText = params.attributionSource ?? "direct";
      const campaignText = params.utmCampaign ? ` — الحملة: <code>${escapeHtml(params.utmCampaign)}</code>` : "";
      lines.push(`📣 <b>المصدر:</b> <code>${escapeHtml(sourceText)}</code>${campaignText}`);
    }
    lines.push(`📅 <b>التاريخ:</b> ${formattedDate}`);
    if (params.spamReviewReason) {
      lines.push(`━━━━━━━━━━━━━━━━━━`);
      lines.push(`🛡️ <b>سبب المراجعة:</b> ${escapeHtml(params.spamReviewReason)}`);
    }
    if (params.wilayaWarningLine) {
      lines.push(`━━━━━━━━━━━━━━━━━━`);
      lines.push(params.wilayaWarningLine);
    }
    lines.push(`━━━━━━━━━━━━━━━━━━`);
    lines.push(`📌 <i>الطلبية محفوظة في قاعدة البيانات (لم تُرسل لشركة التوصيل بعد).</i>`);
    lines.push(`👉 <a href="${dashboardOrderUrl}">[لوحة التحكم (Admin Dashboard)]</a>`);
    lines.push(dashboardOrderUrl);

    const htmlText = lines.join("\n");

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: "HTML",
      }),
      signal: AbortSignal.timeout(2500),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      console.warn("[Telegram Dispatch Warning]:", data?.description || res.statusText || `HTTP ${res.status}`);
    } else {
      console.info("[Telegram Dispatch Success]: Alert delivered, message_id:", data?.result?.message_id);
    }
  } catch (err: any) {
    console.warn("[Telegram Alert Network Error]:", err?.message || err);
  }
}

// ── Request Telemetry & Confirmation URL Helpers ────────────────────────────

function stripUrlQueryAndHash(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().slice(0, 512);
  } catch {
    return undefined;
  }
}

async function captureMetaRequestTelemetry(
  validatedSourceUrl?: string,
  validatedFbp?: string,
  validatedFbclid?: string,
  validatedFbc?: string,
  validatedVisitorId?: string,
): Promise<{
  fbp?: string;
  fbc?: string;
  fbclid?: string;
  visitorId?: string;
  clientIp?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
}> {
  let fbp = isValidMetaFbp(validatedFbp) ? validatedFbp!.trim() : undefined;
  let fbc: string | undefined = isValidMetaFbc(validatedFbc) ? validatedFbc!.trim() : undefined;
  let fbclid = isValidMetaFbclid(validatedFbclid) ? validatedFbclid!.trim() : undefined;
  let visitorId =
    validatedVisitorId && /^[a-zA-Z0-9_-]{12,64}$/.test(validatedVisitorId.trim())
      ? validatedVisitorId.trim()
      : undefined;
  let clientIp: string | undefined;
  let clientUserAgent: string | undefined;
  let refererUrl: string | undefined;
  let requestHost: string | undefined;

  try {
    const { headers, cookies } = await import("next/headers");
    try {
      const hdrs = await headers();
      const preferredIp = resolvePreferredPublicIp(hdrs);
      if (preferredIp) {
        clientIp = preferredIp;
      }
      const ua = hdrs.get("user-agent")?.trim();
      if (ua) clientUserAgent = ua.slice(0, 512);
      const ref = hdrs.get("referer")?.trim();
      if (ref) refererUrl = ref;
      const hostHdr = (hdrs.get("x-forwarded-host") || hdrs.get("host") || "").trim();
      if (hostHdr) requestHost = hostHdr;
    } catch {
      // Outside Next.js request scope (e.g. unit tests)
    }

    try {
      const cookieStore = await cookies();
      const cookieVid = cookieStore.get("_orva_vid")?.value?.trim();
      if (cookieVid && /^[a-zA-Z0-9_-]{12,64}$/.test(cookieVid)) {
        visitorId = cookieVid;
      }
      const serverCookieFbp = cookieStore.get("_fbp")?.value?.trim();
      const serverCookieFbc = cookieStore.get("_fbc")?.value?.trim();
      const resolved = resolveServerMetaParams({
        host: requestHost,
        refererUrl,
        cookies: {
          _fbp: serverCookieFbp,
          _fbc: serverCookieFbc,
        },
        queryFbclid: fbclid,
        clientIp,
      });

      // Preserve real server cookies/ParamBuilder outputs without mutating or truncating them.
      if (serverCookieFbp && isValidMetaFbp(serverCookieFbp)) {
        fbp = serverCookieFbp;
      } else if (!fbp && resolved.fbp) {
        fbp = resolved.fbp;
      }

      if (serverCookieFbc && isValidMetaFbc(serverCookieFbc)) {
        const cookieFbclid = extractFbclidFromMetaFbc(serverCookieFbc);
        if (!fbclid) {
          fbc = serverCookieFbc;
          if (cookieFbclid) fbclid = cookieFbclid;
        } else if (cookieFbclid && isMatchingMetaFbcClick(cookieFbclid, fbclid)) {
          fbc = serverCookieFbc;
        }
      } else if (!fbc && resolved.fbc) {
        const builtFbclid = extractFbclidFromMetaFbc(resolved.fbc);
        if (!fbclid || (builtFbclid && isMatchingMetaFbcClick(builtFbclid, fbclid))) {
          fbc = resolved.fbc;
          if (!fbclid && builtFbclid) fbclid = builtFbclid;
        }
      }
    } catch {
      // Outside Next.js request scope (e.g. unit tests)
    }
  } catch {
    // next/headers unavailable outside Next runtime
  }

  // Enforce consistency: reject mismatched/contradictory fbc rather than attributing wrong click or fabricating timestamps
  if (fbc) {
    const fbcClick = extractFbclidFromMetaFbc(fbc);
    if (!fbcClick) {
      fbc = undefined;
    } else if (fbclid && !isMatchingMetaFbcClick(fbcClick, fbclid)) {
      fbc = undefined;
    } else if (!fbclid) {
      fbclid = fbcClick;
    }
  }

  return {
    fbp,
    fbc,
    fbclid,
    visitorId,
    clientIp,
    clientUserAgent,
    eventSourceUrl: stripUrlQueryAndHash(validatedSourceUrl) ?? stripUrlQueryAndHash(refererUrl),
  };
}

function buildConfirmationRedirectUrl(params: {
  orderNumber: string;
  packId: string;
  totalPayable: number;
  productPrice: number;
  shippingFee: number;
  deliveryType: string;
  quarantined?: boolean;
  duplicate?: boolean;
  upsellToken?: string;
  receiptEmailToken?: string;
}): string {
  const searchParams = new URLSearchParams({
    orderNumber: params.orderNumber,
    pack: params.packId,
    total: params.totalPayable.toString(),
    subtotal: params.productPrice.toString(),
    shipping: params.shippingFee.toString(),
    deliveryType: params.deliveryType,
  });
  if (params.quarantined) {
    searchParams.set("q", "1");
  }
  if (params.duplicate) {
    searchParams.set("dup", "1");
  }
  if (params.upsellToken) {
    searchParams.set("upsell", params.upsellToken);
  }
  if (params.receiptEmailToken) {
    searchParams.set("et", params.receiptEmailToken);
  }
  return `/checkout/confirmation?${searchParams.toString()}`;
}

// ── Catalog price verification ──────────────────────────────────────────────

const LEGACY_PACK_PRICES: Record<string, number[]> = {
  PACK1: [4950],
  PACK2: [12950, 13390],
  PACK3: [15950],
};

interface VerifiedCheckoutPricing {
  resolvedQuantity: number;
  resolvedVariantId: string | null;
  resolvedVariantLabel: string | null;
  freeShippingApplied: boolean;
  freeShippingReasonAr: string | null;
}

/** Authoritatively validates submitted product/variant price AND shipping fee (including free-shipping rules) on server. */
async function verifyCatalogPricingAndShipping(data: CodOrderSubmission): Promise<{
  error: { field: "productPrice" | "shippingFee"; message: string } | null;
  resolved: VerifiedCheckoutPricing;
}> {
  const fallbackQty = Math.max(1, Math.min(20, Math.round(Number(data.quantity ?? 1) || 1)));
  const fallbackResolved: VerifiedCheckoutPricing = {
    resolvedQuantity: fallbackQty,
    resolvedVariantId: data.variantId?.trim() || null,
    resolvedVariantLabel: data.variantLabel?.trim() || null,
    freeShippingApplied: false,
    freeShippingReasonAr: null,
  };

  const { resolveCatalogOrderPolicy } = await import("@/lib/catalog/server");
  const policy = await resolveCatalogOrderPolicy(data.packId);
  if (policy === null) {
    // Catalog unreachable: keep legacy price guard and strictly require canonical wilaya tariff (no unverified 0 shipping).
    const legacy = LEGACY_PACK_PRICES[data.packId.toUpperCase()];
    if (legacy) {
      const unitMatches = legacy.some((u) => data.productPrice === u || data.productPrice === u * fallbackQty);
      if (!unitMatches) {
        return {
          error: { field: "productPrice", message: `Prix invalide pour le ${data.packId}` },
          resolved: fallbackResolved,
        };
      }
    }
    const expectedShipping = calculateDeliveryTariff(data.wilayaCode, data.deliveryType);
    if (data.shippingFee !== expectedShipping) {
      return {
        error: { field: "shippingFee", message: `Frais de livraison incorrects pour la wilaya ${data.wilayaCode}` },
        resolved: fallbackResolved,
      };
    }
    return { error: null, resolved: fallbackResolved };
  }

  if (!policy.published) {
    return {
      error: { field: "productPrice", message: "هذا المنتج غير متوفر حالياً للطلب." },
      resolved: fallbackResolved,
    };
  }

  const selection = resolveCatalogSelection({
    basePriceDzd: policy.basePriceDzd,
    alternatePriceDzd: policy.alternatePriceDzd,
    variants: policy.variants,
    submittedPriceDzd: data.productPrice,
    quantity: data.quantity,
    variantId: data.variantId,
  });

  if (!selection.valid) {
    return {
      error: { field: "productPrice", message: "تغيّر سعر المنتج أو العرض المختار، يرجى تحديث الصفحة ثم إعادة الطلب." },
      resolved: fallbackResolved,
    };
  }

  const deliveryRes = resolveAuthoritativeDeliveryFee({
    wilayaCode: data.wilayaCode,
    deliveryType: data.deliveryType,
    quantity: selection.quantity,
    subtotalDzd: selection.expectedSubtotalDzd,
    shippingPolicy: policy.shippingPolicy,
    variantFreeShippingOverride: selection.matchedVariant?.freeShippingOverride,
  });

  if (data.shippingFee !== deliveryRes.shippingFeeDzd) {
    return {
      error: {
        field: "shippingFee",
        message: `مصاريف التوصيل غير متطابقة مع تسعيرة المتجر (${deliveryRes.shippingFeeDzd} د.ج).`,
      },
      resolved: fallbackResolved,
    };
  }

  return {
    error: null,
    resolved: {
      resolvedQuantity: selection.quantity,
      resolvedVariantId: selection.matchedVariant?.id ?? (data.variantId?.trim() || null),
      resolvedVariantLabel: data.variantLabel?.trim() || selection.matchedVariant?.label || null,
      freeShippingApplied: deliveryRes.isFreeShipping,
      freeShippingReasonAr: deliveryRes.reasonAr,
    },
  };
}

// ── In-Flight Concurrency Mutex & Per-IP Order Rate Limiter ─────────────────
const inFlightSubmissions = new Map<string, { payloadHash: string; promise: Promise<CodOrderResult> }>();
const CHECKOUT_RATE_WINDOW_MS = 10 * 60 * 1000;
const CHECKOUT_RATE_MAX_ORDERS = 10;
const CHECKOUT_RATE_MAX_BUCKETS = 2000;

function getCheckoutRateMap(): Map<string, number[]> {
  const g = globalThis as { __orvaCheckoutRateMap?: Map<string, number[]> };
  g.__orvaCheckoutRateMap ??= new Map();
  return g.__orvaCheckoutRateMap;
}

function isCheckoutIpRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const cutoff = now - CHECKOUT_RATE_WINDOW_MS;
  const store = getCheckoutRateMap();

  for (const [key, timestamps] of store.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) store.delete(key);
    else if (fresh.length !== timestamps.length) store.set(key, fresh);
  }
  if (!store.has(ipKey) && store.size >= CHECKOUT_RATE_MAX_BUCKETS) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }

  const recent = (store.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= CHECKOUT_RATE_MAX_ORDERS) {
    store.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  store.set(ipKey, recent);
  return false;
}

async function resolveCheckoutRateLimitIp(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    const hdrs = await headers();
    const publicIp = resolvePreferredPublicIp(hdrs);
    if (publicIp) return publicIp;
    const cfIp = (hdrs.get("cf-connecting-ip") || "").split(",")[0]?.trim();
    if (cfIp) return cfIp.slice(0, 64);
    const realIp = (hdrs.get("x-real-ip") || "").split(",")[0]?.trim();
    if (realIp) return realIp.slice(0, 64);
    const xff = (hdrs.get("x-forwarded-for") || "").trim();
    if (xff) {
      const hops = xff
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (hops.length > 0) return hops[hops.length - 1].slice(0, 64);
    }
    return null;
  } catch {
    // Outside Next.js request scope (e.g., unit tests)
    return null;
  }
}

// ── Master Server Action: submitCodOrderAction ──────────────────────────────

export async function submitCodOrderAction(submission: CodOrderSubmission): Promise<CodOrderResult> {
  try {
    const rateIp = await resolveCheckoutRateLimitIp();
    if (rateIp && isCheckoutIpRateLimited(rateIp)) {
      return {
        success: false,
        error: "تم تجاوز الحد المسموح للطلبيات مؤقتاً. يرجى المحاولة بعد قليل.",
      };
    }

    // 1. Server-Side Zod Validation
    try {
      const { getDeliveryFees } = await import("@/lib/delivery-fees");
      const { setLiveTariffs } = await import("@/lib/types/checkout");
      const live = await getDeliveryFees(false);
      if (live.success) setLiveTariffs(live.fees);
    } catch {
      // fall back to the static tariff matrix
    }
    const parseResult = codOrderSubmissionSchema.safeParse(submission);
    let verifiedPricing: VerifiedCheckoutPricing = {
      resolvedQuantity: Math.max(1, Math.min(20, Math.round(Number(submission.quantity ?? 1) || 1))),
      resolvedVariantId: submission.variantId?.trim() || null,
      resolvedVariantLabel: submission.variantLabel?.trim() || null,
      freeShippingApplied: false,
      freeShippingReasonAr: null,
    };
    if (parseResult.success) {
      const check = await verifyCatalogPricingAndShipping(parseResult.data);
      if (check.error) {
        return {
          success: false,
          error: check.error.message,
          validationErrors: { [check.error.field]: check.error.message },
        };
      }
      verifiedPricing = check.resolved;
    }
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message || "Données invalides";
      const validationErrors: Record<string, string> = {};
      for (const issue of parseResult.error.issues) {
        const field = issue.path[0]?.toString() || "global";
        validationErrors[field] = issue.message;
      }
      return {
        success: false,
        error: firstError,
        validationErrors,
      };
    }

    const validated = parseResult.data;
    const key = validated.idempotencyKey;
    const payloadHash = computeCanonicalPayloadHash(validated);
    const useInMemoryCoalescing = process.env.ORVA_DISABLE_IN_MEMORY_DEDUP !== "1";

    // Concurrent request deduplication (within single instance):
    // Verify payloadHash before coalescing so concurrent tampering is rejected with 409 PayloadMismatch
    if (key && useInMemoryCoalescing && inFlightSubmissions.has(key)) {
      const inFlight = inFlightSubmissions.get(key)!;
      if (inFlight.payloadHash !== payloadHash) {
        console.warn(
          `[Checkout In-Flight Collision]: Key "${key}" is currently in-flight with a different payload (${inFlight.payloadHash} vs ${payloadHash}). Rejecting with 409 PayloadMismatch.`,
        );
        return {
          success: false,
          error:
            "Conflit de requête d'idempotence (PayloadMismatch): cette clé a déjà été utilisée pour une commande différente.",
        };
      }
      console.info(`[Checkout In-Flight Deduplication]: Awaiting in-flight execution for key "${key}"`);
      return await inFlight.promise;
    }

    const executionPromise = executeCodOrderSubmission(validated, payloadHash, verifiedPricing);
    if (key && useInMemoryCoalescing) {
      inFlightSubmissions.set(key, { payloadHash, promise: executionPromise });
    }

    try {
      return await executionPromise;
    } finally {
      if (key && useInMemoryCoalescing) {
        inFlightSubmissions.delete(key);
      }
    }
  } catch (err: any) {
    console.error("[submitCodOrderAction Global Catch]:", err);
    return {
      success: false,
      error: safePublicErrorMessage(err, "Une erreur inattendue est survenue."),
    };
  }
}

function generatePackOrderNumber(cleanPack: string): string {
  const random6Digits = crypto.randomInt(100000, 1000000).toString();
  return cleanPack ? `${cleanPack}-${random6Digits}` : generateOrderNumber();
}

async function executeCodOrderSubmission(
  validated: CodOrderSubmission & { idempotencyKey: string },
  payloadHash: string,
  verifiedPricing: VerifiedCheckoutPricing,
): Promise<CodOrderResult> {
  const orderQuantity = verifiedPricing.resolvedQuantity;
  const orderDisplayName = verifiedPricing.resolvedVariantLabel
    ? `${validated.productName} (${verifiedPricing.resolvedVariantLabel})`
    : validated.productName;
  try {
    const cleanPack = (validated.packId || "").toUpperCase().trim();
    let orderNumber = generatePackOrderNumber(cleanPack);
    const normalizedPhone = normalizeAlgerianPhone(validated.customerPhone);
    const normalizedPhone2 = validated.customerPhone2 ? normalizeAlgerianPhone(validated.customerPhone2) : null;
    const address =
      validated.deliveryType === "DOMICILE" ? (validated.deliveryAddress?.trim() ?? "") : "Bureau Stop-Desk";

    const supabase = getDatabaseClient() as any;

    // 2. Atomic Idempotency Check (Prevent duplicate orders via unique idempotencyKey & payloadHash)
    let existingOrder: any = null;
    try {
      if (supabase && validated.idempotencyKey) {
        let { data: foundOrder, error: dedupErr } = await supabase
          .from("orders")
          .select("id, order_id, payload_hash, is_spam, risk_decision, created_at")
          .eq("idempotency_key", validated.idempotencyKey)
          .maybeSingle();

        if (
          dedupErr &&
          (dedupErr.code === "PGRST204" ||
            dedupErr.code === "42703" ||
            dedupErr.code === "ER_BAD_FIELD_ERROR" ||
            dedupErr.message?.includes("Unknown column") ||
            dedupErr.message?.includes("column"))
        ) {
          const fallbackLookup = await supabase
            .from("orders")
            .select("id, order_id, payload_hash, created_at")
            .eq("idempotency_key", validated.idempotencyKey)
            .maybeSingle();
          foundOrder = fallbackLookup.data;
          dedupErr = fallbackLookup.error;
        }

        if (dedupErr) {
          // Explicit handling of deduplication query failures:
          // Log error clearly; the database unique constraint remains the authoritative guard.
          console.error(
            `[Checkout Deduplication Query Error]: Lookup failed for key "${validated.idempotencyKey}":`,
            dedupErr.message,
          );
        } else if (foundOrder) {
          existingOrder = foundOrder;
        }
      }
    } catch (dedupException: any) {
      console.error(
        `[Checkout Deduplication Query Exception]: Exception during idempotency lookup:`,
        dedupException?.message,
      );
    }

    // Check fallback store as resilience tier (covers local dev and pre-migration environments)
    if (!existingOrder && validated.idempotencyKey) {
      const fallbackOrders = getStoredFallbackOrders();
      const matchedFallback = fallbackOrders.find((f) => f.idempotencyKey === validated.idempotencyKey);
      if (matchedFallback) {
        existingOrder = {
          id: matchedFallback.id,
          order_id: matchedFallback.orderNumber,
          payload_hash: matchedFallback.payloadHash,
          is_spam: matchedFallback.isSpam,
          risk_decision: matchedFallback.riskDecision,
          created_at: matchedFallback.createdAt,
        };
      }
    }

    // Safe behavior when the same key is retried:
    // Verify payload hash integrity to reject collisions (409 PayloadMismatch)
    if (existingOrder?.order_id) {
      if (existingOrder.payload_hash && existingOrder.payload_hash !== payloadHash) {
        console.warn(
          `[Checkout Idempotency Collision]: Key "${validated.idempotencyKey}" already used with different payload (${existingOrder.payload_hash} vs ${payloadHash}). Rejecting with 409 PayloadMismatch.`,
        );
        return {
          success: false,
          error:
            "Conflit de requête d'idempotence (PayloadMismatch): cette clé a déjà été utilisée pour une commande différente.",
        };
      }

      console.info(
        `[Checkout Idempotency]: Duplicate submission caught by key "${validated.idempotencyKey}". Reusing order #${existingOrder.order_id}`,
      );
      return {
        success: true,
        orderNumber: existingOrder.order_id,
        redirectUrl: buildConfirmationRedirectUrl({
          orderNumber: existingOrder.order_id,
          packId: validated.packId,
          totalPayable: validated.totalPayable,
          productPrice: validated.productPrice,
          shippingFee: validated.shippingFee,
          deliveryType: validated.deliveryType,
          duplicate: true,
          quarantined: Boolean(
            existingOrder.is_spam ||
              existingOrder.risk_decision === "QUARANTINE" ||
              existingOrder.risk_decision === "SPAM",
          ),
        }),
      };
    }

    const earlySettings = await getAdminSettingsInternal().catch(() => null);
    if (earlySettings?.appsExtensions?.pauseStorefrontOrders) {
      return {
        success: false,
        error: earlySettings.appsExtensions.pauseOrdersMessage || DEFAULT_PAUSE_ORDERS_MESSAGE,
      };
    }

    // 2B. Server-side configurable duplicate guard (same normalized phone + pack_id)
    const duplicateGuardMinutes =
      typeof earlySettings?.appsExtensions?.duplicateOrderGuardMinutes === "number"
        ? Math.max(0, Math.min(180, earlySettings.appsExtensions.duplicateOrderGuardMinutes))
        : 10;
    const duplicateWindowStartMs = Date.now() - duplicateGuardMinutes * 60 * 1000;
    const duplicateWindowStartIso = new Date(duplicateWindowStartMs).toISOString();
    let recentDuplicateOrder: {
      order_id: string;
      is_spam?: boolean | null;
      risk_decision?: string | null;
    } | null = null;

    if (duplicateGuardMinutes > 0 && normalizedPhone && cleanPack) {
      try {
        if (supabase) {
          let { data: recentRows, error: recentErr } = await supabase
            .from("orders")
            .select("order_id, pack_id, phone, customer_phone, is_spam, risk_decision, created_at, metadata")
            .gte("created_at", duplicateWindowStartIso)
            .order("created_at", { ascending: false })
            .limit(25);

          if (
            recentErr &&
            (recentErr.code === "PGRST204" || recentErr.code === "42703" || recentErr.message?.includes("column"))
          ) {
            const fallbackRecent = await supabase
              .from("orders")
              .select("order_id, pack_id, phone, created_at, metadata")
              .gte("created_at", duplicateWindowStartIso)
              .order("created_at", { ascending: false })
              .limit(25);
            recentRows = fallbackRecent.data;
            recentErr = fallbackRecent.error;
          }

          if (!recentErr && Array.isArray(recentRows)) {
            const matched = recentRows.find((row: Record<string, unknown>) => {
              const rowOrderId = String(row.order_id ?? "").trim();
              if (!rowOrderId) return false;
              const rowCreatedMs = Date.parse(String(row.created_at ?? ""));
              if (!Number.isFinite(rowCreatedMs) || rowCreatedMs < duplicateWindowStartMs) return false;
              const rowPhone = normalizeAlgerianPhone(String(row.phone ?? row.customer_phone ?? ""));
              if (!rowPhone || rowPhone !== normalizedPhone) return false;
              const metaObj =
                row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
                  ? (row.metadata as Record<string, unknown>)
                  : {};
              const rowPack = String(row.pack_id ?? metaObj.packId ?? "")
                .trim()
                .toUpperCase();
              return rowPack === cleanPack;
            });

            if (matched?.order_id) {
              recentDuplicateOrder = {
                order_id: String(matched.order_id),
                is_spam: Boolean(matched.is_spam),
                risk_decision: typeof matched.risk_decision === "string" ? matched.risk_decision : null,
              };
            }
          }
        }
      } catch (dupErr: any) {
        console.warn("[Checkout Duplicate Guard Warning]:", dupErr?.message || dupErr);
      }

      if (!recentDuplicateOrder) {
        const fbMatch = getStoredFallbackOrders().find((fb) => {
          const fbCreatedMs = Date.parse(String(fb.createdAt ?? ""));
          if (!Number.isFinite(fbCreatedMs) || fbCreatedMs < duplicateWindowStartMs) return false;
          const fbPhone = normalizeAlgerianPhone(String(fb.customerPhone ?? ""));
          const fbPack = String(fb.packId ?? "")
            .trim()
            .toUpperCase();
          return fbPhone === normalizedPhone && fbPack === cleanPack && Boolean(fb.orderNumber);
        });
        if (fbMatch?.orderNumber) {
          recentDuplicateOrder = {
            order_id: fbMatch.orderNumber,
            is_spam: Boolean(fbMatch.isSpam),
            risk_decision: fbMatch.riskDecision ?? null,
          };
        }
      }
    }

    if (recentDuplicateOrder?.order_id) {
      console.info(
        `[Checkout Duplicate Guard]: Reusing recent order #${recentDuplicateOrder.order_id} (same phone + pack within 10m; skipping DB insert and Meta/Telegram events).`,
      );
      return {
        success: true,
        orderNumber: recentDuplicateOrder.order_id,
        redirectUrl: buildConfirmationRedirectUrl({
          orderNumber: recentDuplicateOrder.order_id,
          packId: validated.packId,
          totalPayable: validated.totalPayable,
          productPrice: validated.productPrice,
          shippingFee: validated.shippingFee,
          deliveryType: validated.deliveryType,
          duplicate: true,
          quarantined: Boolean(
            recentDuplicateOrder.is_spam ||
              recentDuplicateOrder.risk_decision === "QUARANTINE" ||
              recentDuplicateOrder.risk_decision === "SPAM",
          ),
        }),
      };
    }

    let wilayaRisk: Awaited<ReturnType<typeof evaluateWilayaRiskForCheckout>> = {
      wilayaCode: validated.wilayaCode,
      wilayaName: validated.wilayaName,
      warningTriggered: false,
      deliveryRatePct: 100,
      outcomesCount: 0,
      returnedOrders: 0,
      riskScore: 0,
      riskLevel: "LOW",
      riskDecision: "ALLOW",
      riskReasons: [],
      recommendedActionAr: "تأكيد قياسي",
      telegramWarningLine: null,
    };
    try {
      wilayaRisk = await evaluateWilayaRiskForCheckout(validated.wilayaCode);
    } catch {
      // Non-blocking: never interrupt customer checkout
    }

    // 3. Request Telemetry & Database Persistence via Supabase Server Client
    const telemetry = await captureMetaRequestTelemetry(
      validated.sourceUrl,
      validated.fbp,
      validated.fbclid,
      validated.fbc,
      validated.visitorId,
    );
    const orderCreatedAt = new Date().toISOString();

    let riskAssessment: OrderRiskAssessment = {
      score: 0,
      level: "LOW",
      decision: "ALLOW",
      isSpam: false,
      wilayaWarning: wilayaRisk.warningTriggered,
      wilayaDeliveryRate: wilayaRisk.warningTriggered ? wilayaRisk.deliveryRatePct : null,
      wilayaReturnedOrders: wilayaRisk.returnedOrders,
      wilayaOutcomesCount: wilayaRisk.outcomesCount,
      reasons: wilayaRisk.warningTriggered ? wilayaRisk.riskReasons : [],
      telegramWarningLine: wilayaRisk.warningTriggered ? wilayaRisk.telegramWarningLine : null,
      clientIpHash: null,
      deviceId: validated.behavioralSignals?.deviceId ?? null,
      behavioralSignals: validated.behavioralSignals ?? null,
    };
    try {
      let vpnReasons: string[] | undefined;
      if (
        earlySettings?.appsExtensions?.blockVpnProxyCheckouts ||
        earlySettings?.appsExtensions?.quarantineNonAlgeriaIp
      ) {
        try {
          const { headers } = await import("next/headers");
          const reqHdrs = await headers();
          const vpnCheck = detectVpnProxySignals(reqHdrs, {
            blockVpnProxy: Boolean(earlySettings.appsExtensions.blockVpnProxyCheckouts),
            quarantineNonAlgeriaIp: Boolean(earlySettings.appsExtensions.quarantineNonAlgeriaIp),
          });
          if (vpnCheck.flagged) {
            vpnReasons = vpnCheck.reasons;
          }
        } catch {
          // Outside HTTP request scope (e.g. direct unit calls)
        }
      }
      riskAssessment = await evaluateOrderRiskForCheckout({
        customerName: validated.customerName,
        customerPhone: normalizedPhone,
        wilayaCode: validated.wilayaCode,
        packId: validated.packId,
        clientIp: telemetry.clientIp,
        vpnReasons,
        behavioralSignals: validated.behavioralSignals ?? null,
        wilayaRisk,
      });
    } catch {
      // Non-blocking: fall back to baseline risk assessment
    }

    const resolvedTtclid = validated.ttclid?.trim() || validated.behavioralSignals?.ttclid?.trim() || null;
    const resolvedTtp = validated.ttp?.trim() || validated.behavioralSignals?.ttp?.trim() || null;

    let persistedToDatabase = false;
    let persistenceErrorMessage: string | null = null;
    let finalOrderNumber = orderNumber;

    try {
      const deliveryLabel = validated.deliveryType === "DOMICILE" ? "توصيل للمنزل" : "توصيل للمكتب (Stop Desk)";
      const wilayaFull = `${validated.wilayaCode} - ${validated.wilayaName} — ${validated.communeName}`;

      let cookieFallbackAttr: ReturnType<typeof readAttributionFromCookie> = null;
      try {
        const { headers } = await import("next/headers");
        const reqHdrs = await headers();
        cookieFallbackAttr = readAttributionFromCookie(reqHdrs.get("cookie") ?? undefined);
      } catch {
        // Outside HTTP request scope (e.g. unit tests)
      }

      const resolvedFbCampaignId =
        validated.fbCampaignId?.trim() || cookieFallbackAttr?.fbCampaignId?.trim() || null;
      const resolvedFbAdsetId = validated.fbAdsetId?.trim() || cookieFallbackAttr?.fbAdsetId?.trim() || null;
      const resolvedFbAdId = validated.fbAdId?.trim() || cookieFallbackAttr?.fbAdId?.trim() || null;
      const resolvedUtmCampaign =
        validated.utmCampaign?.trim() || cookieFallbackAttr?.utmCampaign?.trim() || null;
      const resolvedUtmSource = validated.utmSource?.trim() || cookieFallbackAttr?.utmSource?.trim() || null;
      const resolvedUtmMedium = validated.utmMedium?.trim() || cookieFallbackAttr?.utmMedium?.trim() || null;
      const resolvedUtmContent = validated.utmContent?.trim() || cookieFallbackAttr?.utmContent?.trim() || null;
      const resolvedUtmTerm = validated.utmTerm?.trim() || cookieFallbackAttr?.utmTerm?.trim() || null;
      const resolvedAdName =
        validated.adName?.trim() || cookieFallbackAttr?.adName?.trim() || resolvedUtmContent || null;
      const resolvedSessionId = validated.sessionId?.trim() || cookieFallbackAttr?.sessionId?.trim() || null;
      const resolvedLandingUrl =
        validated.landingUrl?.trim() ||
        cookieFallbackAttr?.landingUrl?.trim() ||
        telemetry.eventSourceUrl ||
        null;
      const resolvedAttributionSource =
        (validated.attributionSource?.trim() && validated.attributionSource.trim() !== "direct"
          ? validated.attributionSource.trim()
          : cookieFallbackAttr?.attributionSource?.trim()) ||
        validated.attributionSource?.trim() ||
        "direct";

      const attributionPayload = {
        fb_campaign_id: resolvedFbCampaignId,
        fb_adset_id: resolvedFbAdsetId,
        fb_ad_id: resolvedFbAdId,
        fbclid: telemetry.fbclid ?? cookieFallbackAttr?.fbclid ?? null,
        utm_campaign: resolvedUtmCampaign,
        attribution_source: resolvedAttributionSource,
        redex_tracking_id: null as string | null,
      };

      const telemetryPayload = {
        fbc: telemetry.fbc ?? null,
        fbp: telemetry.fbp ?? null,
        client_ip: telemetry.clientIp ?? null,
        client_user_agent: telemetry.clientUserAgent ?? null,
        event_source_url: telemetry.eventSourceUrl ?? null,
      };

      const riskExtendedPayload = {
        is_spam: riskAssessment.isSpam,
        wilaya_warning: riskAssessment.wilayaWarning,
        wilaya_delivery_rate: riskAssessment.wilayaDeliveryRate,
        risk_reasons: riskAssessment.reasons,
        device_id: riskAssessment.deviceId,
        client_ip_hash: riskAssessment.clientIpHash,
        behavioral_signals: riskAssessment.behavioralSignals,
        ttclid: resolvedTtclid,
        ttp: resolvedTtp,
      };

      const isMissingColumnMatching = (err: any, re: RegExp) =>
        Boolean(
          err &&
            (err.code === "PGRST204" ||
              err.code === "42703" ||
              err.code === "ER_BAD_FIELD_ERROR" ||
              err.message?.includes("column") ||
              err.message?.includes("Unknown column")) &&
            re.test(err.message || ""),
        );

      for (let insertAttempt = 0; insertAttempt < 4; insertAttempt++) {
        const baseOrderRow = {
          order_id: orderNumber,
          order_number: orderNumber,
          idempotency_key: validated.idempotencyKey,
          payload_hash: payloadHash,
          store_id: "orvastore",
          full_name: validated.customerName,
          customer_name: validated.customerName,
          phone: normalizedPhone,
          customer_phone: normalizedPhone,
          wilaya: wilayaFull,
          delivery_wilaya: wilayaFull,
          wilaya_code: validated.wilayaCode,
          wilaya_name: validated.wilayaName,
          commune: validated.communeName,
          commune_name: validated.communeName,
          delivery_commune: validated.communeName,
          delivery_address: address,
          delivery_type: deliveryLabel,
          delivery_method: validated.deliveryType,
          delivery_time: "24 - 48 H",
          quantity: orderQuantity,
          product_name: orderDisplayName,
          product_title: orderDisplayName,
          pack_id: validated.packId,
          subtotal: validated.productPrice,
          delivery_fee: validated.shippingFee,
          total: validated.totalPayable,
          total_payable: validated.totalPayable,
          product_total: `${validated.productPrice.toLocaleString()} د.ج`,
          shipping_fee: `${validated.shippingFee.toLocaleString()} د.ج`,
          price_num: validated.totalPayable,
          grand_total: `${validated.totalPayable.toLocaleString()} د.ج`,
          status: "pending",
          in_redex: false,
          notes: address,
          is_spam: riskAssessment.isSpam,
          risk_score: riskAssessment.score,
          risk_level: riskAssessment.level,
          risk_decision: riskAssessment.decision,
          courier: "REDEX",
          metadata: {
            packId: validated.packId,
            productName: orderDisplayName,
            quantity: orderQuantity,
            ...(verifiedPricing.resolvedVariantId ? { variantId: verifiedPricing.resolvedVariantId } : {}),
            ...(verifiedPricing.resolvedVariantLabel ? { variantLabel: verifiedPricing.resolvedVariantLabel } : {}),
            ...(verifiedPricing.freeShippingApplied ? { freeShippingApplied: true } : {}),
            ...(verifiedPricing.freeShippingReasonAr
              ? { freeShippingReasonAr: verifiedPricing.freeShippingReasonAr }
              : {}),
            attribution: {
              ...attributionPayload,
              ad_id: resolvedFbAdId,
              adset_id: resolvedFbAdsetId,
              campaign_id: resolvedFbCampaignId,
              ...(resolvedAdName ? { ad_name: resolvedAdName } : {}),
              ...(resolvedUtmSource ? { utm_source: resolvedUtmSource } : {}),
              ...(resolvedUtmMedium ? { utm_medium: resolvedUtmMedium } : {}),
              ...(resolvedUtmContent ? { utm_content: resolvedUtmContent } : {}),
              ...(resolvedUtmTerm ? { utm_term: resolvedUtmTerm } : {}),
              ...(resolvedSessionId ? { session_id: resolvedSessionId } : {}),
              ...(resolvedLandingUrl ? { landing_url: resolvedLandingUrl } : {}),
              snapshot_locked_at: new Date().toISOString(),
              ...(telemetry.fbc ? { fbc: telemetry.fbc } : {}),
              ...(telemetry.fbp ? { fbp: telemetry.fbp } : {}),
              ...(resolvedTtclid ? { ttclid: resolvedTtclid } : {}),
              ...(resolvedTtp ? { ttp: resolvedTtp } : {}),
            },
            metaTelemetry: {
              fbc: telemetry.fbc ?? null,
              fbp: telemetry.fbp ?? null,
              fbclid: telemetry.fbclid ?? null,
              visitorId: telemetry.visitorId ?? null,
              clientIp: telemetry.clientIp ?? null,
              clientUserAgent: telemetry.clientUserAgent ?? null,
              eventSourceUrl: telemetry.eventSourceUrl ?? null,
            },
            ...(validated.customerEmail?.trim() ? { customerEmail: validated.customerEmail.trim().toLowerCase() } : {}),
            risk: {
              isSpam: riskAssessment.isSpam,
              score: riskAssessment.score,
              level: riskAssessment.level,
              decision: riskAssessment.decision,
              wilayaWarning: riskAssessment.wilayaWarning,
              wilayaDeliveryRate: riskAssessment.wilayaDeliveryRate,
              reasons: riskAssessment.reasons,
              behavioralSignals: riskAssessment.behavioralSignals,
            },
            wilayaRisk: {
              warningTriggered: wilayaRisk.warningTriggered,
              deliveryRatePct: wilayaRisk.deliveryRatePct,
              outcomesCount: wilayaRisk.outcomesCount,
              returnedOrders: wilayaRisk.returnedOrders,
              riskReasons: wilayaRisk.riskReasons,
              recommendedActionAr: wilayaRisk.recommendedActionAr,
            },
          },
        };

        let { data: orderData, error: orderErr } = await supabase
          .from("orders")
          .insert({
            ...baseOrderRow,
            ...attributionPayload,
            ...telemetryPayload,
            ...riskExtendedPayload,
          })
          .select("id, order_id")
          .single();

        if (
          isMissingColumnMatching(
            orderErr,
            /(wilaya_warning|wilaya_delivery_rate|risk_reasons|device_id|client_ip_hash|behavioral_signals|ttclid|ttp)/,
          )
        ) {
          // Strip ONLY the truly optional extended columns; NEVER drop is_spam (lives in baseOrderRow).
          const {
            wilaya_delivery_rate: _omitRate,
            ttclid: _omitTtclid,
            ttp: _omitTtp,
            ...coreRiskCols
          } = riskExtendedPayload;
          const retryWithoutMissingOptional = await supabase
            .from("orders")
            .insert({
              ...baseOrderRow,
              ...attributionPayload,
              ...telemetryPayload,
              ...coreRiskCols,
            })
            .select("id, order_id")
            .single();
          orderData = retryWithoutMissingOptional.data;
          orderErr = retryWithoutMissingOptional.error;

          if (
            isMissingColumnMatching(
              orderErr,
              /(wilaya_warning|risk_reasons|device_id|client_ip_hash|behavioral_signals)/,
            )
          ) {
            const retryWithoutRiskCols = await supabase
              .from("orders")
              .insert({
                ...baseOrderRow,
                ...attributionPayload,
                ...telemetryPayload,
              })
              .select("id, order_id")
              .single();
            orderData = retryWithoutRiskCols.data;
            orderErr = retryWithoutRiskCols.error;
          }
        }

        if (isMissingColumnMatching(orderErr, /\bfbc\b/i)) {
          console.warn("[Pre-Migration Notice]: orders.fbc column not in DB yet; persisting fbc in metadata JSONB.");
          const { fbc: _omitFbc, ...telemetryWithoutFbc } = telemetryPayload;
          const retryWithoutFbcRes = await supabase
            .from("orders")
            .insert({
              ...baseOrderRow,
              ...attributionPayload,
              ...telemetryWithoutFbc,
            })
            .select("id, order_id")
            .single();
          orderData = retryWithoutFbcRes.data;
          orderErr = retryWithoutFbcRes.error;
        }

        if (isMissingColumnMatching(orderErr, /(fbp|client_ip|client_user_agent|event_source_url)/)) {
          console.warn("[Pre-Migration Notice]: Telemetry columns not in DB yet; retrying without telemetry columns.");
          const retryRes = await supabase
            .from("orders")
            .insert({
              ...baseOrderRow,
              ...attributionPayload,
            })
            .select("id, order_id")
            .single();
          orderData = retryRes.data;
          orderErr = retryRes.error;
        }

        if (
          isMissingColumnMatching(
            orderErr,
            /(fb_campaign_id|fb_adset_id|fb_ad_id|fbclid|utm_campaign|attribution_source|redex_tracking_id)/,
          )
        ) {
          console.warn("[Pre-Migration Notice]: Attribution columns not in DB yet; persisting in metadata JSONB.");
          const retryRes = await supabase.from("orders").insert(baseOrderRow).select("id, order_id").single();
          orderData = retryRes.data;
          orderErr = retryRes.error;
        }

        if (!orderErr && orderData?.id) {
          persistedToDatabase = true;
          finalOrderNumber = orderData.order_id || orderNumber;

          // Persist order item snapshot into order_items table (Requirement R4)
          try {
            const rawPack = (validated.packId || "").toUpperCase().trim();
            const validPack = ["PACK1", "PACK2", "PACK3"].includes(rawPack)
              ? (rawPack as "PACK1" | "PACK2" | "PACK3")
              : null;

            const orderItemsTable = (supabase as any).from?.("order_items");
            if (typeof orderItemsTable?.insert === "function") {
              const unitSnapshot =
                orderQuantity > 0 ? Math.round(validated.productPrice / orderQuantity) : validated.productPrice;
              const { error: itemErr } = await orderItemsTable.insert({
                order_id: finalOrderNumber,
                variant_id: null,
                pack_id: validPack,
                product_name: validated.productName,
                product_name_snapshot: validated.productName,
                variant_label_snapshot: verifiedPricing.resolvedVariantLabel || validated.packId,
                unit_price: unitSnapshot,
                quantity: orderQuantity,
                line_total: validated.productPrice,
              });

              if (itemErr) {
                console.warn("[Checkout Order Item Insert Warning]:", itemErr.message || itemErr);
              }
            }
          } catch (itemCatchErr: any) {
            console.warn("[Checkout Order Item Insert Exception]:", itemCatchErr?.message || itemCatchErr);
          }
          break;
        }

        if (orderErr) {
          // Pre-migration schema fallback: if idempotency_key or payload_hash column does not exist yet in DB
          const isPreMigrationMissingColumn =
            orderErr.code === "PGRST204" ||
            orderErr.code === "42703" ||
            orderErr.code === "ER_BAD_FIELD_ERROR" ||
            orderErr.message?.includes("'idempotency_key' column") ||
            orderErr.message?.includes("'payload_hash' column") ||
            orderErr.message?.includes("Unknown column 'idempotency_key'") ||
            orderErr.message?.includes("Unknown column 'payload_hash'") ||
            orderErr.message?.includes("column orders.idempotency_key") ||
            orderErr.message?.includes("column orders.payload_hash");

          if (isPreMigrationMissingColumn) {
            console.warn(
              "[Pre-Migration Notice]: idempotency_key/payload_hash column not in DB yet. Retrying insert without them.",
            );
            const legacyCore = {
              order_id: orderNumber,
              store_id: "orvastore",
              full_name: validated.customerName,
              phone: normalizedPhone,
              wilaya: wilayaFull,
              commune: validated.communeName,
              delivery_type: deliveryLabel,
              delivery_time: "24 - 48 H",
              quantity: orderQuantity,
              product_name: orderDisplayName,
              product_total: `${validated.productPrice.toLocaleString()} د.ج`,
              shipping_fee: `${validated.shippingFee.toLocaleString()} د.ج`,
              price_num: validated.totalPayable,
              grand_total: `${validated.totalPayable.toLocaleString()} د.ج`,
              status: "pending",
              in_redex: false,
              notes: address,
              risk_score: wilayaRisk.riskScore,
              risk_level: wilayaRisk.riskLevel,
              risk_decision: wilayaRisk.riskDecision,
              courier: "REDEX",
            };
            let { data: legacyData, error: legacyErr } = await supabase
              .from("orders")
              .insert({
                ...legacyCore,
                metadata: baseOrderRow.metadata,
              })
              .select("id, order_id")
              .single();

            if (isMissingColumnMatching(legacyErr, /\bmetadata\b/i)) {
              const strippedLegacy = await supabase.from("orders").insert(legacyCore).select("id, order_id").single();
              legacyData = strippedLegacy.data;
              legacyErr = strippedLegacy.error;
            }

            if (!legacyErr && legacyData?.id) {
              persistedToDatabase = true;
              finalOrderNumber = legacyData.order_id || orderNumber;
              try {
                const rawPack = (validated.packId || "").toUpperCase().trim();
                const validPack = ["PACK1", "PACK2", "PACK3"].includes(rawPack)
                  ? (rawPack as "PACK1" | "PACK2" | "PACK3")
                  : null;
                const orderItemsTable = (supabase as any).from?.("order_items");
                if (typeof orderItemsTable?.insert === "function") {
                  const unitSnapshot =
                    orderQuantity > 0 ? Math.round(validated.productPrice / orderQuantity) : validated.productPrice;
                  await orderItemsTable.insert({
                    order_id: finalOrderNumber,
                    variant_id: null,
                    pack_id: validPack,
                    product_name: validated.productName,
                    product_name_snapshot: validated.productName,
                    variant_label_snapshot: verifiedPricing.resolvedVariantLabel || validated.packId,
                    unit_price: unitSnapshot,
                    quantity: orderQuantity,
                    line_total: validated.productPrice,
                  });
                }
              } catch {
                // Non-fatal item snapshot failure
              }
              // Record in fallback store with idempotencyKey and payloadHash for consistent pre-migration replay
              saveFallbackOrder({
                id: legacyData.id,
                orderNumber: finalOrderNumber,
                customerName: validated.customerName,
                customerPhone: normalizedPhone,
                customerPhone2: normalizedPhone2,
                wilayaCode: validated.wilayaCode,
                wilayaName: validated.wilayaName,
                communeName: validated.communeName,
                deliveryType: validated.deliveryType,
                deliveryAddress: address,
                packId: validated.packId,
                productName: validated.productName,
                productPrice: validated.productPrice,
                shippingFee: validated.shippingFee,
                totalPayable: validated.totalPayable,
                status: "PENDING",
                originHub: "BISKRA_07",
                createdAt: new Date().toISOString(),
                idempotencyKey: validated.idempotencyKey,
                payloadHash,
                fbCampaignId: validated.fbCampaignId?.trim() || undefined,
                fbAdsetId: validated.fbAdsetId?.trim() || undefined,
                fbAdId: validated.fbAdId?.trim() || undefined,
                fbclid: telemetry.fbclid,
                fbc: telemetry.fbc,
                fbp: telemetry.fbp,
                clientIp: telemetry.clientIp,
                clientUserAgent: telemetry.clientUserAgent,
                eventSourceUrl: telemetry.eventSourceUrl,
                utmCampaign: validated.utmCampaign?.trim() || undefined,
                attributionSource: validated.attributionSource?.trim() || "direct",
                redexTrackingId: null,
                isSpam: riskAssessment.isSpam,
                riskDecision: riskAssessment.decision,
              });
            } else if (legacyErr) {
              persistenceErrorMessage = legacyErr.message;
              console.error("[Supabase Legacy Order Insert Error]:", legacyErr.message);
            }
            break;
          }

          // Atomic race resolution: if concurrent requests with same key bypassed preflight select
          const isUniqueViolation =
            orderErr.code === "23505" ||
            orderErr.code === "ER_DUP_ENTRY" ||
            orderErr.code === "SQLITE_CONSTRAINT_UNIQUE" ||
            orderErr.message?.includes("ER_DUP_ENTRY") ||
            orderErr.message?.includes("Duplicate entry") ||
            orderErr.message?.includes("duplicate key") ||
            orderErr.message?.includes("unique constraint") ||
            orderErr.message?.includes("UNIQUE constraint failed") ||
            orderErr.message?.includes("orders_idempotency_key_key");

          if (isUniqueViolation && validated.idempotencyKey) {
            console.info(
              `[Checkout Concurrent Race]: Unique constraint caught concurrent insert for key "${validated.idempotencyKey}". Fetching persisted order.`,
            );
            let { data: racedOrder, error: racedErr } = await supabase
              .from("orders")
              .select("id, order_id, payload_hash, is_spam, risk_decision")
              .eq("idempotency_key", validated.idempotencyKey)
              .maybeSingle();

            if (
              racedErr &&
              (racedErr.code === "PGRST204" ||
                racedErr.code === "42703" ||
                racedErr.code === "ER_BAD_FIELD_ERROR" ||
                racedErr.message?.includes("Unknown column") ||
                racedErr.message?.includes("column"))
            ) {
              const fallbackRaced = await supabase
                .from("orders")
                .select("id, order_id, payload_hash")
                .eq("idempotency_key", validated.idempotencyKey)
                .maybeSingle();
              racedOrder = fallbackRaced.data;
            }

            if (racedOrder?.order_id) {
              if (racedOrder.payload_hash && racedOrder.payload_hash !== payloadHash) {
                console.warn(
                  `[Checkout Concurrent Collision]: Raced key "${validated.idempotencyKey}" has different payload hash. Rejecting with PayloadMismatch.`,
                );
                return {
                  success: false,
                  error:
                    "Conflit de requête d'idempotence (PayloadMismatch): cette clé a déjà été utilisée pour une commande différente.",
                };
              }
              return {
                success: true,
                orderNumber: racedOrder.order_id,
                redirectUrl: buildConfirmationRedirectUrl({
                  orderNumber: racedOrder.order_id,
                  packId: validated.packId,
                  totalPayable: validated.totalPayable,
                  productPrice: validated.productPrice,
                  shippingFee: validated.shippingFee,
                  deliveryType: validated.deliveryType,
                  duplicate: true,
                  quarantined: Boolean(
                    racedOrder.is_spam ||
                      racedOrder.risk_decision === "QUARANTINE" ||
                      racedOrder.risk_decision === "SPAM",
                  ),
                }),
              };
            }

            if (insertAttempt < 3) {
              orderNumber = generatePackOrderNumber(cleanPack);
              finalOrderNumber = orderNumber;
              continue;
            }
          }

          if (isUniqueViolation && !validated.idempotencyKey && insertAttempt < 3) {
            orderNumber = generatePackOrderNumber(cleanPack);
            finalOrderNumber = orderNumber;
            continue;
          }

          persistenceErrorMessage = orderErr.message;
          console.error("[Supabase Order Insert Error]:", orderErr.message);
          break;
        }
      }
    } catch (dbErr: any) {
      persistenceErrorMessage = dbErr?.message || "Database exception";
      console.error("[Supabase Order Exception]:", dbErr?.message);
    }

    // 4. Fallback Handling and False-Success Elimination
    if (!persistedToDatabase) {
      const isDevRemoteDbUnreachable =
        process.env.NODE_ENV === "development" &&
        /Access denied for user|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|PROTOCOL_CONNECTION_LOST|Database connection is not configured/i.test(
          persistenceErrorMessage || "",
        );
      const isLocalDevNoDb =
        (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) || isDevRemoteDbUnreachable;

      if (isLocalDevNoDb) {
        saveFallbackOrder({
          id: `fallback-${crypto.randomUUID()}`,
          orderNumber,
          customerName: validated.customerName,
          customerPhone: normalizedPhone,
          customerPhone2: normalizedPhone2,
          wilayaCode: validated.wilayaCode,
          wilayaName: validated.wilayaName,
          communeName: validated.communeName,
          deliveryType: validated.deliveryType,
          deliveryAddress: address,
          packId: validated.packId,
          productName: validated.productName,
          productPrice: validated.productPrice,
          shippingFee: validated.shippingFee,
          totalPayable: validated.totalPayable,
          status: "PENDING",
          originHub: "BISKRA_07",
          createdAt: orderCreatedAt,
          idempotencyKey: validated.idempotencyKey,
          payloadHash,
          fbCampaignId: validated.fbCampaignId?.trim() || undefined,
          fbAdsetId: validated.fbAdsetId?.trim() || undefined,
          fbAdId: validated.fbAdId?.trim() || undefined,
          fbclid: telemetry.fbclid,
          fbc: telemetry.fbc,
          fbp: telemetry.fbp,
          clientIp: telemetry.clientIp,
          clientUserAgent: telemetry.clientUserAgent,
          eventSourceUrl: telemetry.eventSourceUrl,
          utmCampaign: validated.utmCampaign?.trim() || undefined,
          attributionSource: validated.attributionSource?.trim() || "direct",
          redexTrackingId: null,
          isSpam: riskAssessment.isSpam,
          riskScore: riskAssessment.score,
          riskLevel: riskAssessment.level,
          riskDecision: riskAssessment.decision,
          riskReasons: riskAssessment.reasons,
          wilayaWarning: wilayaRisk?.warningTriggered ?? false,
          wilayaDeliveryRate: wilayaRisk?.deliveryRatePct ?? null,
          metadata: {
            productName: validated.productName,
            packId: validated.packId,
            attribution: {
              fb_campaign_id: validated.fbCampaignId?.trim() || null,
              fb_adset_id: validated.fbAdsetId?.trim() || null,
              fb_ad_id: validated.fbAdId?.trim() || null,
              fbclid: telemetry.fbclid ?? null,
              utm_campaign: validated.utmCampaign?.trim() || null,
              attribution_source: validated.attributionSource?.trim() || "direct",
              ...(telemetry.fbc ? { fbc: telemetry.fbc } : {}),
              ...(telemetry.fbp ? { fbp: telemetry.fbp } : {}),
            },
            metaTelemetry: {
              fbc: telemetry.fbc ?? null,
              fbp: telemetry.fbp ?? null,
              fbclid: telemetry.fbclid ?? null,
              clientIp: telemetry.clientIp ?? null,
              clientUserAgent: telemetry.clientUserAgent ?? null,
              eventSourceUrl: telemetry.eventSourceUrl ?? null,
            },
            risk: riskAssessment,
          },
        });
      } else {
        console.error(
          `[CRITICAL CHECKOUT PERSISTENCE FAILURE]: Order #${orderNumber} for ${validated.customerName} (${normalizedPhone}) could not be saved to Supabase: ${persistenceErrorMessage}`,
        );
        return {
          success: false,
          error:
            "تعذر تأكيد طلبكم في النظام حالياً بسبب خطأ في حفظ البيانات. يرجى المحاولة مرة أخرى أو التواصل مع خدمة العملاء.",
        };
      }
    }

    // 4. Shadow Quarantine Gate vs Reliable External Alerts (Telegram & Meta CAPI Purchase)
    if (riskAssessment.isSpam) {
      console.info(
        "[Meta CAPI Checkout Purchase Skipped]",
        JSON.stringify({
          orderNumber: finalOrderNumber,
          eventId: `purchase:${finalOrderNumber}`,
          reason: "spam_quarantined",
          riskDecision: riskAssessment.decision,
          riskScore: riskAssessment.score,
        }),
      );
      if (riskAssessment.decision === "SPAM") {
        // Alert the owner for manual SPAM review (BLOCK stays silent); still skip Meta CAPI/Pixel.
        await triggerTelegramAlert({
          orderNumber: finalOrderNumber,
          customerName: validated.customerName,
          customerPhone: normalizedPhone,
          customerPhone2: normalizedPhone2,
          wilaya: `${validated.wilayaCode} - ${validated.wilayaName}`,
          commune: validated.communeName,
          deliveryType: validated.deliveryType === "DOMICILE" ? "توصيل للمنزل" : "توصيل للمكتب (Stop Desk)",
          deliveryAddress: address,
          productName: orderDisplayName,
          packId: validated.packId,
          productPrice: validated.productPrice,
          shippingFee: validated.shippingFee,
          quantity: orderQuantity,
          total: validated.totalPayable,
          attributionSource: validated.attributionSource?.trim() || "direct",
          utmCampaign: validated.utmCampaign?.trim() || undefined,
          wilayaWarningLine: riskAssessment.telegramWarningLine,
          spamReviewScore: riskAssessment.score,
          spamReviewReason: riskAssessment.reasons[0] ?? "مراجعة يدوية",
        }).catch((tgErr) => {
          console.warn("[Telegram SPAM Review Alert Failed Non-Blocking]:", tgErr);
        });
      }
      try {
        await updateCustomerRiskReputation({
          phone: normalizedPhone,
          deviceId: riskAssessment.deviceId,
          clientIpHash: riskAssessment.clientIpHash,
          event: "SPAM_QUARANTINED",
          notes: riskAssessment.reasons[0] ?? "Auto-quarantined at checkout",
        });
      } catch (repErr) {
        console.warn("[Checkout Risk Reputation Update Warning]:", repErr);
      }
    } else {
      const alertResults = await Promise.allSettled([
        triggerTelegramAlert({
          orderNumber: finalOrderNumber,
          customerName: validated.customerName,
          customerPhone: normalizedPhone,
          customerPhone2: normalizedPhone2,
          wilaya: `${validated.wilayaCode} - ${validated.wilayaName}`,
          commune: validated.communeName,
          deliveryType: validated.deliveryType === "DOMICILE" ? "توصيل للمنزل" : "توصيل للمكتب (Stop Desk)",
          deliveryAddress: address,
          productName: orderDisplayName,
          packId: validated.packId,
          productPrice: validated.productPrice,
          shippingFee: validated.shippingFee,
          quantity: orderQuantity,
          total: validated.totalPayable,
          attributionSource: validated.attributionSource?.trim() || "direct",
          utmCampaign: validated.utmCampaign?.trim() || undefined,
          wilayaWarningLine: riskAssessment.telegramWarningLine,
        }),
        onOrderCreatedMetaCapi({
          orderNumber: finalOrderNumber,
          customerName: validated.customerName,
          customerPhone: normalizedPhone,
          customerPhone2: normalizedPhone2,
          email: validated.customerEmail?.trim() || null,
          wilayaCode: validated.wilayaCode,
          wilayaName: validated.wilayaName,
          communeName: validated.communeName,
          packId: validated.packId,
          productName: validated.productName,
          subtotal: validated.productPrice,
          totalPayable: validated.totalPayable,
          fbclid: telemetry.fbclid,
          fbc: telemetry.fbc,
          fbp: telemetry.fbp,
          visitorId: telemetry.visitorId,
          clientIp: telemetry.clientIp,
          clientUserAgent: telemetry.clientUserAgent,
          eventSourceUrl: telemetry.eventSourceUrl,
          createdAt: orderCreatedAt,
          attributionSource: validated.attributionSource?.trim() || "direct",
          idempotencyKey: validated.idempotencyKey,
          source: "storefront",
        }),
      ]);

      if (alertResults[0].status === "rejected") {
        console.warn("[Telegram Alert Failed Non-Blocking]:", alertResults[0].reason);
      }
      if (alertResults[1].status === "rejected") {
        const rawErr =
          alertResults[1].reason instanceof Error
            ? alertResults[1].reason.message
            : String(alertResults[1].reason ?? "unknown");
        console.error(
          "[Meta CAPI Checkout Purchase Rejected]",
          JSON.stringify({
            orderNumber: finalOrderNumber,
            eventId: `purchase:${finalOrderNumber}`,
            error: rawErr.replace(/EAA[A-Za-z0-9_-]{8,}/g, "[REDACTED_TOKEN]"),
          }),
        );
      } else {
        const metaRes = alertResults[1].value;
        if (metaRes.skipped) {
          console.warn(
            "[Meta CAPI Checkout Purchase Skipped]",
            JSON.stringify({
              orderNumber: finalOrderNumber,
              eventId: metaRes.eventId ?? `purchase:${finalOrderNumber}`,
              reason: metaRes.reason ?? "unknown",
              ...(metaRes.error ? { error: metaRes.error } : {}),
            }),
          );
        } else if (metaRes.status === "PERMANENT_FAILED") {
          console.error(
            "[Meta CAPI Checkout Purchase Permanent Failure]",
            JSON.stringify({
              orderNumber: finalOrderNumber,
              eventId: metaRes.eventId,
              outboxId: metaRes.outboxId,
              httpStatus: metaRes.httpStatus,
              fbtraceId: metaRes.fbtraceId,
              error: metaRes.error ?? metaRes.reason,
            }),
          );
        } else if (metaRes.status === "RETRY_SCHEDULED" || metaRes.status === "PENDING") {
          console.warn(
            "[Meta CAPI Checkout Purchase Deferred/Retry]",
            JSON.stringify({
              orderNumber: finalOrderNumber,
              eventId: metaRes.eventId,
              outboxId: metaRes.outboxId,
              status: metaRes.status,
              httpStatus: metaRes.httpStatus,
              reason: metaRes.reason,
              error: metaRes.error,
            }),
          );
        }
      }
    }

    // 4B. Mark matching abandoned checkouts as recovered + resolve optional upsell & auto-WhatsApp
    await markAbandonedConverted({
      phone: validated.customerPhone,
      idempotencyKey: validated.idempotencyKey,
      orderId: finalOrderNumber,
    }).catch(() => undefined);

    let upsellToken: string | undefined;
    let receiptEmailToken: string | undefined;
    if (!riskAssessment.isSpam) {
      try {
        receiptEmailToken = signReceiptEmailToken(finalOrderNumber, 30);
      } catch {
        receiptEmailToken = undefined;
      }
      const liveSettings = await getAdminSettingsInternal().catch(() => null);
      if (liveSettings?.upsell?.enabled) {
        try {
          upsellToken = signUpsellToken({
            orderNumber: finalOrderNumber,
            basePackId: validated.packId,
            offerPackId: liveSettings.upsell.offerPackId,
            offerProductName: liveSettings.upsell.offerProductName,
            offerPriceDzd: liveSettings.upsell.offerPriceDzd,
            offerOriginalPriceDzd: liveSettings.upsell.offerOriginalPriceDzd,
            offerImageUrl: liveSettings.upsell.offerImageUrl,
            headlineAr: liveSettings.upsell.headlineAr,
            subheadlineAr: liveSettings.upsell.subheadlineAr,
            ctaTextAr: liveSettings.upsell.ctaTextAr,
            expiresMinutes: liveSettings.upsell.expiresMinutes,
          });
        } catch {
          upsellToken = undefined;
        }
      }
      if (
        liveSettings?.whatsapp?.enabled &&
        liveSettings.whatsapp.cloudApiEnabled &&
        liveSettings.whatsapp.autoSendOnOrderCreate &&
        liveSettings.whatsapp.cloudAccessToken?.trim()
      ) {
        const waText = renderWhatsAppTemplate(liveSettings.whatsapp.templates.confirm, {
          customerName: validated.customerName,
          orderId: finalOrderNumber,
          productName: validated.productName,
          totalDzd: validated.totalPayable,
          wilayaName: validated.wilayaName,
        });
        const useTemplate = Boolean(
          liveSettings.whatsapp.useApprovedTemplate && liveSettings.whatsapp.approvedTemplateName?.trim(),
        );
        void sendWhatsAppCloudMessage({
          phoneNumberId: liveSettings.whatsapp.cloudPhoneNumberId,
          accessToken: liveSettings.whatsapp.cloudAccessToken,
          toPhone: validated.customerPhone,
          message: waText,
          ...(useTemplate
            ? {
                templateName: liveSettings.whatsapp.approvedTemplateName,
                templateLanguage: liveSettings.whatsapp.approvedTemplateLanguage ?? "ar",
                templateBodyParams: [
                  validated.customerName,
                  finalOrderNumber,
                  validated.productName,
                  String(Math.round(Number(validated.totalPayable) || 0)),
                ],
              }
            : {}),
        }).catch(() => undefined);
      }

      if (liveSettings?.appsExtensions) {
        void dispatchOrderWebhooksAndSync(
          {
            event: "order.created",
            orderNumber: finalOrderNumber,
            customerName: validated.customerName,
            customerPhone: normalizedPhone,
            wilayaCode: validated.wilayaCode,
            wilayaName: validated.wilayaName,
            communeName: validated.communeName,
            deliveryType: validated.deliveryType,
            packId: validated.packId,
            productName: validated.productName,
            quantity: orderQuantity,
            productPriceDzd: validated.productPrice,
            shippingFeeDzd: validated.shippingFee,
            totalPayableDzd: validated.totalPayable,
            createdAt: orderCreatedAt,
          },
          liveSettings.appsExtensions,
        ).catch(() => undefined);

        if (liveSettings.appsExtensions.lowStockTelegramAlertsEnabled && liveSettings.telegram.enabled) {
          void (async () => {
            try {
              const targetKey = validated.packId.trim().toLowerCase();
              let matchedName = validated.productName;
              let remainingStock: number | null = null;
              let productThreshold = liveSettings.appsExtensions.lowStockThresholdDefault;

              // Primary catalog lookup (supports MySQL + Supabase seamlessly)
              const { listPublishedProducts } = await import("@/lib/catalog/server");
              const catalogList = await listPublishedProducts().catch(() => []);
              const catalogMatch = catalogList.find(
                (p) =>
                  p.slug.trim().toLowerCase() === targetKey ||
                  p.packId.trim().toLowerCase() === targetKey ||
                  p.id.trim().toLowerCase() === targetKey ||
                  p.sku.trim().toLowerCase() === targetKey,
              );
              if (catalogMatch && typeof catalogMatch.stockQuantity === "number") {
                matchedName = catalogMatch.title || matchedName;
                remainingStock = catalogMatch.stockQuantity;
              }

              // Fallback direct DB check if not in published catalog cache
              if (remainingStock === null) {
                const db = getDatabaseClient();
                const { data: prodRows } = await db
                  .from("products")
                  .select("stock_quantity, name, slug, sku, id")
                  .limit(50);
                const dbRow = Array.isArray(prodRows)
                  ? prodRows.find((r: Record<string, unknown>) =>
                      [r.slug, r.sku, r.id].some((v) => String(v ?? "").trim().toLowerCase() === targetKey),
                    )
                  : null;
                if (dbRow && typeof dbRow.stock_quantity === "number") {
                  matchedName = String(dbRow.name ?? matchedName);
                  remainingStock = dbRow.stock_quantity;
                }
              }

              if (remainingStock !== null) {
                await notifyLowStockIfNeeded({
                  packId: validated.packId,
                  productName: matchedName,
                  remainingStock,
                  threshold: productThreshold,
                  telegramEnabled: liveSettings.telegram.enabled,
                  telegramBotToken: liveSettings.telegram.botToken,
                  telegramChatId: liveSettings.telegram.chatId,
                });
              }
            } catch {
              // Non-blocking alert
            }
          })();
        }
      }
    }

    // 5. Success Redirect URL Formulation (PII-free; `&q=1` silently suppresses pixels for quarantined spams)
    return {
      success: true,
      orderNumber: finalOrderNumber,
      redirectUrl: buildConfirmationRedirectUrl({
        orderNumber: finalOrderNumber,
        packId: validated.packId,
        totalPayable: validated.totalPayable,
        productPrice: validated.productPrice,
        shippingFee: validated.shippingFee,
        deliveryType: validated.deliveryType,
        quarantined: riskAssessment.isSpam,
        upsellToken,
        receiptEmailToken,
      }),
    };
  } catch (err: any) {
    console.error("[submitCodOrderAction Global Catch]:", err);
    return {
      success: false,
      error: safePublicErrorMessage(err, "Une erreur inattendue est survenue."),
    };
  }
}
