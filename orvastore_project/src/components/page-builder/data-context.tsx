"use client";

import type React from "react";
import { createContext, useContext } from "react";

import {
  type DataContextValue,
  MOCK_PREVIEW_COLLECTION,
  MOCK_PREVIEW_POST,
  MOCK_PREVIEW_PRODUCT,
} from "@/lib/page-builder";

const DEFAULT_DATA_CONTEXT: DataContextValue = {
  product: MOCK_PREVIEW_PRODUCT,
  collection: MOCK_PREVIEW_COLLECTION,
  post: MOCK_PREVIEW_POST,
  settings: {},
  useMockFallback: true,
};

const PageBuilderDataContext = createContext<DataContextValue>(DEFAULT_DATA_CONTEXT);

export function usePageBuilderData(): DataContextValue {
  return useContext(PageBuilderDataContext);
}

export function DataContextProvider({ value, children }: { value: DataContextValue; children: React.ReactNode }) {
  return <PageBuilderDataContext.Provider value={value}>{children}</PageBuilderDataContext.Provider>;
}
