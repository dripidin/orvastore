"use client";

import { useCallback, useEffect, useState } from "react";

import type { ProductPageSectionId } from "@/lib/repository/layout-types";

export interface UseCanvasInteractionOptions {
  /** Every section in tree order, hidden ones included, so a hidden section stays inspectable. */
  sectionOrder: ProductPageSectionId[];
  /** Sections the canvas actually renders; keyboard navigation walks these. Defaults to sectionOrder. */
  navigationOrder?: ProductPageSectionId[];
}

export interface CanvasInteraction {
  selectedSectionId: ProductPageSectionId | null;
  hoveredSectionId: ProductPageSectionId | null;
  selectSection: (sectionId: ProductPageSectionId | null) => void;
  hoverSection: (sectionId: ProductPageSectionId | null) => void;
  clearSelection: () => void;
  selectAdjacent: (direction: "next" | "previous") => void;
}

function scrollSectionIntoView(sectionId: ProductPageSectionId) {
  const element = document.querySelector<HTMLElement>(`[data-section-id="${sectionId}"]`);
  element?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/**
 * Owns canvas selection and hover state. `sectionOrder` drives keyboard
 * navigation and invalidates a selection whose section is no longer rendered.
 */
export function useCanvasInteraction({
  sectionOrder,
  navigationOrder,
}: UseCanvasInteractionOptions): CanvasInteraction {
  const [selectedSectionId, setSelectedSectionId] = useState<ProductPageSectionId | null>(null);
  const [hoveredSectionId, setHoveredSectionId] = useState<ProductPageSectionId | null>(null);
  const walkOrder = navigationOrder ?? sectionOrder;

  useEffect(() => {
    if (selectedSectionId && !sectionOrder.includes(selectedSectionId)) {
      setSelectedSectionId(null);
    }
  }, [sectionOrder, selectedSectionId]);

  const selectSection = useCallback((sectionId: ProductPageSectionId | null) => {
    setSelectedSectionId(sectionId);
  }, []);

  const hoverSection = useCallback((sectionId: ProductPageSectionId | null) => {
    setHoveredSectionId(sectionId);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedSectionId(null);
  }, []);

  const selectAdjacent = useCallback(
    (direction: "next" | "previous") => {
      if (walkOrder.length === 0) return;

      const currentIndex = selectedSectionId ? walkOrder.indexOf(selectedSectionId) : -1;
      let nextIndex: number;
      if (currentIndex === -1) {
        nextIndex = direction === "next" ? 0 : walkOrder.length - 1;
      } else {
        nextIndex = currentIndex + (direction === "next" ? 1 : -1);
      }

      if (nextIndex < 0 || nextIndex >= walkOrder.length) return;

      const nextSectionId = walkOrder[nextIndex];
      setSelectedSectionId(nextSectionId);
      scrollSectionIntoView(nextSectionId);
    },
    [walkOrder, selectedSectionId],
  );

  return {
    selectedSectionId,
    hoveredSectionId,
    selectSection,
    hoverSection,
    clearSelection,
    selectAdjacent,
  };
}
