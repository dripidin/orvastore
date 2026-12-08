import { type NextRequest, NextResponse } from "next/server";

import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import type { ApiErrorEnvelope, RiskAiVerdictResponse } from "@/lib/risk/contracts";
import { generateDirectAiRiskVerdict } from "@/lib/risk/spams-service";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderId: string }> };

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(stripAdSourceFields(body), { status });
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!verifyStaffCsrfOrigin(request)) {
    return jsonNoStore({ success: false, error: { code: "FORBIDDEN", message: "Invalid request origin" } }, 403);
  }

  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "جلسة الفريق مطلوبة." },
    };
    return jsonNoStore(err, 401);
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = decodeURIComponent(String(rawOrderId ?? "")).trim();
  if (!orderId) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "MISSING_ORDER_ID", message: "معرّف الطلبية مطلوب." },
    };
    return jsonNoStore(err, 400);
  }

  const result = await generateDirectAiRiskVerdict({
    orderId,
    demoMode: false,
    requireSpam: true,
    omitAdClickIds: true,
  });
  if (!result.found) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "ORDER_NOT_FOUND", message: `لم يتم العثور على الطلبية (${orderId}).` },
    };
    return jsonNoStore(err, 404);
  }
  if (result.notSpam || !result.judgment || !result.report) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "NOT_SPAM", message: "حكم الوكيل متاح لطلبيات السبام فقط." },
    };
    return jsonNoStore(err, 403);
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
  return jsonNoStore(response);
}
