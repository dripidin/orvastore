import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { revalidateStore } from "@/lib/catalog/revalidate";
import { adminCreateProduct, adminListProducts } from "@/lib/catalog/server";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

function errorResponse(err: unknown, status = 500) {
  console.error("[API /api/store-products] error:", err);
  return NextResponse.json({ success: false, error: safePublicErrorMessage(err, "Unexpected error") }, { status });
}

/** Admin or active Confirmation Staff: products catalog (internal costs stripped for staff). */
export async function GET(request: NextRequest) {
  const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  const staff = isAdmin ? null : await verifyActiveStaffSession(request);

  if (!isAdmin && !staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const products = await adminListProducts();
    if (!isAdmin) {
      return NextResponse.json({
        success: true,
        data: products.map((p) => ({
          id: p.id,
          sku: p.sku,
          title: p.title,
          sellingPrice: p.sellingPrice,
          status: p.status,
          slug: p.slug,
        })),
      });
    }
    return NextResponse.json({ success: true, data: products });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Admin: create a product. */
export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request)) && !isLocalDevDemoAdminRequest(request)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = await request.json();
    const product = await adminCreateProduct(body);
    revalidateStore([product.publicUrl ?? ""].filter(Boolean));
    return NextResponse.json({ success: true, data: product });
  } catch (err) {
    return errorResponse(err, 400);
  }
}
