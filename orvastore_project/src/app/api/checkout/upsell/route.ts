import { type NextRequest, NextResponse } from "next/server";

import { acceptPostPurchaseUpsell, verifyUpsellToken } from "@/lib/conversion/upsell-engine";
import { getDatabaseClient } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const orderNumber = request.nextUrl.searchParams.get("orderNumber")?.trim() ?? "";
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";

  const verified = verifyUpsellToken(token, orderNumber);
  if (!verified) {
    return NextResponse.json(
      { success: false, active: false, error: "Invalid or expired upsell offer" },
      { status: 404 },
    );
  }

  let alreadyAccepted = false;
  let currentTotalDzd: number | null = null;
  try {
    const db = getDatabaseClient();
    const { data: orderRow } = await db
      .from("orders")
      .select("total_amount, metadata")
      .eq("order_id", orderNumber)
      .maybeSingle();

    if (orderRow) {
      currentTotalDzd = Number(orderRow.total_amount ?? 0);
      const meta =
        orderRow.metadata && typeof orderRow.metadata === "object"
          ? (orderRow.metadata as Record<string, unknown>)
          : {};
      alreadyAccepted = meta.upsellAccepted === true;
    }
  } catch {
    // Fallback gracefully
  }

  return NextResponse.json({
    success: true,
    active: true,
    alreadyAccepted,
    currentTotalDzd,
    offer: {
      headlineAr: verified.headlineAr,
      subheadlineAr: verified.subheadlineAr,
      offerPackId: verified.offerPackId,
      offerProductName: verified.offerProductName,
      offerPriceDzd: verified.offerPriceDzd,
      offerOriginalPriceDzd: verified.offerOriginalPriceDzd,
      offerImageUrl: verified.offerImageUrl,
      ctaTextAr: verified.ctaTextAr,
      expMs: verified.expMs,
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { orderNumber?: unknown; token?: unknown };
    const orderNumber = typeof body.orderNumber === "string" ? body.orderNumber.trim() : "";
    const token = typeof body.token === "string" ? body.token.trim() : "";

    const result = await acceptPostPurchaseUpsell({ orderNumber, token });
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error ?? "تعذر تطبيق العرض الإضافي." },
        { status: result.statusCode ?? 400 },
      );
    }

    return NextResponse.json({
      success: true,
      alreadyAccepted: Boolean(result.alreadyAccepted),
      orderNumber: result.orderNumber,
      newTotalDzd: result.newTotalDzd,
      addedOfferName: result.addedOfferName,
      addedPriceDzd: result.addedPriceDzd,
    });
  } catch {
    return NextResponse.json({ success: false, error: "طلب غير صالح." }, { status: 400 });
  }
}
