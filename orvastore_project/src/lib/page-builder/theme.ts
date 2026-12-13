/**
 * ORVA Store Page Builder v2 — Global Design Tokens & CSS Variables Compiler
 */

import type { ThemeConfig, ThemeOverrides } from "./types";

export const DEFAULT_THEME: ThemeConfig = {
  colors: {
    primary: "#d97706",
    primaryForeground: "#ffffff",
    secondary: "#0f172a",
    background: "#ffffff",
    surface: "#f8fafc",
    text: "#0f172a",
    textMuted: "#64748b",
    border: "#e2e8f0",
  },
  typography: {
    fontHeading: "Thmanyah, system-ui, sans-serif",
    fontBody: "Thmanyah, system-ui, sans-serif",
    baseFontSizePx: 16,
    headingScale: 1.25,
  },
  spacing: {
    sectionY: 32,
    blockGap: 16,
  },
  radii: {
    sm: 6,
    md: 12,
    lg: 20,
    badge: 9999,
  },
  buttons: {
    radius: 12,
    paddingY: 12,
    paddingX: 20,
    fontWeight: 700,
  },
  containerMaxWidth: 1200,
};

export function resolveTheme(overrides?: ThemeOverrides): ThemeConfig {
  if (!overrides) return DEFAULT_THEME;
  return {
    colors: { ...DEFAULT_THEME.colors, ...(overrides.colors ?? {}) },
    typography: { ...DEFAULT_THEME.typography, ...(overrides.typography ?? {}) },
    spacing: { ...DEFAULT_THEME.spacing, ...(overrides.spacing ?? {}) },
    radii: { ...DEFAULT_THEME.radii, ...(overrides.radii ?? {}) },
    buttons: { ...DEFAULT_THEME.buttons, ...(overrides.buttons ?? {}) },
    containerMaxWidth: overrides.containerMaxWidth ?? DEFAULT_THEME.containerMaxWidth,
  };
}

/**
 * Compiles ThemeConfig into CSS custom properties ready to inject on the canvas root.
 */
export function themeToCssVars(theme: ThemeConfig): Record<string, string> {
  return {
    "--theme-color-primary": theme.colors.primary,
    "--theme-color-primary-foreground": theme.colors.primaryForeground,
    "--theme-color-secondary": theme.colors.secondary,
    "--theme-color-background": theme.colors.background,
    "--theme-color-surface": theme.colors.surface,
    "--theme-color-text": theme.colors.text,
    "--theme-color-text-muted": theme.colors.textMuted,
    "--theme-color-border": theme.colors.border,
    "--theme-font-heading": theme.typography.fontHeading,
    "--theme-font-body": theme.typography.fontBody,
    "--theme-font-size-base": `${theme.typography.baseFontSizePx}px`,
    "--theme-heading-scale": String(theme.typography.headingScale),
    "--theme-spacing-section-y": `${theme.spacing.sectionY}px`,
    "--theme-spacing-block-gap": `${theme.spacing.blockGap}px`,
    "--theme-radius-sm": `${theme.radii.sm}px`,
    "--theme-radius-md": `${theme.radii.md}px`,
    "--theme-radius-lg": `${theme.radii.lg}px`,
    "--theme-radius-badge": `${theme.radii.badge}px`,
    "--theme-button-radius": `${theme.buttons.radius}px`,
    "--theme-button-padding-y": `${theme.buttons.paddingY}px`,
    "--theme-button-padding-x": `${theme.buttons.paddingX}px`,
    "--theme-button-font-weight": String(theme.buttons.fontWeight),
    "--theme-container-max-width": `${theme.containerMaxWidth}px`,
  };
}
