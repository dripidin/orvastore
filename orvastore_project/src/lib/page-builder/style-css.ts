/**
 * ORVA Store Page Builder v2 — Node Style CSS & Badge Compiler
 *
 * Pure helpers converting AST `settings` into React-compatible CSSProperties
 * and structured badge tokens, preserving the default-off border contract.
 */

import type { Settings } from "./types";

export interface ResolvedBadgeConfig {
  enabled: boolean;
  text: string;
  shape: "pill" | "rounded" | "square";
  style: {
    backgroundColor: string;
    color: string;
    borderColor: string;
    borderWidth: string;
    borderStyle: "solid";
    borderRadius: string;
  };
}

interface SpacingBox {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

function assignSpacing(css: Record<string, string | number>, prefix: "padding" | "margin", raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const box = raw as SpacingBox;
  if (typeof box.top === "number" && Number.isFinite(box.top) && box.top > 0) {
    css[`${prefix}Top`] = `${box.top}px`;
  }
  if (typeof box.right === "number" && Number.isFinite(box.right) && box.right > 0) {
    css[`${prefix}Right`] = `${box.right}px`;
  }
  if (typeof box.bottom === "number" && Number.isFinite(box.bottom) && box.bottom > 0) {
    css[`${prefix}Bottom`] = `${box.bottom}px`;
  }
  if (typeof box.left === "number" && Number.isFinite(box.left) && box.left > 0) {
    css[`${prefix}Left`] = `${box.left}px`;
  }
}

/**
 * Compiles style.* settings into inline CSS properties.
 * When `style.borderEnabled !== true`, NO border properties are emitted.
 */
export function computeNodeStyleCss(settings: Settings): Record<string, string | number> {
  const css: Record<string, string | number> = {};

  const bg = settings["style.backgroundColor"];
  if (typeof bg === "string" && bg.trim() && bg !== "transparent") {
    css.backgroundColor = bg.trim();
  }

  const textColor = settings["style.textColor"];
  if (typeof textColor === "string" && textColor.trim()) {
    css.color = textColor.trim();
  }

  const borderEnabled = settings["style.borderEnabled"] === true;
  if (borderEnabled) {
    const rawWidth = settings["style.borderWidth"];
    const width = typeof rawWidth === "number" && Number.isFinite(rawWidth) ? Math.max(1, Math.min(12, rawWidth)) : 1;
    const rawStyle = settings["style.borderStyle"];
    const borderStyle = rawStyle === "dashed" || rawStyle === "dotted" ? rawStyle : "solid";
    const rawColor = settings["style.borderColor"];
    const borderColor =
      typeof rawColor === "string" && rawColor.trim() ? rawColor.trim() : "var(--theme-color-border, #e2e8f0)";

    css.borderWidth = `${width}px`;
    css.borderStyle = borderStyle;
    css.borderColor = borderColor;
  }

  const rawRadius = settings["style.radius"];
  if (typeof rawRadius === "number" && Number.isFinite(rawRadius)) {
    css.borderRadius = `${Math.max(0, rawRadius)}px`;
  } else if (borderEnabled || css.backgroundColor) {
    css.borderRadius = "var(--theme-radius-md, 12px)";
  }

  assignSpacing(css, "padding", settings["style.padding"]);
  assignSpacing(css, "margin", settings["style.margin"]);

  const widthMode = settings["style.widthMode"];
  if (widthMode === "full") {
    css.width = "100%";
  } else if (widthMode === "custom") {
    const rawW = settings["style.widthPx"];
    if (typeof rawW === "number" && Number.isFinite(rawW) && rawW > 0) {
      css.width = `${Math.max(40, Math.min(1600, Math.round(rawW)))}px`;
    }
  }

  const rawMaxW = settings["style.maxWidthPx"];
  if (typeof rawMaxW === "number" && Number.isFinite(rawMaxW) && rawMaxW > 0) {
    css.maxWidth = `${Math.round(rawMaxW)}px`;
  }

  const rawMinH = settings["style.minHeightPx"];
  if (typeof rawMinH === "number" && Number.isFinite(rawMinH) && rawMinH > 0) {
    css.minHeight = `${Math.round(rawMinH)}px`;
  }

  const preset = settings["style.transitionPreset"];
  if (typeof preset === "string" && preset !== "none" && preset.trim().length > 0) {
    const rawDur = settings["style.transitionDurationMs"];
    const dur =
      typeof rawDur === "number" && Number.isFinite(rawDur) ? Math.max(100, Math.min(2000, Math.round(rawDur))) : 250;
    css.transitionDuration = `${dur}ms`;
    css.transitionProperty = "transform, opacity, box-shadow, background-color";
  }

  return css;
}

export type DividerShape = "none" | "wave" | "curve" | "slant" | "triangle" | "gradient_fade";

export interface ResolvedDividerSpec {
  shape: Exclude<DividerShape, "none">;
  heightPx: number;
  color: string;
  flip: boolean;
}

export interface ResolvedSectionDividers {
  top: ResolvedDividerSpec | null;
  bottom: ResolvedDividerSpec | null;
}

const VALID_DIVIDER_SHAPES = new Set<Exclude<DividerShape, "none">>([
  "wave",
  "curve",
  "slant",
  "triangle",
  "gradient_fade",
]);

function resolveSingleDivider(
  shapeRaw: unknown,
  heightRaw: unknown,
  colorRaw: unknown,
  flipRaw: unknown,
): ResolvedDividerSpec | null {
  if (typeof shapeRaw !== "string" || !VALID_DIVIDER_SHAPES.has(shapeRaw as Exclude<DividerShape, "none">)) {
    return null;
  }
  const heightPx =
    typeof heightRaw === "number" && Number.isFinite(heightRaw)
      ? Math.max(12, Math.min(200, Math.round(heightRaw)))
      : 40;
  const color = typeof colorRaw === "string" && colorRaw.trim() ? colorRaw.trim() : "#f8fafc";
  return {
    shape: shapeRaw as Exclude<DividerShape, "none">,
    heightPx,
    color,
    flip: flipRaw === true,
  };
}

export function resolveSectionDividers(settings: Settings): ResolvedSectionDividers {
  return {
    top: resolveSingleDivider(
      settings["divider.topShape"],
      settings["divider.topHeightPx"],
      settings["divider.topColor"],
      settings["divider.topFlip"],
    ),
    bottom: resolveSingleDivider(
      settings["divider.bottomShape"],
      settings["divider.bottomHeightPx"],
      settings["divider.bottomColor"],
      settings["divider.bottomFlip"],
    ),
  };
}

export function resolveTransitionClassName(settings: Settings): string {
  const preset = settings["style.transitionPreset"];
  switch (preset) {
    case "fade":
      return "transition-opacity animate-in fade-in";
    case "slide_up":
      return "transition-all animate-in fade-in slide-in-from-bottom-2";
    case "hover_lift":
      return "transition-transform hover:-translate-y-1 hover:shadow-md";
    case "subtle_pulse":
      return "transition-all animate-pulse";
    default:
      return "";
  }
}

/**
 * Resolves editable & styleable badge configuration from node settings.
 */
export function resolveNodeBadge(settings: Settings): ResolvedBadgeConfig {
  const text = typeof settings["badge.text"] === "string" ? settings["badge.text"].trim() : "";
  const enabled = settings["badge.enabled"] === true && text.length > 0;
  const rawShape = settings["badge.shape"];
  let shape: "pill" | "rounded" | "square" = "pill";
  if (rawShape === "rounded" || rawShape === "square") {
    shape = rawShape;
  }

  let borderRadius = "var(--theme-radius-badge, 9999px)";
  if (shape === "pill") borderRadius = "9999px";
  else if (shape === "rounded") borderRadius = "8px";
  else borderRadius = "4px";

  const backgroundColor =
    typeof settings["badge.backgroundColor"] === "string" && settings["badge.backgroundColor"].trim()
      ? settings["badge.backgroundColor"].trim()
      : "#fef3c7";
  const color =
    typeof settings["badge.textColor"] === "string" && settings["badge.textColor"].trim()
      ? settings["badge.textColor"].trim()
      : "#92400e";
  const borderColor =
    typeof settings["badge.borderColor"] === "string" && settings["badge.borderColor"].trim()
      ? settings["badge.borderColor"].trim()
      : "#fde68a";

  return {
    enabled,
    text,
    shape,
    style: {
      backgroundColor,
      color,
      borderColor,
      borderWidth: "1px",
      borderStyle: "solid",
      borderRadius,
    },
  };
}
