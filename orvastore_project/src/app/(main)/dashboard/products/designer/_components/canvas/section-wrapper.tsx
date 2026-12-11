"use client";

import type React from "react";

import {
  getSectionStyleCss,
  type ProductPageSectionId,
  type SectionStyleOverride,
} from "@/lib/repository/layout-types";
import { cn } from "@/lib/utils";

export interface SectionWrapperProps {
  sectionId: ProductPageSectionId;
  label: string;
  isSelected: boolean;
  isHovered: boolean;
  styleOverride?: SectionStyleOverride;
  onSelect: (sectionId: ProductPageSectionId) => void;
  onHoverChange: (sectionId: ProductPageSectionId | null) => void;
  children: React.ReactNode;
}

export function SectionWrapper({
  sectionId,
  label,
  isSelected,
  isHovered,
  styleOverride,
  onSelect,
  onHoverChange,
  children,
}: SectionWrapperProps) {
  const isActive = isSelected || isHovered;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: canvas section container holds interactive preview controls; keyboard selection is handled by LayerTree
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard section navigation is provided in the accessible LayerTree sidebar
    <div
      data-section-id={sectionId}
      data-selected={isSelected ? "true" : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(sectionId);
      }}
      onMouseEnter={() => onHoverChange(sectionId)}
      onMouseLeave={() => onHoverChange(null)}
      style={getSectionStyleCss(styleOverride)}
      className={cn("relative cursor-pointer rounded-xl transition-shadow", isActive && "z-10")}
    >
      {children}

      {isActive && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 rounded-[inherit]",
            isSelected ? "ring-2 ring-blue-600" : "ring-1 ring-blue-400",
          )}
        />
      )}

      {isSelected && (
        <span className="pointer-events-none absolute -top-2.5 start-2 z-20 rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
          {label}
        </span>
      )}
    </div>
  );
}
