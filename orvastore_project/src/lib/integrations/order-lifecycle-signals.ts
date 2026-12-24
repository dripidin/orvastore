/**
 * ORVA Store — Unified Order Lifecycle Signal & Verified Delivery Orchestrator
 *
 * Bridges all order status transition paths (Admin manual update, Courier Webhook,
 * Courier API Sync, Scheduled Reconciliation Cron, Financial Reconciliation Actions)
 * so that:
 * 1. `CONFIRMED` -> TikTok `CompletePayment` (Meta `Purchase` fires once at order creation / spam rescue).
 * 2. `DELIVERED` (Actual Delivery) ->
 *    - Stamps `orders.delivery_verified_at` and clears any residual risk flags (`is_spam = 0`, `risk_score = 0`).
 *    - Upgrades customer reputation in `customer_risk_profiles` (`TRUSTED_BUYER`, `delivered_count + 1`).
 *    - Dispatches verified `OrderDelivered` (`is_fake_order: false`, `customer_verified: true`)
 *      to Meta CAPI (`delivered:<orderNumber>`) and TikTok Events API (`tt_delivered:<orderNumber>`).
 * 3. `RETURNED` -> Records return history in `customer_risk_profiles` (`returned_count + 1`),
 *    updates order risk floor, and logs `ORDER_RETURNED` to `risk_events`.
 * 4. `CANCELLED` -> Records cancellation history, bumps order risk score, and logs `ORDER_CANCELLED`.
 */

