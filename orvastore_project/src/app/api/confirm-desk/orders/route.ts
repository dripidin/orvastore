import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { executeRerouteOrder } from "@/lib/delivery/reroute-service";
import {
  addStaffOrderRemark,
  listStaffCouriersPublic,
  listStaffOrderQueue,
  pushStaffOrderToCourier,
  recordConfirmationOutcome,
  revealOrderPhone,
  syncStaffOrderTracking,
  TeamValidationError,
  verifyActiveStaffSession,
} from "@/lib/team/confirmation-team";
import { orderReRoutingSchema } from "@/lib/types/re-routing";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
  Pragma: "no-cache",
} as const;

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

const outcomeSchema = z.enum(["confirmed", "rejected", "no_answer"]);

export async function GET(request: NextRequest) {
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }

  const [orders, couriers] = await Promise.all([listStaffOrderQueue(staff.sub), listStaffCouriersPublic()]);
  const trackingOrders = orders.filter((o) => Boolean(o.trackingCode));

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

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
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
      const queue = await listStaffOrderQueue(staff.sub);
      const inQueue = queue.find((o) => o.id === parsed.data.orderId || o.orderNumber === parsed.data.orderId);
      if (!inQueue) {
        return jsonNoStore({ success: false, error: "الطلبية غير متاحة في قائمة التأكيد النشطة." }, 404);
      }
      const result = await executeRerouteOrder(parsed.data, { callerRole: "staff" });
      return jsonNoStore({ ...result }, result.success ? 200 : 400);
    }

    if (action === "add_remark") {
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

    return jsonNoStore({ success: false, error: "Unknown action" }, 400);
  } catch (err) {
    if (err instanceof TeamValidationError) {
      return jsonNoStore({ success: false, error: err.message }, err.status);
    }
    return jsonNoStore({ success: false, error: err instanceof Error ? err.message : "تعذر تنفيذ العملية." }, 400);
  }
}
