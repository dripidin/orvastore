import { type NextRequest, NextResponse } from "next/server";

import { getVerifiedAdminSession } from "@/lib/auth/admin-auth";
import {
  type ApiErrorEnvelope,
  RiskOrderMutationInputSchema,
  type RiskOrderMutationResponse,
} from "@/lib/risk/contracts";
import { mutateOrderRiskDisposition } from "@/lib/risk/spams-service";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderId: string }> };

function isDemoAllowed(wantsDemo: boolean): boolean {
  if (!wantsDemo) return false;
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE === "true" ||
    process.env.ORVA_DEMO_MODE === "true"
  );
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { orderId: rawOrderId } = await context.params;
  const orderId = decodeURIComponent(String(rawOrderId ?? "")).trim();
  if (!orderId) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "MISSING_ORDER_ID", message: "معرّف الطلبية مطلوب." },
    };
    return NextResponse.json(err, { status: 400 });
  }

  const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const demoMode = isDemoAllowed(request.nextUrl.searchParams.get("demo") === "1" || rawBody?.demo === true);

  const adminSession = await getVerifiedAdminSession(request);
  if (!demoMode && (!adminSession || !adminSession.sid || adminSession.role !== "admin")) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "انتهت جلسة الإدارة. يرجى تسجيل الدخول مجدداً." },
    };
    return NextResponse.json(err, { status: 401 });
  }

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
  if (mutated.rejectedCode === "NOT_SPAM") {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "NOT_SPAM", message: "أرشفة الطلبية الوهمية متاحة لطلبيات السبام فقط." },
    };
    return NextResponse.json(err, { status: 403 });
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