import { applyOrEquals, getDatabaseClient, isDatabaseConfigured, sanitizeOrIdentifier } from "@/lib/db";
import {
  type MetaDispatchOptions,
  type MetaEnqueueResult,
  onOrderDeliveredMetaCapi,
} from "@/lib/integrations/meta/capi-service";
import { dispatchTikTokOrderSignal, type TikTokDispatchOptions } from "@/lib/integrations/tiktok/events-api";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { recordRiskEvent, updateCustomerRiskReputation } from "@/lib/risk/order-risk-engine";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURCHASE_STATUSES = new Set(["CONFIRMED"]);
const PRE_CONFIRMATION_STATUSES = new Set(["PENDING", "NEW", "UNCONFIRMED", "WAITING", "REVIEW", ""]);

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
        error: redactTokens(
          settled.reason instanceof Error ? settled.reason.message : String(settled.reason ?? "unknown"),
        ),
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
  statusSource?: string | null;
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

  // 1. Standard CONFIRMED hooks (Meta status-change Purchase is disabled by business rule; Purchase fires at order creation)
  if (PURCHASE_STATUSES.has(next) && PRE_CONFIRMATION_STATUSES.has(prev)) {
    const { orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    await Promise.allSettled([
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
        const patch: Record<string, unknown> = {
          is_spam: false,
          risk_score: 0,
          risk_level: "LOW",
          risk_decision: "ALLOW",
          updated_at: nowIso,
        };
        if (!merged.delivery_verified_at && !merged.deliveryVerifiedAt) {
          patch.delivery_verified_at = effectiveDeliveredAtIso;
        }
        const upd = dbId
          ? await db.from("orders").update(patch).eq("id", dbId)
          : await db.from("orders").update(patch).eq("order_id", orderNumber);
        if (upd?.error) {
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
      delivery_verified_at: merged.delivery_verified_at ?? merged.deliveryVerifiedAt ?? effectiveDeliveredAtIso,
    };

    await Promise.allSettled([
      updateCustomerRiskReputation({
        phone: String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? ""),
        deviceId: (merged.device_id ?? merged.deviceId ?? null) as string | null,
        clientIpHash: (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null,
        event: "DELIVERED",
        notes: `Verified actual delivery on order ${orderNumber}`,
      }),
      recordRiskEvent({
        eventType: "ORDER_DELIVERED",
        orderId: orderNumber || input.orderId,
        phone: String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? ""),
        deviceId: (merged.device_id ?? merged.deviceId ?? null) as string | null,
        clientIpHash: (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null,
        score: 0,
        reasons: ["تم تأكيد استلام الطرد بنجاح"],
        metadata: { statusSource: input.statusSource ?? "unknown" },
      }),
    ]);

    const settled = await Promise.allSettled([
      onOrderDeliveredMetaCapi(
        {
          orderId: orderNumber || input.orderId,
          occurredAt: effectiveDeliveredAtIso,
          statusSource: input.statusSource,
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

  // 3. Return (`RETURNED`) -> Record return reputation, bump order risk score, and append risk_events audit log
  if (next === "RETURNED") {
    const { dbId, orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    const phone = String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? "");
    const deviceId = (merged.device_id ?? merged.deviceId ?? null) as string | null;
    const clientIpHash = (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null;
    const updatedProfile = await updateCustomerRiskReputation({
      phone,
      deviceId,
      clientIpHash,
      event: "RETURNED",
      notes: `Order returned (${orderNumber})`,
    });

    const prevScore = Number(merged.risk_score ?? merged.riskScore ?? 0) || 0;
    const returnedCount = updatedProfile?.returnedCount ?? 1;
    const deliveredCount = updatedProfile?.deliveredCount ?? 0;
    const returnRiskFloor = returnedCount >= 2 && deliveredCount === 0 ? 70 : 40;
    const nextScore = Math.max(prevScore, returnRiskFloor);
    const nextLevel = nextScore >= 55 ? "HIGH" : "MEDIUM";
    const existingReasons = Array.isArray(merged.risk_reasons)
      ? (merged.risk_reasons as unknown[]).map((r) => String(r)).filter(Boolean)
      : [];
    const returnReason =
      returnedCount >= 2
        ? `سجل مرتجعات متكرر لدى التوصيل (${returnedCount} طرود مرتجعة)`
        : "تم تسجيل مرتجع (روتور) للطلبية لدى شركة التوصيل";
    const nextReasons = existingReasons.includes(returnReason) ? existingReasons : [returnReason, ...existingReasons];

    if (isDatabaseConfigured() && (dbId || orderNumber)) {
      try {
        const db = getDatabaseClient() as any;
        const patch = {
          risk_score: nextScore,
          risk_level: nextLevel,
          risk_reasons: nextReasons,
          updated_at: new Date().toISOString(),
        };
        if (dbId) {
          await db.from("orders").update(patch).eq("id", dbId);
        } else {
          await db.from("orders").update(patch).eq("order_id", orderNumber);
        }
      } catch {
        // Non-blocking order risk score sync
      }
    }

    await recordRiskEvent({
      eventType: "ORDER_RETURNED",
      orderId: orderNumber || input.orderId,
      phone,
      deviceId,
      clientIpHash,
      score: nextScore,
      reasons: nextReasons,
      metadata: {
        statusSource: input.statusSource ?? "unknown",
        returnedCount,
        deliveredCount,
      },
    });
    return;
  }

  // 4. Cancellation (`CANCELLED`) -> Record cancellation history, update order risk score, and log risk_events
  if (
    (next === "CANCELLED" || next === "CANCELED") &&
    prev !== "CANCELLED" &&
    prev !== "CANCELED" &&
    prev !== "DELIVERED"
  ) {
    const { dbId, orderNumber, merged } = await resolveOrderRow(input.orderId, input.orderSnapshot);
    const phone = String(merged.customer_phone ?? merged.customerPhone ?? merged.phone ?? "");
    const deviceId = (merged.device_id ?? merged.deviceId ?? null) as string | null;
    const clientIpHash = (merged.client_ip_hash ?? merged.clientIpHash ?? null) as string | null;
    const updatedProfile = await updateCustomerRiskReputation({
      phone,
      deviceId,
      clientIpHash,
      event: "CANCELLED",
      notes: `Order cancelled (${orderNumber})`,
    });

    const prevScore = Number(merged.risk_score ?? merged.riskScore ?? 0) || 0;
    const nextScore = Math.max(prevScore, 25);
    const nextLevel = nextScore >= 55 ? "HIGH" : "MEDIUM";
    const existingReasons = Array.isArray(merged.risk_reasons)
      ? (merged.risk_reasons as unknown[]).map((r) => String(r)).filter(Boolean)
      : [];
    const cancelReason = "تم إلغاء الطلبية قبل الشحن أو الاستلام";
    const nextReasons = existingReasons.includes(cancelReason) ? existingReasons : [cancelReason, ...existingReasons];

    if (isDatabaseConfigured() && (dbId || orderNumber)) {
      try {
        const db = getDatabaseClient() as any;
        const patch = {
          risk_score: nextScore,
          risk_level: nextLevel,
          risk_reasons: nextReasons,
          updated_at: new Date().toISOString(),
        };
        if (dbId) {
          await db.from("orders").update(patch).eq("id", dbId);
        } else {
          await db.from("orders").update(patch).eq("order_id", orderNumber);
        }
      } catch {
        // Non-blocking order cancellation risk update
      }
    }

    await recordRiskEvent({
      eventType: "ORDER_CANCELLED",
      orderId: orderNumber || input.orderId,
      phone,
      deviceId,
      clientIpHash,
      score: nextScore,
      reasons: nextReasons,
      metadata: {
        statusSource: input.statusSource ?? "unknown",
        cancelledCount: updatedProfile?.cancelledCount ?? 1,
      },
    });
  }
}
