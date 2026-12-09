import { type NextRequest, NextResponse } from "next/server";

import { runReconciliationGet, runReconciliationPost } from "@/app/api/reconciliation/route";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

async function stripped(res: Response) {
  const data = await res.json().catch(() => ({ success: false }));
  return NextResponse.json(stripAdSourceFields(data), { status: res.status });
}

export async function GET(request: NextRequest) {
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return stripped(await runReconciliationGet());
}

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return stripped(await runReconciliationPost(request));
}
