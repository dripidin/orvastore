import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import {
  type AbandonedOrderStatus,
  listAbandonedOrders,
  updateAbandonedOrderStatus,
} from "@/lib/conversion/abandoned-orders";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

async function resolveActor(request: NextRequest): Promise<{ ok: boolean; isAdmin: boolean }> {
  const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  if (isAdmin) return { ok: true, isAdmin: true };
  const staff = await verifyActiveStaffSession(request);
  if (staff) return { ok: true, isAdmin: false };
  return { ok: false, isAdmin: false };
}

export async function GET(request: NextRequest) {
  const actor = await resolveActor(request);
  if (!actor.ok) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const rawStatus = request.nextUrl.searchParams.get("status") ?? "all";
  let status: AbandonedOrderStatus | "all" = "all";
  if (rawStatus === "abandoned" || rawStatus === "recovered" || rawStatus === "dismissed") {
    status = rawStatus;
  }

  const rows = await listAbandonedOrders({
    status,
    maskPhones: !actor.isAdmin,
    limit: 100,
  });

  const safeRows = rows.map((row) => ({
    ...row,
    sourceUrl: actor.isAdmin ? row.sourceUrl : null,
  }));

  return NextResponse.json({
    success: true,
    isAdmin: actor.isAdmin,
    abandonedOrders: safeRows,
  });
}

export async function PATCH(request: NextRequest) {
  const actor = await resolveActor(request);
  if (!actor.ok) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!actor.isAdmin && !verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as { id?: unknown; status?: unknown; recoveredOrderId?: unknown };
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const statusRaw = typeof body.status === "string" ? body.status.trim() : "";
    if (!id || (statusRaw !== "abandoned" && statusRaw !== "recovered" && statusRaw !== "dismissed")) {
      return NextResponse.json({ success: false, error: "بيانات التحديث غير صالحة." }, { status: 400 });
    }

    const updated = await updateAbandonedOrderStatus({
      id,
      status: statusRaw,
      recoveredOrderId: typeof body.recoveredOrderId === "string" ? body.recoveredOrderId : undefined,
    });
    if (!updated) {
      return NextResponse.json({ success: false, error: "السجل غير موجود." }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      abandonedOrder: {
        ...updated,
        customerPhone: actor.isAdmin ? updated.customerPhone : updated.customerPhoneMasked,
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: "تعذر تحديث حالة الطلب المتروك." }, { status: 400 });
  }
}
