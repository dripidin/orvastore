import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { revalidateStore } from "@/lib/catalog/revalidate";
import {
  getWmsInventoryWorkspace,
  InsufficientStockError,
  performWmsAction,
  type WmsActionPayload,
} from "@/lib/inventory/server";
import { DEFAULT_STORE_ID } from "@/lib/inventory/wms-engine";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";

export const dynamic = "force-dynamic";

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return unauthorized();
  }
  try {
    const storeId = request.nextUrl.searchParams.get("storeId")?.trim() || DEFAULT_STORE_ID;
    const workspace = await getWmsInventoryWorkspace(storeId);
    return NextResponse.json({ success: true, data: workspace });
  } catch (err) {
    console.error("[API /api/store-products/inventory] GET error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر تحميل بيانات المستودع.") },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return unauthorized();
  }
  try {
    const body = (await request.json()) as WmsActionPayload;
    if (!body || typeof body !== "object" || !("action" in body)) {
      return NextResponse.json({ success: false, error: "بيانات العملية المخزنية غير صالحة." }, { status: 400 });
    }
    const workspace = await performWmsAction(body, "المسؤول");
    revalidateStore();
    return NextResponse.json({ success: true, data: workspace });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      return NextResponse.json(
        {
          success: false,
          code: err.code,
          availableQuantity: err.availableQuantity,
          requestedQuantity: err.requestedQuantity,
          error: safePublicErrorMessage(err, "الكمية المتاحة في المخزون غير كافية."),
        },
        { status: 400 },
      );
    }
    console.error("[API /api/store-products/inventory] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر تنفيذ العملية المخزنية.") },
      { status: 400 },
    );
  }
}
