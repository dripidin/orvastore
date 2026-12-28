import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { getCourierProviderManager } from "@/lib/couriers";
import { getEcoTrackClient } from "@/lib/couriers/ecotrack-client";
import { executeRerouteOrder } from "@/lib/delivery/reroute-service";
import { updateOrderContactAndDetails } from "@/lib/orders/order-contact-mutation";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import {
  addStaffOrderRemark,
  applyStaffMemberDiscount,
  bulkUpdateStaffOrderStatus,
  getMemberPayoutRate,
  hasRevealedPhone,
  listStaffCouriersPublic,
  listStaffManagementOrders,
  listStaffOrderQueue,
  pushStaffOrderToCourier,
  recordConfirmationOutcome,
  resolveStaffDiscountPolicy,
  revealOrderPhone,
  summarizeMemberPayout,
  syncStaffAllActiveTracking,
  syncStaffOrderTracking,
  TeamValidationError,
  trackStaffOrder,
  updateStaffCustomerName,
  updateStaffOrderItems,
  updateStaffOrderStatus,
  verifyActiveStaffSession,
} from "@/lib/team/confirmation-team";
import type { StaffManagementScope } from "@/lib/team/staff-management-dto";
import { orderReRoutingSchema } from "@/lib/types/re-routing";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
  Pragma: "no-cache",
} as const;

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(stripAdSourceFields(body), { status, headers: NO_STORE_HEADERS });
}

function parseManagementScope(raw: string | null): StaffManagementScope {
  if (raw === "converted" || raw === "all" || raw === "spams") return raw;
  return "active";
}

async function staffTrackParcel(tracking: string, courierId?: string) {
  const manager = getCourierProviderManager();
  const { provider, credentials } = await manager.resolveConfiguredProvider(courierId || "redex");
  if (provider.getDetailedTracking) {
    return stripAdSourceFields(await provider.getDetailedTracking(tracking, credentials));
  }
  const basic = await provider.getTrackingStatus(tracking, credentials);
  return stripAdSourceFields({
    success: true,
    tracking,
    status: basic.status,
    statusAr: basic.description,
    activity: [],
    remarks: [],
  });
}

const outcomeSchema = z.enum(["confirmed", "rejected", "no_answer"]);

const TERMINAL_STAFF_STATUSES = new Set(["DELIVERED", "RETURNED", "CANCELLED", "RECONCILED"]);

async function resolveAuthorizedStaffOrder(
  memberId: string,
  identifier: string,
  options?: { requireRevealOrOutcome?: boolean },
) {
  const cleanId = identifier.trim();
  const qLower = cleanId.toLowerCase();
  const activeQueue = await listStaffOrderQueue(memberId, "active");
  const matched = activeQueue.find(
    (o) =>
      o.id === cleanId ||
      o.orderNumber === cleanId ||
      (o.trackingCode ? o.trackingCode.toLowerCase() === qLower : false),
  );
  if (!matched) {
    return {
      ok: false as const,
      response: jsonNoStore({ success: false, error: "الطلبية غير متاحة في قائمة التأكيد النشطة." }, 404),
    };
  }
  if (TERMINAL_STAFF_STATUSES.has(String(matched.status || "").toUpperCase())) {
    return {
      ok: false as const,
      response: jsonNoStore({ success: false, error: "لا يمكن تنفيذ هذا الإجراء على طلبية منتهية." }, 409),
    };
  }
  if (options?.requireRevealOrOutcome) {
    const revealed =
      matched.phoneRevealed ||
      Boolean(matched.myOutcome) ||
      (await hasRevealedPhone(memberId, matched.orderNumber)) ||
      (await hasRevealedPhone(memberId, matched.id));
    if (!revealed) {
      return {
        ok: false as const,
        response: jsonNoStore(
          { success: false, error: "يرجى كشف رقم هاتف الطلبية أو تسجيل نتيجة التأكيد أولاً." },
          403,
        ),
      };
    }
  }
  return { ok: true as const, order: matched };
}

