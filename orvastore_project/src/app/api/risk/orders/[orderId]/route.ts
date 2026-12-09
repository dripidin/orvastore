import { type NextRequest, NextResponse } from "next/server";

import {
  type ApiErrorEnvelope,
  RiskOrderMutationInputSchema,
  type RiskOrderMutationResponse,
} from "@/lib/risk/contracts";
import { mutateOrderRiskDisposition } from "@/lib/risk/spams-service";
import { resolveAdminOrLocalDevDemoContext } from "@/lib/security/demo-guard";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { authorized, adminSession, demoMode } = await resolveAdminOrLocalDevDemoContext(request);
  if (!authorized) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "انتهت جلسة الإدارة. يرجى تسجيل الدخول مجدداً." },
    };
    return NextResponse.json(err, { status: 401 });
  }

  const { orderId: rawOrderId } = await context.params;
  let orderId = "";
  try {
    orderId = decodeURIComponent(rawOrderId).trim();
  } catch {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "INVALID_ORDER_ID", message: "معرّف الطلبية غير صالح." },
    };
    return NextResponse.json(err, { status: 400 });
  }
  if (!orderId) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "MISSING_ORDER_ID", message: "معرّف الطلبية مطلوب." },
    };
    return NextResponse.json(err, { status: 400 });
  }

  const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  const parsed = RiskOrderMutationInputSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "إجراء المخاطر غير صالح.",
        details: parsed.error.flatten(),
      },
    };
    return NextResponse.json(err, { status: 400 });
  }

  const actor = adminSession?.sid ? `admin:${adminSession.sid.slice(0, 8)}` : "demo_admin";
  const mutated = await mutateOrderRiskDisposition({
    orderId,
    action: parsed.data.action,
    reason: parsed.data.reason,
    actor,
    demoMode,
  });

  if (!mutated.found) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "ORDER_NOT_FOUND", message: `لم يتم العثور على الطلبية (${orderId}).` },
    };
    return NextResponse.json(err, { status: 404 });
  }

  const payload: RiskOrderMutationResponse = {
    success: true,
    data: {
      orderId: mutated.orderId,
      isSpam: mutated.isSpam,
      riskScore: mutated.riskScore,
      riskLevel: mutated.riskLevel,
      riskDecision: mutated.riskDecision,
      leadSignalDispatched: mutated.leadSignalDispatched,
    },
  };
  return NextResponse.json(payload, { status: 200 });
}
