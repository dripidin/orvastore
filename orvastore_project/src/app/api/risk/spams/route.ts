import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { type ApiErrorEnvelope, SpamsListQuerySchema } from "@/lib/risk/contracts";
import { listQuarantinedSpams } from "@/lib/risk/spams-service";

export const dynamic = "force-dynamic";

function isDemoRequestAllowed(request: NextRequest): boolean {
  const wantsDemo = request.nextUrl.searchParams.get("demo") === "1";
  if (!wantsDemo) return false;
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE === "true" ||
    process.env.ORVA_DEMO_MODE === "true"
  );
}

export async function GET(request: NextRequest) {
  const demoMode = isDemoRequestAllowed(request);
  if (!demoMode && !(await verifyAdminSession(request))) {
    const err: ApiErrorEnvelope = {
      success: false,
      error: { code: "UNAUTHORIZED", message: "جلسة الإدارة مطلوبة للوصول إلى سجل السبام." },
    };
    return NextResponse.json(err, { status: 401 });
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
    return NextResponse.json(err, { status: 400 });
  }

  const response = await listQuarantinedSpams(parsed.data, { demoMode });
  return NextResponse.json(response, { status: 200 });
}
