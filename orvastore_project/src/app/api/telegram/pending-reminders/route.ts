import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";
import { runPendingTelegramReminder } from "@/lib/telegram/pending-reminder-runner";

import crypto from "node:crypto";

export const dynamic = "force-dynamic";

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function authorizeCron(request: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || process.env.ADMIN_SESSION_SECRET || "").trim();
  if (!cronSecret) return false;
  const provided = (
    request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  ).trim();
  return timingSafeEqualStr(cronSecret, provided);
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.nextUrl.host;
  } catch {
    return false;
  }
}

async function handle(request: NextRequest) {
  const cron = authorizeCron(request);
  if (!cron && !sameOrigin(request)) {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  }
  if (!cron) {
    const admin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
    const staff = admin ? null : await verifyActiveStaffSession(request);
    if (!admin && !staff) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const result = await runPendingTelegramReminder();
  return NextResponse.json(
    { success: true, sent: result.sent, reason: result.reason },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function GET(request: NextRequest) {
  const cron = authorizeCron(request);
  if (cron) {
    const result = await runPendingTelegramReminder();
    return NextResponse.json(
      { success: true, sent: result.sent, reason: result.reason },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  }
  const admin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  const staff = admin ? null : await verifyActiveStaffSession(request);
  if (!admin && !staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(
    { success: false, error: "Method Not Allowed: use POST to trigger reminders." },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store, private" } },
  );
}

export function POST(request: NextRequest) {
  return handle(request);
}
