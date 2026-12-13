/**
 * ORVA Store Page Builder v2 — SVG & Gradient Section Transition Dividers
 *
 * Pure presentational shape divider rendered between sections (top/bottom edges)
 * without clipping outer section toolbars or affecting layout box stability.
 */

import type { ResolvedDividerSpec } from "@/lib/page-builder";

export interface SectionDividerProps {
  spec: ResolvedDividerSpec | null;
  position: "top" | "bottom";
  className?: string;
}

function renderSvgPath(shape: ResolvedDividerSpec["shape"]): string {
  switch (shape) {
    case "wave":
      return "M0,64 C320,120 480,0 720,48 C960,96 1160,16 1440,64 L1440,120 L0,120 Z";
    case "curve":
      return "M0,24 Q720,130 1440,24 L1440,120 L0,120 Z";
    case "slant":
      return "M0,108 L1440,12 L1440,120 L0,120 Z";
    case "triangle":
      return "M0,120 L720,16 L1440,120 Z";
    default:
      return "";
  }
}

export function SectionDivider({ spec, position, className = "" }: SectionDividerProps) {
  if (!spec) return null;

  if (spec.shape === "gradient_fade") {
    const direction = position === "top" ? "to bottom" : "to top";
    return (
      <div
        aria-hidden="true"
        data-section-divider={position}
        data-divider-shape={spec.shape}
        className={`pointer-events-none w-full select-none ${className}`}
        style={{
          height: `${spec.heightPx}px`,
          background: `linear-gradient(${direction}, ${spec.color}, transparent)`,
        }}
      />
    );
  }

  const transformParts: string[] = [];
  if (spec.flip) transformParts.push("scaleX(-1)");
  if (position === "top") transformParts.push("scaleY(-1)");
  const transform = transformParts.length > 0 ? transformParts.join(" ") : undefined;

  return (
    <div
      aria-hidden="true"
      data-section-divider={position}
      data-divider-shape={spec.shape}
      className={`pointer-events-none w-full select-none overflow-hidden leading-none ${className}`}
      style={{ color: spec.color }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
        className="block w-full"
        style={{
          height: `${spec.heightPx}px`,
          transform,
        }}
      >
        <title>فاصل بصري للقسم</title>
        <path fill="currentColor" d={renderSvgPath(spec.shape)} />
      </svg>
    </div>
  );
}
