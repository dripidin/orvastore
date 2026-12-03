/**
 * ORVA Store — TikTok Events API v1.3 Server-Side Signal Dispatcher & Outbox
 *
 * Dispatches verified COD conversion & actual delivery signals (`CompletePayment` on
 * `CONFIRMED/PUSHED` and `OrderDelivered` on `DELIVERED`) to TikTok Business API v1.3
 * (`/open_api/v1.3/event/track/`), strictly excluding quarantined Spams and Demo Mode.
 *
 * SERVER-ONLY MODULE: Never import into Client Components.
 */

import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { DEFAULT_META_USD_TO_DZD_RATE, decryptMetaToken, isServerDemoMode } from "@/lib/integrations/meta/capi-service";
import {
  convertDzdToUsd,
  normalizePhoneForMetaE164,
  sanitizeEventSourceUrl,
  sha256Hex,
} from "@/lib/integrations/meta/hashing";
import { DEFAULT_TIKTOK_PIXEL_ID, fallbackSettingsStore, sanitizeTikTokPixelId } from "@/lib/settings/settings-store";

import crypto from "node:crypto";

const TIKTOK_EVENTS_API_ENDPOINT = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
const TIKTOK_HTTP_TIMEOUT_MS = 4_000;

export type TikTokConversionEventName = "PlaceAnOrder" | "CompletePayment" | "OrderDelivered";

export interface TikTokEventsConfig {
  pixelCode: string;
  accessToken: string;
  testEventCode: string;
  usdToDzdRate: number;
  enabled: boolean;
}

export interface TikTokDispatchOptions {
  fetchImpl?: typeof fetch;
  accessTokenOverride?: string;
  pixelCodeOverride?: string;
}

export interface TikTokEventDispatchResult {
  enqueued: boolean;
  sent: boolean;
  duplicate?: boolean;
  skipped?: boolean;
  reason?: string;
  eventName: TikTokConversionEventName;
  eventId: string;
  httpStatus?: number;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNullableString(val: unknown): string | null {
  if (typeof val === "string") return val;
  if (val == null) return null;
  return String(val);
}

/**
 * Resolves TikTok Pixel ID + Events API Access Token from `site_settings` or environment variables.
 */
export async function getServerTikTokEventsConfig(): Promise<TikTokEventsConfig> {
  let pixelCode =
    sanitizeTikTokPixelId(
      fallbackSettingsStore.tiktokPixel.pixelId ||
        process.env.TIKTOK_PIXEL_ID ||
        process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID,
    ) || DEFAULT_TIKTOK_PIXEL_ID;
  let accessToken = (
    process.env.TIKTOK_EVENTS_API_TOKEN ||
    fallbackSettingsStore.tiktokPixel.eventsApiToken ||
    ""
  ).trim();
  let testEventCode = (
    process.env.TIKTOK_TEST_EVENT_CODE ||
    fallbackSettingsStore.tiktokPixel.testEventCode ||
    ""
  ).trim();
  let usdToDzdRate = fallbackSettingsStore.metaPixel.usdToDzdRate || DEFAULT_META_USD_TO_DZD_RATE;
  let enabled = fallbackSettingsStore.tiktokPixel.enabled !== false;

  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const { data } = await db.from("site_settings").select("*").eq("id", 1).maybeSingle();
      if (data) {
        if (Number(data.meta_usd_to_dzd_rate) > 0) {
          usdToDzdRate = Number(data.meta_usd_to_dzd_rate);
        }
        const integrations = asRecord(data.integrations);
        const tp = asRecord(integrations.tiktok_pixel);
        if (typeof tp.pixel_id === "string" && tp.pixel_id.trim()) {
          pixelCode = sanitizeTikTokPixelId(tp.pixel_id.trim()) || pixelCode;
        }
        if (tp.enabled !== undefined) {
          enabled = Boolean(tp.enabled);
        }
        if (typeof tp.test_event_code === "string" && tp.test_event_code.trim()) {
          testEventCode = tp.test_event_code.trim();
        }
        if (!accessToken && typeof tp.events_api_token_encrypted === "string" && tp.events_api_token_encrypted.trim()) {
          try {
            accessToken = decryptMetaToken(tp.events_api_token_encrypted.trim());
          } catch {
            // Ignore undecryptable token envelope
          }
        }
      }
    } catch {
      // Fallback to env/memory config
    }
  }

  return {
    pixelCode,
    accessToken,
    testEventCode,
    usdToDzdRate,
    enabled,
  };
}

