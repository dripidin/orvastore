import { type NextRequest, NextResponse } from "next/server";

import { countQuarantinedSpamQueue } from "@/lib/risk/spams-service";
import { resolveAdminOrLocalDevDemoContext } from "@/lib/security/demo-guard";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

/** Cheap spam-queue count for the nav badge. Does not return order rows. */
export async function GET(request: NextRequest) {
  const { authorized: admin, demoMode } = await resolveAdminOrLocalDevDemoContext(request);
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
