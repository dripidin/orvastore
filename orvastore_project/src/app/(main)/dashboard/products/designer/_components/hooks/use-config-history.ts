"use client";

import { useCallback, useRef, useState } from "react";

import type { ProductPageLayoutConfig } from "@/lib/repository/layout-types";

const MAX_HISTORY = 50;

export interface ConfigHistory {
  pushSnapshot: (config: ProductPageLayoutConfig) => void;
  syncCurrent: (config: ProductPageLayoutConfig) => void;
  undo: () => ProductPageLayoutConfig | null;
  redo: () => ProductPageLayoutConfig | null;
  canUndo: boolean;
  canRedo: boolean;
  clear: () => void;
}

function snapshot(config: ProductPageLayoutConfig): string {
  return JSON.stringify(config);
}

/**
 * Linear undo/redo history for the layout config. Each mutation pushes a
 * snapshot before the change; `undo` returns the previous snapshot and moves
 * it to the redo stack.
 */
export function useConfigHistory(initial: ProductPageLayoutConfig): ConfigHistory {
  const pastRef = useRef<string[]>([]);
  const futureRef = useRef<string[]>([]);
  const currentRef = useRef(snapshot(initial));
  const [, forceUpdate] = useState(0);

  const pushSnapshot = useCallback((config: ProductPageLayoutConfig) => {
    const serialized = snapshot(config);
    pastRef.current = [...pastRef.current, serialized];
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
    futureRef.current = [];
    forceUpdate((n) => n + 1);
  }, []);

  const syncCurrent = useCallback((config: ProductPageLayoutConfig) => {
    currentRef.current = snapshot(config);
  }, []);

  const undo = useCallback((): ProductPageLayoutConfig | null => {
    if (pastRef.current.length === 0) return null;

    const newPast = [...pastRef.current];
    const previous = newPast.pop();
    if (previous === undefined) return null;

    futureRef.current = [currentRef.current, ...futureRef.current];
    currentRef.current = previous;
    pastRef.current = newPast;
    forceUpdate((n) => n + 1);

    return JSON.parse(previous) as ProductPageLayoutConfig;
  }, []);

  const redo = useCallback((): ProductPageLayoutConfig | null => {
    if (futureRef.current.length === 0) return null;

    const newFuture = [...futureRef.current];
    const next = newFuture.shift();
    if (next === undefined) return null;

    pastRef.current = [...pastRef.current, currentRef.current];
    currentRef.current = next;
    futureRef.current = newFuture;
    forceUpdate((n) => n + 1);

    return JSON.parse(next) as ProductPageLayoutConfig;
  }, []);

  const clear = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    forceUpdate((n) => n + 1);
  }, []);

  return {
    pushSnapshot,
    syncCurrent,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    clear,
  };
}
