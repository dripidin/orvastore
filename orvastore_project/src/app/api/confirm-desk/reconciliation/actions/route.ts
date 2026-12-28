import { type NextRequest, NextResponse } from "next/server";

import { runReconciliationActionsPost } from "@/app/api/reconciliation/actions/route";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

// Least-privilege allowlist: destructive, financial, import, duplicate, COD, push, and status-override actions require admin.
const STAFF_ALLOWED_RECON_ACTIONS = new Set(["live_refresh_via_api"]);

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.clone().json().catch(() => ({}))) as { action?: unknown };
  const action = String(body.action || "").trim();
  if (!STAFF_ALLOWED_RECON_ACTIONS.has(action)) {
    return NextResponse.json(
      { success: false, error: "Forbidden: This reconciliation action requires administrator privileges." },
      { status: 403 },
    );
  }

  const res = await runReconciliationActionsPost(request, `Staff:${staff.username}`, { skipAdSignals: true });
  const data = await res.json().catch(() => ({ success: false }));
  return NextResponse.json(stripAdSourceFields(data), { status: res.status });
}
