import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { countQuarantinedSpamQueue } from "@/lib/risk/spams-service";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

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

/** Cheap spam-queue count for the nav badge. Does not return order rows. */
export async function GET(request: NextRequest) {
  const demoMode = isDemoRequestAllowed(request);
  const admin = demoMode || (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  const staff = admin ? null : await verifyActiveStaffSession(request);
  if (!admin && !staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const count = await countQuarantinedSpamQueue({ demoMode });
  return NextResponse.json(
    { success: true, count },
    { status: 200, headers: { "Cache-Control": "no-store, private" } },
  );
}
