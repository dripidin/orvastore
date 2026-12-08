import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { loadOrderMoneyReport } from "@/lib/reports/load-order-money";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

/**
 * Delivered-order income and return-tariff loss.
 * The payload never includes ad spend, so confirmation members can read it.
 */
export async function GET(request: NextRequest) {
  const admin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  const staff = admin ? null : await verifyActiveStaffSession(request);
  if (!admin && !staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const report = await loadOrderMoneyReport();
    return NextResponse.json(
      { success: true, ...report },
      { status: 200, headers: { "Cache-Control": "no-store, private" } },
    );
  } catch {
    return NextResponse.json({ success: false, error: "تعذر تحميل التقرير." }, { status: 500 });
  }
}
