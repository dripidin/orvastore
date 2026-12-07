import { NextResponse } from "next/server";

import { getAdminSettingsInternal } from "@/lib/settings/server";
import { normalizeStoreLogoUrl } from "@/lib/settings/settings-store";

export async function GET() {
  const settings = await getAdminSettingsInternal();
  return NextResponse.json({
    logoUrl: normalizeStoreLogoUrl(settings.store.logoUrl),
    brandName: settings.store.brandName || "ORVA Store",
    language: settings.store.language || "ar",
    languageMode: settings.store.languageMode || "fixed",
  });
}
