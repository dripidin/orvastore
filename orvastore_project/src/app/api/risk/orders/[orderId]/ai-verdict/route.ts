import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import type { ApiErrorEnvelope, RiskAiVerdictResponse } from "@/lib/risk/contracts";
import { generateDirectAiRiskVerdict } from "@/lib/risk/spams-service";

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

export async function POST(request: NextRequest, context: RouteContext) {
  const { orderId: rawOrderId } = await context.params;
  const orderId = decodeURIComponent(String(rawOrderId ?? "")).trim();
  if (!orderId) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "MISSING_ORDER_ID", message: "معرّف الطلبية مطلوب." },
    };
    return NextResponse.json(err, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const demoMode = isDemoAllowed(request.nextUrl.searchParams.get("demo") === "1" || body?.demo === true);

  if (!demoMode && !(await verifyAdminSession(request))) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "جلسة الإدارة مطلوبة لطلب تحليل الوكيل الذكي." },
    };
    return NextResponse.json(err, { status: 401 });
  }

  const result = await generateDirectAiRiskVerdict({ orderId, demoMode });
  if (!result.found || !result.judgment || !result.report) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "ORDER_NOT_FOUND", message: `لم يتم العثور على الطلبية (${orderId}).` },
    };
    return NextResponse.json(err, { status: 404 });
  }

  const response: RiskAiVerdictResponse = {
    success: true,
    data: {
      orderId: result.orderId,
      verdict: result.verdict,
      judgment: result.judgment,
      report: result.report,
    },
  };
  return NextResponse.json(response, { status: 200 });
}
