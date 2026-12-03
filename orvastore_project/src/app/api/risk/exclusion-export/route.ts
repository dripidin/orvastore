import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import type { ApiErrorEnvelope } from "@/lib/risk/contracts";
import { exportExclusionAudienceCsv } from "@/lib/risk/spams-service";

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
      error: { code: "UNAUTHORIZED", message: "جلسة الإدارة مطلوبة لتصدير جمهور الاستبعاد." },
    };
    return NextResponse.json(err, { status: 401 });
  }

  const csvContent = await exportExclusionAudienceCsv({ demoMode });
  const dateStamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orva-ad-exclusion-sha256-${dateStamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
