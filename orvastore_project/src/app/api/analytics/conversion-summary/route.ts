import { type NextRequest, NextResponse } from "next/server";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import { listAbandonedOrders } from "@/lib/conversion/abandoned-orders";
import { getDatabaseClient } from "@/lib/db";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

/**
 * Unified Wave 4 Conversion Intelligence Summary:
 * Aggregates Abandoned Checkout capture/recovery metrics, 1-Click Post-Purchase Upsell revenue,
 * and active storefront Growth/Feed integrations status for `/dashboard/analytics`.
 */
export async function GET(request: NextRequest) {
  const isAdmin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  if (!isAdmin) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const [abandonedAll, settings] = await Promise.all([
    listAbandonedOrders({ status: "all", maskPhones: false, limit: 200 }).catch(() => []),
    getAdminSettingsInternal().catch(() => null),
  ]);

  const abandonedOpen = abandonedAll.filter((r) => r.status === "abandoned").length;
  const abandonedRecovered = abandonedAll.filter((r) => r.status === "recovered").length;
  const totalCaptured = abandonedAll.length;
  const recoveryRatePct = totalCaptured > 0 ? Math.round((abandonedRecovered / totalCaptured) * 100) : 0;
  const abandonedPipelineDzd = abandonedAll
    .filter((r) => r.status === "abandoned")
    .reduce((sum, r) => sum + (Number(r.estimatedTotalDzd) || 0), 0);

  let upsellAcceptedCount = 0;
  let upsellRevenueDzd = 0;
  try {
    const db = getDatabaseClient();
    const { data: orderRows } = await db
      .from("orders")
      .select("metadata")
      .order("created_at", { ascending: false })
      .limit(500);
    if (Array.isArray(orderRows)) {
      for (const row of orderRows) {
        const meta =
          row?.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : null;
        if (meta?.upsellAccepted === true) {
          upsellAcceptedCount += 1;
          upsellRevenueDzd += Number(meta.upsellPriceDzd ?? 0) || 0;
        }
      }
    }
  } catch {
    // Graceful fallback when orders table query fails in offline tests
  }

  return NextResponse.json({
    success: true,
    conversion: {
      abandonedOpen,
      abandonedRecovered,
      abandonedTotal: totalCaptured,
      recoveryRatePct,
      abandonedPipelineDzd,
      upsellAcceptedCount,
      upsellRevenueDzd,
      ga4Connected: Boolean(settings?.appsExtensions?.ga4MeasurementId),
      gtmConnected: Boolean(settings?.appsExtensions?.gtmContainerId),
      catalogFeedEnabled: settings?.appsExtensions?.catalogFeedEnabled !== false,
      themeTemplate: settings?.store?.themeTemplate ?? "orva_classic",
    },
  });
}
