"use client";

import type React from "react";
import { createContext, useContext, useMemo } from "react";

import { DEFAULT_THEME, resolveTheme, type ThemeConfig, type ThemeOverrides, themeToCssVars } from "@/lib/page-builder";

const PageBuilderThemeContext = createContext<ThemeConfig>(DEFAULT_THEME);

export function usePageBuilderTheme(): ThemeConfig {
  return useContext(PageBuilderThemeContext);
}

export interface ThemeProviderProps {
  themeOverrides?: ThemeOverrides;
  className?: string;
  children: React.ReactNode;
}

/**
 * Injects live `--theme-*` CSS custom properties onto the canvas container root
 * and provides resolved ThemeConfig tokens via React context.
 */
export function ThemeProvider({ themeOverrides, className, children }: ThemeProviderProps) {
  const resolvedTheme = useMemo(() => resolveTheme(themeOverrides), [themeOverrides]);
  const cssVars = useMemo(() => themeToCssVars(resolvedTheme), [resolvedTheme]);

  return (
    <PageBuilderThemeContext.Provider value={resolvedTheme}>
      <div data-page-builder-theme="v4" className={className} style={cssVars as React.CSSProperties}>
        {children}
      </div>
    </PageBuilderThemeContext.Provider>
  );
}
