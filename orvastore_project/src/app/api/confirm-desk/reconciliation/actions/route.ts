import { type NextRequest, NextResponse } from "next/server";

import { runReconciliationActionsPost } from "@/app/api/reconciliation/actions/route";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const res = await runReconciliationActionsPost(request, `Staff:${staff.username}`, { skipAdSignals: true });
  const data = await res.json().catch(() => ({ success: false }));
  return NextResponse.json(stripAdSourceFields(data), { status: res.status });
}
