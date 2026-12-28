import { type NextRequest, NextResponse } from "next/server";

import { getVerifiedAdminSession } from "@/lib/auth/admin-auth";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { runReconciliationAiSummaryPost } from "@/lib/reconciliation/ai-summary-handler";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const adminSession = await getVerifiedAdminSession(request);
  if (adminSession?.sid && adminSession.role === "admin") {
    return runReconciliationAiSummaryPost(request);
  }
  const staff = await verifyActiveStaffSession(request);
  if (staff) {
    return NextResponse.json(
      { success: false, error: "Forbidden: Administrator session required for AI reconciliation summary." },
      { status: 403 },
    );
  }
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}
