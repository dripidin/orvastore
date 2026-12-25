import type { ReactNode } from "react";

import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";

import { AttributionCapture } from "@/components/analytics/attribution-capture";
import { ConfirmActionHost } from "@/components/confirm-action-host";
import { WeakConnectionBanner } from "@/components/network/weak-connection-banner";
import { MetaPixelHeadScript } from "@/components/storefront/analytics/meta-pixel-head-script";
import { TikTokPixelHeadScript } from "@/components/storefront/analytics/tiktok-pixel-head-script";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { APP_CONFIG } from "@/config/app-config";
import { resolvePublicMetaPixelRuntimeConfig } from "@/lib/analytics/meta-pixel";
import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";
import { fallbackSettingsStore } from "@/lib/settings/settings-store";
import { ThemeBootScript } from "@/scripts/theme-boot";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://orva-store.com"),
  title: APP_CONFIG.meta.title,
  description: APP_CONFIG.meta.description,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, theme_preset, content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } =
    PREFERENCE_DEFAULTS;

  let tiktokPixel = fallbackSettingsStore.tiktokPixel;
  let metaPixel = resolvePublicMetaPixelRuntimeConfig(null);
  try {
    const settings = await getCachedPublicSettingsSnapshot();
    if (settings.tiktokPixel) {
      tiktokPixel = settings.tiktokPixel;
    }
    if (settings.metaPixel) {
      metaPixel = resolvePublicMetaPixelRuntimeConfig(settings.metaPixel);
    }
  } catch {
    // Graceful fallback to configured env / default
  }

  return (
    <html
      lang="ar"
      dir="rtl"
      className={fontVars}
      data-theme-mode={theme_mode}
      data-theme-preset={theme_preset}
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://connect.facebook.net" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://connect.facebook.net" />
        <meta name="facebook-domain-verification" content="ty4xvsmlzlaqjkfj9vy9z2z32pqmun" />
        {/* Applies theme and layout preferences on load to avoid flicker and unnecessary server rerenders. */}
        <ThemeBootScript />
        {/* Boots Meta Pixel & initial visitor matching in <head> before React hydration. */}
        <MetaPixelHeadScript
          pixelId={metaPixel.pixelId}
          enabled={metaPixel.enabled}
          scope={metaPixel.scope}
          pages={metaPixel.pages}
          usdToDzdRate={metaPixel.usdToDzdRate}
        />
        {/* Injects TikTok Pixel inside <head> across storefront pages while excluding /dashboard and /auth. */}
        <TikTokPixelHeadScript
          pixelId={tiktokPixel.pixelId}
          enabled={tiktokPixel.enabled}
          scope={tiktokPixel.scope}
          pages={tiktokPixel.pages}
        />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <TooltipProvider>
          <PreferencesStoreProvider initialValues={PREFERENCE_DEFAULTS}>
            {children}
            <WeakConnectionBanner />
            <Toaster />
            <ConfirmActionHost />
          </PreferencesStoreProvider>
        </TooltipProvider>
        <Analytics />
        <AttributionCapture />
      </body>
    </html>
  );
}