export async function GET(request: NextRequest) {
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }

  const action = request.nextUrl.searchParams.get("action") || "";

  if (action === "label_pdf") {
    const tracking = request.nextUrl.searchParams.get("tracking")?.trim() || "";
    if (!tracking) return jsonNoStore({ success: false, error: "Tracking code is required" }, 400);
    const authOrder = await resolveAuthorizedStaffOrder(staff.sub, tracking, { requireRevealOrOutcome: true });
    if (!authOrder.ok) return authOrder.response;
    const resolvedCourier = authOrder.order.courierId || "redex";
    let pdfResult: { success: boolean; buffer?: ArrayBuffer; error?: string };
    if (resolvedCourier !== "redex") {
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(resolvedCourier);
      pdfResult = provider.getLabelPdf
        ? await provider.getLabelPdf(tracking, credentials)
        : await getEcoTrackClient().fetchLabelPdf(tracking);
    } else {
      pdfResult = await getEcoTrackClient().fetchLabelPdf(tracking);
    }
    if (!pdfResult.success || !pdfResult.buffer) {
      return jsonNoStore({ success: false, error: safePublicErrorMessage(new Error(pdfResult.error || ""), "Failed to retrieve PDF label") }, 502);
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

  if (action === "track" || action === "get_tracking") {
    const tracking = request.nextUrl.searchParams.get("tracking")?.trim() || "";
    if (!tracking) return jsonNoStore({ success: false, error: "Tracking code is required" }, 400);
    const authOrder = await resolveAuthorizedStaffOrder(staff.sub, tracking, { requireRevealOrOutcome: true });
    if (!authOrder.ok) return authOrder.response;
    const courierId = authOrder.order.courierId || undefined;
    try {
      const info = await staffTrackParcel(tracking, courierId);
      return jsonNoStore({ success: true, ...((info && typeof info === "object" ? info : {}) as object) });
    } catch (err) {
      return jsonNoStore({ success: false, error: safePublicErrorMessage(err, "تعذر تتبع الشحنة.") }, 400);
    }
  }

  if (action === "discount_policy") {
    const policy = await resolveStaffDiscountPolicy(
      staff.sub,
      request.nextUrl.searchParams.get("orderId") || undefined,
    );
    return jsonNoStore({ success: true, staffDiscount: policy });
  }

  if (action === "get_all_orders") {
    const data = await listStaffManagementOrders(
      staff.sub,
      parseManagementScope(request.nextUrl.searchParams.get("scope")),
    );
    const policy = await resolveStaffDiscountPolicy(staff.sub);
    return jsonNoStore({ success: true, data, orders: data, total: data.length, staffDiscount: policy });
  }

  const scopeParam = request.nextUrl.searchParams.get("scope");
  const scope = scopeParam === "spam" || scopeParam === "all" ? scopeParam : "active";
  const [orders, couriers, allOrders] = await Promise.all([
    listStaffOrderQueue(staff.sub, scope),
    listStaffCouriersPublic(),
    listStaffOrderQueue(staff.sub, "all"),
  ]);
  const trackingOrders = allOrders.filter((o) => Boolean(o.trackingCode));

  return jsonNoStore({
    success: true,
    member: {
      id: staff.sub,
      name: staff.name,
      username: staff.username,
    },
    orders,
    trackingOrders,
    couriers,
    payout: await summarizeMemberPayout(staff.sub, allOrders),
    payoutRateDzd: await getMemberPayoutRate(staff.sub),
    staffDiscount: await resolveStaffDiscountPolicy(staff.sub),
  });
}

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return jsonNoStore({ success: false, error: "Invalid request origin" }, 403);
  }

  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }

  const body = stripAdSourceFields((await request.json().catch(() => ({}))) as Record<string, unknown>);
  const action = String(body.action || request.nextUrl.searchParams.get("action") || "");
  const operatorLabel = `Staff:${staff.username}`;

  try {
    if (action === "reveal") {
      const orderId = String(body.orderId || "").trim();
      if (!orderId) return jsonNoStore({ success: false, error: "معرّف الطلبية مطلوب." }, 400);
      const { reveal, phone } = await revealOrderPhone(staff.sub, orderId);
      return jsonNoStore({ success: true, reveal, phone, visible: true });
    }

    if (action === "outcome") {
      const orderId = String(body.orderId || "").trim();
      const parsed = outcomeSchema.safeParse(body.outcome);
      if (!orderId || !parsed.success) {
        return jsonNoStore({ success: false, error: "معرّف الطلبية ونتيجة التأكيد مطلوبان." }, 400);
      }
      await recordConfirmationOutcome({
        orderId,
        memberId: staff.sub,
        outcome: parsed.data,
        at: new Date().toISOString(),
      });
      return jsonNoStore({ success: true });
    }

    if (action === "cancel") {
      const orderId = String(body.orderId || "").trim();
      if (!orderId) return jsonNoStore({ success: false, error: "معرّف الطلبية مطلوب." }, 400);
      await recordConfirmationOutcome({
        orderId,
        memberId: staff.sub,
        outcome: "rejected",
        at: new Date().toISOString(),
      });
      const reason = String(body.reason || "").trim();
      if (reason) {
        await addStaffOrderRemark(orderId, operatorLabel, `سبب الإلغاء: ${reason}`);
      }
      return jsonNoStore({ success: true, status: "CANCELLED" });
    }

    if (action === "push_courier") {
      const result = await pushStaffOrderToCourier({
        memberId: staff.sub,
        operatorLabel,
        orderId: String(body.orderId || ""),
        courierId: typeof body.courierId === "string" ? body.courierId : undefined,
        deliveryType:
          body.deliveryType === "STOP_DESK" || body.deliveryType === "DOMICILE" ? body.deliveryType : undefined,
        address: typeof body.address === "string" ? body.address : undefined,
        note: typeof body.note === "string" ? body.note : undefined,
      });
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "reroute") {
      const rawPayload = {
        ...body,
        operator: operatorLabel,
      };
      const parsed = orderReRoutingSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return jsonNoStore(
          { success: false, error: parsed.error.issues[0]?.message ?? "بيانات التحويل غير صالحة." },
          400,
        );
      }
      const queue = await listStaffOrderQueue(staff.sub, "all");
      const inQueue = queue.find((o) => o.id === parsed.data.orderId || o.orderNumber === parsed.data.orderId);
      if (!inQueue) {
        return jsonNoStore({ success: false, error: "الطلبية غير متاحة في قائمة التأكيد النشطة." }, 404);
      }
      const result = await executeRerouteOrder(parsed.data, { callerRole: "staff" });
      return jsonNoStore({ ...result }, result.success ? 200 : 400);
    }

    if (action === "add_remark" && !body.tracking && !body.trackingCode) {
      await addStaffOrderRemark(String(body.orderId ?? ""), operatorLabel, String(body.text ?? body.note ?? ""));
      return jsonNoStore({ success: true });
    }

    if (action === "sync_tracking") {
      const updated = await syncStaffOrderTracking({
        memberId: staff.sub,
        orderId: String(body.orderId || ""),
      });
      return jsonNoStore({ success: true, ...updated });
    }

    if (action === "track_order") {
      const targetId = String(body.orderId || body.trackingCode || "").trim();
      if (!targetId) return jsonNoStore({ success: false, error: "معرّف الطلبية أو رقم التتبع مطلوب." }, 400);
      const authOrder = await resolveAuthorizedStaffOrder(staff.sub, targetId, { requireRevealOrOutcome: true });
      if (!authOrder.ok) return authOrder.response;
      const tracked = await trackStaffOrder(authOrder.order.orderNumber || authOrder.order.id);
      return jsonNoStore({ success: true, order: tracked });
    }

    if (action === "apply_discount") {
      const result = await applyStaffMemberDiscount(
        staff.sub,
        String(body.orderId || ""),
        body.discountPercent ?? body.discountDzd,
      );
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "update_items" || action === "update_order_items") {
      const result = await updateStaffOrderItems(String(body.orderId || ""), body.items, staff.sub);
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "update_customer_name") {
      const result = await updateStaffCustomerName(
        String(body.orderId || body.order_id || body.orderNumber || body.id || ""),
        body.customerName ?? body.newCustomerName ?? body.fullName,
        operatorLabel,
        staff.sub,
      );
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "update_order_contact") {
      const targetOrderId = String(body.orderId ?? body.order_id ?? body.orderNumber ?? body.id ?? "").trim();
      if (!targetOrderId) {
        return jsonNoStore({ success: false, error: "معرّف الطلبية مطلوب." }, 400);
      }
      const authOrder = await resolveAuthorizedStaffOrder(staff.sub, targetOrderId);
      if (!authOrder.ok) return authOrder.response;
      const res = await updateOrderContactAndDetails({
        orderId: authOrder.order.orderNumber || authOrder.order.id,
        customerName: typeof body.customerName === "string" ? body.customerName : undefined,
        phone: typeof body.phone === "string" ? body.phone : undefined,
        phone2: body.phone2 === null || typeof body.phone2 === "string" ? body.phone2 : undefined,
        commune: typeof body.commune === "string" ? body.commune : undefined,
        deliveryAddress:
          body.deliveryAddress === null || typeof body.deliveryAddress === "string" ? body.deliveryAddress : undefined,
        deliveryType: typeof body.deliveryType === "string" ? body.deliveryType : undefined,
        adminNote: typeof body.adminNote === "string" ? body.adminNote : undefined,
        actor: operatorLabel,
        syncCourier: body.syncCourier !== false,
      });
      return jsonNoStore(res, res.success ? 200 : (res.httpStatus ?? 400));
    }

    if (action === "update_status") {
      const result = await updateStaffOrderStatus(
        String(body.orderId || ""),
        String(body.status || ""),
        operatorLabel,
        staff.sub,
      );
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "bulk_update_status") {
      const ids = Array.isArray(body.orderIds) ? body.orderIds.map((id) => String(id)) : [];
      const result = await bulkUpdateStaffOrderStatus(ids, String(body.status || ""), operatorLabel, staff.sub);
      return jsonNoStore({ success: true, ...result });
    }

    if (action === "sync_all_active") {
      const result = await syncStaffAllActiveTracking(staff.sub);
      return jsonNoStore({
        success: true,
        ...result,
        message: `تم فحص ${result.checkedCount} شحنة وتحديث ${result.updatedCount}.`,
      });
    }

    if (action === "courier_remark" || (action === "add_remark" && body.tracking)) {
      const tracking = String(body.tracking || body.trackingCode || "").trim();
      const content = String(body.content || body.remarque || body.text || body.note || "").trim();
      if (!tracking || !content) {
        return jsonNoStore({ success: false, error: "رقم التتبع ومحتوى الملاحظة مطلوبان" }, 400);
      }
      const authOrder = await resolveAuthorizedStaffOrder(staff.sub, tracking);
      if (!authOrder.ok) return authOrder.response;
      const courierId = authOrder.order.courierId || "redex";
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      const res = provider.addRemark
        ? await provider.addRemark(tracking, content, credentials)
        : await getEcoTrackClient().addRemark(tracking, content);
      return jsonNoStore({ ...stripAdSourceFields(res ?? {}), success: Boolean(res?.success) });
    }

    if (action === "validate_order") {
      const tracking = String(body.tracking || body.orderId || "").trim();
      if (!tracking) return jsonNoStore({ success: false, error: "رقم التتبع مطلوب." }, 400);
      const authOrder = await resolveAuthorizedStaffOrder(staff.sub, tracking);
      if (!authOrder.ok) return authOrder.response;
      const courierId = authOrder.order.courierId || "redex";
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(courierId);
      if (provider.validateParcel) {
        const res = await provider.validateParcel(tracking, Number(body.askCollection ?? 0), credentials);
        return jsonNoStore({ ...stripAdSourceFields(res || {}), success: true, trackingCode: tracking });
      }
      return jsonNoStore({ success: true, trackingCode: tracking, status: "validee" });
    }

    return jsonNoStore({ success: false, error: "Unknown action" }, 400);
  } catch (err) {
    if (err instanceof TeamValidationError) {
      return jsonNoStore({ success: false, error: err.message }, err.status);
    }
    return jsonNoStore({ success: false, error: safePublicErrorMessage(err, "تعذر تنفيذ العملية.") }, 400);
  }
}
