import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  COURIER_DZ_PROVIDERS,
  getRateLimitSnapshot,
  listCourierConfigsPublic,
  upsertCourierConfig,
} from "@/lib/couriers";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { assertSafeExternalHttpsUrl, validateExternalHttpsUrlSyntax } from "@/lib/security/url-guard";

export const dynamic = "force-dynamic";

function validateTrackingUrlTemplate(
  raw: unknown,
): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") {
    return { ok: false, error: "رابط التتبع غير صالح" };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return { ok: false, error: "رابط التتبع يحتوي على أحرف غير مسموح بها" };
    }
  }
  if (trimmed.startsWith("#")) return { ok: true, value: trimmed };
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\")) {
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed.replaceAll("{tracking}", "TEST"));
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return { ok: true, value: trimmed };
    }
  } catch {
    // Reject malformed URLs
  }
  return { ok: false, error: "رابط التتبع يجب أن يبدأ بـ https:// أو http:// أو مسار نسبي صالح" };
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request)) && !isLocalDevDemoAdminRequest(request)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const couriers = await listCourierConfigsPublic();
  const enriched = couriers.map((c) => ({
    ...c,
    liveRateLimit: getRateLimitSnapshot(c.id),
  }));

  return NextResponse.json({
    success: true,
    couriers: enriched,
    catalog: COURIER_DZ_PROVIDERS,
  });
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const id = String(body.id || "")
      .trim()
      .toLowerCase();
    if (!id) {
      return NextResponse.json({ success: false, error: "معرّف شركة التوصيل مطلوب" }, { status: 400 });
    }

    let validatedBaseUrl: string | undefined;
    if (body.baseUrl !== undefined) {
      const rawBaseUrl = String(body.baseUrl).trim();
      const isExcelOnly = Boolean(body.isExternalExcelOnly) || body.family === "excel_only";
      if (isExcelOnly && rawBaseUrl === "") {
        validatedBaseUrl = "";
      } else {
        try {
          const syntaxChecked = validateExternalHttpsUrlSyntax(rawBaseUrl);
          validatedBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
        } catch (urlErr: unknown) {
          console.error("[API /api/couriers] Invalid baseUrl:", urlErr);
          return NextResponse.json(
            {
              success: false,
              error: safePublicErrorMessage(urlErr, "عنوان الخادم (baseUrl) غير صالح"),
            },
            { status: 400 },
          );
        }
      }
    }

    const trackingCheck = validateTrackingUrlTemplate(body.trackingUrlTemplate);
    if (!trackingCheck.ok) {
      return NextResponse.json({ success: false, error: trackingCheck.error }, { status: 400 });
    }

    const saved = await upsertCourierConfig({
      id,
      name: body.name,
      nameAr: body.nameAr,
      family: body.family,
      baseUrl: validatedBaseUrl,
      isActive: body.isActive,
      isDefault: body.isDefault,
      supportsStopDesk: body.supportsStopDesk,
      autoValidate: body.autoValidate,
      isExternalExcelOnly: body.isExternalExcelOnly,
      originHub: body.originHub,
      trackingUrlTemplate: trackingCheck.value,
      apiKey: body.apiKey,
      apiToken: body.apiToken,
      apiSecret: body.apiSecret,
      accountId: body.accountId,
      webhookSecret: body.webhookSecret,
      storeIdentifiers: Array.isArray(body.storeIdentifiers) ? body.storeIdentifiers : undefined,
      weightPricing: body.weightPricing,
    });

    return NextResponse.json({ success: true, courier: saved });
  } catch (err: any) {
    console.error("[API /api/couriers] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر حفظ شركة التوصيل") },
      { status: 400 },
    );
  }
}
