"use client";

import { createContext, useContext } from "react";

import type { OrderFormStyle } from "@/lib/settings/storefront-theme";

const OrderFormStyleContext = createContext<OrderFormStyle>("default");

export function OrderFormStyleProvider({ style, children }: { style: OrderFormStyle; children: React.ReactNode }) {
  return <OrderFormStyleContext.Provider value={style}>{children}</OrderFormStyleContext.Provider>;
}

/** Missing provider stays on the colored page, which is the store default. */
export function useOrderFormStyle(): OrderFormStyle {
  return useContext(OrderFormStyleContext);
}
