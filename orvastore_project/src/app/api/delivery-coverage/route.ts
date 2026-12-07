import { type NextRequest, NextResponse } from "next/server";

import { getStorefrontDeliveryCoverage } from "@/lib/geo/coverage";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";

export const dynamic = "force-dynamic";

/** Public storefront endpoint: 69 Algerian wilayas tariffs & coverage availability (carrier partner names withheld for trade secrecy). */
export async function GET(request: NextRequest) {
  try {
    const courierId = new URL(request.url).searchParams.get("courierId")?.trim() || undefined;
    const coverage = await getStorefrontDeliveryCoverage({ courierId });
    const sanitizedWilayas = coverage.wilayas.map(
      ({ primaryCourier: _primary, availableCouriers: _avail, ...wilaya }) => wilaya,
    );
    return NextResponse.json(
      {
        success: true,
        totalWilayas: coverage.totalWilayas,
        activeWilayasCount: coverage.activeWilayasCount,
        wilayas: sanitizedWilayas,
        syncedAt: coverage.syncedAt,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      },
    );
  } catch (err) {
    console.error("[API /api/delivery-coverage] GET error:", err);
    return NextResponse.json(
      {
        success: false,
        error: safePublicErrorMessage(err, "Failed to load 69-wilaya coverage"),
      },
      { status: 500 },
    );
  }
}
