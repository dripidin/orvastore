import { NextResponse } from "next/server";

import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";
import { normalizeStoreLogoUrl } from "@/lib/settings/settings-store";

export async function GET() {
  const settings = await getCachedPublicSettingsSnapshot();
  return NextResponse.json(
    {
      logoUrl: normalizeStoreLogoUrl(settings.store.logoUrl),
      brandName: settings.store.brandName || "ORVA Store",
      language: settings.store.language,
      languageMode: settings.store.languageMode,
      themeTemplate: settings.store.themeTemplate,
      spreeTheme: settings.store.spreeTheme,
      codFormConfig: settings.store.codFormConfig,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
