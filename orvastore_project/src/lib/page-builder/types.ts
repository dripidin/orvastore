/**
 * ORVA Store Page Builder v2 — Core Declarative JSON AST Types
 *
 * Pure framework-free contracts representing a versioned page tree:
 * PageSchema -> SectionNode[] -> BlockNode[] (recursive, bounded depth).
 */

export const SCHEMA_VERSION = 4 as const;
export const MAX_BLOCK_NESTING_DEPTH = 6;

export type TemplateType = "page" | "product" | "collection" | "blog";
export type Breakpoint = "desktop" | "tablet" | "mobile";
export type PageStatus = "draft" | "published";
export type Settings = Record<string, unknown>;

export type DynamicBindingSource = "product" | "collection" | "post" | "setting";

export interface DynamicBinding {
  source: DynamicBindingSource;
  path: string;
  fallback?: unknown;
}

export interface BlockNode {
  id: string;
  type: string;
  settings: Settings;
  bindings?: Record<string, DynamicBinding>;
  blocks?: BlockNode[];
}

export interface ResponsiveOverrides {
  tablet?: Partial<Settings>;
  mobile?: Partial<Settings>;
}

export interface SectionNode {
  id: string;
  type: string;
  label: string;
  visible: boolean;
  locked: boolean;
  settings: Settings;
  responsive: ResponsiveOverrides;
  blocks: BlockNode[];
  maxBlocks?: number;
}

export interface ThemeColors {
  primary: string;
  primaryForeground: string;
  secondary: string;
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
}

export interface ThemeTypography {
  fontHeading: string;
  fontBody: string;
  baseFontSizePx: number;
  headingScale: number;
}

export interface ThemeSpacing {
  sectionY: number;
  blockGap: number;
}

export interface ThemeRadii {
  sm: number;
  md: number;
  lg: number;
  badge: number;
}

export interface ThemeButtons {
  radius: number;
  paddingY: number;
  paddingX: number;
  fontWeight: number;
}

export interface ThemeConfig {
  colors: ThemeColors;
  typography: ThemeTypography;
  spacing: ThemeSpacing;
  radii: ThemeRadii;
  buttons: ThemeButtons;
  containerMaxWidth: number;
}

export interface ThemeOverrides {
  colors?: Partial<ThemeColors>;
  typography?: Partial<ThemeTypography>;
  spacing?: Partial<ThemeSpacing>;
  radii?: Partial<ThemeRadii>;
  buttons?: Partial<ThemeButtons>;
  containerMaxWidth?: number;
}

export interface PageSchema {
  schemaVersion: typeof SCHEMA_VERSION;
  id: string;
  slug: string;
  title: string;
  templateType: TemplateType;
  status: PageStatus;
  themeOverrides: ThemeOverrides;
  sections: SectionNode[];
  mobileSectionOrder?: string[];
  settings?: Settings;
}