function hashTikTokPhoneE164(rawPhone?: string | null): string | undefined {
  const digits = normalizePhoneForMetaE164(rawPhone);
  if (!digits) return undefined;
  return sha256Hex(`+${digits}`);
}

function resolveSubtotalDzd(order: Record<string, unknown>): number {
  const direct = Number(order.subtotal ?? order.productPrice ?? order.product_price ?? 0);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const total = Number(order.total ?? order.total_payable ?? order.totalPayable ?? 0);
  const fee = Number(order.delivery_fee ?? order.shippingFee ?? 0);
  return Math.max(0, total - (Number.isFinite(fee) ? fee : 0));
}

export async function dispatchTikTokOrderSignal(
  params: {
    eventName: TikTokConversionEventName;
    orderNumber: string;
    order: Record<string, unknown>;
    verifiedDelivery?: boolean;
  },
  options?: TikTokDispatchOptions,
): Promise<TikTokEventDispatchResult> {
  const orderNumber = params.orderNumber.trim();
  const eventPrefix = params.eventName === "OrderDelivered" ? "tt_delivered" : "tt_purchase";
  const eventId = `${eventPrefix}:${orderNumber}`;

  if (!orderNumber) {
    return {
      enqueued: false,
      sent: false,
      skipped: true,
      reason: "missing_order_number",
      eventName: params.eventName,
      eventId,
    };
  }
  if (isServerDemoMode()) {
    return { enqueued: false, sent: false, skipped: true, reason: "demo_mode", eventName: params.eventName, eventId };
  }
  if (params.order.is_spam === true || params.order.is_spam === 1 || params.order.isSpam === true) {
    return {
      enqueued: false,
      sent: false,
      skipped: true,
      reason: "spam_quarantined",
      eventName: params.eventName,
      eventId,
    };
  }

  const cfg = await getServerTikTokEventsConfig();
  const pixelCode = sanitizeTikTokPixelId(options?.pixelCodeOverride ?? cfg.pixelCode);
  const accessToken = (options?.accessTokenOverride ?? cfg.accessToken).trim();

  if (!cfg.enabled || !pixelCode) {
    return {
      enqueued: false,
      sent: false,
      skipped: true,
      reason: "tiktok_pixel_disabled",
      eventName: params.eventName,
      eventId,
    };
  }

  const metadata = asRecord(params.order.metadata);
  const attribution = asRecord(metadata.attribution);
  const behavioral = asRecord(params.order.behavioral_signals ?? metadata.behavioralSignals);

  const phoneHash = hashTikTokPhoneE164(
    asNullableString(params.order.customerPhone ?? params.order.customer_phone ?? params.order.phone),
  );
  const externalIdHash = sha256Hex(orderNumber);
  const ttclid = asNullableString(params.order.ttclid ?? attribution.ttclid ?? behavioral.ttclid)?.trim() || undefined;
  const ttp = asNullableString(params.order.ttp ?? attribution.ttp ?? behavioral.ttp)?.trim() || undefined;
  const clientIp =
    asNullableString(params.order.clientIp ?? params.order.client_ip)
      ?.split(",")[0]
      ?.trim() || undefined;
  const userAgent =
    asNullableString(params.order.clientUserAgent ?? params.order.client_user_agent)?.trim() || undefined;
  const pageUrl = sanitizeEventSourceUrl(
    asNullableString(params.order.eventSourceUrl ?? params.order.event_source_url),
  );

  const subtotalDzd = resolveSubtotalDzd(params.order);
  const valueUsd = convertDzdToUsd(subtotalDzd, cfg.usdToDzdRate);
  const packId = asNullableString(params.order.packId ?? params.order.pack_id ?? metadata.packId) || "ORVA-ITEM";
  const productName = asNullableString(
    params.order.productName ?? params.order.product_name ?? params.order.product_title,
  );
  const eventTime = Math.floor(Date.now() / 1000);

  const payload: Record<string, unknown> = {
    event_source: "web",
    event_source_id: pixelCode,
    ...(cfg.testEventCode ? { test_event_code: cfg.testEventCode } : {}),
    data: [
      {
        event: params.eventName,
        event_time: eventTime,
        event_id: eventId,
        user: {
          ...(phoneHash ? { phone: phoneHash } : {}),
          external_id: externalIdHash,
          ...(ttclid ? { ttclid } : {}),
          ...(ttp ? { ttp } : {}),
          ...(clientIp && clientIp !== "unknown" ? { ip: clientIp } : {}),
          ...(userAgent ? { user_agent: userAgent } : {}),
        },
        page: {
          url: pageUrl,
        },
        properties: {
          currency: "USD",
          value: valueUsd,
          content_id: packId,
          content_type: "product",
          ...(productName ? { content_name: productName } : {}),
          order_id: orderNumber,
          ...(params.verifiedDelivery
            ? {
                is_fake_order: false,
                customer_verified: true,
                delivery_status: "delivered",
              }
            : {}),
        },
      },
    ],
  };

  let outboxRowId: string | null = null;
  const db = isDatabaseConfigured() ? (getDatabaseClient() as any) : null;
  if (db) {
    try {
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const ins = await db.from("tiktok_conversion_events")?.insert?.({
        id,
        event_id: eventId,
        event_name: params.eventName,
        order_number: orderNumber,
        pixel_code: pixelCode,
        event_time: eventTime,
        payload,
        status: accessToken ? "PENDING" : "PENDING_TOKEN",
        attempts: 0,
        created_at: nowIso,
        updated_at: nowIso,
      });
      if (ins?.error) {
        const msg = String(ins.error.message ?? "").toLowerCase();
        const code = String(ins.error.code ?? "");
        if (code === "23505" || code === "ER_DUP_ENTRY" || msg.includes("duplicate")) {
          return { enqueued: false, sent: false, duplicate: true, eventName: params.eventName, eventId };
        }
      } else {
        outboxRowId = id;
      }
    } catch {
      // Pre-migration graceful fallback if tiktok_conversion_events table does not exist yet
    }
  }

  if (!accessToken) {
    return {
      enqueued: Boolean(outboxRowId),
      sent: false,
      skipped: true,
      reason: "missing_events_api_token",
      eventName: params.eventName,
      eventId,
    };
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchFn(TIKTOK_EVENTS_API_ENDPOINT, {
      method: "POST",
      headers: {
        "Access-Token": accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIKTOK_HTTP_TIMEOUT_MS),
    });
    const body = asRecord(await res.json().catch(() => ({})));
    const ok = res.ok && (body.code === 0 || body.code === undefined);

    if (db && outboxRowId) {
      try {
        await db
          .from("tiktok_conversion_events")
          .update({
            status: ok ? "SENT" : "FAILED",
            attempts: 1,
            last_error: ok ? null : String(body.message ?? `HTTP ${res.status}`).slice(0, 400),
            sent_at: ok ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", outboxRowId);
      } catch {
        // Ignore outbox status update errors
      }
    }

    return {
      enqueued: true,
      sent: ok,
      eventName: params.eventName,
      eventId,
      httpStatus: res.status,
      ...(ok ? {} : { reason: String(body.message ?? `HTTP ${res.status}`) }),
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "TikTok Events API network error";
    if (db && outboxRowId) {
      try {
        await db
          .from("tiktok_conversion_events")
          .update({
            status: "FAILED",
            attempts: 1,
            last_error: errMsg.slice(0, 400),
            updated_at: new Date().toISOString(),
          })
          .eq("id", outboxRowId);
      } catch {
        // Ignore
      }
    }
    return {
      enqueued: Boolean(outboxRowId),
      sent: false,
      reason: errMsg,
      eventName: params.eventName,
      eventId,
    };
  }
}
