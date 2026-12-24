/**
 * ORVA Store — Optional Post-Purchase Email Marketing Opt-In Handler
 *
 * Verifies short-lived HMAC receipt token bound to `orderNumber`, validates email format,
 * and stores customer email + explicit marketing consent in `orders.metadata`.
 *
 * Optionally dispatches a single non-Purchase `CustomerEmailOptIn` event directly to Meta
 * Graph API (zero `meta_conversion_events` DB writes, never duplicates `Purchase`).
 *
 * SERVER-ONLY MODULE.
 */

import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { verifyReceiptEmailToken } from "@/lib/conversion/receipt-email-token";
import { getDatabaseClient } from "@/lib/db";
import { normalizeEmailForMeta } from "@/lib/integrations/meta/algeria-geo-meta";
import { getServerMetaConfig, type ServerMetaConfig } from "@/lib/integrations/meta/capi-service";
import { buildMetaUserData, sanitizeEventSourceUrl, validateMetaFbcPayload } from "@/lib/integrations/meta/hashing";
import { extractTrustedClientIp, resolvePreferredPublicIp } from "@/lib/security/client-ip";

const OPTIN_RATE_WINDOW_MS = 60_000;
const OPTIN_RATE_MAX_REQ = 15;
const OPTIN_RATE_MAX_BUCKETS = 2_000;
const META_OPTIN_HTTP_TIMEOUT_MS = 4_000;

const receiptEmailSchema = z.object({
  orderNumber: z.string().trim().min(4).max(80),
  token: z.string().trim().min(16).max(512),
  email: z.string().trim().min(5).max(254),
  marketingConsent: z.literal(true),
});

function getRateMap(): Map<string, number[]> {
  const g = globalThis as { __orvaReceiptEmailRateMap?: Map<string, number[]> };
  g.__orvaReceiptEmailRateMap ??= new Map();
  return g.__orvaReceiptEmailRateMap;
}

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const cutoff = now - OPTIN_RATE_WINDOW_MS;
  const store = getRateMap();

  for (const [key, timestamps] of store.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) store.delete(key);
    else if (fresh.length !== timestamps.length) store.set(key, fresh);
  }

  if (!store.has(ipKey) && store.size >= OPTIN_RATE_MAX_BUCKETS) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }

  const existing = (store.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= OPTIN_RATE_MAX_REQ) {
    store.set(ipKey, existing);
    return true;
  }
  existing.push(now);
  store.set(ipKey, existing);
  return false;
}

export interface ReceiptEmailOrderRecord {
  id: string;
  metadata: Record<string, unknown>;
  customerName?: string | null;
  customerPhone?: string | null;
  customerPhone2?: string | null;
  wilayaCode?: number | null;
  wilayaName?: string | null;
  communeName?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  fbclid?: string | null;
  clientIp?: string | null;
  clientUserAgent?: string | null;
  sourceUrl?: string | null;
  visitorId?: string | null;
}

export interface ReceiptEmailDbAdapter {
  findOrderByNumber(orderNumber: string): Promise<ReceiptEmailOrderRecord | null>;
  updateOrderMetadata(id: string, nextMetadata: Record<string, unknown>): Promise<boolean>;
}

