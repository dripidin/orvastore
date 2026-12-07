"use client";

import { useEffect } from "react";

/**
 * Storefront Direction & Locale Syncer
 * Syncs html attributes (dir="rtl", lang="ar", data-font="thmanyah")
 * for Arabic storefront while cleaning up gracefully on navigation to dashboard.
 */
export function StorefrontDirectionSync({
  language = "ar",
  languageMode = "fixed",
}: {
  language?: "ar" | "fr" | "en";
  languageMode?: "fixed" | "device";
}) {
  useEffect(() => {
    const prevDir = document.documentElement.getAttribute("dir");
    const prevLang = document.documentElement.getAttribute("lang");
    const prevFont = document.documentElement.getAttribute("data-font");

    const device = (navigator.language || "").slice(0, 2).toLowerCase();
    const resolved =
      languageMode === "device" && (device === "ar" || device === "fr" || device === "en") ? device : language;
    const dir = resolved === "ar" ? "rtl" : "ltr";

    document.documentElement.setAttribute("dir", dir);
    document.documentElement.setAttribute("lang", resolved);
    document.documentElement.setAttribute("data-font", "thmanyah");

    return () => {
      if (prevDir) {
        document.documentElement.setAttribute("dir", prevDir);
      } else {
        document.documentElement.removeAttribute("dir");
      }

      if (prevLang) {
        document.documentElement.setAttribute("lang", prevLang);
      } else {
        document.documentElement.removeAttribute("lang");
      }

      if (prevFont) {
        document.documentElement.setAttribute("data-font", prevFont);
      } else {
        document.documentElement.removeAttribute("data-font");
      }
    };
  }, [language, languageMode]);

  return null;
}
