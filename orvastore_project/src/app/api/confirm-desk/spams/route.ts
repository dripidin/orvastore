import { type NextRequest, NextResponse } from "next/server";

import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { type ApiErrorEnvelope, SpamsListQuerySchema } from "@/lib/risk/contracts";
import { listQuarantinedSpams } from "@/lib/risk/spams-service";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
  Pragma: "no-cache",
} as const;

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(stripAdSourceFields(body), { status, headers: NO_STORE_HEADERS });
}

export async function GET(request: NextRequest) {
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "جلسة الفريق مطلوبة." },
    };
    return jsonNoStore(err, 401);
  }

  const parsed = SpamsListQuerySchema.safeParse({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
    level: request.nextUrl.searchParams.get("level") ?? undefined,
    search: request.nextUrl.searchParams.get("search") ?? undefined,
    section: request.nextUrl.searchParams.get("section") ?? undefined,
  });

  if (!parsed.success) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: {
        code: "INVALID_QUERY",
        message: "معاملات البحث أو الترقيم غير صالحة.",
        details: parsed.error.flatten(),
      },
    };
    return jsonNoStore(err, 400);
  }

  const response = await listQuarantinedSpams(parsed.data, { demoMode: false });
  const data = response.data.map((item) => {
    const { attributionSource: _drop, ...rest } = item;
    return rest;
  });
  return jsonNoStore({ ...response, data });
}

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return jsonNoStore({ success: false, error: "Invalid request origin" }, 403);
  }
  return jsonNoStore({ success: false, error: "Use PATCH on /api/confirm-desk/spams/[orderId]" }, 405);
}
