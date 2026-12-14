/**
 * ORVA Store — Unified Order Lifecycle Signal & Verified Delivery Orchestrator
 *
 * Bridges all order status transition paths (Admin manual update, Courier Webhook,
 * Courier API Sync, Scheduled Reconciliation Cron, Financial Reconciliation Actions)
 * so that:
 * 1. `CONFIRMED` / `PUSHED` -> Meta CAPI `Purchase` + TikTok `CompletePayment` (only if `!is_spam`).
 * 2. `DELIVERED` (Actual Delivery) ->
 *    - Stamps `orders.delivery_verified_at` and clears any residual risk flags (`is_spam = 0`, `risk_score = 0`).
 *    - Upgrades customer reputation in `customer_risk_profiles` (`TRUSTED_BUYER`, `delivered_count + 1`).
 *    - Dispatches verified `OrderDelivered` (`is_fake_order: false`, `customer_verified: true`)
 *      to Meta CAPI (`delivered:<orderNumber>`) and TikTok Events API (`tt_delivered:<orderNumber>`).
 * 3. `RETURNED` -> Records return history in `customer_risk_profiles` (`returned_count + 1`).
 */

import { applyOrEquals, getDatabaseClient, isDatabaseConfigured, sanitizeOrIdentifier } from "@/lib/db";
import {
  type MetaDispatchOptions,
  type MetaEnqueueResult,
  onOrderDeliveredMetaCapi,
  onOrderStatusChangedMetaCapi,
} from "@/lib/integrations/meta/capi-service";
import { dispatchTikTokOrderSignal, type TikTokDispatchOptions } from "@/lib/integrations/tiktok/events-api";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { updateCustomerRiskReputation } from "@/lib/risk/order-risk-engine";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURCHASE_STATUSES = new Set(["CONFIRMED", "PUSHED", "SHIPPED"]);
const PRE_CONFIRMATION_STATUSES = new Set(["PENDING", "NEW", "UNCONFIRMED", "WAITING", ""]);

function redactTokens(message: string): string {
  return message.replace(/EAA[A-Za-z0-9_-]{8,}/g, "[REDACTED_TOKEN]");
}

function logMetaLifecycleOutcome(
  stage: "purchase_confirm" | "delivered_backfill",
  orderNumber: string,
  settled: PromiseSettledResult<MetaEnqueueResult>,
): void {
  if (settled.status === "rejected") {
    console.error(
      "[Meta CAPI Lifecycle Rejected]",
      JSON.stringify({
        stage,
        orderNumber,
        error: redactTokens(settled.reason instanceof Error ? settled.reason.message : String(settled.reason ?? "unknown")),
      }),
    );
    return;
  }
  const res = settled.value;
  if (res.skipped) {
    console.warn(
      "[Meta CAPI Lifecycle Skipped]",
      JSON.stringify({
        stage,
        orderNumber,
        eventName: res.eventName,
        eventId: res.eventId,
        stale: res.stale ?? false,
        reason: res.reason ?? "unknown",
        ...(res.error ? { error: redactTokens(res.error) } : {}),
      }),
    );
  } else if (res.status === "PERMANENT_FAILED") {
    console.error(
      "[Meta CAPI Lifecycle Permanent Failure]",
      JSON.stringify({
        stage,
        orderNumber,
        eventName: res.eventName,
        eventId: res.eventId,
        outboxId: res.outboxId,
        httpStatus: res.httpStatus,
        fbtraceId: res.fbtraceId,
        error: redactTokens(String(res.error ?? res.reason ?? "")),
      }),
    );
  } else if (res.status === "RETRY_SCHEDULED" || res.status === "PENDING") {
    console.warn(
      "[Meta CAPI Lifecycle Deferred/Retry]",
      JSON.stringify({
        stage,
        orderNumber,
        eventName: res.eventName,
        eventId: res.eventId,
        outboxId: res.outboxId,
        status: res.status,
        httpStatus: res.httpStatus,
        reason: res.reason,
        error: res.error ? redactTokens(res.error) : undefined,
      }),
    );
  }
}

export interface OrderLifecycleTransitionInput {
  orderId: string;
  previousStatus?: string | null;
  nextStatus: string;
  occurredAt?: string | Date | number | null;
  orderSnapshot?: Record<string, unknown>;
}

export interface OrderLifecycleDispatchOptions {
  meta?: MetaDispatchOptions;
  tiktok?: TikTokDispatchOptions;
}

export async function resolveOrderRow(
  orderId: string,
  snapshot?: Record<string, unknown>,
): Promise<{ dbId: string | null; orderNumber: string; merged: Record<string, unknown> }> {
  const cleanId = sanitizeOrIdentifier(orderId);
  let dbRow: Record<string, unknown> | null = null;

  if (isDatabaseConfigured() && cleanId) {
    try {
      const db = getDatabaseClient() as any;
      const pairs: Array<[string, string]> = [
        ["order_id", cleanId],
        ["order_number", cleanId],
        ["tracking_code", cleanId],
        ["redex_tracking_code", cleanId],
      ];
      if (UUID_REGEX.test(cleanId)) pairs.unshift(["id", cleanId]);
      const q = applyOrEquals(db.from("orders").select("*"), pairs);
      const res = await (typeof q.limit === "function" ? q.limit(1).maybeSingle() : q.maybeSingle());
      if (res?.data && typeof res.data === "object") {
        dbRow = res.data as Record<string, unknown>;
      }
    } catch {
      dbRow = null;
    }
  }

  if (!dbRow && cleanId) {
    const fb = getStoredFallbackOrders().find((o) => o.id === cleanId || o.orderNumber === cleanId);
    if (fb) dbRow = { ...fb };
  }

  const snapClean: Record<string, unknown> = {};
  if (snapshot) {
    for (const [k, v] of Object.entries(snapshot)) {
      if (v !== undefined && v !== null) snapClean[k] = v;
    }
  }

  const merged = { ...(dbRow ?? {}), ...snapClean };
  const orderNumber = String(merged.orderNumber ?? merged.order_id ?? merged.order_number ?? cleanId).trim();
  const dbId = typeof dbRow?.id === "string" && dbRow.id ? dbRow.id : null;

  return { dbId, orderNumber, merged };
}

