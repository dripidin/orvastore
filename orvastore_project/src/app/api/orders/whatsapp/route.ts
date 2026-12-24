import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { getAbandonedOrderById } from "@/lib/conversion/abandoned-orders";
import {
  buildWhatsAppMeUrl,
  renderWhatsAppTemplate,
  sendWhatsAppCloudMessage,
  type WhatsAppTemplateKey,
} from "@/lib/conversion/whatsapp-suite";
import { getDatabaseClient, sanitizeOrIdentifier } from "@/lib/db";
import { normalizeOrvaOrder } from "@/lib/orva-api";
import { getAdminSettingsInternal } from "@/lib/settings/server";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  const staff = isAdmin ? null : await verifyActiveStaffSession(request);

  if (!isAdmin && !staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      orderId?: unknown;
      abandonedId?: unknown;
      templateKey?: unknown;
      channel?: unknown;
      customMessage?: unknown;
      test?: unknown;
      testPhone?: unknown;
    };

    const templateKeyRaw = typeof body.templateKey === "string" ? body.templateKey : "confirm";
    let templateKey: WhatsAppTemplateKey = "confirm";
    if (templateKeyRaw === "followup" || templateKeyRaw === "tracking" || templateKeyRaw === "abandoned") {
      templateKey = templateKeyRaw;
    }

    const channel = body.channel === "cloud_api" ? "cloud_api" : "wa_me";
    if (!isAdmin && channel === "wa_me") {
      return NextResponse.json(
        { success: false, error: "يرجى الإرسال عبر WhatsApp Cloud API لحماية خصوصية رقم العميل." },
        { status: 403 },
      );
    }

    const settings = await getAdminSettingsInternal();
    const waConfig = settings.whatsapp;
    if (!waConfig.enabled) {
      return NextResponse.json({ success: false, error: "ميزة واتساب معطلة في إعدادات المتجر." }, { status: 400 });
    }

    let phone = "";
    let customerName = "";
    let displayOrderId = "";
    let productName = "";
    let totalDzd: number | string = 0;
    let wilayaName = "";
    let trackingCode = "";

    const abandonedId = typeof body.abandonedId === "string" ? body.abandonedId.trim() : "";
    const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";

    if (body.test === true && isAdmin) {
      phone =
        typeof body.testPhone === "string" && body.testPhone.trim()
          ? body.testPhone.trim()
          : waConfig.businessPhoneNumber;
      customerName = "أمين بن علي";
      displayOrderId = "ORVA-TEST";
      productName = "باك كومبريسار و المفاتيح 4 في 1";
      totalDzd = 5450;
      wilayaName = "الجزائر العاصمة";
      trackingCode = "RDX-TEST-100";
    } else if (abandonedId) {
      const abd = await getAbandonedOrderById({ id: abandonedId });
      if (!abd) {
        return NextResponse.json({ success: false, error: "الطلب المتروك غير موجود." }, { status: 404 });
      }
      phone = abd.customerPhone;
      customerName = abd.customerName;
      displayOrderId = abd.id;
      productName = abd.productName || abd.packId;
      totalDzd = abd.estimatedTotalDzd;
      wilayaName = abd.wilayaName;
      templateKey = "abandoned";
    } else if (orderId) {
      const cleanOrderId = sanitizeOrIdentifier(orderId);
      if (!cleanOrderId) {
        return NextResponse.json({ success: false, error: "معرّف الطلبية غير صالح." }, { status: 400 });
      }
      const db = getDatabaseClient();
      const isUuidOrderId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanOrderId);
      const orFilter = isUuidOrderId
        ? `id.eq.${cleanOrderId},order_id.eq.${cleanOrderId},order_number.eq.${cleanOrderId}`
        : `order_id.eq.${cleanOrderId},order_number.eq.${cleanOrderId}`;
      const { data: orderRow, error: orderQueryError } = await db
        .from("orders")
        .select("*")
        .or(orFilter)
        .limit(1)
        .maybeSingle();

      if (orderQueryError) {
        return NextResponse.json({ success: false, error: "تعذر قراءة بيانات الطلبية." }, { status: 500 });
      }
      if (!orderRow) {
        return NextResponse.json({ success: false, error: "الطلبية غير موجودة." }, { status: 404 });
      }
      const normalized = normalizeOrvaOrder(orderRow);
      phone = normalized?.phone ?? String(orderRow.customer_phone ?? orderRow.phone ?? "");
      customerName = normalized?.customer ?? String(orderRow.customer_name ?? orderRow.full_name ?? "");
      displayOrderId = normalized?.id ?? String(orderRow.order_id ?? orderRow.order_number ?? orderId);
      productName = normalized?.productName ?? String(orderRow.product_name ?? orderRow.product_title ?? "");
      totalDzd =
        normalized?.grandTotalDzd ??
        (Number(orderRow.total ?? orderRow.total_payable ?? orderRow.total_price ?? orderRow.price_num ?? 0) || 0);
      wilayaName = normalized?.wilaya ?? String(orderRow.wilaya_name ?? orderRow.wilaya ?? "");
      trackingCode =
        normalized?.redexTrackingCode ??
        normalized?.redexTrackingId ??
        String(orderRow.redex_tracking_code ?? orderRow.redex_tracking_id ?? orderRow.tracking_code ?? "");
    } else {
      return NextResponse.json({ success: false, error: "يرجى تحديد رقم الطلبية أو الطلب المتروك." }, { status: 400 });
    }

    const templateText =
      typeof body.customMessage === "string" && body.customMessage.trim()
        ? body.customMessage.trim()
        : waConfig.templates[templateKey];

    const message = renderWhatsAppTemplate(templateText, {
      customerName,
      orderId: displayOrderId,
      productName,
      totalDzd,
      wilayaName,
      trackingCode,
    });

    if (channel === "cloud_api") {
      if (!waConfig.cloudApiEnabled) {
        return NextResponse.json(
          { success: false, error: "فعّل خيار WhatsApp Cloud API وأضف Phone Number ID وAccess Token أولاً." },
          { status: 400 },
        );
      }
      const token = waConfig.cloudAccessToken ?? "";
      const useTemplate = Boolean(waConfig.useApprovedTemplate && waConfig.approvedTemplateName?.trim());
      const formattedTotalParam = typeof totalDzd === "number" ? String(Math.round(totalDzd)) : String(totalDzd ?? "—");
      const result = await sendWhatsAppCloudMessage({
        phoneNumberId: waConfig.cloudPhoneNumberId,
        accessToken: token,
        toPhone: phone,
        message,
        ...(useTemplate
          ? {
              templateName: waConfig.approvedTemplateName,
              templateLanguage: waConfig.approvedTemplateLanguage ?? "ar",
              templateBodyParams: [customerName, displayOrderId, productName, formattedTotalParam],
            }
          : {}),
      });
      return NextResponse.json(
        {
          success: result.success,
          channel: "cloud_api",
          providerMessageId: result.providerMessageId,
          error: result.error,
        },
        { status: result.success ? 200 : (result.httpStatus ?? 400) },
      );
    }

    const waUrl = buildWhatsAppMeUrl({ phone, message });
    if (!waUrl) {
      return NextResponse.json({ success: false, error: "رقم هاتف العميل غير صالح لرابط واتساب." }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      channel: "wa_me",
      waUrl,
      previewMessage: message,
    });
  } catch {
    return NextResponse.json({ success: false, error: "تعذر تجهيز رسالة واتساب." }, { status: 400 });
  }
}
