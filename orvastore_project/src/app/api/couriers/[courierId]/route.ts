import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  EcoTrackClient,
  getCourierProviderManager,
  getOfficialCourierOrigin,
  getRateLimitSnapshot,
  hasCompleteFreshCredentialsForFamily,
  hasNonMaskedSecret,
  loadCourierConfig,
  safeUrlOrigin,
  toPublicCourierDTO,
  upsertCourierConfig,
} from "@/lib/couriers";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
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

type RouteContext = { params: Promise<{ courierId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { courierId } = await context.params;
  const cleanCourierId = courierId.trim().toLowerCase();
  if (!cleanCourierId) {
    return NextResponse.json({ success: false, error: "Courier ID is required" }, { status: 400 });
  }
  const cfg = await loadCourierConfig(cleanCourierId);
  if (!cfg) {
    return NextResponse.json({ success: false, error: "Courier not found" }, { status: 404 });
  }
  return NextResponse.json({
    success: true,
    courier: toPublicCourierDTO(cfg),
    liveRateLimit: getRateLimitSnapshot(cfg.id),
  });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { courierId } = await context.params;
  const cleanCourierId = courierId.trim().toLowerCase();
  if (!cleanCourierId) {
    return NextResponse.json({ success: false, error: "Courier ID is required" }, { status: 400 });
  }
  const body = await request.json().catch(() => ({}));

  try {
    let validatedBaseUrl: string | undefined;
    if (body.baseUrl !== undefined) {
      const rawBaseUrl = String(body.baseUrl).trim();
      const existingCfg = await loadCourierConfig(cleanCourierId);
      const isExcelOnly =
        Boolean(body.isExternalExcelOnly ?? existingCfg?.isExternalExcelOnly) ||
        (body.family ?? existingCfg?.family) === "excel_only";
      if (isExcelOnly && rawBaseUrl === "") {
        validatedBaseUrl = "";
      } else {
        const syntaxChecked = validateExternalHttpsUrlSyntax(rawBaseUrl);
        validatedBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
      }
    }

    const trackingCheck = validateTrackingUrlTemplate(body.trackingUrlTemplate);
    if (!trackingCheck.ok) {
      return NextResponse.json({ success: false, error: trackingCheck.error }, { status: 400 });
    }

    const saved = await upsertCourierConfig({
      id: cleanCourierId,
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
  } catch (err: unknown) {
    console.error("[API /api/couriers/[courierId]] PATCH error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر تحديث إعدادات شركة التوصيل") },
      { status: 400 },
    );
  }
}

/**
 * POST /api/couriers/[courierId] -> Run live Authorisation test + Taux limite check
 */
export async function POST(request: NextRequest, context: RouteContext) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const { courierId } = await context.params;
  const cleanCourierId = courierId.trim().toLowerCase();
  const body = await request.json().catch(() => ({}));
  const manager = getCourierProviderManager();
  const resolved = await manager.resolveConfiguredProvider(cleanCourierId);

  if (!resolved.config && cleanCourierId !== "redex" && cleanCourierId !== "mock") {
    return NextResponse.json({ success: false, error: "Courier configuration not found" }, { status: 404 });
  }

  let validatedBodyBaseUrl: string | undefined;
  let originChanged = false;

  if (body.baseUrl !== undefined) {
    let syntaxChecked: string;
    try {
      syntaxChecked = validateExternalHttpsUrlSyntax(String(body.baseUrl));
    } catch (urlErr: unknown) {
      console.error("[API /api/couriers/[courierId]] POST invalid baseUrl syntax:", urlErr);
      return NextResponse.json(
        { success: false, error: safePublicErrorMessage(urlErr, "عنوان الخادم (baseUrl) غير صالح") },
        { status: 400 },
      );
    }

    const officialOrigin = getOfficialCourierOrigin(cleanCourierId, resolved.config?.family);
    const storedOrigin = safeUrlOrigin(
      resolved.credentials.baseUrl || resolved.config?.baseUrl || (officialOrigin ?? ""),
    );
    const incomingOrigin = new URL(syntaxChecked).origin;
    const differsFromStored = !storedOrigin || incomingOrigin !== storedOrigin;
    const differsFromOfficial = Boolean(officialOrigin && incomingOrigin !== officialOrigin);
    originChanged = differsFromStored || differsFromOfficial;

    if (originChanged && !hasCompleteFreshCredentialsForFamily(cleanCourierId, resolved.config?.family, body)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "لا يمكن إعادة استخدام بيانات الاعتماد المحفوظة عند تغيير عنوان الخادم (baseUrl). يرجى تزويد جميع مفاتيح API الجديدة وغير المقنّعة.",
        },
        { status: 400 },
      );
    }

    try {
      validatedBodyBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
    } catch (dnsErr: unknown) {
      console.error("[API /api/couriers/[courierId]] POST external URL guard failed:", dnsErr);
      return NextResponse.json(
        { success: false, error: safePublicErrorMessage(dnsErr, "تعذر التحقق من عنوان الخادم الخارجي") },
        { status: 400 },
      );
    }
  }

  const freshToken = hasNonMaskedSecret(body.apiToken)
    ? body.apiToken.trim()
    : hasNonMaskedSecret(body.token)
      ? body.token.trim()
      : "";
  const freshKey = hasNonMaskedSecret(body.apiKey)
    ? body.apiKey.trim()
    : hasNonMaskedSecret(body.apiId)
      ? body.apiId.trim()
      : hasNonMaskedSecret(body.key)
        ? body.key.trim()
        : "";
  const freshSecret = hasNonMaskedSecret(body.apiSecret) ? body.apiSecret.trim() : "";
  const freshAccountId = hasNonMaskedSecret(body.accountId) ? body.accountId.trim() : "";

  const overrideCreds: Record<string, string> = originChanged
    ? {
        ...(validatedBodyBaseUrl ? { baseUrl: validatedBodyBaseUrl } : {}),
        ...(freshToken ? { token: freshToken, apiToken: freshToken } : {}),
        ...(freshKey ? { apiId: freshKey, apiKey: freshKey, key: freshKey } : {}),
        ...(freshSecret ? { apiSecret: freshSecret } : {}),
        ...(freshAccountId ? { accountId: freshAccountId } : {}),
      }
    : {
        ...resolved.credentials,
        ...(freshToken ? { token: freshToken, apiToken: freshToken } : {}),
        ...(freshKey ? { apiId: freshKey, apiKey: freshKey, key: freshKey } : {}),
        ...(freshSecret ? { apiSecret: freshSecret } : {}),
        ...(freshAccountId ? { accountId: freshAccountId } : {}),
        ...(validatedBodyBaseUrl ? { baseUrl: validatedBodyBaseUrl } : {}),
      };

  if (resolved.config?.family === "ecotrack" || cleanCourierId === "redex") {
    const client = new EcoTrackClient({
      courierId: cleanCourierId,
      baseUrl: overrideCreds.baseUrl,
      token: originChanged ? (overrideCreds.token ?? "") : overrideCreds.token,
    });
    const conn = await client.testConnection();
    const rate = await client.checkRateLimitStatus();
    return NextResponse.json({
      success: conn.success,
      connection: conn,
      rateLimit: rate.snapshot,
    });
  }

  const result = await resolved.provider.testConnection(overrideCreds);
  return NextResponse.json({
    success: result.success,
    connection: result,
    rateLimit: getRateLimitSnapshot(cleanCourierId),
  });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { courierId } = await context.params;
  const cleanCourierId = courierId.trim().toLowerCase();
  if (!cleanCourierId) {
    return NextResponse.json({ success: false, error: "Courier ID is required" }, { status: 400 });
  }
  if (cleanCourierId === "redex") {
    return NextResponse.json(
      { success: false, error: "لا يمكن حذف الشركة الافتراضية الرئيسية Redex (يمكنك تعطيلها فقط)." },
      { status: 400 },
    );
  }
  if (isDatabaseConfigured()) {
    const supabase = getDatabaseClient() as any;
    await supabase.from("courier_configurations").delete().eq("id", cleanCourierId);
  }
  return NextResponse.json({ success: true });
}
