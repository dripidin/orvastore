"use client";

import * as React from "react";

function readIsDarkFromDom(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  if (root.classList.contains("dark")) return true;
  if (root.getAttribute("data-theme-mode") === "dark") return true;
  if (root.classList.contains("light") || root.getAttribute("data-theme-mode") === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/**
 * Observes dashboard dark/light theme changes on `<html>` without SSR hydration mismatch.
 */
export function useIsDarkTheme(): boolean | null {
  const [isDark, setIsDark] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    const sync = () => {
      setIsDark(readIsDarkFromDom());
    };
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme-mode"],
    });

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener("change", sync);

    return () => {
      observer.disconnect();
      media?.removeEventListener("change", sync);
    };
  }, []);

  return isDark;
}
