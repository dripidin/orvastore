import { type NextRequest, NextResponse } from "next/server";

import { rerouteOrderAction } from "@/app/actions/reroute";
import communesRawData from "@/data/geoalgeria/communes.json";
import {
  getVerifiedAdminSession,
  isLocalDevDemoAdminRequest,
  verifyAdminSession,
  verifyAdminSessionOrLocalDevDemo,
} from "@/lib/auth/admin-auth";
import { getCourierProviderManager, getRateLimitSnapshot } from "@/lib/couriers";
import {
  acquirePreCarrierReservation,
  createRecoveryReceipt,
  executeSafeReconciliation,
  generateOperationId,
  recordCarrierAcceptedFailure,
  recordReconciliationSuccess,
} from "@/lib/couriers/delivery-reconciliation";
import { cleanAlgerianPhone, ECOTRACK_STATUS_MAP_AR, getEcoTrackClient } from "@/lib/couriers/ecotrack-client";
import { applyOrEquals, getDatabaseClient } from "@/lib/db";
import { mapCourierStatusRich } from "@/lib/delivery/courier-status-mapper";
import { computeCourierStatusBridgeUpdate } from "@/lib/delivery/status-bridge";
import { getDeliveryOffices, normalizeCommuneKey } from "@/lib/delivery-offices";
import { extractWilayaCode69 } from "@/lib/geo/algeria-69";
import { getReturnFeesByWilayaMap } from "@/lib/geo/coverage";
import { notifyOrderLifecycleStatusChange } from "@/lib/integrations/order-lifecycle-signals";
import { normalizeOrderItemsPayload, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { updateOrderContactAndDetails } from "@/lib/orders/order-contact-mutation";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";
import { DEFAULT_MOCK_ORDERS } from "@/lib/repository/mock-orders-dataset";
import { computeOrderStrength } from "@/lib/risk/order-strength";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { normalizeAlgerianPhone } from "@/lib/types/checkout";
import type { OrderReRoutingPayload } from "@/lib/types/re-routing";
import { parseStrictCustomerName } from "@/lib/validation/customer-name";

export const dynamic = "force-dynamic";

function formatWilayaLabel(code?: number, name?: string): string {
  if (!name) return "—";
  if (code && !name.includes(String(code))) {
    return `${code.toString().padStart(2, "0")} - ${name}`;
  }
  return name;
}

async function communeSupportsLocalStopDesk(wilayaCode: number, rawCommune: string): Promise<boolean> {
  if (wilayaCode >= 59) return false;
  try {
    const officesRes = await getDeliveryOffices(wilayaCode);
    if (!officesRes.success) return true;
    if (officesRes.offices.length === 0) return false;
    const targetNorm = normalizeCommuneKey(rawCommune);
    const localGeo = (
      communesRawData as Array<{ wilaya_code: number; commune_name_ar: string; commune_name_fr: string }>
    ).find(
      (c) =>
        c.wilaya_code === wilayaCode &&
        (c.commune_name_ar.trim() === rawCommune.trim() || normalizeCommuneKey(c.commune_name_fr) === targetNorm),
    );
    const frNorm = localGeo ? normalizeCommuneKey(localGeo.commune_name_fr) : targetNorm;
    return officesRes.offices.some(
      (o) =>
        normalizeCommuneKey(o.fr) === frNorm ||
        o.ar.trim() === rawCommune.trim() ||
        (targetNorm.length > 0 && normalizeCommuneKey(o.ar) === targetNorm),
    );
  } catch {
    return true;
  }
}

function resolveSafeCarrierAddress(
  rawAddress: string,
  rawCommune: string,
  wilayaName: string,
  resolvedCommune?: string,
): string {
  const cleanAddr = (rawAddress || "").trim();
  const areaFallback = [rawCommune || resolvedCommune, wilayaName].filter(Boolean).join(" — ") || "Centre Ville";
  if (!cleanAddr || cleanAddr === "Bureau Stop-Desk") {
    return areaFallback;
  }
  return rawCommune && resolvedCommune && rawCommune !== resolvedCommune && !cleanAddr.includes(rawCommune)
    ? `${rawCommune} — ${cleanAddr}`
    : cleanAddr;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORVA_MANUAL_STATUSES = new Set(["PENDING", "CONFIRMED", "CANCELLED", "DELIVERED", "RETURNED"]);

function getRecoveryReceiptSecret(): string {
  const secret = (
    process.env.ADMIN_JWT_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    ""
  ).trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "[FATAL SECURITY EXCEPTION]: Production deployment requires ADMIN_JWT_SECRET, ADMIN_SESSION_SECRET, or ADMIN_PASSWORD for recovery receipts.",
    );
  }
  return "orva-recovery-secret-fallback-32c";
}