const defaultDbAdapter: ReceiptEmailDbAdapter = {
  async findOrderByNumber(orderNumber: string) {
    const db = getDatabaseClient();
    const { data, error } = await db
      .from("orders")
      .select(
        "id, metadata, customer_name, customer_phone, customer_phone2, wilaya_code, wilaya_name, commune_name, fbp, fbc, fbclid, client_ip, client_user_agent, event_source_url",
      )
      .eq("order_id", orderNumber)
      .maybeSingle();
    if (error || !data) return null;
    const meta =
      data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
        ? (data.metadata as Record<string, unknown>)
        : {};
    return {
      id: String(data.id),
      metadata: meta,
      customerName: typeof data.customer_name === "string" ? data.customer_name : null,
      customerPhone: typeof data.customer_phone === "string" ? data.customer_phone : null,
      customerPhone2: typeof data.customer_phone2 === "string" ? data.customer_phone2 : null,
      wilayaCode: typeof data.wilaya_code === "number" ? data.wilaya_code : null,
      wilayaName: typeof data.wilaya_name === "string" ? data.wilaya_name : null,
      communeName: typeof data.commune_name === "string" ? data.commune_name : null,
      fbp: typeof data.fbp === "string" ? data.fbp : null,
      fbc: typeof data.fbc === "string" ? data.fbc : null,
      fbclid: typeof data.fbclid === "string" ? data.fbclid : null,
      clientIp: typeof data.client_ip === "string" ? data.client_ip : null,
      clientUserAgent: typeof data.client_user_agent === "string" ? data.client_user_agent : null,
      sourceUrl: typeof data.event_source_url === "string" ? data.event_source_url : null,
      visitorId: typeof meta.visitorId === "string" ? meta.visitorId : null,
    };
  },
  async updateOrderMetadata(id: string, nextMetadata: Record<string, unknown>) {
    const db = getDatabaseClient();
    const { error } = await db
      .from("orders")
      .update({
        metadata: nextMetadata,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    return !error;
  },
};

export interface HandleReceiptEmailOptions {
  dbAdapter?: ReceiptEmailDbAdapter;
  fetchImpl?: typeof fetch;
  getConfig?: () => Promise<ServerMetaConfig>;
  skipRateLimit?: boolean;
}

async function dispatchCustomerEmailOptInCapi(params: {
  orderNumber: string;
  normalizedEmail: string;
  orderRow: ReceiptEmailOrderRecord;
  requestIp?: string;
  requestUa?: string;
  requestReferer?: string;
  fetchImpl?: typeof fetch;
  getConfig?: () => Promise<ServerMetaConfig>;
}): Promise<void> {
  try {
    const getConfig = params.getConfig ?? getServerMetaConfig;
    const config = await getConfig();
    if (!config.enabled || !config.capiEnabled || !config.pixelId || !config.capiToken) {
      return;
    }

    const userData = buildMetaUserData({
      email: params.normalizedEmail,
      phone: params.orderRow.customerPhone,
      phone2: params.orderRow.customerPhone2,
      fullName: params.orderRow.customerName,
      wilayaCode: params.orderRow.wilayaCode,
      wilaya: params.orderRow.wilayaName,
      city: params.orderRow.communeName,
      country: "dz",
      visitorId: params.orderRow.visitorId,
      externalId: params.orderNumber,
      fbp: params.orderRow.fbp,
      fbc: params.orderRow.fbc,
      fbclid: params.orderRow.fbclid,
      clientIpAddress: params.requestIp ?? params.orderRow.clientIp,
      clientUserAgent:
        params.requestUa && params.requestUa.length > 0 ? params.requestUa : params.orderRow.clientUserAgent,
    });

    if (userData.fbc) {
      const fbcCheck = validateMetaFbcPayload(userData.fbc);
      if (!fbcCheck.ok) {
        delete userData.fbc;
      } else {
        userData.fbc = fbcCheck.value;
      }
    }

    const eventId = `email_optin:${params.orderNumber}`;
    const eventSourceUrl = sanitizeEventSourceUrl(
      params.orderRow.sourceUrl && params.orderRow.sourceUrl.trim().length > 0
        ? params.orderRow.sourceUrl
        : params.requestReferer,
    );
    const payload = {
      data: [
        {
          event_name: "CustomerEmailOptIn",
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          action_source: "website",
          event_source_url: eventSourceUrl,
          user_data: userData,
          custom_data: {
            order_id: params.orderNumber,
            opt_in_source: "confirmation_page",
          },
        },
      ],
      ...(config.testEventCode ? { test_event_code: config.testEventCode } : {}),
    };

    const fetchImpl = params.fetchImpl ?? fetch;
    const endpoint = `https://graph.facebook.com/${config.apiVersion}/${config.pixelId}/events`;
    await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.capiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(META_OPTIN_HTTP_TIMEOUT_MS),
    }).catch(() => undefined);
  } catch {
    // Non-blocking CAPI profile enrichment; email persistence already succeeded
  }
}

export async function handleReceiptEmailRequest(
  request: NextRequest | Request,
  options: HandleReceiptEmailOptions = {},
): Promise<NextResponse> {
  const nextReq = request as NextRequest;
  const ipBucket =
    typeof nextReq.headers?.get === "function"
      ? extractTrustedClientIp({ headers: nextReq.headers } as NextRequest)
      : "unattributed-client";

  if (!options.skipRateLimit && isRateLimited(ipBucket)) {
    return NextResponse.json({ success: false, error: "يرجى المحاولة بعد قليل." }, { status: 429 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "طلب غير صالح." }, { status: 400 });
  }

  const parsed = receiptEmailSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "يرجى إدخال بريد إلكتروني صحيح والموافقة على تلقي العروض والتحديثات." },
      { status: 400 },
    );
  }

  const { orderNumber, token, email } = parsed.data;
  const verified = verifyReceiptEmailToken(token, orderNumber);
  if (!verified) {
    return NextResponse.json(
      { success: false, error: "انتهت صلاحية رابط تسجيل البريد الإلكتروني أو أنه غير صالح." },
      { status: 403 },
    );
  }

  const normalizedEmail = normalizeEmailForMeta(email);
  if (!normalizedEmail) {
    return NextResponse.json({ success: false, error: "صيغة البريد الإلكتروني غير صحيحة." }, { status: 400 });
  }

  const db = options.dbAdapter ?? defaultDbAdapter;
  const orderRow = await db.findOrderByNumber(verified.orderNumber);
  if (!orderRow) {
    return NextResponse.json({ success: false, error: "تعذر العثور على الطلبية." }, { status: 404 });
  }

  const nextMeta: Record<string, unknown> = {
    ...orderRow.metadata,
    customerEmail: normalizedEmail,
    emailMarketingOptIn: true,
    emailOptInAt: new Date().toISOString(),
    emailOptInSource: "confirmation_page",
  };

  const saved = await db.updateOrderMetadata(orderRow.id, nextMeta);
  if (!saved) {
    return NextResponse.json({ success: false, error: "تعذر حفظ البريد الإلكتروني حالياً." }, { status: 500 });
  }

  const requestIp = typeof nextReq.headers?.get === "function" ? resolvePreferredPublicIp(nextReq.headers) : undefined;
  const requestUa = request.headers.get("user-agent")?.trim() ?? undefined;
  const requestReferer = request.headers.get("referer")?.trim() ?? undefined;

  await dispatchCustomerEmailOptInCapi({
    orderNumber: verified.orderNumber,
    normalizedEmail,
    orderRow,
    requestIp,
    requestUa,
    requestReferer,
    fetchImpl: options.fetchImpl,
    getConfig: options.getConfig,
  });

  return NextResponse.json({
    success: true,
    orderNumber: verified.orderNumber,
    emailSaved: true,
  });
}