export async function notifyOrderLifecycleStatusChange(
  input: OrderLifecycleTransitionInput,
  options?: OrderLifecycleDispatchOptions,
): Promise<void> {
  const prev = String(input.previousStatus ?? "")
    .trim()
    .toUpperCase();
  const next = String(input.nextStatus ?? "")
    .trim()
    .toUpperCase();
  if (!next || prev === next) return;

  // 1. Standard CONFIRMED / PUSHED / SHIPPED conversion hooks
  if (PURCHASE_STATUSES.has(next) && PRE_CONFIRMATION_STATUSES.has(prev)) {
    const { orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    const settled = await Promise.allSettled([
      onOrderStatusChangedMetaCapi(
        {
          orderId: input.orderId,
          previousStatus: input.previousStatus,
          nextStatus: input.nextStatus,
          occurredAt: input.occurredAt,
          orderSnapshot: merged,
        },
        options?.meta,
      ),
      dispatchTikTokOrderSignal(
        {
          eventName: "CompletePayment",
          orderNumber,
          order: merged,
          verifiedDelivery: false,
        },
        options?.tiktok,
      ),
    ]);
    logMetaLifecycleOutcome("purchase_confirm", orderNumber || input.orderId, settled[0]);
    return;
  }

  // 2. Actual Delivery (`DELIVERED`) -> Verified Non-Fake Customer + Meta & TikTok `OrderDelivered`
  if (next === "DELIVERED") {
    const { dbId, orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    const nowIso = new Date().toISOString();
    const rawDeliveredAt =
      input.occurredAt ??
      merged.delivery_verified_at ??
      merged.deliveryVerifiedAt ??
      merged.delivered_at ??
      merged.deliveredAt ??
      null;
    const effectiveDeliveredAtIso =
      typeof rawDeliveredAt === "string" && rawDeliveredAt.trim()
        ? rawDeliveredAt
        : rawDeliveredAt instanceof Date && Number.isFinite(rawDeliveredAt.getTime())
          ? rawDeliveredAt.toISOString()
          : typeof rawDeliveredAt === "number" && Number.isFinite(rawDeliveredAt) && rawDeliveredAt > 0
            ? new Date(rawDeliveredAt > 1_000_000_000_000 ? rawDeliveredAt : rawDeliveredAt * 1000).toISOString()
            : nowIso;

    if (isDatabaseConfigured() && (dbId || orderNumber)) {
      try {
        const db = getDatabaseClient() as any;
        const patch = {
          delivery_verified_at: effectiveDeliveredAtIso,
          is_spam: false,
          risk_score: 0,
          risk_level: "LOW",
          risk_decision: "ALLOW",
          updated_at: nowIso,
        };
        const upd = dbId
          ? await db.from("orders").update(patch).eq("id", dbId)
          : await db.from("orders").update(patch).eq("order_id", orderNumber);
        if (upd?.error) {
          // Pre-migration fallback without delivery_verified_at / is_spam
          const legacyPatch = {
            risk_score: 0,
            risk_level: "LOW",
            risk_decision: "ALLOW",
            updated_at: nowIso,
          };
          if (dbId) {
            await db.from("orders").update(legacyPatch).eq("id", dbId);
          } else {
            await db.from("orders").update(legacyPatch).eq("order_id", orderNumber);
          }
        }
      } catch {
        // Non-blocking order verification stamp
      }
    }

    const verifiedSnapshot: Record<string, unknown> = {
      ...merged,
      is_spam: false,
      isSpam: false,
      delivery_verified_at: effectiveDeliveredAtIso,
    };

    await updateCustomerRiskReputation({
      phone: String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? ""),
      deviceId: (merged.device_id ?? merged.deviceId ?? null) as string | null,
      clientIpHash: (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null,
      event: "DELIVERED",
      notes: `Verified actual delivery on order ${orderNumber}`,
    });

    const settled = await Promise.allSettled([
      onOrderDeliveredMetaCapi(
        {
          orderId: orderNumber || input.orderId,
          occurredAt: (rawDeliveredAt as string | Date | number | null | undefined) ?? effectiveDeliveredAtIso,
          orderSnapshot: verifiedSnapshot,
        },
        options?.meta,
      ),
      dispatchTikTokOrderSignal(
        {
          eventName: "OrderDelivered",
          orderNumber,
          order: verifiedSnapshot,
          verifiedDelivery: true,
        },
        options?.tiktok,
      ),
    ]);
    logMetaLifecycleOutcome("delivered_backfill", orderNumber || input.orderId, settled[0]);
    return;
  }

  // 3. Return (`RETURNED`) -> Record return reputation for future risk scoring
  if (next === "RETURNED") {
    const { orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    await updateCustomerRiskReputation({
      phone: String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? ""),
      deviceId: (merged.device_id ?? merged.deviceId ?? null) as string | null,
      clientIpHash: (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null,
      event: "RETURNED",
      notes: `Order returned (${orderNumber})`,
    });
  }
}
