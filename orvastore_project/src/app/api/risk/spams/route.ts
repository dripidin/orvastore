import { type NextRequest, NextResponse } from "next/server";

import { type ApiErrorEnvelope, SpamsListQuerySchema } from "@/lib/risk/contracts";
import { listQuarantinedSpams } from "@/lib/risk/spams-service";
import { resolveAdminOrLocalDevDemoContext } from "@/lib/security/demo-guard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { authorized, demoMode } = await resolveAdminOrLocalDevDemoContext(request);
  if (!authorized) {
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
