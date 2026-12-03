import { type NextRequest, NextResponse } from "next/server";

import { getVerifiedAdminSession } from "@/lib/auth/admin-auth";
import type { RiskOrderMutationAction } from "@/lib/risk/contracts";
import { mutateOrderRiskDisposition } from "@/lib/risk/spams-service";

export const dynamic = "force-dynamic";

function mapLegacyRiskAction(raw: string): RiskOrderMutationAction | null {
  const upper = raw.trim().toUpperCase();
  if (upper === "TRUST" || upper === "TRUST_SENDER") return "TRUST_SENDER";
  if (upper === "BLOCK" || upper === "BLOCK_SENDER") return "BLOCK_SENDER";
  if (upper === "UNBLOCK" || upper === "MOVE_TO_ORDERS") return "MOVE_TO_ORDERS";
  if (upper === "MOVE_TO_SPAMS" || upper === "SPAM") return "MOVE_TO_SPAMS";
  return null;
}

/**
 * Backwards-compatible `POST /api/risk` shim for `RiskOverrideDialog` callers.
 * Delegates to the canonical `mutateOrderRiskDisposition` service.
 */
export async function POST(request: NextRequest) {
  const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const wantsDemo = request.nextUrl.searchParams.get("demo") === "1" || rawBody?.demo === true;
  const demoMode =
    wantsDemo &&
    (process.env.NODE_ENV !== "production" ||
      process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE === "true" ||
      process.env.ORVA_DEMO_MODE === "true");

  const adminSession = await getVerifiedAdminSession(request);
  if (!demoMode && (!adminSession || !adminSession.sid || adminSession.role !== "admin")) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const orderId = String(rawBody?.orderId ?? "").trim();
  const mappedAction = mapLegacyRiskAction(String(rawBody?.action ?? ""));
  if (!orderId || !mappedAction) {
    return NextResponse.json(
      { success: false, error: "معرّف الطلبية (orderId) والإجراء الصحيح مطلوبان." },
      { status: 400 },
    );
  }

  const actor = adminSession?.sid ? `admin:${adminSession.sid.slice(0, 8)}` : "demo_admin";
  const updated = await mutateOrderRiskDisposition({
    orderId,
    action: mappedAction,
    reason: typeof rawBody?.reason === "string" ? rawBody.reason : undefined,
    actor,
    demoMode,
  });

  if (!updated.found) {
    return NextResponse.json({ success: false, error: "لم يتم العثور على الطلبية." }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    updated: {
      orderId: updated.orderId,
      isSpam: updated.isSpam,
      riskScore: updated.riskScore,
      riskLevel: updated.riskLevel,
      riskDecision: updated.riskDecision,
      leadSignalDispatched: updated.leadSignalDispatched,
    },
  });
}
