import { type NextRequest, NextResponse } from "next/server";

import type { ApiErrorEnvelope, RiskAiVerdictResponse } from "@/lib/risk/contracts";
import { generateDirectAiRiskVerdict } from "@/lib/risk/spams-service";
import { resolveAdminOrLocalDevDemoContext } from "@/lib/security/demo-guard";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderId: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const { authorized, demoMode } = await resolveAdminOrLocalDevDemoContext(request);
  if (!authorized) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "جلسة الإدارة مطلوبة لطلب تحليل الوكيل الذكي." },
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

  const result = await generateDirectAiRiskVerdict({ orderId, demoMode });
  if (!result.found) {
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
    },
  };
  return NextResponse.json(response, { status: 200 });
}
