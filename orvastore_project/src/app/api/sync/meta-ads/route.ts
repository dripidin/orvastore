import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { syncMetaAdSpendDaily } from "@/lib/integrations/meta/ad-spend-sync";
import { clearMetaAdsReadCache } from "@/lib/integrations/meta/ads-client";

import crypto from "node:crypto";

export const dynamic = "force-dynamic";

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function authorizeCronHeader(request: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || process.env.ADMIN_SESSION_SECRET || "").trim();
  if (!cronSecret) return false;
  const provided = (
    request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  ).trim();
  return timingSafeEqualStr(cronSecret, provided);
}

const syncBodySchema = z
  .object({
    since: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    days: z.number().int().min(1).max(90).optional(),
  })
  .optional();

/** Hourly cron endpoint (`GET /api/sync/meta-ads` with `Authorization: Bearer <CRON_SECRET>` or admin session). */
export async function GET(request: NextRequest) {
  const isCron = authorizeCronHeader(request);
  const isAdmin = isCron ? false : await verifyAdminSessionOrLocalDevDemo(request);
  if (!isCron && !isAdmin) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const daysParam = Number(request.nextUrl.searchParams.get("days") ?? "7");
  const days = Number.isFinite(daysParam) ? Math.min(90, Math.max(1, Math.round(daysParam))) : 7;

  clearMetaAdsReadCache();
  const result = await syncMetaAdSpendDaily({ days });

  return NextResponse.json(
    {
      success: result.ok,
      ...result,
    },
    {
      status: result.ok ? 200 : 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

/** Manual dashboard sync trigger (`POST /api/sync/meta-ads`). */
export async function POST(request: NextRequest) {
  const isCron = authorizeCronHeader(request);
  const isAdmin = isCron ? false : await verifyAdminSessionOrLocalDevDemo(request);
  if (!isCron && !isAdmin) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => undefined);
  const parsed = syncBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: "Invalid sync range parameters" }, { status: 400 });
  }

  clearMetaAdsReadCache();
  const result = await syncMetaAdSpendDaily({
    since: parsed.data?.since,
    until: parsed.data?.until,
    days: parsed.data?.days ?? 7,
  });

  return NextResponse.json(
    {
      success: result.ok,
      ...result,
    },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
