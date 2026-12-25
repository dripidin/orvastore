import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { recordLandingVisit } from "@/lib/analytics/ad-profitability-repository";
import { detectDeviceCategory, readAttributionFromCookie } from "@/lib/analytics/attribution-tracker";

export const dynamic = "force-dynamic";

const visitPayloadSchema = z
  .object({
    sessionId: z.string().trim().min(4).max(100),
    visitorId: z.string().trim().max(100).nullable().optional(),
    adId: z.string().trim().max(128).nullable().optional(),
    adName: z.string().trim().max(255).nullable().optional(),
    adsetId: z.string().trim().max(128).nullable().optional(),
    campaignId: z.string().trim().max(128).nullable().optional(),
    utmSource: z.string().trim().max(191).nullable().optional(),
    utmMedium: z.string().trim().max(191).nullable().optional(),
    utmCampaign: z.string().trim().max(191).nullable().optional(),
    utmContent: z.string().trim().max(255).nullable().optional(),
    utmTerm: z.string().trim().max(255).nullable().optional(),
    fbclid: z.string().trim().max(2048).nullable().optional(),
    attributionSource: z.string().trim().max(100).nullable().optional(),
    landingUrl: z.string().trim().max(512).nullable().optional(),
    landingPath: z.string().trim().max(255).nullable().optional(),
    referrer: z.string().trim().max(512).nullable().optional(),
    device: z.enum(["mobile", "tablet", "desktop"]).nullable().optional(),
  })
  .strict();

function isAdminOrInternalPath(pathname?: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/confirm-desk") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next")
  );
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = visitPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: "Invalid visit payload" }, { status: 400 });
    }

    const data = parsed.data;
    if (isAdminOrInternalPath(data.landingPath)) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const cookieAttr = readAttributionFromCookie(request.headers.get("cookie") ?? undefined);
    const ua = request.headers.get("user-agent") ?? "";

    const result = await recordLandingVisit({
      sessionId: data.sessionId,
      visitorId: data.visitorId ?? cookieAttr?.visitorId ?? null,
      adId: data.adId ?? cookieAttr?.fbAdId ?? null,
      adName: data.adName ?? cookieAttr?.adName ?? null,
      adsetId: data.adsetId ?? cookieAttr?.fbAdsetId ?? null,
      campaignId: data.campaignId ?? cookieAttr?.fbCampaignId ?? null,
      utmSource: data.utmSource ?? cookieAttr?.utmSource ?? null,
      utmMedium: data.utmMedium ?? cookieAttr?.utmMedium ?? null,
      utmCampaign: data.utmCampaign ?? cookieAttr?.utmCampaign ?? null,
      utmContent: data.utmContent ?? cookieAttr?.utmContent ?? null,
      utmTerm: data.utmTerm ?? cookieAttr?.utmTerm ?? null,
      fbclid: data.fbclid ?? cookieAttr?.fbclid ?? null,
      attributionSource: data.attributionSource ?? cookieAttr?.attributionSource ?? "direct",
      landingUrl: data.landingUrl ?? cookieAttr?.landingUrl ?? null,
      landingPath: data.landingPath ?? cookieAttr?.landingPath ?? null,
      referrer: data.referrer ?? request.headers.get("referer") ?? null,
      device: data.device ?? detectDeviceCategory(ua),
    });

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ success: false, error: "Failed to record visit" }, { status: 500 });
  }
}