async function executeSyncAllActiveOrders(requestedCourier?: string) {
  try {
    const cleanCourier = requestedCourier?.trim().toLowerCase();
    const supabase = getDatabaseClient() as any;
    let query = supabase
      .from("orders")
      .select(
        "id, order_id, order_number, tracking_code, redex_tracking_code, status, courier, wilaya_code, manual_status_override",
      )
      .or("in_redex.eq.true,courier.not.is.null,tracking_code.not.is.null,redex_tracking_code.not.is.null")
      .not("status", "in", '("DELIVERED","RETURNED","CANCELLED")')
      .limit(100);
    if (cleanCourier) {
      query = query.eq("courier", cleanCourier.toUpperCase());
    }
    const { data: dbOrders, error } = await query;

    if (error || !Array.isArray(dbOrders) || dbOrders.length === 0) {
      return NextResponse.json({
        success: true,
        updatedCount: 0,
        message: "لا توجد شحنات نشطة تحتاج للمزامنة حالياً.",
      });
    }

    const byTracking = new Map<string, any>();
    const trackingsByCourier = new Map<string, string[]>();
    for (const row of dbOrders) {
      const tracking = row.tracking_code || row.redex_tracking_code;
      if (!tracking) continue;
      byTracking.set(tracking, row);
      const cid =
        cleanCourier ||
        String(row.courier || "redex")
          .trim()
          .toLowerCase() ||
        "redex";
      const list = trackingsByCourier.get(cid) ?? [];
      if (!list.includes(tracking)) list.push(tracking);
      trackingsByCourier.set(cid, list);
    }

    if (byTracking.size === 0) {
      return NextResponse.json({ success: true, updatedCount: 0, message: "لم يتم العثور على أرقام تتبع صالحة." });
    }

    let updatedCount = 0;
    const manager = getCourierProviderManager();
    for (const [cid, list] of trackingsByCourier.entries()) {
      const { config } = await manager.resolveConfiguredProvider(cid);
      const ecotrack = getEcoTrackClient(
        config ? { courierId: config.id, baseUrl: config.baseUrl, token: config.apiToken } : undefined,
      );
      const bulkResult = await ecotrack.getBulkOrdersStatus(list, "all");
      const retFees = await getReturnFeesByWilayaMap(cid).catch(() => ({}) as Record<number, number>);

      if (bulkResult.success && bulkResult.data) {
        for (const [tracking, info] of Object.entries(bulkResult.data)) {
          if (!info?.status) continue;
          const orderRow = byTracking.get(tracking);
          const bridgePatch = computeCourierStatusBridgeUpdate({
            currentStoreStatus: orderRow?.status || "shipped",
            manualStatusOverride: Boolean(orderRow?.manual_status_override),
            courierStatusRaw: info.status,
            driverName: (info as any).driver_name,
            driverPhone: (info as any).driver_phone,
            deskInfo: (info as any).desk_info,
            checkpoints: (info as any).activity,
            returnFeeDzd: orderRow?.wilaya_code ? retFees[Number(orderRow.wilaya_code)] : undefined,
            statusSource: "courier_api",
          });

          if (bridgePatch.storeStatusChanged && bridgePatch.status) {
            const nextStatusUpper = bridgePatch.status.toUpperCase();
            const { error: statusUpdErr } = await applyOrEquals(
              supabase.from("orders").update({ status: nextStatusUpper, updated_at: new Date().toISOString() }),
              [
                ["tracking_code", tracking],
                ["redex_tracking_code", tracking],
              ],
            );
            if (!statusUpdErr) {
              updatedCount++;
              await notifyMetaCapiStatusChange({
                orderId: orderRow?.order_id || orderRow?.order_number || orderRow?.id || tracking,
                previousStatus: orderRow?.status,
                nextStatus: nextStatusUpper,
              });
            }
          }

          if (orderRow?.id) {
            await bestEffortPatchOrderExtra(
              supabase,
              { id: orderRow.id },
              {
                courier_status: bridgePatch.courier_status,
                courier_status_ar: bridgePatch.courier_status_ar,
                normalized_courier_status: bridgePatch.normalized_courier_status,
                courier_location_stage: bridgePatch.courier_location_stage,
                courier_last_synced_at: bridgePatch.courier_last_synced_at,
                ...(bridgePatch.driver_name ? { driver_name: bridgePatch.driver_name } : {}),
                ...(bridgePatch.driver_phone ? { driver_phone: bridgePatch.driver_phone } : {}),
                ...(bridgePatch.desk_info ? { desk_info: bridgePatch.desk_info } : {}),
                ...(bridgePatch.tracking_checkpoints ? { tracking_checkpoints: bridgePatch.tracking_checkpoints } : {}),
                ...(bridgePatch.return_fee_dzd !== undefined ? { return_fee_dzd: bridgePatch.return_fee_dzd } : {}),
              },
            );
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      checkedCount: byTracking.size,
      updatedCount,
      message: `تمت مزامنة ${byTracking.size} شحنة عبر الجسر بنجاح وتحديث ${updatedCount} طلب.`,
    });
  } catch (err: any) {
    console.error("[API /api/delivery] Sync error:", err);
    return NextResponse.json({ success: false, error: safePublicErrorMessage(err, "Sync error") }, { status: 500 });
  }
}

function buildOrderIdPairs(
  orderId: string,
  extraPairs: Array<[string, string | number | null | undefined]> = [],
): Array<[string, string | number | null | undefined]> {
  const clean = String(orderId ?? "").trim();
  const pairs: Array<[string, string | number | null | undefined]> = [];
  if (clean) {
    if (UUID_PATTERN.test(clean)) pairs.push(["id", clean]);
    pairs.push(["order_id", clean], ["order_number", clean]);
  }
  for (const pair of extraPairs) {
    pairs.push(pair);
  }
  return pairs;
}

const globalOrderLocks = globalThis as { __orvaOrderMutationLocks?: Map<string, Promise<unknown>> };
globalOrderLocks.__orvaOrderMutationLocks ??= new Map();
const orderMutationLocks = globalOrderLocks.__orvaOrderMutationLocks;

async function withOrderMutationLock<T>(orderKey: string, task: () => Promise<T>): Promise<T> {
  const key =
    String(orderKey || "")
      .trim()
      .toLowerCase() || "__default__";
  const previous = orderMutationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  orderMutationLocks.set(key, gate);
  try {
    await previous.catch(() => undefined);
    return await task();
  } finally {
    release();
    if (orderMutationLocks.get(key) === gate) {
      orderMutationLocks.delete(key);
    }
  }
}

function parseStrictDiscountDzd(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
  }
  return null;
}

/**
 * ORVA-only status change: writes orders.status in Supabase and never calls Redex.
 * Marks manual_status_override best-effort so courier bridge respects manual decisions.
 */
async function bestEffortPatchOrderExtra(
  supabase: any,
  idOrFilter: { id?: string; orPairs?: Array<[string, string | number | null | undefined]> },
  extraPatch: Record<string, unknown>,
): Promise<void> {
  if (!supabase || Object.keys(extraPatch).length === 0) return;
  try {
    const builder = supabase.from("orders").update(extraPatch);
    if (idOrFilter.id && typeof builder?.eq === "function") {
      await builder.eq("id", idOrFilter.id);
    } else if (idOrFilter.orPairs && idOrFilter.orPairs.length > 0) {
      await applyOrEquals(builder, idOrFilter.orPairs);
    }
  } catch {
    // Ignore when test mock or un-migrated live DB lacks extended columns
  }
}

async function resolveOrderCourierContext(
  supabase: any,
  trackingOrOrderId: string,
  explicitCourierId?: string | null,
): Promise<{ courierId: string; orderRow: any | null }> {
  const cleanCourier = (explicitCourierId ?? "").trim().toLowerCase();
  let orderRow: any = null;
  try {
    const clean = trackingOrOrderId.trim();
    if (supabase && clean) {
      const q = applyOrEquals(
        supabase.from("orders").select("*"),
        buildOrderIdPairs(clean, [
          ["tracking_code", clean],
          ["redex_tracking_code", clean],
        ]),
      );
      const result = await (typeof q?.limit === "function" ? q.limit(1).maybeSingle() : q?.maybeSingle?.());
      orderRow = result?.data ?? null;
    }
  } catch {
    orderRow = null;
  }

  const inferred =
    cleanCourier ||
    String(orderRow?.courier_id || orderRow?.courier || "redex")
      .trim()
      .toLowerCase() ||
    "redex";
  return { courierId: inferred === "redex_dz" ? "redex" : inferred, orderRow };
}

async function notifyMetaCapiStatusChange(params: {
  orderId: string;
  previousStatus?: string | null;
  nextStatus: string;
  orderSnapshot?: Record<string, unknown>;
}): Promise<void> {
  try {
    await notifyOrderLifecycleStatusChange(params);
  } catch (err) {
    console.warn("[API /api/delivery] Order lifecycle signal hook warning:", err);
  }
}

async function updateOrvaOrderStatus(
  orderId: string,
  normalizedStatus: string,
  actor: string,
): Promise<{ success: boolean; error?: string; httpStatus: number }> {
  let supabase: any;
  try {
    supabase = getDatabaseClient() as any;
  } catch (_err: any) {
    const allStored = getStoredFallbackOrders();
    let updated = false;
    for (const fb of allStored) {
      if (fb.id === orderId || fb.orderNumber === orderId) {
        fb.status = normalizedStatus as any;
        updated = true;
      }
    }
    if (updated && process.env.NODE_ENV !== "production") {
      saveAllFallbackOrders(allStored);
      return { success: true, httpStatus: 200 };
    }
    return { success: false, error: "Database unavailable: status not saved", httpStatus: 503 };
  }

  const idPairs = buildOrderIdPairs(orderId);
  const readQuery = applyOrEquals(supabase.from("orders").select("id, status, remarks"), idPairs);
  const { data: existing, error: readErr } = await (typeof readQuery.limit === "function"
    ? readQuery.limit(1).maybeSingle()
    : readQuery.maybeSingle());

  if (readErr) {
    console.error("[API /api/delivery] Status read failed:", readErr.message);
    return {
      success: false,
      error: safePublicErrorMessage(new Error(`Database error: ${readErr.message}`), "Database error"),
      httpStatus: 500,
    };
  }
  if (!existing) {
    return { success: false, error: `Order ${orderId} not found`, httpStatus: 404 };
  }

  const remarks = Array.isArray(existing.remarks) ? existing.remarks : [];
  const updateBuilder = supabase.from("orders").update({
    status: normalizedStatus,
    remarks: [
      ...remarks,
      {
        event: "STATUS_CHANGE",
        from: existing.status,
        to: normalizedStatus,
        actor,
        source: "orva_dashboard",
        timestamp_utc: new Date().toISOString(),
      },
    ],
    updated_at: new Date().toISOString(),
  });
  const updateTarget =
    typeof updateBuilder.eq === "function"
      ? updateBuilder.eq("id", existing.id)
      : applyOrEquals(updateBuilder, idPairs);
  const { data: updatedRows, error: updateErr } = await updateTarget.select("id, status");

  if (updateErr) {
    console.error("[API /api/delivery] Status update failed:", updateErr.message);
    return {
      success: false,
      error: safePublicErrorMessage(new Error(`Database error: ${updateErr.message}`), "Database error"),
      httpStatus: 500,
    };
  }
  if (!updatedRows || updatedRows.length === 0) {
    return { success: false, error: `Order ${orderId} was not updated`, httpStatus: 409 };
  }

  await bestEffortPatchOrderExtra(
    supabase,
    { id: existing.id },
    {
      manual_status_override: true,
      status_source: "manual_override",
    },
  );

  await notifyMetaCapiStatusChange({
    orderId,
    previousStatus: existing.status,
    nextStatus: normalizedStatus,
  });

  return { success: true, httpStatus: 200 };
}

/**
 * Standard Order Cancellation (v2.1.0):
 * 1. Cancels parcel on Redex if it has an active tracking code
 * 2. Updates Supabase orders status to 'CANCELLED' without deleting the record
 * 3. Appends cancellation event to order remarks/timeline
 * 4. Updates deliveries table status to 'CANCELLED'
 */
async function executeOrderCancellation(orderIdOrTracking: string, reason?: string, actor?: string) {
  const target = String(orderIdOrTracking || "").trim();
  if (!target) return { success: false, error: "معرّف الطلبية أو رقم التتبع مطلوب للإلغاء" };

  const supabase = getDatabaseClient() as any;
  let trackingCode: string | null = null;
  let resolvedOrderId = target;
  let previousRemarks: any[] = [];
  let previousStatus = "PENDING";

  // 1. Find order record in Supabase
  try {
    const { data: orderRow } = await applyOrEquals(
      supabase.from("orders").select("*"),
      buildOrderIdPairs(target, [
        ["tracking_code", target],
        ["redex_tracking_code", target],
      ]),
    ).maybeSingle();

    if (orderRow) {
      resolvedOrderId = orderRow.order_id || orderRow.order_number || orderRow.id;
      trackingCode = orderRow.tracking_code || orderRow.redex_tracking_code;
      previousStatus = orderRow.status || "PENDING";
      if (Array.isArray(orderRow.remarks)) {
        previousRemarks = orderRow.remarks;
      }
    }
  } catch (findErr) {
    console.warn("[API /api/delivery] Cancellation search warning:", findErr);
  }

  if (!trackingCode && target.startsWith("EC")) {
    trackingCode = target;
  }

  // 2. Cancel on Redex if tracking is present
  let redexCancelled = false;
  let redexError: string | null = null;
  if (trackingCode) {
    try {
      const ecotrack = getEcoTrackClient();
      const cancelRes = await ecotrack.deleteOrder(trackingCode);
      redexCancelled = cancelRes.success;
      if (!cancelRes.success) {
        redexError = cancelRes.error ?? null;
      }
    } catch (courierErr: any) {
      console.warn("[API /api/delivery] Courier cancellation attempt warning:", courierErr);
      redexError = courierErr
        ? safePublicErrorMessage(courierErr, "تعذر إلغاء الطرد في Redex")
        : "تعذر إلغاء الطرد في Redex";
    }
  }

  const cancelEvent = {
    event: "ORDER_CANCELLED",
    reason: reason ?? "إلغاء الطلبية من لوحة التحكم (Admin Cancel)",
    actor: actor ?? "Admin",
    timestamp_utc: new Date().toISOString(),
    previous_status: previousStatus,
    redex_tracking_code: trackingCode,
    redex_cancelled: redexCancelled,
    redex_error: redexError,
  };

  const updatedRemarks = [...previousRemarks, cancelEvent];

  // 3. Update Supabase orders table (NEVER DELETE, keep history)
  let dbSuccess = false;
  try {
    const { data: updatedRows, error: updateErr } = await applyOrEquals(
      supabase.from("orders").update({
        status: "CANCELLED",
        remarks: updatedRemarks,
        updated_at: new Date().toISOString(),
      }),
      buildOrderIdPairs(resolvedOrderId),
    ).select("id, status");

    dbSuccess = !updateErr && Array.isArray(updatedRows) && updatedRows.length > 0;
    if (dbSuccess) {
      await notifyMetaCapiStatusChange({
        orderId: resolvedOrderId,
        previousStatus,
        nextStatus: "CANCELLED",
      });
    } else if (updateErr) {
      console.warn("[API /api/delivery] Supabase cancellation update error:", updateErr);
    } else {
      console.warn(
        "[API /api/delivery] Supabase cancellation: 0 rows modified by query. Verify RLS policies and ID:",
        resolvedOrderId,
      );
    }
  } catch (dbErr) {
    console.warn("[API /api/delivery] Supabase cancellation exception:", dbErr);
  }

  // 4. Update Supabase deliveries table
  try {
    const deliveryPairs: Array<[string, string]> = [["order_id", resolvedOrderId]];
    if (trackingCode?.trim()) {
      deliveryPairs.push(["tracking_number", trackingCode.trim()]);
    }
    await applyOrEquals(
      supabase.from("deliveries").update({
        status: "CANCELLED",
        carrier_status: "annule",
        carrier_status_ar: "ملغى لدى شركة التوصيل",
        updated_at: new Date().toISOString(),
      }),
      deliveryPairs,
    );
  } catch (_delivErr) {
    // Deliveries table may not be migrated yet
  }

  // 5. Update fallback persistent store
  const allStored = getStoredFallbackOrders();
  for (const fb of allStored) {
    if (
      fb.id === resolvedOrderId ||
      fb.orderNumber === resolvedOrderId ||
      (fb as any).redex_tracking_code === trackingCode ||
      (fb as any).tracking_code === trackingCode
    ) {
      fb.status = "CANCELLED" as any;
      fb.remarks ??= [];
      fb.remarks.push(cancelEvent);
    }
  }
  saveAllFallbackOrders(allStored);

  return {
    success: true,
    orderId: resolvedOrderId,
    trackingCode,
    redexCancelled,
    status: "cancelled",
    message: redexCancelled
      ? `تم إلغاء الطلبية #${resolvedOrderId} والشحنة لدى Redex (${trackingCode}) بنجاح.`
      : `تم إلغاء الطلبية #${resolvedOrderId} محلياً في النظام بنجاح.`,
  };
}

/** Tables whose rows reference orders.order_id with ON DELETE RESTRICT (must be cleared first). */
const ORDER_CHILD_TABLES = [
  "order_items",
  "deliveries",
  "order_timeline_events",
  "order_conversions",
  "delivery_validation_reconciliations",
  "cod_reconciliations",
];

/**
 * Hard Delete Order: removes the order and its linked rows, and cancels the parcel at the courier.
 */
async function executeOrderHardDeletion(
  orderIdOrTracking: string,
): Promise<{ success: boolean; message?: string; error?: string }> {
  const target = String(orderIdOrTracking || "").trim();
  if (!target) return { success: false, error: "Order ID is required" };

  let dbDeleted = false;
  let dbError: string | null = null;
  let supabase: any = null;
  try {
    supabase = getDatabaseClient() as any;
  } catch {
    supabase = null;
  }

  if (supabase) {
    const { data: rows } = await applyOrEquals(
      supabase.from("orders").select("id, order_id, tracking_code, redex_tracking_code"),
      buildOrderIdPairs(target),
    );
    const matches: any[] = rows ?? [];

    for (const row of matches) {
      // Cancel the parcel at the courier first so a deleted order is never shipped
      const tracking = row.tracking_code || row.redex_tracking_code;
      if (tracking) {
        try {
          await getEcoTrackClient().deleteOrder(tracking);
        } catch (err) {
          console.warn("[API /api/delivery] courier delete warning:", err);
        }
      }

      for (const table of ORDER_CHILD_TABLES) {
        const { error } = await supabase.from(table).delete().eq("order_id", row.order_id);
        if (error && !/does not exist|schema cache|could not find/i.test(error.message || "")) {
          console.warn(`[API /api/delivery] delete ${table} warning:`, error.message);
        }
      }

      const { error } = await supabase.from("orders").delete().eq("id", row.id);
      if (error) dbError = error.message;
      else dbDeleted = true;
    }
  }

  // Remove from fallback store
  const allStored = getStoredFallbackOrders();
  const filtered = allStored.filter(
    (fb) =>
      fb.id !== target &&
      fb.orderNumber !== target &&
      (fb as any).redex_tracking_code !== target &&
      (fb as any).tracking_code !== target,
  );
  const fallbackDeleted = filtered.length !== allStored.length;
  if (fallbackDeleted) saveAllFallbackOrders(filtered);

  if (dbError && !dbDeleted) {
    console.error("[API /api/delivery] Hard deletion DB error:", dbError);
    return {
      success: false,
      error: safePublicErrorMessage(
        new Error(`تعذر حذف الطلبية #${target}: ${dbError}`),
        `تعذر حذف الطلبية #${target}.`,
      ),
    };
  }
  if (!dbDeleted && !fallbackDeleted) {
    return { success: false, error: `الطلبية #${target} غير موجودة.` };
  }
  return { success: true, message: `تم حذف الطلبية #${target} نهائياً.` };
}

// ── GET HANDLER ─────────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") || "get_all_orders";

  const isAuthorized =
    (await verifyAdminSession(request)) || (action === "get_all_orders" && isLocalDevDemoAdminRequest(request));
  if (!isAuthorized) {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  // 1. Single Tracking Info & Timeline Sync (Dual-Track Status Bridge + Multi-Courier + Driver/Desk Enrichment)
  if (action === "track" || action === "get_tracking") {
    const tracking = searchParams.get("tracking")?.trim();
    const explicitCourier = searchParams.get("courier") || searchParams.get("courierId");
    if (explicitCourier?.trim().toLowerCase() === "mock" && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { success: false, error: "Mock courier provider is disabled in production" },
        { status: 400 },
      );
    }
    if (!tracking) {
      return NextResponse.json({ success: false, error: "Tracking code is required" }, { status: 400 });
    }

    let supabase: any = null;
    try {
      supabase = getDatabaseClient() as any;
    } catch {
      supabase = null;
    }

    const { courierId, orderRow } = await resolveOrderCourierContext(supabase, tracking, explicitCourier);
    if (courierId === "mock" && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { success: false, error: "Mock courier provider is disabled in production" },
        { status: 400 },
      );
    }
    const manager = getCourierProviderManager();
    const { provider, credentials } = await manager.resolveConfiguredProvider(courierId);

    let trackingInfo: any;
    if ((provider.id === "redex" || !explicitCourier) && (!provider.getDetailedTracking || courierId === "redex")) {
      const ecotrack = getEcoTrackClient(
        credentials?.token ? { courierId, baseUrl: credentials.baseUrl, token: credentials.token } : undefined,
      );
      trackingInfo = await ecotrack.getTrackingInfo(tracking, true);
    } else if (provider.getDetailedTracking) {
      trackingInfo = await provider.getDetailedTracking(tracking, credentials);
    } else {
      const basic = await provider.getTrackingStatus(tracking, credentials);
      trackingInfo = {
        success: true,
        courierId: provider.id,
        tracking,
        status: basic.status,
        statusAr: basic.description,
        activity: [],
        remarks: [],
      };
    }

    if (trackingInfo?.success && trackingInfo.status) {
      const statusCode = String(trackingInfo.status).toLowerCase();
      const mapped = mapCourierStatusRich(trackingInfo.status);
      const statusLabelAr = trackingInfo.statusAr ?? ECOTRACK_STATUS_MAP_AR[statusCode]?.label ?? mapped.labelAr;

      let returnFeeDzd: number | undefined;
      if (orderRow?.wilaya_code) {
        const retMap = await getReturnFeesByWilayaMap(courierId).catch(() => ({}) as Record<number, number>);
        if (retMap[Number(orderRow.wilaya_code)]) {
          returnFeeDzd = retMap[Number(orderRow.wilaya_code)];
        }
      }

      const bridgePatch = computeCourierStatusBridgeUpdate({
        currentStoreStatus: orderRow?.status || "shipped",
        manualStatusOverride: Boolean(orderRow?.manual_status_override),
        courierStatusRaw: trackingInfo.status,
        courierStatusAr: statusLabelAr,
        driverName: trackingInfo.driverName,
        driverPhone: trackingInfo.driverPhone,
        currentStation: trackingInfo.currentStation,
        deskInfo: trackingInfo.deskInfo,
        checkpoints: trackingInfo.activity,
        remarks: trackingInfo.remarks,
        returnFeeDzd,
        financialStatus: trackingInfo.financialStatus,
        statusSource: "courier_api",
      });

      const newDeliveryStatus =
        bridgePatch.normalized_courier_status === "delivered"
          ? "DELIVERED"
          : bridgePatch.normalized_courier_status === "returned"
            ? "RETURNED"
            : bridgePatch.normalized_courier_status === "cancelled"
              ? "CANCELLED"
              : bridgePatch.normalized_courier_status === "out_for_delivery"
                ? "OUT_FOR_DELIVERY"
                : bridgePatch.normalized_courier_status === "ready_to_ship"
                  ? "CREATED"
                  : "IN_TRANSIT";

      try {
        await supabase
          ?.from("deliveries")
          ?.update({
            status: newDeliveryStatus,
            carrier_status: statusCode,
            carrier_status_ar: statusLabelAr,
            raw_response: {
              activity: trackingInfo.activity,
              remarks: trackingInfo.remarks,
              driverName: trackingInfo.driverName,
              driverPhone: trackingInfo.driverPhone,
              deskInfo: trackingInfo.deskInfo,
              currentStation: trackingInfo.currentStation,
              financialStatus: trackingInfo.financialStatus,
              last_synced_at: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
          })
          ?.eq("tracking_number", tracking);
      } catch {
        // deliveries table fallback
      }

      if (supabase && orderRow) {
        if (bridgePatch.storeStatusChanged && bridgePatch.status) {
          try {
            await applyOrEquals(
              supabase.from("orders").update({
                status: bridgePatch.status.toUpperCase(),
                updated_at: new Date().toISOString(),
              }),
              [
                ["tracking_code", tracking],
                ["redex_tracking_code", tracking],
              ],
            );
          } catch (dbErr) {
            console.warn("[API /api/delivery] Supabase sync on tracking update:", dbErr);
          }
        }

        await bestEffortPatchOrderExtra(
          supabase,
          { id: orderRow.id },
          {
            courier_status: bridgePatch.courier_status,
            courier_status_ar: bridgePatch.courier_status_ar,
            normalized_courier_status: bridgePatch.normalized_courier_status,
            courier_location_stage: bridgePatch.courier_location_stage,
            courier_last_synced_at: bridgePatch.courier_last_synced_at,
            ...(bridgePatch.financial_status ? { financial_status: bridgePatch.financial_status } : {}),
            ...(bridgePatch.driver_name ? { driver_name: bridgePatch.driver_name } : {}),
            ...(bridgePatch.driver_phone ? { driver_phone: bridgePatch.driver_phone } : {}),
            ...(bridgePatch.current_station ? { current_station: bridgePatch.current_station } : {}),
            ...(bridgePatch.desk_info ? { desk_info: bridgePatch.desk_info } : {}),
            ...(bridgePatch.tracking_checkpoints ? { tracking_checkpoints: bridgePatch.tracking_checkpoints } : {}),
            ...(bridgePatch.courier_remarks ? { courier_remarks: bridgePatch.courier_remarks } : {}),
            ...(bridgePatch.return_fee_dzd !== undefined ? { return_fee_dzd: bridgePatch.return_fee_dzd } : {}),
          },
        );
      }

      const allStored = getStoredFallbackOrders();
      let fallbackUpdated = false;
      for (const fb of allStored) {
        if ((fb as any).redex_tracking_code === tracking || (fb as any).tracking_code === tracking) {
          if (bridgePatch.storeStatusChanged && bridgePatch.status) {
            fb.status = bridgePatch.status.toUpperCase() as any;
          }
          (fb as any).courier_status = bridgePatch.courier_status;
          (fb as any).courier_status_ar = bridgePatch.courier_status_ar;
          (fb as any).driver_name = bridgePatch.driver_name ?? (fb as any).driver_name;
          (fb as any).driver_phone = bridgePatch.driver_phone ?? (fb as any).driver_phone;
          (fb as any).current_station = bridgePatch.current_station ?? (fb as any).current_station;
          (fb as any).courier_location_stage = bridgePatch.courier_location_stage;
          fallbackUpdated = true;
        }
      }
      if (fallbackUpdated) saveAllFallbackOrders(allStored);

      return NextResponse.json({
        ...trackingInfo,
        courierId,
        statusAr: statusLabelAr,
        normalizedStatus: bridgePatch.normalized_courier_status,
        locationStage: bridgePatch.courier_location_stage,
        isSwitchable: mapped.isSwitchable,
      });
    }

    return NextResponse.json(trackingInfo);
  }

  // 2. Official PDF Label Streaming Proxy
  if (action === "label_pdf") {
    if (!(await verifyAdminSession(request))) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Admin session required to download shipping labels" },
        { status: 401 },
      );
    }

    const tracking = searchParams.get("tracking")?.trim();
    const explicitCourier = searchParams.get("courier") || searchParams.get("courierId");
    if (!tracking) {
      return NextResponse.json({ success: false, error: "Tracking code is required" }, { status: 400 });
    }

    let pdfResult: { success: boolean; buffer?: ArrayBuffer; error?: string };
    if (explicitCourier && explicitCourier !== "redex") {
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(explicitCourier);
      pdfResult = provider.getLabelPdf
        ? await provider.getLabelPdf(tracking, credentials)
        : await getEcoTrackClient().fetchLabelPdf(tracking);
    } else {
      pdfResult = await getEcoTrackClient().fetchLabelPdf(tracking);
    }

    if (!pdfResult.success || !pdfResult.buffer) {
      return NextResponse.json(
        { success: false, error: pdfResult.error ?? "Failed to retrieve PDF label from Redex" },
        { status: 502 },
      );
    }

    const safeFilenameTracking = tracking.replace(/[^A-Za-z0-9_-]/g, "") || "shipping";
    return new NextResponse(pdfResult.buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="label-${safeFilenameTracking}.pdf"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  }

  // 3. Bulk Sync Active Orders with Status Bridge (POST only — reject mutating GET with 405)
  if (action === "sync_all_active") {
    return NextResponse.json(
      { success: false, error: "Method Not Allowed: Use POST for sync_all_active" },
      { status: 405 },
    );
  }

  // 3b. Two-Way Courier Remarks History (`get/maj`)
  if (action === "get_remarks") {
    if (!(await verifyAdminSession(request))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const tracking = searchParams.get("tracking")?.trim();
    const courierId = searchParams.get("courierId") || searchParams.get("courier") || "redex";
    if (!tracking) {
      return NextResponse.json({ success: false, error: "tracking required" }, { status: 400 });
    }
    const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
    if (provider.getRemarks) {
      return NextResponse.json(await provider.getRemarks(tracking, credentials));
    }
    return NextResponse.json(await getEcoTrackClient().getRemarks(tracking));
  }

  // 3c. Pull Orders Directly From Courier (`get/orders`)
  if (action === "get_courier_orders") {
    if (!(await verifyAdminSession(request))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const courierId = searchParams.get("courierId") || searchParams.get("courier") || "redex";
    const page = Number(searchParams.get("page") || 1);
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const tracking = searchParams.get("tracking") || undefined;
    const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
    if (provider.getOrders) {
      return NextResponse.json(await provider.getOrders({ page, startDate, endDate, tracking }, credentials));
    }
    return NextResponse.json(await getEcoTrackClient().getOrders({ page, startDate, endDate, tracking }));
  }

  // 3d. Live Rate-Limit Telemetry (`Taux limite`)
  if (action === "rate_limit_status") {
    if (!(await verifyAdminSession(request))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const courierId = searchParams.get("courierId") || "redex";
    return NextResponse.json({
      success: true,
      courierId,
      snapshot: getRateLimitSnapshot(courierId),
    });
  }

  // 4. Test Connection with Redex
  if (action === "test_connection") {
    if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const ecotrack = getEcoTrackClient();
    const result = await ecotrack.testConnection();
    return NextResponse.json(result);
  }

  // 5. Platform Data: Get Communes
  if (action === "get_communes") {
    const wilayaId = searchParams.get("wilaya_id") ? parseInt(searchParams.get("wilaya_id")!, 10) : undefined;
    const ecotrack = getEcoTrackClient();
    const communes = await ecotrack.getCommunes(wilayaId);
    return NextResponse.json({ success: true, data: communes, total: communes.length });
  }

  // 6. Platform Data: Get Fees
  if (action === "get_fees") {
    const ecotrack = getEcoTrackClient();
    const feesResult = await ecotrack.getFees();
    return NextResponse.json(feesResult);
  }

  // 7. Platform Data: Get Desks
  if (action === "get_desks") {
    const ecotrack = getEcoTrackClient();
    const desksResult = await ecotrack.getDesks();
    return NextResponse.json(desksResult);
  }

  // 8. Platform Data: Get Wilayas
  if (action === "get_wilayas") {
    const ecotrack = getEcoTrackClient();
    const wilayasResult = await ecotrack.getWilayas();
    return NextResponse.json(wilayasResult);
  }

  // 9. Platform Data: Get Products List
  if (action === "get_products") {
    if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const page = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;
    const ecotrack = getEcoTrackClient();
    const productsResult = await ecotrack.getProducts(page);
    return NextResponse.json(productsResult);
  }

  // 10. Fetch all orders (Supabase + Deliveries + Fallback)
  if (action === "get_all_orders") {
    if (!(await verifyAdminSession(request)) && !isLocalDevDemoAdminRequest(request)) {
      return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
    }
    const combinedOrders: any[] = [];
    const seenIds = new Set<string>();
    let supabaseSuccess = false;

    // 1. Fetch from Supabase
    try {
      const supabase = getDatabaseClient() as any;
      const { data: dbOrders, error } = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(dbOrders)) {
        supabaseSuccess = true;

        // Fetch deliveries & customer risk profiles once to enrich orders with live customer history
        const deliveriesMap = new Map<string, any>();
        const customerProfilesMap = new Map<
          string,
          { trustStatus: string; deliveredCount: number; returnedCount: number; cancelledCount: number }
        >();
        try {
          const [{ data: delivRows }, { data: profRows }] = await Promise.all([
            supabase.from("deliveries").select("*"),
            supabase
              .from("customer_risk_profiles")
              .select("phone_normalized, trust_status, delivered_count, returned_count, cancelled_count"),
          ]);
          if (Array.isArray(delivRows)) {
            for (const d of delivRows) {
              if (d.order_id) deliveriesMap.set(String(d.order_id), d);
              if (d.tracking_number) deliveriesMap.set(String(d.tracking_number), d);
            }
          }
          if (Array.isArray(profRows)) {
            for (const p of profRows) {
              const pPhone = normalizeAlgerianPhone(String(p.phone_normalized ?? ""));
              if (pPhone) {
                customerProfilesMap.set(pPhone, {
                  trustStatus: String(p.trust_status ?? "NEUTRAL"),
                  deliveredCount: Number(p.delivered_count ?? 0) || 0,
                  returnedCount: Number(p.returned_count ?? 0) || 0,
                  cancelledCount: Number(p.cancelled_count ?? 0) || 0,
                });
              }
            }
          }
        } catch {
          // optional pre-migration tables
        }

        for (const row of dbOrders) {
          const id = row.order_id || row.order_number || row.id;
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          const deliveryTypeLabel =
            row.delivery_type ||
            (row.delivery_method === "STOP_DESK" ? "استلام من المكتب (Stop Desk)" : "توصيل للمنزل");

          const resolvedProductName =
            row.product_name ||
            row.metadata?.productName ||
            (row.metadata?.packId
              ? row.metadata.packId === "PACK1"
                ? "باك منفاخ تويوتا وطقم المفاتيح"
                : row.metadata.packId === "PACK2"
                  ? "باك ماكينة كراون CROWN 20V الأصلية"
                  : row.metadata.packId === "PACK3"
                    ? "باك الأشغال الشاقة CROWN و Starcle Pro"
                    : `Pack ${row.metadata.packId.replace("PACK", "")}`
              : "Pack ORVA");

          const resolvedTracking = row.redex_tracking_id || row.tracking_code || row.redex_tracking_code || null;
          const attrMeta =
            row.metadata && typeof row.metadata === "object" && row.metadata.attribution
              ? row.metadata.attribution
              : {};
          const deliveryInfo = deliveriesMap.get(id) || (resolvedTracking ? deliveriesMap.get(resolvedTracking) : null);

          // Operational status only
          const opStatus = (row.status || "pending").toLowerCase();
          const rowMetaObj =
            row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {};
          const metaRiskObj =
            rowMetaObj.risk && typeof rowMetaObj.risk === "object" && !Array.isArray(rowMetaObj.risk)
              ? rowMetaObj.risk
              : {};
          const metaWilayaRiskObj =
            rowMetaObj.wilayaRisk && typeof rowMetaObj.wilayaRisk === "object" && !Array.isArray(rowMetaObj.wilayaRisk)
              ? rowMetaObj.wilayaRisk
              : {};

          const resolvedIsSpam =
            row.is_spam === true ||
            row.is_spam === 1 ||
            metaRiskObj.isSpam === true ||
            String(row.risk_decision || "").toUpperCase() === "SPAM" ||
            String(row.risk_decision || "").toUpperCase() === "BLOCK";
          const resolvedRiskReasons = Array.isArray(row.risk_reasons)
            ? row.risk_reasons
            : Array.isArray(metaRiskObj.reasons)
              ? metaRiskObj.reasons
              : Array.isArray(metaWilayaRiskObj.riskReasons)
                ? metaWilayaRiskObj.riskReasons
                : [];
          const resolvedWilayaWarning = Boolean(
            row.wilaya_warning ?? metaRiskObj.wilayaWarning ?? metaWilayaRiskObj.warningTriggered ?? false,
          );
          const resolvedWilayaRate =
            row.wilaya_delivery_rate != null
              ? Number(row.wilaya_delivery_rate)
              : metaRiskObj.wilayaDeliveryRate != null
                ? Number(metaRiskObj.wilayaDeliveryRate)
                : metaWilayaRiskObj.warningTriggered && metaWilayaRiskObj.deliveryRatePct != null
                  ? Number(metaWilayaRiskObj.deliveryRatePct)
                  : null;

          combinedOrders.push({
            orderId: id,
            storeId: row.store_id || "orvastore",
            fullName: row.full_name || row.customer_name || "—",
            phone: row.phone || row.customer_phone || "",
            wilaya: row.wilaya || formatWilayaLabel(row.wilaya_code, row.wilaya_name || row.delivery_wilaya),
            commune: row.commune || row.commune_name || row.delivery_commune || "—",
            deliveryType: deliveryTypeLabel,
            deliveryTime: row.delivery_time || "24 - 48 H",
            quantity: row.quantity || 1,
            productName: resolvedProductName,
            priceNum: Number(row.price_num || row.unit_price || row.subtotal || 4950),
            productTotal: row.product_total
              ? String(row.product_total)
              : row.subtotal
                ? `${Number(row.subtotal)} د.ج`
                : undefined,
            subtotal: row.subtotal != null ? Number(row.subtotal) : undefined,
            deliveryFee: row.delivery_fee != null ? Number(row.delivery_fee) : undefined,
            totalPayable:
              row.total_payable != null ? Number(row.total_payable) : row.total != null ? Number(row.total) : undefined,
            shippingFee: row.shipping_fee ? String(row.shipping_fee) : `${Number(row.delivery_fee || 500)} د.ج`,
            grandTotal: row.grand_total
              ? String(row.grand_total)
              : `${Number(row.total_payable || row.total_price || row.total || 5450)} د.ج`,
            status: opStatus,
            in_redex: Boolean(row.in_redex) || Boolean(resolvedTracking),
            redex_tracking_id: resolvedTracking,
            redex_tracking_code: resolvedTracking,
            tracking_code: resolvedTracking,
            tracking_number: resolvedTracking,
            fb_campaign_id: row.fb_campaign_id || attrMeta.fb_campaign_id || null,
            fb_adset_id: row.fb_adset_id || attrMeta.fb_adset_id || null,
            fb_ad_id: row.fb_ad_id || attrMeta.fb_ad_id || null,
            fbclid: row.fbclid || attrMeta.fbclid || null,
            utm_campaign: row.utm_campaign || attrMeta.utm_campaign || null,
            attribution_source: row.attribution_source || attrMeta.attribution_source || "direct",
            carrier_status: deliveryInfo?.carrier_status || (resolvedTracking ? "prete_a_expedier" : null),
            carrier_status_ar: deliveryInfo?.carrier_status_ar || (resolvedTracking ? "جاهز للإرسال" : null),
            is_spam: resolvedIsSpam,
            ...(() => {
              const rawScore = Number(row.risk_score ?? metaRiskObj.score ?? 0) || 0;
              const rawLevel = String(row.risk_level ?? metaRiskObj.level ?? "LOW");
              const rawDecision = String(row.risk_decision ?? metaRiskObj.decision ?? "ALLOW");
              const phoneNorm = normalizeAlgerianPhone(String(row.phone ?? row.customer_phone ?? ""));
              const prof = phoneNorm ? customerProfilesMap.get(phoneNorm) : undefined;
              const strength = computeOrderStrength({
                riskScore: rawScore,
                riskLevel: rawLevel,
                riskDecision: rawDecision,
                riskReasons: resolvedRiskReasons,
                status: opStatus,
                isSpam: resolvedIsSpam,
                wilayaWarning: resolvedWilayaWarning,
                customerDeliveredCount: prof?.deliveredCount ?? 0,
                customerReturnedCount: prof?.returnedCount ?? 0,
                customerCancelledCount: prof?.cancelledCount ?? 0,
                customerTrustStatus: prof?.trustStatus ?? "NEUTRAL",
              });
              return {
                risk_score: strength.effectiveRiskScore,
                risk_level: rawLevel,
                risk_decision: rawDecision,
                risk_reasons: strength.reasons,
                customer_trust_status: prof?.trustStatus ?? "NEUTRAL",
                customer_delivered_count: prof?.deliveredCount ?? 0,
                customer_returned_count: prof?.returnedCount ?? 0,
                customer_cancelled_count: prof?.cancelledCount ?? 0,
                strength_bars: strength.bars,
                strength_label_ar: strength.labelAr,
              };
            })(),
            wilaya_warning: resolvedWilayaWarning,
            wilaya_delivery_rate: resolvedWilayaRate,
            ai_risk_verdict: row.ai_risk_verdict || metaRiskObj.aiRiskVerdict || null,
            delivery_verified_at: row.delivery_verified_at || null,
            created_at: row.created_at || new Date().toISOString(),
            metadata: rowMetaObj,
            remarks:
              Array.isArray(row.remarks) && row.remarks.length > 0
                ? row.remarks
                : Array.isArray(row.metadata?.conversionLog)
                  ? row.metadata.conversionLog
                  : row.metadata?.conversionLog
                    ? [row.metadata.conversionLog]
                    : [],
          });
        }
      }
    } catch (err) {
      console.warn("[API /api/delivery] Supabase read error (using fallbacks):", err);
    }

    // 2. Fetch from Fallback Persistent Orders Store
    const fallbackOrders = getStoredFallbackOrders();
    for (const fb of fallbackOrders) {
      const id = fb.orderNumber || fb.id;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const resolvedTracking =
        (fb as any).redexTrackingId ||
        (fb as any).redex_tracking_id ||
        (fb as any).redex_tracking_code ||
        (fb as any).tracking_code ||
        null;

      const fbAny = fb as Record<string, any>;
      const fbMeta =
        fbAny.metadata && typeof fbAny.metadata === "object" && !Array.isArray(fbAny.metadata) ? fbAny.metadata : {};
      const fbMetaRisk =
        fbMeta.risk && typeof fbMeta.risk === "object" && !Array.isArray(fbMeta.risk) ? fbMeta.risk : {};
      const resolvedFbIsSpam = Boolean(
        fbAny.isSpam === true ||
          fbAny.is_spam === true ||
          fbAny.is_spam === 1 ||
          fbMetaRisk.isSpam === true ||
          String(fbAny.riskDecision ?? fbAny.risk_decision ?? "").toUpperCase() === "SPAM" ||
          String(fbAny.riskDecision ?? fbAny.risk_decision ?? "").toUpperCase() === "BLOCK",
      );

      combinedOrders.push({
        orderId: id,
        storeId: fbAny.storeId || "orvastore",
        fullName: fb.customerName || "—",
        phone: fb.customerPhone || "",
        wilaya: formatWilayaLabel(fb.wilayaCode, fb.wilayaName),
        commune: fb.communeName || "—",
        deliveryType: fb.deliveryType === "STOP_DESK" ? "استلام من المكتب (Stop Desk)" : "توصيل للمنزل",
        deliveryTime: "24 - 48 H",
        quantity: Number(fbAny.quantity || 1),
        productName: fb.productName || "Pack ORVA",
        productTotal: `${fb.productPrice || 4950} د.ج`,
        subtotal: Number(fb.productPrice || 4950),
        deliveryFee: Number(fb.shippingFee || 0),
        totalPayable: Number(fb.totalPayable || 0),
        priceNum: fb.productPrice || 4950,
        shippingFee: `${fb.shippingFee || 500} د.ج`,
        grandTotal: `${fb.totalPayable} د.ج`,
        status: (fb.status || "pending").toLowerCase(),
        in_redex: Boolean(fbAny.in_redex) || Boolean(resolvedTracking),
        redex_tracking_id: resolvedTracking,
        redex_tracking_code: resolvedTracking,
        tracking_code: resolvedTracking,
        tracking_number: resolvedTracking,
        fb_campaign_id: fb.fbCampaignId ?? null,
        fb_adset_id: fb.fbAdsetId ?? null,
        fb_ad_id: fb.fbAdId ?? null,
        fbclid: fb.fbclid ?? null,
        utm_campaign: fb.utmCampaign ?? null,
        attribution_source: fb.attributionSource ?? "direct",
        carrier_status: resolvedTracking ? "prete_a_expedier" : null,
        carrier_status_ar: resolvedTracking ? "جاهز للإرسال" : null,
        is_spam: resolvedFbIsSpam,
        risk_score: Number(fbAny.riskScore ?? fbAny.risk_score ?? fbMetaRisk.score ?? 0) || 0,
        risk_level: String(fbAny.riskLevel ?? fbAny.risk_level ?? fbMetaRisk.level ?? "LOW"),
        risk_decision: String(fbAny.riskDecision ?? fbAny.risk_decision ?? fbMetaRisk.decision ?? "ALLOW"),
        risk_reasons: Array.isArray(fbAny.riskReasons ?? fbAny.risk_reasons)
          ? (fbAny.riskReasons ?? fbAny.risk_reasons)
          : [],
        wilaya_warning: Boolean(fbAny.wilayaWarning ?? fbAny.wilaya_warning ?? fbMetaRisk.wilayaWarning ?? false),
        wilaya_delivery_rate:
          fbAny.wilayaDeliveryRate != null
            ? Number(fbAny.wilayaDeliveryRate)
            : fbAny.wilaya_delivery_rate != null
              ? Number(fbAny.wilaya_delivery_rate)
              : null,
        created_at: fb.createdAt,
        metadata: fbMeta,
        remarks: fb.remarks ?? [],
      });
    }

    // 3. ZERO MOCK DATA IN PRODUCTION:
    // Only inject default mock orders in local development when database is completely empty and no fallback orders exist
    if (process.env.NODE_ENV === "development" && combinedOrders.length === 0 && !supabaseSuccess) {
      for (const mock of DEFAULT_MOCK_ORDERS) {
        const id = String(mock.orderId ?? mock.id);
        if (!seenIds.has(id)) {
          seenIds.add(id);
          const mockAny = mock as unknown as Record<string, unknown>;
          combinedOrders.push({
            ...mock,
            is_spam: Boolean(mockAny.is_spam === true || mockAny.isSpam === true),
          });
        }
      }
    }

    const scope = (searchParams.get("scope") || "active").toLowerCase();
    const isArchived = (order: { metadata?: unknown; conversionArchived?: boolean }) => {
      const meta =
        order.metadata && typeof order.metadata === "object" ? (order.metadata as Record<string, unknown>) : {};
      return Boolean(order.conversionArchived ?? meta.conversionArchived);
    };
    const scopedOrders =
      scope === "all"
        ? combinedOrders
        : scope === "converted"
          ? combinedOrders.filter((o) => isArchived(o))
          : scope === "spams"
            ? combinedOrders.filter((o) => Boolean(o.is_spam || o.isSpam))
            : combinedOrders.filter((o) => !o.is_spam && !o.isSpam && !isArchived(o));

    return NextResponse.json({
      success: true,
      data: scopedOrders,
      total: scopedOrders.length,
    });
  }

  return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
}

// ── IN-MEMORY CONCURRENCY LOCKS (Layer 1 Protection) ───────────────────────
interface ValidationMemoryLock {
  leaseId: string;
  expiresAt: number;
  actor: string;
}

const globalValidationLocks = globalThis as { __validationMemoryLocks?: Map<string, ValidationMemoryLock> };
globalValidationLocks.__validationMemoryLocks ??= new Map();
const memoryLockMap = globalValidationLocks.__validationMemoryLocks;

// ── POST HANDLER ────────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const adminSession =
    (await getVerifiedAdminSession(request)) ??
    (isLocalDevDemoAdminRequest(request)
      ? {
          sub: "admin" as const,
          role: "admin" as const,
          sid: "dev-demo-session",
          iat: Date.now(),
          exp: Date.now() + 3600_000,
        }
      : null);
  if (!adminSession?.sid) {
    return NextResponse.json(
      { success: false, error: "Unauthorized: Valid admin session with session identifier required" },
      { status: 401 },
    );
  }
  if (adminSession.role !== "admin") {
    return NextResponse.json({ success: false, error: "Forbidden: Admin role required" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);

  try {
    const body = await request.json().catch(() => ({}));
    const action = searchParams.get("action") || body.action;

    if (action === "sync_all_active") {
      const requestedCourier =
        typeof body.courierId === "string" ? body.courierId : (searchParams.get("courierId") ?? undefined);
      return await executeSyncAllActiveOrders(requestedCourier);
    }

    // Update Status
    if (action === "update_status") {
      const { orderId, status } = body;
      if (!orderId || !status) {
        return NextResponse.json({ success: false, error: "orderId and status required" }, { status: 400 });
      }

      const normalizedStatus = String(status).toUpperCase();
      if (!ORVA_MANUAL_STATUSES.has(normalizedStatus)) {
        return NextResponse.json(
          {
            success: false,
            error: `Status '${status}' cannot be set manually. Allowed: pending, confirmed, cancelled, delivered, returned.`,
          },
          { status: 400 },
        );
      }

      const actorLabel = `admin:${String(adminSession.sid).slice(0, 8)}`;
      const result = await updateOrvaOrderStatus(String(orderId), normalizedStatus, actorLabel);
      if (!result.success) {
        return NextResponse.json({ success: false, error: result.error }, { status: result.httpStatus });
      }

      return NextResponse.json({
        success: true,
        orderId,
        status: normalizedStatus.toLowerCase(),
        message: "Order status updated successfully",
      });
    }

    if (action === "update_customer_name") {
      const rawOrderId = body.orderId ?? body.order_id ?? body.orderNumber ?? body.id;
      const cleanName = parseStrictCustomerName(body.customerName ?? body.newCustomerName ?? body.fullName);
      const cleanReason =
        typeof body.reason === "string" && body.reason.trim().length > 0
          ? body.reason.replace(/\s+/g, " ").trim().slice(0, 200)
          : "تعديل اسم الزبون بناءً على طلبه";

      if (!rawOrderId || !String(rawOrderId).trim() || !cleanName) {
        return NextResponse.json(
          {
            success: false,
            error: "رقم الطلبية واسم الزبون الصحيح (حرفان على الأقل بدون رموز غير صالحة) مطلوبان.",
          },
          { status: 400 },
        );
      }

      const cleanOrderId = String(rawOrderId).trim();
      const actorLabel = `admin:${String(adminSession.sid).slice(0, 8)}`;

      return await withOrderMutationLock(cleanOrderId, async () => {
        const timestamp = new Date().toISOString();
        let supabase: any = null;
        try {
          supabase = getDatabaseClient() as any;
        } catch {
          supabase = null;
        }

        let updatedInSupabase = false;
        let previousName = "—";
        let canonicalOrderId = cleanOrderId;
        let linkedCustomerUpdated = false;

        if (supabase) {
          const idPairs = buildOrderIdPairs(cleanOrderId);
          for (let attempt = 0; attempt < 3; attempt++) {
            const { data: existing, error: readError } = await applyOrEquals(
              supabase
                .from("orders")
                .select(
                  "id, order_id, order_number, customer_id, customer_name, full_name, status, in_redex, tracking_code, redex_tracking_code, metadata, remarks, updated_at",
                ),
              idPairs,
            )
              .limit(1)
              .maybeSingle();

            if (readError) throw readError;
            if (!existing) break;

            canonicalOrderId = existing.order_id || existing.order_number || cleanOrderId;
            previousName = String(existing.full_name || existing.customer_name || "—").trim() || "—";

            const metadata =
              existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
                ? { ...existing.metadata }
                : {};
            const prevHistory = Array.isArray(metadata.customerNameHistory) ? metadata.customerNameHistory : [];
            const historyEntry = {
              previousName,
              newName: cleanName,
              reason: cleanReason,
              actor: actorLabel,
              timestamp_utc: timestamp,
            };
            metadata.customerNameOverride = historyEntry;
            metadata.customerNameHistory = [...prevHistory, historyEntry];

            const remarks = Array.isArray(existing.remarks) ? existing.remarks : [];
            const updatePayload = {
              customer_name: cleanName,
              full_name: cleanName,
              metadata,
              remarks: [
                ...remarks,
                {
                  event: "CUSTOMER_NAME_UPDATED",
                  previousName,
                  newName: cleanName,
                  reason: cleanReason,
                  actor: actorLabel,
                  timestamp_utc: timestamp,
                },
              ],
              updated_at: timestamp,
            };

            let updateQuery = supabase.from("orders").update(updatePayload).eq("id", existing.id);

            if (typeof existing.updated_at === "string" && existing.updated_at.length > 0) {
              updateQuery = updateQuery.eq("updated_at", existing.updated_at);
            }

            const { data: updatedRows, error: updateError } = await updateQuery.select("id, customer_name, full_name");
            if (updateError) throw updateError;

            if (Array.isArray(updatedRows) && updatedRows.length > 0) {
              updatedInSupabase = true;

              // Referential integrity sync: safely update linked customers row if customer_id exists
              if (existing.customer_id && UUID_PATTERN.test(String(existing.customer_id))) {
                try {
                  const { data: custRows, error: custErr } = await supabase
                    .from("customers")
                    .update({ name: cleanName, updated_at: timestamp })
                    .eq("id", existing.customer_id)
                    .select("id");
                  if (!custErr && Array.isArray(custRows) && custRows.length > 0) {
                    linkedCustomerUpdated = true;
                  }
                } catch {
                  // Non-fatal if customer row is restricted or absent
                }
              }

              // Record non-blocking timeline event if order_id exists
              if (existing.order_id) {
                try {
                  await supabase.from("order_timeline_events").insert({
                    order_id: existing.order_id,
                    event_type: "CUSTOMER_NAME_UPDATED",
                    title: "تغيير اسم الزبون",
                    description: `تم تغيير اسم الزبون من "${previousName}" إلى "${cleanName}" (${cleanReason})`,
                    actor: actorLabel,
                    metadata: historyEntry,
                  });
                } catch {
                  // Ignore timeline table errors in lightweight test schemas
                }
              }
              break;
            }
          }
        }

        // Also mirror in fallback persistent store if present
        let updatedInFallback = false;
        try {
          const allStored = getStoredFallbackOrders();
          for (const fb of allStored) {
            if (
              fb.id === cleanOrderId ||
              fb.orderNumber === cleanOrderId ||
              fb.id === canonicalOrderId ||
              fb.orderNumber === canonicalOrderId
            ) {
              if (previousName === "—" && fb.customerName) previousName = fb.customerName;
              fb.customerName = cleanName;
              (fb as any).fullName = cleanName;
              (fb as any).full_name = cleanName;
              (fb as any).customer_name = cleanName;
              const fbRemarks = Array.isArray(fb.remarks) ? fb.remarks : [];
              fb.remarks = [
                ...fbRemarks,
                {
                  event: "CUSTOMER_NAME_UPDATED",
                  previousName,
                  newName: cleanName,
                  reason: cleanReason,
                  actor: actorLabel,
                  timestamp_utc: timestamp,
                },
              ];
              updatedInFallback = true;
            }
          }
          if (updatedInFallback) {
            saveAllFallbackOrders(allStored);
          }
        } catch {
          // Ignore fallback write issues
        }

        if (!updatedInSupabase && !updatedInFallback) {
          return NextResponse.json({ success: false, error: "الطلبية غير موجودة." }, { status: 404 });
        }

        return NextResponse.json({
          success: true,
          orderId: canonicalOrderId,
          previousName,
          customerName: cleanName,
          reason: cleanReason,
          linkedCustomerUpdated,
          updatedAt: timestamp,
          message: "تم تحديث اسم الزبون بنجاح في الطلبية والسجلات المرتبطة.",
        });
      });
    }

    if (action === "update_order_contact") {
      const rawOrderId = String(body.orderId ?? body.order_id ?? body.orderNumber ?? body.id ?? "").trim();
      if (!rawOrderId) {
        return NextResponse.json({ success: false, error: "معرّف الطلبية مطلوب." }, { status: 400 });
      }
      return await withOrderMutationLock(rawOrderId, async () => {
        const res = await updateOrderContactAndDetails({
          orderId: rawOrderId,
          customerName: typeof body.customerName === "string" ? body.customerName : undefined,
          phone: typeof body.phone === "string" ? body.phone : undefined,
          phone2: body.phone2 === null || typeof body.phone2 === "string" ? body.phone2 : undefined,
          commune: typeof body.commune === "string" ? body.commune : undefined,
          deliveryAddress:
            body.deliveryAddress === null || typeof body.deliveryAddress === "string"
              ? body.deliveryAddress
              : undefined,
          deliveryType: typeof body.deliveryType === "string" ? body.deliveryType : undefined,
          adminNote: typeof body.adminNote === "string" ? body.adminNote : undefined,
          actor: `admin:${String(adminSession?.sid ?? "local").slice(0, 8)}`,
          syncCourier: body.syncCourier !== false,
        });
        return NextResponse.json(res, { status: res.success ? 200 : (res.httpStatus ?? 400) });
      });
    }

    if (action === "apply_discount") {
      const { orderId, discountDzd } = body;
      const discount = parseStrictDiscountDzd(discountDzd);
      if (!orderId || !String(orderId).trim() || discount === null) {
        return NextResponse.json({ success: false, error: "رقم الطلبية والخصم الصحيح مطلوبان." }, { status: 400 });
      }
      const cleanOrderId = String(orderId).trim();
      return await withOrderMutationLock(cleanOrderId, async () => {
        const supabase = getDatabaseClient() as any;
        const idPairs = buildOrderIdPairs(cleanOrderId);

        for (let attempt = 0; attempt < 3; attempt++) {
          const { data: existing, error: readError } = await applyOrEquals(
            supabase
              .from("orders")
              .select(
                "id, order_id, order_number, status, in_redex, tracking_code, redex_tracking_code, redex_tracking_id, total, total_payable, grand_total, metadata, remarks, updated_at",
              ),
            idPairs,
          )
            .limit(1)
            .maybeSingle();
          if (readError) throw readError;
          if (!existing) {
            return NextResponse.json({ success: false, error: "الطلبية غير موجودة." }, { status: 404 });
          }
          if (
            existing.in_redex ||
            existing.tracking_code ||
            existing.redex_tracking_code ||
            existing.redex_tracking_id
          ) {
            return NextResponse.json(
              {
                success: false,
                error: "تم تسجيل هذه الطلبية لدى شركة التوصيل. حدّث مبلغ التحصيل لدى شركة التوصيل أولاً.",
              },
              { status: 409 },
            );
          }

          const metadata =
            existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
              ? { ...existing.metadata }
              : {};
          const previousDiscount =
            metadata.orderDiscount && typeof metadata.orderDiscount === "object" ? metadata.orderDiscount : null;
          const amount = (value: unknown) => Number(String(value ?? "").replace(/[^\d.-]/g, "")) || 0;
          const originalTotal =
            amount(previousDiscount?.originalTotalDzd) ||
            amount(existing.total_payable) ||
            amount(existing.total) ||
            amount(existing.grand_total);
          if (originalTotal < 1 || discount >= originalTotal) {
            return NextResponse.json(
              { success: false, error: "يجب أن يكون الخصم أقل من المبلغ الإجمالي للطلبية." },
              { status: 400 },
            );
          }

          const finalTotal = originalTotal - discount;
          if (discount === 0) delete metadata.orderDiscount;
          else
            metadata.orderDiscount = {
              amountDzd: discount,
              originalTotalDzd: originalTotal,
              finalTotalDzd: finalTotal,
            };

          const timestamp = new Date().toISOString();
          const remarks = Array.isArray(existing.remarks) ? existing.remarks : [];
          const update = {
            total: finalTotal,
            total_payable: finalTotal,
            grand_total: `${finalTotal} د.ج`,
            metadata,
            remarks: [
              ...remarks,
              {
                event: "ORDER_DISCOUNT",
                originalTotalDzd: originalTotal,
                discountDzd: discount,
                finalTotalDzd: finalTotal,
                actor: `admin:${String(adminSession.sid).slice(0, 8)}`,
                timestamp_utc: timestamp,
              },
            ],
            updated_at: timestamp,
          };

          let updateQuery = supabase
            .from("orders")
            .update(update)
            .eq("id", existing.id)
            .or("in_redex.eq.false,in_redex.is.null")
            .is("tracking_code", null)
            .is("redex_tracking_code", null)
            .is("redex_tracking_id", null);

          if (typeof existing.updated_at === "string" && existing.updated_at.length > 0) {
            updateQuery = updateQuery.eq("updated_at", existing.updated_at);
          }

          const { data: updatedRows, error: updateError } = await updateQuery.select("id");
          if (updateError) throw updateError;
          if (Array.isArray(updatedRows) && updatedRows.length > 0) {
            return NextResponse.json({
              success: true,
              orderId: cleanOrderId,
              discountDzd: discount,
              originalTotalDzd: originalTotal,
              finalTotalDzd: finalTotal,
            });
          }
        }

        // Re-check final courier state after conflict retries
        const { data: latest } = await applyOrEquals(
          supabase.from("orders").select("in_redex, tracking_code, redex_tracking_code, redex_tracking_id"),
          idPairs,
        )
          .limit(1)
          .maybeSingle();
        if (
          latest &&
          (latest.in_redex || latest.tracking_code || latest.redex_tracking_code || latest.redex_tracking_id)
        ) {
          return NextResponse.json(
            { success: false, error: "تم تسجيل هذه الطلبية لدى شركة التوصيل. حدّث مبلغ التحصيل لدى شركة التوصيل أولاً." },
            { status: 409 },
          );
        }
        return NextResponse.json(
          { success: false, error: "تعارض تحديث متزامن على الطلبية، يرجى إعادة المحاولة." },
          { status: 409 },
        );
      });
    }

    if (action === "update_order_items") {
      const orderId = body.orderId || body.orderNumber || body.id;
      if (!orderId || !String(orderId).trim()) {
        return NextResponse.json({ success: false, error: "رقم الطلبية مطلوب." }, { status: 400 });
      }
      let summary: ReturnType<typeof normalizeOrderItemsPayload>;
      try {
        summary = normalizeOrderItemsPayload(body.items);
      } catch (valErr) {
        return NextResponse.json(
          { success: false, error: safePublicErrorMessage(valErr, "بيانات المنتجات غير صالحة.") },
          { status: 400 },
        );
      }

      const cleanOrderId = String(orderId).trim();
      const actorLabel = `admin:${String(adminSession.sid).slice(0, 8)}`;

      return await withOrderMutationLock(cleanOrderId, async () => {
        const timestamp = new Date().toISOString();
        let supabase: any = null;
        try {
          supabase = getDatabaseClient() as any;
        } catch {
          supabase = null;
        }

        const amount = (value: unknown) => Number(String(value ?? "").replace(/[^\d.-]/g, "")) || 0;
        let canonicalOrderId = cleanOrderId;
        let updatedResult: any = null;

        if (supabase) {
          const idPairs = buildOrderIdPairs(cleanOrderId);
          for (let attempt = 0; attempt < 3; attempt++) {
            const { data: existing, error: readError } = await applyOrEquals(
              supabase
                .from("orders")
                .select(
                  "id, order_id, order_number, status, in_redex, tracking_code, redex_tracking_code, redex_tracking_id, delivery_fee, shipping_fee, metadata, remarks, updated_at",
                ),
              idPairs,
            )
              .limit(1)
              .maybeSingle();

            if (readError) throw readError;
            if (!existing) break;

            if (
              existing.in_redex ||
              existing.tracking_code ||
              existing.redex_tracking_code ||
              existing.redex_tracking_id
            ) {
              return NextResponse.json(
                {
                  success: false,
                  error: "تم تسجيل هذه الطلبية لدى شركة التوصيل. لا يمكن تعديل منتجاتها بعد إنشاء البوليصة.",
                },
                { status: 409 },
              );
            }

            canonicalOrderId = existing.order_id || existing.order_number || cleanOrderId;
            const shippingFeeDzd = amount(existing.delivery_fee) || amount(existing.shipping_fee) || 0;
            const metadata =
              existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
                ? { ...existing.metadata }
                : {};
            const prevDiscount = Number(metadata.orderDiscount?.amountDzd) || 0;
            const totals = recalculateOrderTotalsWithItems({
              subtotalDzd: summary.subtotalDzd,
              shippingFeeDzd,
              discountDzd: prevDiscount,
            });

            metadata.orderItems = summary.items;
            if (summary.items[0]?.packId) metadata.packId = summary.items[0].packId;
            metadata.productName = summary.productName;
            if (totals.discountDzd > 0) {
              metadata.orderDiscount = {
                amountDzd: totals.discountDzd,
                originalTotalDzd: totals.originalTotalDzd,
                finalTotalDzd: totals.finalTotalDzd,
              };
            } else {
              delete metadata.orderDiscount;
            }

            const remarks = Array.isArray(existing.remarks) ? existing.remarks : [];
            const updatePayload = {
              product_name: summary.productName,
              product_title: summary.productName,
              quantity: summary.totalQuantity,
              subtotal: totals.subtotalDzd,
              product_total: `${totals.subtotalDzd} د.ج`,
              unit_price: summary.items.length === 1 ? summary.items[0].unitPrice : totals.subtotalDzd,
              total_price: totals.finalTotalDzd,
              price_num: totals.finalTotalDzd,
              total: totals.finalTotalDzd,
              total_payable: totals.finalTotalDzd,
              grand_total: `${totals.finalTotalDzd} د.ج`,
              metadata,
              remarks: [
                ...remarks,
                {
                  event: "ORDER_ITEMS_UPDATED",
                  items: summary.items,
                  subtotalDzd: totals.subtotalDzd,
                  finalTotalDzd: totals.finalTotalDzd,
                  actor: actorLabel,
                  timestamp_utc: timestamp,
                },
              ],
              updated_at: timestamp,
            };

            let updateQuery = supabase
              .from("orders")
              .update(updatePayload)
              .eq("id", existing.id)
              .or("in_redex.eq.false,in_redex.is.null")
              .is("tracking_code", null)
              .is("redex_tracking_code", null);

            if (typeof existing.updated_at === "string" && existing.updated_at.length > 0) {
              updateQuery = updateQuery.eq("updated_at", existing.updated_at);
            }

            const { data: updatedRows, error: updateError } = await updateQuery.select("id");
            if (updateError) throw updateError;
            if (Array.isArray(updatedRows) && updatedRows.length > 0) {
              try {
                const orderItemsKey = existing.order_id || canonicalOrderId;
                await supabase.from("order_items").delete().eq("order_id", orderItemsKey);
                const rowsToInsert = summary.items.map((item) => {
                  const packUpper = String(item.packId || "")
                    .toUpperCase()
                    .trim();
                  const validPack = ["PACK1", "PACK2", "PACK3"].includes(packUpper) ? packUpper : null;
                  return {
                    order_id: orderItemsKey,
                    product_id: item.productId && UUID_PATTERN.test(item.productId) ? item.productId : null,
                    variant_id: null,
                    pack_id: validPack,
                    product_name: item.productName,
                    product_name_snapshot: item.productName,
                    variant_label_snapshot: item.packId || item.sku || null,
                    unit_price: item.unitPrice,
                    quantity: item.quantity,
                    line_total: item.lineTotal,
                  };
                });
                await supabase.from("order_items").insert(rowsToInsert);
              } catch {
                // Ignore optional order_items schema errors
              }
              try {
                await supabase.from("order_timeline_events").insert({
                  order_id: existing.order_id || canonicalOrderId,
                  event_type: "ORDER_ITEMS_UPDATED",
                  title: "تعديل منتجات الطلبية",
                  description: `${summary.productName} — الإجمالي الجديد: ${totals.finalTotalDzd} د.ج`,
                  actor: actorLabel,
                  metadata: { items: summary.items, ...totals },
                });
              } catch {
                // Ignore optional timeline errors
              }

              updatedResult = {
                orderId: canonicalOrderId,
                items: summary.items,
                productName: summary.productName,
                totalQuantity: summary.totalQuantity,
                ...totals,
                metadata,
              };
              break;
            }
          }
        }

        // Mirror or update local fallback store
        try {
          const allStored = getStoredFallbackOrders();
          let touchedFallback = false;
          for (const fb of allStored) {
            if (
              fb.id === cleanOrderId ||
              fb.orderNumber === cleanOrderId ||
              fb.id === canonicalOrderId ||
              fb.orderNumber === canonicalOrderId
            ) {
              if (
                (fb as any).in_redex ||
                (fb as any).tracking_code ||
                (fb as any).redex_tracking_code ||
                fb.redexTrackingId
              ) {
                return NextResponse.json(
                  {
                    success: false,
                    error: "تم تسجيل هذه الطلبية لدى شركة التوصيل. لا يمكن تعديل منتجاتها بعد إنشاء البوليصة.",
                  },
                  { status: 409 },
                );
              }
              const fbMeta =
                (fb as any).metadata && typeof (fb as any).metadata === "object" ? { ...(fb as any).metadata } : {};
              const totals =
                updatedResult ??
                recalculateOrderTotalsWithItems({
                  subtotalDzd: summary.subtotalDzd,
                  shippingFeeDzd: Number(fb.shippingFee || 0),
                  discountDzd: Number(fbMeta.orderDiscount?.amountDzd) || 0,
                });
              fbMeta.orderItems = summary.items;
              fbMeta.productName = summary.productName;
              fb.productName = summary.productName;
              fb.productPrice = totals.subtotalDzd;
              fb.totalPayable = totals.finalTotalDzd;
              (fb as any).quantity = summary.totalQuantity;
              (fb as any).metadata = fbMeta;
              (fb as any).remarks = [
                ...(Array.isArray(fb.remarks) ? fb.remarks : []),
                {
                  event: "ORDER_ITEMS_UPDATED",
                  items: summary.items,
                  subtotalDzd: totals.subtotalDzd,
                  finalTotalDzd: totals.finalTotalDzd,
                  actor: actorLabel,
                  timestamp_utc: timestamp,
                },
              ];
              touchedFallback = true;
              if (!updatedResult) {
                updatedResult = {
                  orderId: fb.orderNumber || fb.id,
                  items: summary.items,
                  productName: summary.productName,
                  totalQuantity: summary.totalQuantity,
                  ...totals,
                  metadata: fbMeta,
                };
              }
            }
          }
          if (touchedFallback) saveAllFallbackOrders(allStored);
        } catch {
          // Ignore fallback errors
        }

        if (!updatedResult) {
          return NextResponse.json({ success: false, error: "الطلبية غير موجودة." }, { status: 404 });
        }

        return NextResponse.json({
          success: true,
          ...updatedResult,
          message: "تم تحديث منتجات الطلبية وإعادة حساب المجموع بنجاح.",
        });
      });
    }

    // Bulk Update Status
    if (action === "bulk_update_status") {
      const { orderIds, status } = body;
      if (!Array.isArray(orderIds) || !status) {
        return NextResponse.json({ success: false, error: "orderIds array and status required" }, { status: 400 });
      }

      const normalizedStatus = String(status).toUpperCase();
      if (!ORVA_MANUAL_STATUSES.has(normalizedStatus)) {
        return NextResponse.json(
          {
            success: false,
            error: `Status '${status}' cannot be set manually. Allowed: pending, confirmed, cancelled, delivered, returned.`,
          },
          { status: 400 },
        );
      }

      const actorLabel = `admin:${String(adminSession.sid).slice(0, 8)}`;
      const updatedOrderIds: string[] = [];
      const failed: { orderId: string; error: string }[] = [];
      for (const id of orderIds) {
        const result = await updateOrvaOrderStatus(String(id), normalizedStatus, actorLabel);
        if (result.success) updatedOrderIds.push(String(id));
        else failed.push({ orderId: String(id), error: result.error ?? "Update failed" });
      }

      return NextResponse.json(
        {
          success: updatedOrderIds.length > 0,
          updatedCount: updatedOrderIds.length,
          failedCount: failed.length,
          updatedOrderIds,
          failed,
          error: updatedOrderIds.length === 0 ? (failed[0]?.error ?? "No orders updated") : undefined,
        },
        { status: updatedOrderIds.length > 0 ? 200 : 500 },
      );
    }

    // Cancel Order (Non-destructive: Cancels parcel on Redex and sets status CANCELLED)
    if (action === "cancel_order") {
      const orderId = body.orderId || body.id || body.orderNumber || body.tracking;
      const reason = body.reason || "إلغاء الطلبية من قبل الإدارة";
      const actor = `admin:${String(adminSession.sid).slice(0, 8)}`;

      const result = await executeOrderCancellation(orderId, reason, actor);
      return NextResponse.json(result);
    }

    // Switch / Reroute Order (Auto-MAJ to Courier + Suspended Order Support)
    if (action === "switch_order" || action === "reroute_order") {
      const payload: OrderReRoutingPayload = {
        orderId: body.orderId,
        sourceOrderId: body.sourceOrderId || body.orderId,
        newCustomerName: body.newCustomerName || body.fullName,
        newCustomerPhone: body.newCustomerPhone || body.phone,
        newCustomerPhone2: body.newCustomerPhone2 || body.phone2,
        newWilayaCode: Number(body.newWilayaCode || body.wilayaCode || 16),
        newWilayaName: body.newWilayaName || body.wilaya || "Alger",
        newCommuneName: body.newCommuneName || body.commune || "Alger",
        newDeliveryType: (body.newDeliveryType ||
          (body.deliveryType?.includes("مكتب") ? "STOP_DESK" : "DOMICILE")) as any,
        newDeliveryAddress: body.newDeliveryAddress || body.deliveryAddress || body.address,
        reason: body.reason || "تحويل الطلبية بناءً على طلب الزبون",
        operator: body.operator || body.claimedOperatorName || "Admin",
        shippedOverrideConfirmed: Boolean(body.shippedOverrideConfirmed || body.operatorOverride),
      };

      const result = await rerouteOrderAction(payload);
      return NextResponse.json({
        success: true,
        orderId: result.orderId,
        redexComment: result.formattedCourierNote,
        compactCourierMaj: result.compactCourierMaj,
        majPushedToCourier: result.majPushedToCourier,
        majTrackingCode: result.majTrackingCode,
        majError: result.majError,
        message: result.majPushedToCourier
          ? `تم تحويل الطلبية وإرسال تعليق التحديث (MAJ) تلقائياً لشركة التوصيل (${result.majTrackingCode}).`
          : "تم تحويل الطلبية بنجاح.",
        data: result,
      });
    }

    // 1. Add Courier Remark (`add/maj`, max 240 chars)
    if (action === "add_remark") {
      const tracking = String(body.tracking || body.trackingCode || "").trim();
      const content = String(body.content || body.remarque || "").trim();
      const explicitCourier = String(body.courierId || body.courier || "")
        .trim()
        .toLowerCase();
      if (!tracking || !content) {
        return NextResponse.json({ success: false, error: "رقم التتبع ومحتوى الملاحظة مطلوبان" }, { status: 400 });
      }

      const supabase = getDatabaseClient() as any;
      const { courierId, orderRow } = await resolveOrderCourierContext(supabase, tracking, explicitCourier);
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const res = provider.addRemark
        ? await provider.addRemark(tracking, content, credentials)
        : await getEcoTrackClient().addRemark(tracking, content);

      if (res.success && orderRow) {
        const nowIso = new Date().toISOString();
        const prevRemarks = Array.isArray(orderRow.courier_remarks) ? orderRow.courier_remarks : [];
        const newRemarkEntry = {
          remarque: content.slice(0, 240),
          createdAt: nowIso,
          authorRole: "seller",
          station: orderRow.current_station || courierId,
        };
        await bestEffortPatchOrderExtra(
          supabase,
          { id: orderRow.id },
          {
            courier_remarks: [...prevRemarks, newRemarkEntry],
          },
        );
      }
      return NextResponse.json(res, { status: res.success ? 200 : 422 });
    }

    // 2. Ask For Return (`ask/for/order/return`)
    if (action === "ask_return") {
      const tracking = String(body.tracking || body.trackingCode || "").trim();
      const explicitCourier = String(body.courierId || body.courier || "")
        .trim()
        .toLowerCase();
      if (!tracking) {
        return NextResponse.json({ success: false, error: "رقم التتبع مطلوب" }, { status: 400 });
      }
      const supabase = getDatabaseClient() as any;
      const { courierId, orderRow } = await resolveOrderCourierContext(supabase, tracking, explicitCourier);
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const res = provider.askReturn
        ? await provider.askReturn(tracking, credentials)
        : await getEcoTrackClient().askOrderReturn(tracking);

      if (res.success && orderRow) {
        await bestEffortPatchOrderExtra(
          supabase,
          { id: orderRow.id },
          {
            courier_status: "return_asked",
            courier_status_ar: "طلب إرجاع الشحنة",
            normalized_courier_status: "returned",
            courier_location_stage: "returned",
            courier_last_synced_at: new Date().toISOString(),
          },
        );
      }
      return NextResponse.json(res, { status: res.success ? 200 : 422 });
    }

    // 3. Validate Return (`valid/returns`)
    if (action === "valid_returns") {
      const tracking = String(body.tracking || body.trackingCode || "").trim();
      const explicitCourier = String(body.courierId || body.courier || "")
        .trim()
        .toLowerCase();
      if (!tracking) {
        return NextResponse.json({ success: false, error: "رقم التتبع مطلوب" }, { status: 400 });
      }
      const supabase = getDatabaseClient() as any;
      const { courierId, orderRow } = await resolveOrderCourierContext(supabase, tracking, explicitCourier);
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const res = provider.validateReturn
        ? await provider.validateReturn(tracking, credentials)
        : await getEcoTrackClient().validReturns(tracking);

      if (res.success && orderRow) {
        await updateOrvaOrderStatus(
          orderRow.order_id || orderRow.order_number || orderRow.id,
          "RETURNED",
          `admin:${String(adminSession.sid).slice(0, 8)}`,
        );
        await bestEffortPatchOrderExtra(
          supabase,
          { id: orderRow.id },
          {
            courier_status: "retour_recu",
            courier_status_ar: "استلم التاجر الطرد المرتجع",
            normalized_courier_status: "returned",
            courier_location_stage: "returned",
            courier_last_synced_at: new Date().toISOString(),
          },
        );
      }
      return NextResponse.json(res, { status: res.success ? 200 : 422 });
    }

    // 4. Pre-validation Courier Parcel Update (`update/order`)
    if (action === "update_courier_order") {
      const tracking = String(body.tracking || body.trackingCode || "").trim();
      const explicitCourier = String(body.courierId || body.courier || "")
        .trim()
        .toLowerCase();
      if (!tracking) {
        return NextResponse.json({ success: false, error: "رقم التتبع مطلوب للتعديل" }, { status: 400 });
      }
      const supabase = getDatabaseClient() as any;
      const { courierId } = await resolveOrderCourierContext(supabase, tracking, explicitCourier);
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const patch = {
        customerName: body.customerName || body.client,
        customerPhone: body.customerPhone || body.tel,
        customerPhone2: body.customerPhone2 || body.tel2,
        address: body.address || body.adresse,
        communeName: body.communeName || body.commune,
        wilayaCode: body.wilayaCode ? (extractWilayaCode69(body.wilayaCode) ?? undefined) : undefined,
        amountToCollect: body.amountToCollect !== undefined ? Number(body.amountToCollect) : undefined,
        remark: body.remark || body.remarque,
        productDescription: body.productDescription || body.product,
        deliveryType: body.deliveryType as "DOMICILE" | "STOP_DESK" | undefined,
        stopDeskId: body.stopDeskId || body.code_postal,
      };
      const res = provider.updateParcel
        ? await provider.updateParcel(tracking, patch, credentials)
        : await getEcoTrackClient().updateOrder(tracking, {
            client: patch.customerName,
            tel: patch.customerPhone,
            tel2: patch.customerPhone2,
            adresse: patch.address,
            commune: patch.communeName,
            wilaya: patch.wilayaCode,
            montant: patch.amountToCollect,
            remarque: patch.remark,
            product: patch.productDescription,
          });
      return NextResponse.json(res, { status: res.success ? 200 : 422 });
    }

    // 5. Bulk Trackings Status & Info (`get/trackings/info` & `get/orders/status`)
    if (action === "bulk_track") {
      const trackings: string[] = Array.isArray(body.trackings)
        ? body.trackings.map(String).filter(Boolean).slice(0, 100)
        : [];
      const courierId = String(body.courierId || "redex")
        .trim()
        .toLowerCase();
      if (trackings.length === 0) {
        return NextResponse.json({ success: false, error: "قائمة أرقام التتبع مطلوبة" }, { status: 400 });
      }
      const { config } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const client = getEcoTrackClient(
        config ? { courierId: config.id, baseUrl: config.baseUrl, token: config.apiToken } : undefined,
      );
      const [statusRes, trackRes] = await Promise.all([
        client.getBulkOrdersStatus(trackings, "all"),
        client.getTrackingsBulk(trackings),
      ]);
      return NextResponse.json({
        success: statusRes.success || trackRes.success,
        statuses: statusRes.data ?? {},
        trackings: trackRes.itemsByTracking ?? {},
      });
    }

    // 6. Bulk Create Parcels (`create/orders` <= 100, never auto-validates)
    if (action === "bulk_create") {
      const ordersInput = Array.isArray(body.orders) ? body.orders.slice(0, 100) : [];
      const courierId = String(body.courierId || "redex")
        .trim()
        .toLowerCase();
      if (ordersInput.length === 0) {
        return NextResponse.json({ success: false, error: "orders array required" }, { status: 400 });
      }
      const { config } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const client = getEcoTrackClient(
        config ? { courierId: config.id, baseUrl: config.baseUrl, token: config.apiToken } : undefined,
      );
      const formatted = await Promise.all(
        ordersInput.map(async (o: any) => {
          const wCode = extractWilayaCode69(o.wilayaCode || o.wilayaName) || 16;
          const rawCommune = String(o.commune || o.communeName || "Alger");
          const requestedStopDesk = o.deliveryType === "STOP_DESK" || o.stop_desk === 1;
          const resolved = await client.resolveCommuneForWilaya(wCode, rawCommune);
          const effectiveStopDesk = requestedStopDesk && resolved.hasStopDesk ? 1 : 0;
          const safeAddr = resolveSafeCarrierAddress(
            String(o.address || o.deliveryAddress || ""),
            rawCommune,
            String(o.wilayaName || o.wilaya || ""),
            resolved.resolvedCommune,
          );
          const fallbackNote =
            requestedStopDesk && effectiveStopDesk === 0
              ? "طلب استلام من المكتب (بلدية بدون مكتب: توصيل عادي)"
              : undefined;
          const combinedRemark = [o.remarque ? String(o.remarque) : "", fallbackNote]
            .filter(Boolean)
            .join(" | ")
            .slice(0, 240);
          return {
            reference: String(o.orderId || o.reference || ""),
            nom_client: String(o.customerName || o.client || "Client"),
            telephone: cleanAlgerianPhone(String(o.phone || o.telephone || "")),
            telephone_2: o.phone2 ? cleanAlgerianPhone(String(o.phone2)) : undefined,
            adresse: safeAddr,
            commune: resolved.resolvedCommune || rawCommune,
            code_wilaya: wCode,
            montant: Number(o.codAmountDzd ?? o.montant ?? 0),
            type: Number(o.type || 1),
            stop_desk: effectiveStopDesk,
            code_postal:
              effectiveStopDesk === 1 ? o.stopDeskId || o.code_postal || resolved.stopDeskStationCode : undefined,
            produit: String(o.productName || o.produit || "Pack ORVA"),
            remarque: combinedRemark || undefined,
            boutique: "ORVA Store",
          };
        }),
      );
      const bulkRes = await client.createOrdersBulk(formatted);
      return NextResponse.json(bulkRes, { status: bulkRes.success ? 200 : 422 });
    }

    // Explicit Reconcile Order (Idempotent Recovery Worker - Stage 2 Remediation B)
    // Strictly interrogates carrier state first and NEVER calls validOrder()!
    if (action === "reconcile_order") {
      if (!adminSession?.sid) {
        return NextResponse.json(
          { success: false, error: "Unauthorized: Session identifier missing" },
          { status: 401 },
        );
      }
      if (adminSession.role !== "admin") {
        return NextResponse.json({ success: false, error: "Forbidden: Admin role required" }, { status: 403 });
      }
      if (body.baseUrl !== undefined) {
        return NextResponse.json(
          { success: false, error: "لا يُسمح بتمرير عنوان الخادم (baseUrl) في نقاط التسليم التشغيلية" },
          { status: 400 },
        );
      }
      const verifiedActor = `admin:${adminSession.sid.slice(0, 8)}`;
      const tracking = (
        searchParams.get("tracking") ||
        body.tracking ||
        body.trackingCode ||
        body.trackingNumber ||
        ""
      ).trim();

      if (!tracking) {
        return NextResponse.json(
          { success: false, error: "Tracking code required for reconciliation" },
          { status: 400 },
        );
      }

      const rawAsk = body.askCollection ?? body.ask_collection ?? 0;
      const askCollection = Number(rawAsk) === 1 ? 1 : 0;
      const operationId = generateOperationId(tracking, askCollection, body.operationId || body.operation_id);
      const requestedReconCourierId =
        String(body.courierId || body.courier || "redex")
          .trim()
          .toLowerCase() || "redex";
      const { config: reconCourierConfig } =
        await getCourierProviderManager().resolveConfiguredProvider(requestedReconCourierId);
      const ecotrack = getEcoTrackClient(
        reconCourierConfig
          ? {
              courierId: reconCourierConfig.id,
              baseUrl: reconCourierConfig.baseUrl,
              token: reconCourierConfig.apiToken,
            }
          : requestedReconCourierId === "redex"
            ? undefined
            : { courierId: requestedReconCourierId },
      );
      const supabase = getDatabaseClient() as any;

      const reconResult = await executeSafeReconciliation({
        operationId,
        trackingCode: tracking,
        askCollection,
        verifiedActor,
        ecotrackClient: ecotrack,
        supabase,
      });

      return NextResponse.json(reconResult, { status: reconResult.success ? 200 : 422 });
    }

    // Manual Order Validation (Redex Requirement B / Remediation A.2 Integrity Fix)
    // Explicit, authorized manual operation to lock parcel into Redex pickup/collection flow
    if (action === "validate_order" || action === "valid_order") {
      if (body.baseUrl !== undefined) {
        return NextResponse.json(
          { success: false, error: "لا يُسمح بتمرير عنوان الخادم (baseUrl) في نقاط التسليم التشغيلية" },
          { status: 400 },
        );
      }
      const tracking = (
        searchParams.get("tracking") ||
        body.tracking ||
        body.trackingCode ||
        body.trackingNumber ||
        ""
      ).trim();
      const orderId = body.orderId || body.orderNumber || body.id;

      // 1. Strict askCollection validation (must be exactly 0 or 1)
      const rawAsk = body.askCollection ?? body.ask_collection;
      if (rawAsk !== 0 && rawAsk !== 1 && rawAsk !== "0" && rawAsk !== "1") {
        return NextResponse.json(
          {
            success: false,
            error:
              "قيمة askCollection غير صالحة. يجب أن تكون 0 (إيداع في مركز التوزيع) أو 1 (طلب استلام من المتجر عبر سائق).",
          },
          { status: 400 },
        );
      }
      const askCollection = Number(rawAsk);

      // Approved Redex Status Mapping (Finding 2)
      const carrierStatus = askCollection === 1 ? "en_ramassage" : "vers_station";
      const carrierStatusAr = askCollection === 1 ? "قيد الاستلام من المتجر" : "في الطريق إلى مركز التوزيع";

      // 2. Derive trusted audit actor exclusively from verified admin session claims (Findings 1 & 7, Remediation A.3)
      if (!adminSession?.sid) {
        return NextResponse.json(
          { success: false, error: "Unauthorized: Session identifier missing" },
          { status: 401 },
        );
      }
      if (adminSession.role !== "admin") {
        return NextResponse.json({ success: false, error: "Forbidden: Admin role required" }, { status: 403 });
      }
      if (body.baseUrl !== undefined) {
        return NextResponse.json(
          { success: false, error: "لا يُسمح بتمرير عنوان الخادم (baseUrl) في نقاط التسليم التشغيلية" },
          { status: 400 },
        );
      }
      const verifiedActor = `admin:${adminSession.sid.slice(0, 8)}`;

      let resolvedTracking = tracking;
      let resolvedOrderId = orderId ? String(orderId).trim() : "";
      const supabase = getDatabaseClient() as any;

      // 3. Resolve tracking code if only orderId was provided
      if (!resolvedTracking && resolvedOrderId) {
        try {
          const { data: orderRow } = await applyOrEquals(
            supabase.from("orders").select("tracking_code, redex_tracking_code, order_id"),
            buildOrderIdPairs(resolvedOrderId),
          ).maybeSingle();

          if (orderRow) {
            resolvedTracking = orderRow.tracking_code || orderRow.redex_tracking_code || "";
            if (orderRow.order_id) resolvedOrderId = orderRow.order_id;
          }
        } catch (findErr) {
          console.warn("[API /api/delivery] Order resolution for validation warning:", findErr);
        }

        if (!resolvedTracking) {
          const allStored = getStoredFallbackOrders();
          const fbMatch = allStored.find((f: any) => f.id === resolvedOrderId || f.orderNumber === resolvedOrderId);
          if (fbMatch) {
            resolvedTracking = (fbMatch as any).tracking_code || (fbMatch as any).redex_tracking_code || "";
            resolvedOrderId = (fbMatch as any).orderNumber || fbMatch.id || resolvedOrderId;
          }
        }
      }

      // If only tracking was provided (e.g. barcode scan), resolve the parent order_id (DEF-07 Fix)
      if (resolvedTracking && !resolvedOrderId) {
        try {
          const { data: orderRow } = await applyOrEquals(supabase.from("orders").select("order_id, id"), [
            ["tracking_code", resolvedTracking],
            ["redex_tracking_code", resolvedTracking],
          ]).maybeSingle();

          if (orderRow) {
            resolvedOrderId = orderRow.order_id || orderRow.id || "";
          }
        } catch (findErr) {
          console.warn("[API /api/delivery] Order resolution by tracking warning:", findErr);
        }

        if (!resolvedOrderId) {
          const allStored = getStoredFallbackOrders();
          const fbMatch = allStored.find(
            (f: any) => f.tracking_code === resolvedTracking || f.redex_tracking_code === resolvedTracking,
          );
          if (fbMatch) {
            resolvedOrderId = fbMatch.orderNumber || fbMatch.id || "";
          }
        }
      }

      if (!resolvedTracking) {
        return NextResponse.json(
          {
            success: false,
            error: "رقم التتبع (tracking) أو معرّف الطلبية (orderId) مطلوب لتأكيد الإرسالية",
          },
          { status: 400 },
        );
      }

      // 4. Pre-Validation State Inspection & Missing Delivery Record Check
      let existingDelivery: any = null;
      try {
        const { data: dRow, error: findErr } = await supabase
          .from("deliveries")
          .select("*")
          .eq("tracking_number", resolvedTracking)
          .maybeSingle();
        if (!findErr && dRow && (dRow.tracking_number || dRow.id)) {
          existingDelivery = dRow;
        }
      } catch (dErr) {
        console.warn("[API /api/delivery] Deliveries lookup exception:", dErr);
      }

      const allStoredFallback = getStoredFallbackOrders();
      const existingFb = allStoredFallback.find(
        (f: any) =>
          f.tracking_code === resolvedTracking ||
          f.redex_tracking_code === resolvedTracking ||
          (Boolean(orderId) && (f.id === orderId || f.orderNumber === orderId)),
      );

      // Explicitly reject missing delivery record (Do not treat missing records as already validated)
      if (!existingDelivery && !existingFb) {
        return NextResponse.json(
          {
            success: false,
            error: `سجل الشحنة غير موجود في النظام برقم التتبع (${resolvedTracking}). يجب إنشاء الإرسالية أولاً قبل تأكيدها.`,
          },
          { status: 404 },
        );
      }

      const currentStatus =
        existingDelivery?.carrier_status || (existingFb as any)?.carrier_status || "prete_a_expedier";
      const existingLifecycle =
        existingDelivery?.raw_response?.validation_lifecycle || (existingFb as any)?.validation_lifecycle;
      const carrierAlreadyAccepted = Boolean(
        existingDelivery?.raw_response?.carrier_accepted || (existingFb as any)?.carrier_accepted,
      );

      // 5. Idempotent Return for Already Synchronized Parcels
      if (
        (existingLifecycle === "SYNCHRONIZED" ||
          currentStatus === "en_ramassage" ||
          currentStatus === "vers_station") &&
        (existingDelivery?.raw_response?.validated === true || (existingFb as any)?.validated === true)
      ) {
        return NextResponse.json(
          {
            success: true,
            alreadyValidated: true,
            trackingCode: resolvedTracking,
            status: currentStatus,
            carrierStatus: currentStatus,
            carrierStatusAr:
              existingDelivery?.carrier_status_ar || (existingFb as any)?.carrier_status_ar || carrierStatusAr,
            askCollection,
            validatedBy:
              existingDelivery?.raw_response?.validated_by || (existingFb as any)?.validated_by || verifiedActor,
            supabaseSynced: true,
            message: "هذا الطرد تم تأكيده ومزامنته مسبقاً لدى شركة التوصيل.",
          },
          { status: 200 },
        );
      }

      // 6. State Progression Gate (Never regress downstream logistical states)
      const nonRegressibleStatuses = [
        "en_station",
        "vers_hub",
        "en_hub",
        "vers_wilaya",
        "en_preparation",
        "dispatched_to_driver",
        "en_livraison",
        "livred",
        "livre",
        "livre_non_encaisse",
        "encaisse_non_paye",
        "encaissed",
        "payed",
        "paye_et_archive",
        "return_asked",
        "return_in_transit",
        "retour_chez_livreur",
        "retour_transit_entrepot",
        "retour_en_traitement",
        "retour_recu",
        "return_received",
        "retour_archive",
        "annule",
      ];
      if (nonRegressibleStatuses.includes(currentStatus.toLowerCase())) {
        return NextResponse.json(
          {
            success: false,
            error: `لا يمكن تأكيد الشحنة: حالة الطرد الحالية (${currentStatus}) متقدمة في مسار التوصيل ولا يمكن إرجاعها إلى مرحلة الاستلام.`,
            trackingCode: resolvedTracking,
            currentStatus,
            alreadyProgressed: true,
          },
          { status: 409 },
        );
      }

      // 7. Check In-Progress Leases & Memory Locks (Remediation A.3 - Requirements 1, 2 & 3)
      const LEASE_DURATION_MS = 30000; // 30 seconds
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const memoryLock = memoryLockMap.get(resolvedTracking);
      const isMemoryLockActive = Boolean(memoryLock && memoryLock.expiresAt > nowMs);

      const existingLeaseExpiresAt =
        existingDelivery?.raw_response?.lease_expires_at || (existingFb as any)?.lease_expires_at;
      const isDbLeaseActive =
        (currentStatus === "validation_in_progress" || existingLifecycle === "VALIDATION_IN_PROGRESS") &&
        Boolean(existingLeaseExpiresAt && new Date(existingLeaseExpiresAt).getTime() > nowMs);

      if (isMemoryLockActive || isDbLeaseActive) {
        // Wait briefly for in-flight validation to complete if active
        const startWait = Date.now();
        while (Date.now() - startWait < 3000) {
          await new Promise((r) => setTimeout(r, 60));
          const latestLock = memoryLockMap.get(resolvedTracking);
          if (!latestLock || latestLock.expiresAt <= Date.now()) {
            break;
          }
        }

        // Check if finished by concurrent process
        const freshStored = getStoredFallbackOrders();
        const freshFb = freshStored.find(
          (f: any) =>
            (f as any).tracking_code === resolvedTracking || (f as any).redex_tracking_code === resolvedTracking,
        );
        const freshStatus = (freshFb as any)?.carrier_status;
        if (
          freshFb &&
          (freshFb as any).validated &&
          (freshStatus === "en_ramassage" || freshStatus === "vers_station")
        ) {
          return NextResponse.json(
            {
              success: true,
              alreadyValidated: true,
              concurrentInterferenceHandled: true,
              trackingCode: resolvedTracking,
              status: freshStatus,
              carrierStatus: freshStatus,
              carrierStatusAr: (freshFb as any).carrier_status_ar || carrierStatusAr,
              message: "تم تأكيد الشحنة بنجاح بواسطة العملية المتزامنة.",
            },
            { status: 200 },
          );
        }

        return NextResponse.json(
          {
            success: false,
            error: "عملية تأكيد الإرسالية قيد التنفيذ حالياً بواسطة مشغّل آخر. يرجى الانتظار.",
            inProgress: true,
            trackingCode: resolvedTracking,
          },
          { status: 409 },
        );
      }

      // Immediately acquire in-process memory lock synchronously to close the event loop window
      const initialLeaseId = crypto.randomUUID();
      memoryLockMap.set(resolvedTracking, {
        leaseId: initialLeaseId,
        expiresAt: nowMs + LEASE_DURATION_MS,
        actor: verifiedActor,
      });

      // Check if lease expired while stuck in VALIDATION_IN_PROGRESS (Requirement 3: Never blindly re-call Redex!)
      const isStuckLeaseExpired =
        (currentStatus === "validation_in_progress" || existingLifecycle === "VALIDATION_IN_PROGRESS") &&
        (!existingLeaseExpiresAt || new Date(existingLeaseExpiresAt).getTime() <= nowMs);

      let carrierConfirmedAccepted = carrierAlreadyAccepted;

      // 7.1 Pre-carrier durable reservation in dedicated delivery_validation_reconciliations table (Stage 2 Stabilization / DEF-07 Fix)
      const parentOrderId = String(
        resolvedOrderId ||
          existingDelivery?.order_id ||
          (existingFb as any)?.orderNumber ||
          (existingFb as any)?.id ||
          "",
      );
      const operationId = generateOperationId(resolvedTracking, askCollection, body.operationId || body.operation_id);

      let preReservation: any = null;
      if (parentOrderId && parentOrderId !== resolvedTracking) {
        try {
          preReservation = await acquirePreCarrierReservation(supabase, {
            operationId,
            trackingCode: resolvedTracking,
            orderId: parentOrderId,
            askCollection,
            targetCarrierStatus: carrierStatus as "en_ramassage" | "vers_station",
            verifiedActor,
          });
        } catch (presErr) {
          console.warn("[API /api/delivery] Pre-carrier reservation warning:", presErr);
        }
      }

      if (preReservation?.alreadyReconciled) {
        memoryLockMap.delete(resolvedTracking);
        return NextResponse.json(
          {
            success: true,
            alreadyValidated: true,
            operationId,
            trackingCode: resolvedTracking,
            status: carrierStatus,
            carrierStatus,
            carrierStatusAr:
              existingDelivery?.carrier_status_ar || (existingFb as any)?.carrier_status_ar || carrierStatusAr,
            askCollection,
            validatedBy:
              existingDelivery?.raw_response?.validated_by || (existingFb as any)?.validated_by || verifiedActor,
            supabaseSynced: true,
            reconciliationState: "RECONCILED",
            message: "هذا الطرد تم تأكيده ومزامنته مسبقاً لدى شركة التوصيل (Durable Idempotent Recovery).",
          },
          { status: 200 },
        );
      }

      if (preReservation?.conflict) {
        memoryLockMap.delete(resolvedTracking);
        return NextResponse.json(
          {
            success: false,
            error: preReservation.error ?? "عملية تأكيد الإرسالية قيد التنفيذ حالياً بواسطة مشغّل آخر. يرجى الانتظار.",
            inProgress: true,
            operationId,
            trackingCode: resolvedTracking,
          },
          { status: 409 },
        );
      }

      if (preReservation?.dbError) {
        console.warn("[API /api/delivery] Pre-carrier reservation DB warning:", preReservation.error);
      }

      if (preReservation?.alreadyAccepted) {
        carrierConfirmedAccepted = true;
      }

      const requestedValCourierId =
        String(body.courierId || body.courier || "redex")
          .trim()
          .toLowerCase() || "redex";
      const { config: valCourierConfig } =
        await getCourierProviderManager().resolveConfiguredProvider(requestedValCourierId);
      const valClientOptions = valCourierConfig
        ? {
            courierId: valCourierConfig.id,
            baseUrl: valCourierConfig.baseUrl,
            token: valCourierConfig.apiToken,
          }
        : requestedValCourierId === "redex"
          ? undefined
          : { courierId: requestedValCourierId };

      if (isStuckLeaseExpired && !carrierConfirmedAccepted) {
        // Query courier to inspect actual external state before deciding whether to call validOrder
        try {
          const ecotrackInspect = getEcoTrackClient(valClientOptions);
          const trackInfo = await ecotrackInspect.getTrackingInfo(resolvedTracking);
          if (trackInfo?.success && Array.isArray(trackInfo.activity) && trackInfo.activity.length > 0) {
            const hasProgressedAtCarrier = trackInfo.activity.some((act: any) => {
              const s = String(act.status || "").toLowerCase();
              return s === "en_ramassage" || s === "vers_station" || nonRegressibleStatuses.includes(s);
            });
            if (hasProgressedAtCarrier) {
              carrierConfirmedAccepted = true;
            }
          }
        } catch (tErr) {
          console.warn("[API /api/delivery] Carrier status inspection warning during lease recovery:", tErr);
        }
      }

      // 8. Atomic Database Reservation BEFORE external carrier call (Requirements 1 & 2)
      const leaseId = initialLeaseId;
      const leaseExpiresAt = new Date(nowMs + LEASE_DURATION_MS).toISOString();

      let leaseAcquired = false;
      let leaseError: any = null;

      try {
        const statusCondition = isStuckLeaseExpired
          ? `carrier_status.eq.prete_a_expedier,carrier_status.eq.validation_in_progress`
          : `carrier_status.eq.prete_a_expedier`;

        const { data: lRows, error: lErr } = await supabase
          .from("deliveries")
          .update({
            carrier_status: "validation_in_progress",
            carrier_status_ar: "جارٍ التأكيد لدى شركة التوصيل...",
            raw_response: {
              ...(existingDelivery?.raw_response || {}),
              validation_lifecycle: "VALIDATION_IN_PROGRESS",
              lease_id: leaseId,
              leased_at: nowIso,
              lease_expires_at: leaseExpiresAt,
              lease_holder: verifiedActor,
              carrier_accepted: carrierConfirmedAccepted,
            },
            updated_at: nowIso,
          })
          .eq("tracking_number", resolvedTracking)
          .or(statusCondition)
          .select("id, tracking_number, carrier_status");

        leaseError = lErr;
        leaseAcquired = !lErr && Array.isArray(lRows) && lRows.length > 0;
      } catch (lEx: any) {
        leaseError = lEx;
      }

      // Mirror atomic lease in fallback store
      let fbLeased = false;
      for (const fb of allStoredFallback) {
        if ((fb as any).tracking_code === resolvedTracking || (fb as any).redex_tracking_code === resolvedTracking) {
          const fbStatus = (fb as any).carrier_status;
          const fbLeaseExp = (fb as any).lease_expires_at;
          const fbExpired =
            fbStatus === "validation_in_progress" && fbLeaseExp && new Date(fbLeaseExp).getTime() <= nowMs;
          if (
            fbStatus === "prete_a_expedier" ||
            fbExpired ||
            (fb as any).validation_lifecycle === "RECONCILIATION_REQUIRED"
          ) {
            (fb as any).carrier_status = "validation_in_progress";
            (fb as any).carrier_status_ar = "جارٍ التأكيد لدى شركة التوصيل...";
            (fb as any).validation_lifecycle = "VALIDATION_IN_PROGRESS";
            (fb as any).lease_id = leaseId;
            (fb as any).leased_at = nowIso;
            (fb as any).lease_expires_at = leaseExpiresAt;
            (fb as any).lease_holder = verifiedActor;
            fbLeased = true;
          }
        }
      }
      if (fbLeased) {
        saveAllFallbackOrders(allStoredFallback);
        if (!existingDelivery) {
          leaseAcquired = true;
        }
      }

      // If lease was not acquired, another concurrent request beat us to it!
      if (!leaseAcquired && !leaseError) {
        memoryLockMap.delete(resolvedTracking);
        return NextResponse.json(
          {
            success: false,
            error: "عملية تأكيد الإرسالية قيد التنفيذ حالياً بواسطة مشغّل آخر أو تم تغيير حالتها.",
            inProgress: true,
            trackingCode: resolvedTracking,
          },
          { status: 409 },
        );
      }

      // 9. External Carrier Validation (Redex / EcoTrack)
      // Only executed if NOT already confirmed accepted by the carrier
      let validResult: any = {
        success: true,
        message: "Commande déjà acceptée par le transporteur (reconciliation retry)",
      };
      if (!carrierConfirmedAccepted) {
        const ecotrack = getEcoTrackClient(valClientOptions);

        validResult = await ecotrack.validOrder(resolvedTracking, askCollection);

        if (!validResult.success) {
          memoryLockMap.delete(resolvedTracking);
          // Carrier rejected the validation: safely release lease / revert to prete_a_expedier
          try {
            await supabase
              .from("deliveries")
              .update({
                carrier_status: "prete_a_expedier",
                carrier_status_ar: "جاهز للإرسال",
                raw_response: {
                  ...(existingDelivery?.raw_response || {}),
                  validation_lifecycle: "FAILED",
                  last_error: validResult.error ?? "Carrier validation rejected",
                  lease_expires_at: nowIso,
                },
                updated_at: new Date().toISOString(),
              })
              .eq("tracking_number", resolvedTracking)
              .eq("carrier_status", "validation_in_progress")
              .select("id");
          } catch (_) {
            // Best-effort lease release
          }

          for (const fb of allStoredFallback) {
            if (
              (fb as any).tracking_code === resolvedTracking ||
              (fb as any).redex_tracking_code === resolvedTracking
            ) {
              (fb as any).carrier_status = "prete_a_expedier";
              (fb as any).carrier_status_ar = "جاهز للإرسال";
              (fb as any).validation_lifecycle = "FAILED";
              (fb as any).last_error = validResult.error;
              (fb as any).lease_expires_at = null;
            }
          }
          saveAllFallbackOrders(allStoredFallback);

          return NextResponse.json(
            {
              success: false,
              error: validResult.error ?? "فشل تأكيد إرسالية الطرد لدى Redex Express",
              trackingCode: resolvedTracking,
              raw: validResult,
            },
            { status: 422 },
          );
        }
      }

      // 10. Commit Final Synchronized State to Supabase
      let delivUpdated = false;
      let delivError: any = null;
      let updatedDeliveryRows: any[] = [];

      try {
        const { data: uRows, error: uErr } = await supabase
          .from("deliveries")
          .update({
            status: "IN_TRANSIT",
            carrier_status: carrierStatus,
            carrier_status_ar: carrierStatusAr,
            raw_response: {
              ...(existingDelivery?.raw_response || {}),
              validated: true,
              validated_at: nowIso,
              validated_by: verifiedActor,
              ask_collection: askCollection,
              carrier_accepted: true,
              validation_lifecycle: "SYNCHRONIZED",
              validation_message: validResult.message,
              lease_expires_at: null,
              lease_id: null,
            },
            updated_at: nowIso,
          })
          .eq("tracking_number", resolvedTracking)
          .or(`carrier_status.eq.validation_in_progress,carrier_status.eq.prete_a_expedier`)
          .select("id, tracking_number, carrier_status");

        delivError = uErr;
        updatedDeliveryRows = uRows || [];
        delivUpdated = !uErr && updatedDeliveryRows.length > 0;
      } catch (dbEx: any) {
        delivError = dbEx;
      }

      // Handle Supabase Persistence Failure (Carrier Succeeded, Database Failed)
      // When Supabase fails, DO NOT report success! Record RECONCILIATION_REQUIRED in durable and fallback stores.
      if (delivError || (!delivUpdated && !existingFb)) {
        memoryLockMap.delete(resolvedTracking);
        console.error("[API /api/delivery] Supabase persistence error during validation:", delivError);

        // 1. Record failure in dedicated delivery_validation_reconciliations table
        if (parentOrderId && parentOrderId !== resolvedTracking) {
          try {
            await recordCarrierAcceptedFailure(supabase, {
              operationId,
              trackingCode: resolvedTracking,
              orderId: parentOrderId,
              askCollection,
              targetCarrierStatus: carrierStatus as "en_ramassage" | "vers_station",
              verifiedActor,
              dbError: delivError
                ? safePublicErrorMessage(delivError, "Supabase write failed")
                : "Supabase write failed",
            });
          } catch (_) {
            // Best-effort reconciliation log
          }
        }

        // 2. Sign tamper-evident client recovery receipt for total database outage resilience
        const recoveryReceipt = createRecoveryReceipt(
          {
            operationId,
            trackingCode: resolvedTracking,
            orderId: parentOrderId,
            askCollection,
            carrierAccepted: true,
            carrierStatus,
            actor: verifiedActor,
            issuedAt: nowMs,
            expiresAt: nowMs + 7 * 24 * 3600 * 1000,
          },
          getRecoveryReceiptSecret(),
        );

        for (const fb of allStoredFallback) {
          if ((fb as any).tracking_code === resolvedTracking || (fb as any).redex_tracking_code === resolvedTracking) {
            (fb as any).carrier_status = carrierStatus;
            (fb as any).carrier_status_ar = carrierStatusAr;
            (fb as any).carrier_accepted = true;
            (fb as any).validation_lifecycle = "RECONCILIATION_REQUIRED";
            (fb as any).last_error = delivError
              ? safePublicErrorMessage(delivError, "Supabase write failed")
              : "Supabase write failed";
            (fb as any).validated_by = verifiedActor;
            (fb as any).validated_at = nowIso;
            (fb as any).lease_expires_at = null;
            (fb as any).operation_id = operationId;
          }
        }
        saveAllFallbackOrders(allStoredFallback);

        console.error("[API /api/delivery] validate_order DB sync failed:", delivError);

        return NextResponse.json(
          {
            success: false,
            error:
              "تم تأكيد الشحنة لدى Redex Express بنجاح، ولكن فشلت المزامنة مع قاعدة البيانات المحلية. الشحنة موضوعة في حالة RECONCILIATION_REQUIRED للمزامنة لاحقاً.",
            operationId,
            trackingCode: resolvedTracking,
            carrierAccepted: true,
            supabaseSynced: false,
            reconciliationRequired: true,
            retryable: true,
            recoveryReceipt,
            details: delivError ? safePublicErrorMessage(delivError, "Database synchronization failed") : undefined,
          },
          { status: 502 },
        );
      }

      // Record successful reconciliation state in delivery_validation_reconciliations
      try {
        await recordReconciliationSuccess(supabase, {
          operationId,
          carrierStatus,
        });
      } catch (_) {
        // Optional reconciliation table may not exist in all environments
      }

      // 11. Update Orders Remarks with Deduplication Protection
      let _orderRemarksSynced = false;
      try {
        const { data: existingOrder, error: oFetchErr } = await applyOrEquals(
          supabase.from("orders").select("id, remarks"),
          [
            ["tracking_code", resolvedTracking],
            ["redex_tracking_code", resolvedTracking],
          ],
        ).maybeSingle();

        if (existingOrder && !oFetchErr) {
          const prevRemarks = Array.isArray(existingOrder.remarks) ? existingOrder.remarks : [];
          const alreadyLogged = prevRemarks.some(
            (r: any) => r?.event === "PARCEL_VALIDATED_MANUALLY" && r?.tracking === resolvedTracking,
          );
          const statusPatch = carrierStatus === "vers_station" ? { status: "REDEX_STATION" } : {};

          if (!alreadyLogged) {
            const validationEvent = {
              event: "PARCEL_VALIDATED_MANUALLY",
              tracking: resolvedTracking,
              ask_collection: askCollection,
              carrier_status: carrierStatus,
              carrier_status_ar: carrierStatusAr,
              actor: verifiedActor,
              timestamp_utc: nowIso,
              validation_message: validResult.message,
            };
            const { data: rRows, error: rErr } = await supabase
              .from("orders")
              .update({
                ...statusPatch,
                remarks: [...prevRemarks, validationEvent],
                updated_at: nowIso,
              })
              .eq("id", existingOrder.id)
              .select("id");

            _orderRemarksSynced = !rErr && Array.isArray(rRows) && rRows.length > 0;
          } else {
            if (statusPatch.status) {
              await supabase
                .from("orders")
                .update({ ...statusPatch, updated_at: nowIso })
                .eq("id", existingOrder.id);
            }
            _orderRemarksSynced = true; // Already recorded, no duplicate appended
          }
        }
      } catch (remarkEx) {
        console.warn("[API /api/delivery] Remarks update warning:", remarkEx);
      }

      // 12. Mirror State to Fallback Store & Release In-Memory Lock
      memoryLockMap.delete(resolvedTracking);
      for (const fb of allStoredFallback) {
        if ((fb as any).tracking_code === resolvedTracking || (fb as any).redex_tracking_code === resolvedTracking) {
          (fb as any).carrier_status = carrierStatus;
          (fb as any).carrier_status_ar = carrierStatusAr;
          (fb as any).validated = true;
          (fb as any).carrier_accepted = true;
          (fb as any).validation_lifecycle = "SYNCHRONIZED";
          (fb as any).validated_at = nowIso;
          (fb as any).validated_by = verifiedActor;
          (fb as any).lease_expires_at = null;
          (fb as any).lease_id = null;
        }
      }
      saveAllFallbackOrders(allStoredFallback);

      return NextResponse.json({
        success: true,
        trackingCode: resolvedTracking,
        status: carrierStatus,
        carrierStatus,
        carrierStatusAr,
        askCollection,
        validatedBy: verifiedActor,
        supabaseSynced: true,
        validationLifecycle: "SYNCHRONIZED",
        reconciled: Boolean(carrierConfirmedAccepted),
        validation: validResult,
        message: `تم تأكيد إرسالية الطرد بنجاح لدى Redex Express (${carrierStatusAr}). رقم التتبع: ${resolvedTracking}`,
      });
    }

    // Live Push to Redex (EcoTrack API) — Requirement B: Initial parcel creation (Prêt à expédier)
    if (action === "create" || action === "push_order") {
      if (body.baseUrl !== undefined) {
        return NextResponse.json(
          { success: false, error: "لا يُسمح بتمرير عنوان الخادم (baseUrl) في نقاط التسليم التشغيلية" },
          { status: 400 },
        );
      }
      const orderId = body.orderId || body.orderNumber || body.id;
      if (!orderId) {
        return NextResponse.json({ success: false, error: "معرّف الطلبية (orderId) مطلوب للإرسال" }, { status: 400 });
      }

      return await withOrderMutationLock(String(orderId), async () => {
        let clientName = body.fullName || body.customerName || body.client || "";
        let clientPhone = body.phone || body.customerPhone || "";
        let clientPhone2 = body.phone2 || body.customerPhone2 || "";
        let wilayaName = body.wilaya || body.wilayaName || "";
        let wilayaCode = body.wilayaCode;
        let rawCommune = body.commune || body.communeName || "";
        let address = (body.address || body.deliveryAddress || "").trim();
        const deliveryType = body.deliveryType || "home";
        let stopDeskFlag =
          deliveryType === "desk" || deliveryType === "STOP_DESK" || String(deliveryType).includes("مكتب") ? 1 : 0;
        const stopDeskCode = body.stopDeskId || body.code_postal || "";
        let codAmount = body.codAmountDzd ?? body.priceNum ?? body.price ?? 0;
        let productName = body.productName || body.items || "Pack ORVA";
        const notes = body.notes || body.remarque || "";
        const reference = String(orderId);

        const supabase = getDatabaseClient() as any;

        // 1. Fetch order from Supabase for enrichment and duplicate protection
        let existingTracking: string | null = null;
        let existingOrderRow: any = null;
        try {
          const { data: existingRow } = await applyOrEquals(
            supabase.from("orders").select("*"),
            buildOrderIdPairs(orderId),
          ).maybeSingle();

          if (existingRow) {
            existingOrderRow = existingRow;
            existingTracking = existingRow.redex_tracking_code || existingRow.tracking_code || null;
            const savedNameOverride = existingRow.metadata?.customerNameOverride;
            if (savedNameOverride?.newName && (!clientName || clientName === savedNameOverride.previousName)) {
              clientName = String(savedNameOverride.newName);
            } else {
              clientName = clientName || existingRow.full_name || existingRow.customer_name || "Client";
            }
            clientPhone = clientPhone || existingRow.phone || existingRow.customer_phone || "";
            clientPhone2 = clientPhone2 || existingRow.phone2 || "";
            wilayaName = wilayaName || existingRow.wilaya || existingRow.wilaya_name || "";
            wilayaCode = wilayaCode || existingRow.wilaya_code;
            rawCommune = rawCommune || existingRow.commune || existingRow.commune_name || "";
            address = address || existingRow.delivery_address || existingRow.address || "";
            if (existingRow.delivery_method === "STOP_DESK" || existingRow.delivery_type) {
              stopDeskFlag =
                existingRow.delivery_method === "STOP_DESK" ||
                existingRow.delivery_type?.includes("مكتب") ||
                existingRow.delivery_type === "STOP_DESK"
                  ? 1
                  : 0;
            }
            const savedDiscount = existingRow.metadata?.orderDiscount;
            if (Number(savedDiscount?.amountDzd) > 0) {
              // For discounted orders, the persisted final COD amount is authoritative for the waybill.
              codAmount =
                Number(savedDiscount?.finalTotalDzd) ||
                Number(existingRow.total_payable) ||
                Number(existingRow.total) ||
                Number(String(existingRow.grand_total || "").replace(/[^\d]/g, "")) ||
                0;
            } else if (!codAmount) {
              codAmount = Number(
                existingRow.grand_total
                  ? String(existingRow.grand_total).replace(/[^\d]/g, "")
                  : existingRow.total_price || existingRow.total || 5450,
              );
            }
            productName = productName || existingRow.product_name || "Pack ORVA";
          }
        } catch (fetchErr) {
          console.warn("[API /api/delivery] Could not fetch existing order from Supabase:", fetchErr);
        }

        // 1.1 Check fallback store for tracking if not found in Supabase
        if (!existingTracking) {
          const allStored = getStoredFallbackOrders();
          const fbMatch = allStored.find((f) => f.id === orderId || f.orderNumber === orderId);
          if (fbMatch && ((fbMatch as any).redex_tracking_code || (fbMatch as any).tracking_code)) {
            existingTracking = (fbMatch as any).redex_tracking_code || (fbMatch as any).tracking_code;
          }
        }

        // 1.2 Duplicate Dispatch Prevention Guard
        if (existingTracking && !body.forceRecreate) {
          return NextResponse.json(
            {
              success: false,
              error: `هذا الطلب تم إرساله مسبقاً إلى Redex برقم تتبع نشط (${existingTracking}). يرجى استخدام تحويل الطلبية أو طباعة الوصل مباشرة.`,
              trackingCode: existingTracking,
              trackingNumber: existingTracking,
              alreadyDispatched: true,
              labelUrl: `/api/delivery?action=label_pdf&tracking=${encodeURIComponent(existingTracking)}`,
            },
            { status: 409 },
          );
        }

        // 2. Validate essential inputs (69 Algerian Wilayas)
        const finalWilayaCode = extractWilayaCode69(wilayaCode || wilayaName);
        if (!finalWilayaCode || finalWilayaCode < 1 || finalWilayaCode > 69) {
          return NextResponse.json(
            {
              success: false,
              error: `رمز ولاية غير صالح (${wilayaCode || wilayaName}). يجب اختيار ولاية جزائرية بين 1 و 69.`,
            },
            { status: 400 },
          );
        }

        const cleanPhone = cleanAlgerianPhone(clientPhone);
        if (!cleanPhone || cleanPhone.length < 9) {
          return NextResponse.json(
            {
              success: false,
              error: `رقم هاتف العميل غير صالح (${clientPhone}). يجب إدخال 10 أرقام صحيحة.`,
            },
            { status: 400 },
          );
        }

        if (!Number(codAmount) || Number(codAmount) <= 0) {
          return NextResponse.json(
            {
              success: false,
              error: "مبلغ الدفع عند الاستلام (COD) يجب أن يكون أكبر من 0 د.ج.",
            },
            { status: 400 },
          );
        }

        const requestedCourierId =
          String(body.courierId || body.courier || "redex")
            .trim()
            .toLowerCase() || "redex";
        const resolvedCourier = await getCourierProviderManager().resolveConfiguredProvider(requestedCourierId);

        if (resolvedCourier?.config && resolvedCourier.config.family !== "ecotrack") {
          const requestedStopDesk = stopDeskFlag === 1;
          const communeHasOffice = requestedStopDesk
            ? await communeSupportsLocalStopDesk(finalWilayaCode, rawCommune || "")
            : false;
          const effectiveDeliveryType = requestedStopDesk && communeHasOffice ? "STOP_DESK" : "DOMICILE";
          const carrierAddress = resolveSafeCarrierAddress(address, rawCommune, wilayaName, rawCommune);
          const fallbackRemark =
            requestedStopDesk && effectiveDeliveryType === "DOMICILE"
              ? [notes, "طلب استلام من المكتب (بلدية بدون مكتب: توصيل عادي)"].filter(Boolean).join(" | ").slice(0, 240)
              : notes;
          const providerRes = await resolvedCourier.provider.createParcel(
            {
              orderNumber: reference,
              customerName: clientName,
              customerPhone: cleanPhone,
              customerPhone2: clientPhone2 ? cleanAlgerianPhone(clientPhone2) : undefined,
              wilayaCode: finalWilayaCode,
              wilayaName: wilayaName || "",
              communeName: rawCommune || "Centre",
              address: carrierAddress,
              deliveryType: effectiveDeliveryType,
              stopDeskId: effectiveDeliveryType === "STOP_DESK" ? stopDeskCode || undefined : undefined,
              amountToCollect: Number(codAmount),
              productDescription: productName,
              remark: fallbackRemark,
              boutique: "ORVA Store",
            },
            resolvedCourier.credentials,
          );
          if (!providerRes.success || !providerRes.trackingCode) {
            return NextResponse.json(
              {
                success: false,
                error: providerRes.error ?? `فشل إنشاء الإرسالية لدى ${resolvedCourier.provider.name}`,
              },
              { status: 422 },
            );
          }
          const trackingCode = providerRes.trackingCode;
          await bestEffortPatchOrderExtra(
            supabase,
            { orPairs: buildOrderIdPairs(orderId) },
            {
              in_redex: true,
              redex_tracking_code: trackingCode,
              tracking_code: trackingCode,
              courier: resolvedCourier.config.name.toUpperCase(),
              courier_id: resolvedCourier.config.id,
              status: "PUSHED",
              courier_status: "prete_a_expedier",
              courier_status_ar: "جاهز للإرسال",
              normalized_courier_status: "ready_to_ship",
              courier_location_stage: "ready",
              status_source: "courier_api",
              updated_at: new Date().toISOString(),
            },
          );
          if (supabase && existingOrderRow) {
            await notifyMetaCapiStatusChange({
              orderId: existingOrderRow.order_id || existingOrderRow.order_number || String(orderId),
              previousStatus: existingOrderRow.status,
              nextStatus: "PUSHED",
              orderSnapshot: existingOrderRow,
            });
          }
          return NextResponse.json({
            success: true,
            trackingCode,
            trackingNumber: trackingCode,
            redexTrackingId: trackingCode,
            status: "prete_a_expedier",
            carrierStatus: "prete_a_expedier",
            carrierStatusAr: "جاهز للإرسال",
            orderStatus: "PUSHED",
            courierId: resolvedCourier.config.id,
            courierName: resolvedCourier.config.nameAr || resolvedCourier.config.name,
            labelUrl: `/api/delivery?action=label_pdf&tracking=${encodeURIComponent(trackingCode)}&courier=${encodeURIComponent(resolvedCourier.config.id)}`,
            validated: false,
            routedViaMotherWilaya: providerRes.routedViaMotherWilaya,
            message: `تم إنشاء إرسالية الطلبية #${orderId} لدى ${resolvedCourier.config.nameAr || resolvedCourier.config.name} بنجاح. رقم التتبع: ${trackingCode}`,
          });
        }

        const ecotrack = getEcoTrackClient(
          resolvedCourier?.config
            ? {
                courierId: resolvedCourier.config.id,
                baseUrl: resolvedCourier.config.baseUrl,
                token: resolvedCourier.config.apiToken,
              }
            : requestedCourierId === "redex"
              ? undefined
              : { courierId: requestedCourierId },
        );

        // 3. Intelligent Commune Resolver & Stop-Desk Fallback to Home Delivery when commune has no local office
        const requestedStopDesk = stopDeskFlag === 1;
        const resolved = await ecotrack.resolveCommuneForWilaya(finalWilayaCode, rawCommune);
        const finalCommune = resolved.resolvedCommune;
        let hasLocalDesk = resolved.hasStopDesk;
        if (requestedStopDesk && !hasLocalDesk) {
          // Cross-check local courier_stop_desks DB table when live commune flag isn't set
          const localDbDesk = await communeSupportsLocalStopDesk(finalWilayaCode, rawCommune || finalCommune);
          if (localDbDesk && resolved.stopDeskStationCode) {
            // Only honor DB override if EcoTrack wasn't explicitly false on that commune
            const liveList = await ecotrack.getCommunes(finalWilayaCode);
            const liveMatched = liveList.find((c) => c.nom === finalCommune);
            if (!liveMatched || Number(liveMatched.has_stop_desk) === 1) {
              hasLocalDesk = true;
            }
          }
        }

        let effectiveStopDeskFlag = requestedStopDesk && hasLocalDesk ? 1 : 0;
        let stopDeskDowngradedToHome = requestedStopDesk && effectiveStopDeskFlag === 0;
        const finalStopDeskCode =
          effectiveStopDeskFlag === 1 ? stopDeskCode || resolved.stopDeskStationCode || undefined : undefined;

        const finalAddress = resolveSafeCarrierAddress(address, rawCommune, wilayaName, finalCommune);

        const baseNotes =
          rawCommune && rawCommune !== finalCommune
            ? notes
              ? `${notes} (بلدية: ${rawCommune})`
              : `بلدية: ${rawCommune}`
            : notes;
        const finalNotes = stopDeskDowngradedToHome
          ? [baseNotes, "طلب استلام من المكتب (بلدية بدون مكتب: توصيل عادي)"].filter(Boolean).join(" | ").slice(0, 240)
          : baseNotes;

        // 4. Create parcel in Redex / EcoTrack
        let createResult = await ecotrack.createOrder({
          reference,
          nom_client: clientName,
          telephone: cleanPhone,
          telephone_2: clientPhone2 ? cleanAlgerianPhone(clientPhone2) : undefined,
          adresse: finalAddress,
          commune: finalCommune,
          code_wilaya: finalWilayaCode,
          montant: Number(codAmount),
          type: 1, // Livraison
          stop_desk: effectiveStopDeskFlag,
          code_postal: finalStopDeskCode,
          produit: productName,
          remarque: finalNotes,
          boutique: "ORVA Store",
        });

        // Safety net: if carrier rejects stop_desk=1 (HTTP 422 stop-desk/bureau error), retry once as Home Delivery (stop_desk=0) with original Stop-Desk COD amount
        if (
          !createResult.success &&
          effectiveStopDeskFlag === 1 &&
          /stop[\s_-]?desk|desk|bureau|مكتب|commune/i.test(String(createResult.error || ""))
        ) {
          effectiveStopDeskFlag = 0;
          stopDeskDowngradedToHome = true;
          createResult = await ecotrack.createOrder({
            reference,
            nom_client: clientName,
            telephone: cleanPhone,
            telephone_2: clientPhone2 ? cleanAlgerianPhone(clientPhone2) : undefined,
            adresse: finalAddress,
            commune: finalCommune,
            code_wilaya: finalWilayaCode,
            montant: Number(codAmount),
            type: 1,
            stop_desk: 0,
            produit: productName,
            remarque: [baseNotes, "تحويل تلقائي للتوصيل للمنزل (لا يوجد مكتب في البلدية)"]
              .filter(Boolean)
              .join(" | ")
              .slice(0, 240),
            boutique: "ORVA Store",
          });
        }

        if (!createResult.success || !createResult.tracking) {
          return NextResponse.json(
            {
              success: false,
              error: createResult.error ?? "فشل إرسال الطلب إلى شركة التوصيل Redex",
              raw: createResult.raw,
            },
            { status: 422 },
          );
        }

        const trackingCode = createResult.tracking;

        // 5. Redex Requirement B (Defect APP-01 Remediation):
        // Initial parcel creation calls createOrder() only and preserves the initial "Prêt à expédier" state.
        // Auto-validation (validOrder) is strictly prohibited upon creation.

        // 6. Record shipment in deliveries table
        let delivUpsertSuccess = false;
        try {
          const { error: delivErr } = await supabase.from("deliveries").upsert(
            {
              order_id: String(orderId),
              provider: "REDEX",
              tracking_number: trackingCode,
              status: "CREATED",
              carrier_status: "prete_a_expedier",
              carrier_status_ar: "جاهز للإرسال",
              raw_response: {
                redex_response: createResult.raw,
                validated: false,
                pushed_at: new Date().toISOString(),
                commune_resolved: finalCommune,
                original_commune: rawCommune,
                customer_requested_stop_desk: requestedStopDesk,
                dispatched_carrier_mode: effectiveStopDeskFlag === 1 ? "STOP_DESK" : "DOMICILE",
                stop_desk_fallback_to_home: stopDeskDowngradedToHome,
              },
              updated_at: new Date().toISOString(),
            },
            { onConflict: "tracking_number" },
          );

          delivUpsertSuccess = !delivErr;
          if (delivErr) {
            console.warn("[API /api/delivery] Deliveries table record error:", delivErr);
          }
        } catch (delivErr) {
          console.warn("[API /api/delivery] Deliveries table record warning:", delivErr);
        }

        // 7. Update Supabase orders table: Mark in_redex and tracking codes, transition to PUSHED (ORVA: "Pushed to Redex")
        let orderUpdateSuccess = false;
        try {
          const baseDispatchUpdate = {
            in_redex: true,
            redex_tracking_code: trackingCode,
            tracking_code: trackingCode,
            courier: "REDEX",
            status: "PUSHED",
            updated_at: new Date().toISOString(),
          };

          let { data: updatedOrderRows, error: orderUpdateErr } = await applyOrEquals(
            supabase.from("orders").update({
              ...baseDispatchUpdate,
              redex_tracking_id: trackingCode,
            }),
            buildOrderIdPairs(orderId),
          ).select("id, status");

          if (
            orderUpdateErr &&
            (orderUpdateErr.code === "PGRST204" || orderUpdateErr.message?.includes("redex_tracking_id"))
          ) {
            const retryUpdate = await applyOrEquals(
              supabase.from("orders").update(baseDispatchUpdate),
              buildOrderIdPairs(orderId),
            ).select("id, status");
            updatedOrderRows = retryUpdate.data;
            orderUpdateErr = retryUpdate.error;
          }

          orderUpdateSuccess = !orderUpdateErr && Array.isArray(updatedOrderRows) && updatedOrderRows.length > 0;
          if (orderUpdateSuccess) {
            await notifyMetaCapiStatusChange({
              orderId: existingOrderRow?.order_id || existingOrderRow?.order_number || String(orderId),
              previousStatus: existingOrderRow?.status ?? "PENDING",
              nextStatus: "PUSHED",
              orderSnapshot: existingOrderRow ?? undefined,
            });
          }
          if (orderUpdateErr) {
            console.warn("[API /api/delivery] Supabase dispatch update warning:", orderUpdateErr);
          }
        } catch (dbErr) {
          console.warn("[API /api/delivery] Supabase dispatch update exception:", dbErr);
        }

        const supabaseUpdated = delivUpsertSuccess && orderUpdateSuccess;

        // 8. Update Fallback store
        const allStored = getStoredFallbackOrders();
        let matchedInFallback = false;
        for (const fb of allStored) {
          if (fb.id === orderId || fb.orderNumber === orderId) {
            fb.status = "PUSHED" as any;
            (fb as any).in_redex = true;
            fb.redexTrackingId = trackingCode;
            (fb as any).redex_tracking_id = trackingCode;
            (fb as any).redex_tracking_code = trackingCode;
            (fb as any).tracking_code = trackingCode;
            (fb as any).carrier_status = "prete_a_expedier";
            (fb as any).carrier_status_ar = "جاهز للإرسال";
            matchedInFallback = true;
          }
        }
        if (!matchedInFallback) {
          allStored.push({
            id: String(orderId),
            orderNumber: String(orderId),
            customerName: body.fullName || "Client",
            customerPhone: cleanPhone,
            customerPhone2: clientPhone2 ? cleanAlgerianPhone(clientPhone2) : null,
            wilayaCode: finalWilayaCode,
            wilayaName: body.wilaya || "",
            communeName: finalCommune,
            deliveryType: stopDeskFlag === 1 ? "STOP_DESK" : "DOMICILE",
            deliveryAddress: finalAddress,
            packId: "custom",
            productName,
            productPrice: Number(codAmount),
            shippingFee: 0,
            totalPayable: Number(codAmount),
            status: "PUSHED",
            originHub: "BISKRA_07",
            createdAt: new Date().toISOString(),
            remarks: [],
            in_redex: true,
            redex_tracking_code: trackingCode,
            tracking_code: trackingCode,
            carrier_status: "prete_a_expedier",
            carrier_status_ar: "جاهز للإرسال",
          } as any);
        }
        saveAllFallbackOrders(allStored);

        return NextResponse.json({
          success: true,
          trackingCode,
          trackingNumber: trackingCode,
          redexTrackingId: trackingCode,
          status: "prete_a_expedier",
          carrierStatus: "prete_a_expedier",
          carrierStatusAr: "جاهز للإرسال",
          orderStatus: "PUSHED",
          courierId: "redex",
          courierName: "Redex Express (EcoTrack)",
          dispatchedMode: effectiveStopDeskFlag === 1 ? "STOP_DESK" : "DOMICILE",
          stopDeskFallbackToHome: stopDeskDowngradedToHome,
          labelUrl: `/api/delivery?action=label_pdf&tracking=${encodeURIComponent(trackingCode)}`,
          validated: false,
          supabaseSynced: supabaseUpdated,
          message: stopDeskDowngradedToHome
            ? `تم إنشاء إرسالية الطلبية #${orderId} لدى شركة التوصيل (توصيل للمنزل لعدم توفر مكتب في بلدية ${rawCommune || finalCommune} مع الإبقاء على رسوم المكتب). رقم التتبع: ${trackingCode}`
            : `تم إنشاء إرسالية الطلبية #${orderId} بنجاح لدى شركة التوصيل (جاهز للإرسال). رقم التتبع: ${trackingCode}`,
        });
      });
    }

    // Hard delete (dashboard "حذف")
    if (action === "delete" || action === "hard_delete") {
      const orderId = body.orderId || body.orderNumber || body.id || body.tracking;
      const result = await executeOrderHardDeletion(orderId);
      return NextResponse.json(result, { status: result.success ? 200 : 400 });
    }

    // Bulk hard delete: { orderIds: string[] }
    if (action === "bulk_delete") {
      const ids: string[] = Array.isArray(body.orderIds) ? body.orderIds.map(String).slice(0, 500) : [];
      if (ids.length === 0) {
        return NextResponse.json({ success: false, error: "orderIds array required" }, { status: 400 });
      }
      const deletedIds: string[] = [];
      const failed: { orderId: string; error: string }[] = [];
      for (const id of ids) {
        const result = await executeOrderHardDeletion(id);
        if (result.success) deletedIds.push(id);
        else failed.push({ orderId: id, error: result.error ?? "Delete failed" });
      }
      return NextResponse.json(
        {
          success: deletedIds.length > 0,
          deletedCount: deletedIds.length,
          deletedIds,
          failedCount: failed.length,
          failed,
          error: deletedIds.length === 0 ? (failed[0]?.error ?? "No orders deleted") : undefined,
        },
        { status: deletedIds.length > 0 ? 200 : 400 },
      );
    }

    return NextResponse.json({ success: false, error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    console.error("[API /api/delivery] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "Server error occurred") },
      { status: 500 },
    );
  }
}

// ── DELETE HANDLER ──────────────────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  const adminSession = await getVerifiedAdminSession(request);
  if (!adminSession?.sid || adminSession.role !== "admin") {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const orderId =
      searchParams.get("orderId") ||
      searchParams.get("id") ||
      searchParams.get("tracking") ||
      body.orderId ||
      body.id ||
      body.tracking;
    const isHardDelete = searchParams.get("hard") === "true" || body.hard === true;

    if (!orderId) {
      return NextResponse.json({ success: false, error: "معرّف الطلبية (orderId) مطلوب" }, { status: 400 });
    }

    if (isHardDelete) {
      const result = await executeOrderHardDeletion(orderId);
      return NextResponse.json(result);
    }

    // Default DELETE is cancellation (preserves order history)
    const verifiedActor = `admin:${String(adminSession.sid).slice(0, 8)}`;
    const result = await executeOrderCancellation(orderId, body.reason, verifiedActor);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error("[API /api/delivery] DELETE error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "Delete error occurred") },
      { status: 500 },
    );
  }
}
