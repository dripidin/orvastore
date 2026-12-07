import type { Metadata } from "next";

import { getAdminSettingsAction } from "@/app/actions/settings";
import { WebMcpProvider } from "@/components/storefront/agent/webmcp-provider";
import { MetaPixel } from "@/components/storefront/analytics/meta-pixel";
import { TikTokPixel } from "@/components/storefront/analytics/tiktok-pixel";
import { StorefrontDirectionSync } from "@/components/storefront/layout/storefront-direction-sync";
import { StorefrontFooter } from "@/components/storefront/layout/storefront-footer";
import { StorefrontHeader } from "@/components/storefront/layout/storefront-header";
import { TopNoticeBar } from "@/components/storefront/layout/top-notice-bar";
import { type MetaPixelScope, sanitizeMetaPixelId } from "@/lib/analytics/meta-pixel";
import { listBestSellers, listPublishedProducts } from "@/lib/catalog/server";
import { toNavProduct } from "@/lib/catalog/types";
import { ORVA_CANONICAL_ORIGIN } from "@/lib/seo/storefront-schema";
import { fallbackSettingsStore, normalizeStoreLogoUrl, OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  metadataBase: new URL(ORVA_CANONICAL_ORIGIN),
  title: "متجر أورفا | ORVA STORE DZ — عتاد ومعدات الصيانة والورشة الأصلية",
  description:
    "المتجر الجزائري الأول المتخصص في باقات العتاد وأدوات الصيانة الأصلية من كراون (CROWN) وستاركل برو (STARCLE PRO). الدفع عند الاستلام مع حق المعاينة والتوصيل لـ 69 ولاية.",
};

export default async function StorefrontLayout({ children }: { children: React.ReactNode }) {
  const published = await listPublishedProducts();
  const navProducts = published.map(toNavProduct);
  // Navbar: only the 2 most ordered products; the footer keeps the full list.
  const bestSellers = (await listBestSellers(2, published)).map(toNavProduct);
  let metaPixel: {
    pixelId: string;
    enabled: boolean;
    scope: MetaPixelScope;
    pages: string[];
    usdToDzdRate?: number;
  } = {
    pixelId: sanitizeMetaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID),
    enabled: true,
    scope: "all",
    pages: [],
  };
  let tiktokPixel = fallbackSettingsStore.tiktokPixel;
  let storeLogoUrl = OFFICIAL_STORE_LOGO_URL;
  let brandName = "ORVA Store";
  let storeLanguage: "ar" | "fr" | "en" = "ar";
  let languageMode: "fixed" | "device" = "fixed";

  try {
    const settings = await getAdminSettingsAction();
    if (settings.metaPixel) {
      const rawPixelId = settings.metaPixel.pixelId?.trim() || "";
      const resolvedRate = (settings.metaPixel as { usdToDzdRate?: unknown }).usdToDzdRate;
      metaPixel = {
        pixelId: rawPixelId
          ? sanitizeMetaPixelId(rawPixelId)
          : sanitizeMetaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID),
        enabled: settings.metaPixel.enabled !== false,
        scope: settings.metaPixel.scope === "selected" ? "selected" : "all",
        pages: Array.isArray(settings.metaPixel.pages) ? settings.metaPixel.pages : [],
        usdToDzdRate:
          typeof resolvedRate === "number" && Number.isFinite(resolvedRate) && resolvedRate > 0
            ? resolvedRate
            : undefined,
      };
    }
    if (settings.tiktokPixel) {
      tiktokPixel = settings.tiktokPixel;
    }
    storeLogoUrl = normalizeStoreLogoUrl(settings.store.logoUrl);
    brandName = settings.store.brandName || brandName;
    storeLanguage = settings.store.language || "ar";
    languageMode = settings.store.languageMode || "fixed";
  } catch {
    // Keep env fallback when settings DB is unavailable
  }

  return (
    <div
      dir="rtl"
      lang="ar"
      className="flex min-h-screen flex-col overflow-x-clip bg-[#F8FAFC] font-sans text-slate-900 antialiased selection:bg-amber-200 selection:text-amber-950"
    >
      <MetaPixel
        pixelId={metaPixel.pixelId}
        enabled={metaPixel.enabled}
        scope={metaPixel.scope}
        pages={metaPixel.pages}
        usdToDzdRate={metaPixel.usdToDzdRate}
      />
      <TikTokPixel
        pixelId={tiktokPixel.pixelId}
        enabled={tiktokPixel.enabled}
        scope={tiktokPixel.scope}
        pages={tiktokPixel.pages}
      />
      <WebMcpProvider products={navProducts} />
      <StorefrontDirectionSync language={storeLanguage} languageMode={languageMode} />
      <TopNoticeBar language={storeLanguage} languageMode={languageMode} />
      <StorefrontHeader
        products={bestSellers}
        logoUrl={storeLogoUrl}
        brandName={brandName}
        language={storeLanguage}
        languageMode={languageMode}
      />
      <main className="w-full min-w-0 flex-1">{children}</main>
      <StorefrontFooter
        products={navProducts}
        logoUrl={storeLogoUrl}
        brandName={brandName}
        language={storeLanguage}
        languageMode={languageMode}
      />
    </div>
  );
}
