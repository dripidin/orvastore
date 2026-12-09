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

    if (abandonedId) {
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
      const { data: orderRow } = await db
        .from("orders")
        .select("*")
        .or(`id.eq.${cleanOrderId},order_id.eq.${cleanOrderId}`)
        .maybeSingle();

      if (!orderRow) {
        return NextResponse.json({ success: false, error: "الطلبية غير موجودة." }, { status: 404 });
      }
      phone = String(orderRow.customer_phone ?? "");
      customerName = String(orderRow.customer_name ?? "");
      displayOrderId = String(orderRow.order_id ?? orderId);
      productName = String(orderRow.product_name ?? "");
      totalDzd = Number(orderRow.total_amount ?? 0);
      wilayaName = String(orderRow.wilaya_name ?? "");
      trackingCode = String(orderRow.redex_tracking_code ?? "");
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
      const token = waConfig.cloudAccessToken ?? "";
      const result = await sendWhatsAppCloudMessage({
        phoneNumberId: waConfig.cloudPhoneNumberId,
        accessToken: token,
        toPhone: phone,
        message,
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
