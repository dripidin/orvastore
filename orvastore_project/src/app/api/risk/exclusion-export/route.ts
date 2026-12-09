import { type NextRequest, NextResponse } from "next/server";

import type { ApiErrorEnvelope } from "@/lib/risk/contracts";
import { exportExclusionAudienceCsv } from "@/lib/risk/spams-service";
import { resolveAdminOrLocalDevDemoContext } from "@/lib/security/demo-guard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { authorized, demoMode } = await resolveAdminOrLocalDevDemoContext(request);
  if (!authorized) {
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
