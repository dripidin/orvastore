import type { Metadata } from "next";

import { WebMcpProvider } from "@/components/storefront/agent/webmcp-provider";
import { MetaPixel } from "@/components/storefront/analytics/meta-pixel";
import { StorefrontExtensionsHead } from "@/components/storefront/analytics/storefront-extensions-head";
import { TikTokPixel } from "@/components/storefront/analytics/tiktok-pixel";
import { StorefrontDirectionSync } from "@/components/storefront/layout/storefront-direction-sync";
import { StorefrontFooter } from "@/components/storefront/layout/storefront-footer";
import { StorefrontHeader } from "@/components/storefront/layout/storefront-header";
import { StorefrontScrollChrome } from "@/components/storefront/layout/storefront-scroll-chrome";
import { TopNoticeBar } from "@/components/storefront/layout/top-notice-bar";
import { type MetaPixelScope, sanitizeMetaPixelId } from "@/lib/analytics/meta-pixel";
import { listBestSellers, listPublishedProducts } from "@/lib/catalog/server";
import { toNavProduct } from "@/lib/catalog/types";
import { type AppsExtensionsConfig, DEFAULT_APPS_EXTENSIONS_CONFIG } from "@/lib/integrations/apps-extensions";
import { ORVA_CANONICAL_ORIGIN } from "@/lib/seo/storefront-schema";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";
import { fallbackSettingsStore, normalizeStoreLogoUrl, OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";
import {
  DEFAULT_SPREE_THEME_CONFIG,
  type StorefrontSpreeThemeConfig,
  type StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  let metaVerification = "";
  try {
    const settings = await getCachedPublicSettingsSnapshot();
    metaVerification = settings.appsExtensions?.metaDomainVerification ?? "";
  } catch {
    metaVerification = "";
  }

  return {
    metadataBase: new URL(ORVA_CANONICAL_ORIGIN),
    title: "متجر أورفا | ORVA STORE DZ — عتاد ومعدات الصيانة والورشة الأصلية",
    description:
      "المتجر الجزائري الأول المتخصص في باقات العتاد وأدوات الصيانة الأصلية من كراون (CROWN) وستاركل برو (STARCLE PRO). الدفع عند الاستلام مع حق المعاينة والتوصيل لـ 69 ولاية.",
    ...(metaVerification
      ? {
          verification: {
            other: {
              "facebook-domain-verification": metaVerification,
            },
          },
        }
      : {}),
  };
}

export default async function StorefrontLayout({ children }: { children: React.ReactNode }) {
  const [published, snapshotSettings] = await Promise.all([
    listPublishedProducts(),
    getCachedPublicSettingsSnapshot().catch(() => null),
  ]);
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
  let themeTemplate: StoreThemeTemplateId = "orva_classic";
  let spreeTheme: StorefrontSpreeThemeConfig = DEFAULT_SPREE_THEME_CONFIG;
  let appsExtensions: AppsExtensionsConfig = DEFAULT_APPS_EXTENSIONS_CONFIG;

  try {
    const settings = snapshotSettings ?? (await getCachedPublicSettingsSnapshot());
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
    themeTemplate = settings.store.themeTemplate ?? "orva_classic";
    spreeTheme = settings.store.spreeTheme ?? DEFAULT_SPREE_THEME_CONFIG;
    appsExtensions = settings.appsExtensions ?? DEFAULT_APPS_EXTENSIONS_CONFIG;
  } catch {
    // Keep env fallback when settings DB is unavailable
  }

  return (
    <div
      dir="rtl"
      lang="ar"
      className="flex min-h-screen flex-col bg-[#F8FAFC] font-sans text-slate-900 antialiased selection:bg-amber-200 selection:text-amber-950"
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
      <StorefrontExtensionsHead config={appsExtensions} />
      <WebMcpProvider products={navProducts} />
      <StorefrontDirectionSync language={storeLanguage} languageMode={languageMode} />
      <StorefrontScrollChrome>
        <TopNoticeBar
          language={storeLanguage}
          languageMode={languageMode}
          customTextAr={themeTemplate === "storefront_spree" ? spreeTheme.noticeBarTextAr : undefined}
          visible={themeTemplate === "storefront_spree" ? spreeTheme.showNoticeBar : true}
        />
        <StorefrontHeader
          products={bestSellers}
          logoUrl={storeLogoUrl}
          brandName={brandName}
          language={storeLanguage}
          languageMode={languageMode}
          themeTemplate={themeTemplate}
          showSearch={themeTemplate === "storefront_spree" ? spreeTheme.showHeaderSearch : false}
        />
      </StorefrontScrollChrome>
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <main className="w-full min-w-0 flex-1">{children}</main>
        <StorefrontFooter
          products={navProducts}
          logoUrl={storeLogoUrl}
          brandName={brandName}
          language={storeLanguage}
          languageMode={languageMode}
        />
      </div>
    </div>
  );
}
