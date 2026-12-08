"use client";

import * as React from "react";

export type OrdersPageCommands = {
  soundMuted: boolean;
  isSyncingRedex: boolean;
  isLoading: boolean;
  onToggleSound: () => void;
  onSyncRedex: () => void;
  onExport: () => void;
};

type OrdersPageCommandsContextValue = {
  commands: OrdersPageCommands | null;
  setCommands: (commands: OrdersPageCommands | null) => void;
};

const OrdersPageCommandsContext = React.createContext<OrdersPageCommandsContextValue | null>(null);

export function OrdersPageCommandsProvider({ children }: { children: React.ReactNode }) {
  const [commands, setCommands] = React.useState<OrdersPageCommands | null>(null);
  const value = React.useMemo(() => ({ commands, setCommands }), [commands]);
  return <OrdersPageCommandsContext.Provider value={value}>{children}</OrdersPageCommandsContext.Provider>;
}

export function useOrdersPageCommands(): OrdersPageCommands | null {
  return React.useContext(OrdersPageCommandsContext)?.commands ?? null;
}

export function useRegisterOrdersPageCommands(commands: OrdersPageCommands) {
  const setCommands = React.useContext(OrdersPageCommandsContext)?.setCommands;
  React.useEffect(() => {
    if (!setCommands) return;
    setCommands(commands);
    return () => setCommands(null);
  }, [commands, setCommands]);
}
