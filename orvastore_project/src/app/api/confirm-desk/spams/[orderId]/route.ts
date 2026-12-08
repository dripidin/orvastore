import { type NextRequest, NextResponse } from "next/server";

import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import {
  type ApiErrorEnvelope,
  RiskOrderMutationInputSchema,
  type RiskOrderMutationResponse,
} from "@/lib/risk/contracts";
import { mutateOrderRiskDisposition } from "@/lib/risk/spams-service";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderId: string }> };

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(stripAdSourceFields(body), { status });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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

  const rawBody = stripAdSourceFields((await request.json().catch(() => null)) as Record<string, unknown> | null);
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
    return jsonNoStore(err, 400);
  }

  const mutated = await mutateOrderRiskDisposition({
    orderId,
    action: parsed.data.action,
    reason: parsed.data.reason,
    actor: `Staff:${staff.username}`,
    skipAdLead: true,
  });

  if (!mutated.found) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "ORDER_NOT_FOUND", message: `لم يتم العثور على الطلبية (${orderId}).` },
    };
    return jsonNoStore(err, 404);
  }
  if (mutated.rejectedCode === "NOT_SPAM") {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "NOT_SPAM", message: "أرشفة الطلبية الوهمية متاحة لطلبيات السبام فقط." },
    };
    return jsonNoStore(err, 403);
  }

  const payload: RiskOrderMutationResponse = {
    success: true,
    data: {
      orderId: mutated.orderId,
      isSpam: mutated.isSpam,
      riskScore: mutated.riskScore,
      riskLevel: mutated.riskLevel,
      riskDecision: mutated.riskDecision,
      leadSignalDispatched: false,
    },
  };
  return jsonNoStore(payload);
}
