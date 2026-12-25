"use client";

import * as React from "react";

import Script from "next/script";

import {
  type AppsExtensionsConfig,
  DEFAULT_APPS_EXTENSIONS_CONFIG,
  sanitizeGa4Id,
  sanitizeGtmId,
  sanitizeStorefrontCss,
} from "@/lib/integrations/apps-extensions";

interface StorefrontExtensionsHeadProps {
  config?: AppsExtensionsConfig;
}

const PROTECTION_CSS_RULES = `
  .orva-no-select, .orva-no-select main, .orva-no-select article, .orva-no-select section {
    -webkit-user-select: none;
    user-select: none;
  }
  .orva-no-select input, .orva-no-select textarea, .orva-no-select select, .orva-no-select [contenteditable="true"], .orva-no-select .allow-select {
    -webkit-user-select: text;
    user-select: text;
  }
  .orva-no-context img {
    -webkit-touch-callout: none;
    -webkit-user-drag: none;
    user-select: none;
  }
`;

export function StorefrontExtensionsHead({ config }: StorefrontExtensionsHeadProps) {
  const cfg = config ?? DEFAULT_APPS_EXTENSIONS_CONFIG;
  const ga4Id = sanitizeGa4Id(cfg.ga4MeasurementId);
  const gtmId = sanitizeGtmId(cfg.gtmContainerId);
  const cleanCss = sanitizeStorefrontCss(cfg.customCss);

  // Initialize optional secondary pixels cleanly alongside primary Meta/TikTok tags
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      fbq?: (...args: unknown[]) => void;
      ttq?: { instance?: (id: string) => { page?: () => void } };
    };
    if (cfg.extraMetaPixels.length > 0 && typeof win.fbq === "function") {
      for (const px of cfg.extraMetaPixels) {
        if (/^\d{10,22}$/.test(px)) {
          win.fbq("init", px);
        }
      }
    }
    if (cfg.extraTikTokPixels.length > 0 && win.ttq?.instance) {
      for (const tk of cfg.extraTikTokPixels) {
        if (/^[A-Za-z0-9]{8,40}$/.test(tk)) {
          win.ttq.instance(tk).page?.();
        }
      }
    }
  }, [cfg.extraMetaPixels, cfg.extraTikTokPixels]);

  // Desktop + Mobile storefront copy & right-click protection (always skips checkout fields)
  React.useEffect(() => {
    if (typeof document === "undefined") return;
    const html = document.documentElement;
    html.classList.toggle("orva-no-select", cfg.disableTextSelection);
    html.classList.toggle("orva-no-context", cfg.disableCopyRightClick);

    if (!cfg.disableCopyRightClick && !cfg.disableTextSelection) {
      return () => {
        html.classList.remove("orva-no-select", "orva-no-context");
      };
    }

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
        return true;
      }
      return Boolean(target.closest(".allow-select, form input, form textarea"));
    };

    const onContextMenu = (e: MouseEvent) => {
      if (cfg.disableCopyRightClick && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onSelectStart = (e: Event) => {
      if (cfg.disableTextSelection && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onDragStart = (e: DragEvent) => {
      if (cfg.disableCopyRightClick && e.target instanceof HTMLImageElement) {
        e.preventDefault();
      }
    };

    const onCopy = (e: ClipboardEvent) => {
      if (cfg.disableTextSelection && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    if (cfg.disableCopyRightClick) {
      document.addEventListener("contextmenu", onContextMenu);
      document.addEventListener("dragstart", onDragStart);
    }
    if (cfg.disableTextSelection) {
      document.addEventListener("selectstart", onSelectStart);
      document.addEventListener("copy", onCopy);
    }
    return () => {
      html.classList.remove("orva-no-select", "orva-no-context");
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("selectstart", onSelectStart);
      document.removeEventListener("copy", onCopy);
    };
  }, [cfg.disableCopyRightClick, cfg.disableTextSelection]);

  return (
    <>
      {ga4Id && (
        <>
          <Script
            id="orva-ga4-loader"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`}
            strategy="afterInteractive"
          />
          <Script id="orva-ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(ga4Id)});`}
          </Script>
        </>
      )}

      {gtmId && (
        <Script id="orva-gtm-init" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(gtmId)});`}
        </Script>
      )}

      {(cfg.disableCopyRightClick || cfg.disableTextSelection) && (
        <style data-orva-protection-css="1">{PROTECTION_CSS_RULES}</style>
      )}

      {cleanCss && <style data-orva-custom-css="1">{cleanCss}</style>}

      {cfg.pauseStorefrontOrders && (
        <div
          role="status"
          className="border-b border-amber-500/30 bg-amber-500/15 px-4 py-2 text-center font-medium text-xs text-amber-950 dark:text-amber-200"
        >
          ⏸️ {cfg.pauseOrdersMessage}
        </div>
      )}
    </>
  );
}
