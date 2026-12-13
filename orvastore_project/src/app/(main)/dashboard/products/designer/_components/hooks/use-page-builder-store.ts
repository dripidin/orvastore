"use client";

import { useEffect, useRef } from "react";

import { useStore } from "zustand";

import { createPageBuilderStore, type PageBuilderStore, type PageSchema } from "@/lib/page-builder";

export function usePageBuilderStoreController(initialDocument: PageSchema): PageBuilderStore {
  const storeRef = useRef<PageBuilderStore | null>(null);
  storeRef.current ??= createPageBuilderStore(initialDocument);

  useEffect(() => {
    const store = storeRef.current;
    return () => {
      store?.getState().destroy();
    };
  }, []);

  return storeRef.current;
}

export function usePageBuilderSelector<T>(
  store: PageBuilderStore,
  selector: (state: ReturnType<PageBuilderStore["getState"]>) => T,
): T {
  return useStore(store, selector);
}
