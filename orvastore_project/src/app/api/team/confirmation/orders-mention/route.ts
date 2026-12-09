import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import {
  resolveChatMentionOrdersByCodes,
  searchChatMentionOrders,
  verifyActiveStaffSession,
} from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

function jsonNoStore(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
    },
  });
}

export async function GET(request: NextRequest) {
  const actorParam = request.nextUrl.searchParams.get("actor");
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const idsParam = request.nextUrl.searchParams.get("ids") ?? "";
  const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? 10);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(25, Math.trunc(rawLimit))) : 10;

  let role: "admin" | "staff" | null = null;
  let memberId = "";

  if (actorParam === "admin") {
    const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
    if (!isAdmin) return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
    role = "admin";
  } else if (actorParam === "staff") {
    const staff = await verifyActiveStaffSession(request);
    if (!staff) return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
    role = "staff";
    memberId = staff.sub;
  } else {
    const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
    if (isAdmin) {
      role = "admin";
    } else {
      const staff = await verifyActiveStaffSession(request);
      if (staff) {
        role = "staff";
        memberId = staff.sub;
      }
    }
  }

  if (!role) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }

  try {
    const codes = idsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const [orders, byCode] = await Promise.all([
      searchChatMentionOrders({ role, memberId, query, limit }),
      codes.length > 0 ? resolveChatMentionOrdersByCodes({ role, memberId, codes }) : Promise.resolve({}),
    ]);

    return jsonNoStore({
      success: true,
      role: role === "admin" ? "admin" : "confirmer",
      orders,
      byCode,
    });
  } catch (err) {
    console.error("[API /api/team/confirmation/orders-mention] Error:", err);
    return jsonNoStore({ success: false, error: safePublicErrorMessage(err, "تعذر جلب بيانات الطلبيات.") }, 500);
  }
}
