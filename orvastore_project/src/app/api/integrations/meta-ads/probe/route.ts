import type { NextRequest } from "next/server";

import { probeMetaTokenCapabilities } from "@/lib/integrations/meta/ads-client";
import { getAdminSettingsInternal } from "@/lib/settings/server";

import { jsonNoStore, requireAdminRouteSession } from "../../tiktok/_lib/route-helpers";

export const dynamic = "force-dynamic";

/**
 * Read-only ($0 cost) Meta Ads & App Use Cases capability inspector.
 * Discovers granted `ads_read` / Catalog / Leads / WhatsApp permissions and all available `act_...` Ad Accounts.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAdminRouteSession(request);
  if (!auth.ok) return auth.response;

  const settings = await getAdminSettingsInternal();
  const scopeParam = request.nextUrl.searchParams.get("source");

  const adsToken =
    (settings.metaPixel?.metaAdsAccessToken ?? "").trim() || (process.env.META_ADS_ACCESS_TOKEN ?? "").trim();
  const waToken =
    (settings.whatsapp?.cloudAccessToken ?? "").trim() || (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN ?? "").trim();
  const accessToken = scopeParam === "whatsapp" ? waToken : adsToken || waToken;

  const probe = await probeMetaTokenCapabilities({
    accessToken,
    apiVersion: settings.metaPixel?.apiVersion || "v25.0",
  });

  const configuredDbId = (settings.metaPixel?.metaAdAccountId ?? "").trim();
  const activeConfiguredAdAccountId = configuredDbId.length > 0 ? configuredDbId : (process.env.META_AD_ACCOUNT_ID ?? "");

  return jsonNoStore({
    ...probe,
    activeConfiguredAdAccountId,
  });
}
