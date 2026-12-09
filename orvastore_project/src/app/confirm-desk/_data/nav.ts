import { FileSpreadsheet, Forklift, LayoutDashboard, LogIn, ShieldAlert, ShoppingBag, UserRound } from "lucide-react";

import type { NavGroup } from "@/navigation/sidebar/sidebar-items";

export const TEAM_SIGNED_IN_NAV: NavGroup[] = [
  {
    id: 1,
    label: "ORVA Team",
    items: [
      {
        id: "overview",
        title: "Overview",
        url: "/confirm-desk",
        icon: LayoutDashboard,
      },
      {
        id: "orders",
        title: "الطلبيات",
        url: "/confirm-desk/orders",
        icon: ShoppingBag,
      },
      {
        id: "spams",
        title: "السبام",
        url: "/confirm-desk/spams",
        icon: ShieldAlert,
      },
      {
        id: "reconciliation",
        title: "المطابقة",
        url: "/confirm-desk/reconciliation",
        icon: FileSpreadsheet,
      },
      {
        id: "logistics",
        title: "اللوجستيك",
        url: "/confirm-desk/logistics",
        icon: Forklift,
      },
      {
        id: "account",
        title: "Account",
        url: "/confirm-desk/account",
        icon: UserRound,
      },
    ],
  },
];

export const TEAM_SIGNED_OUT_NAV: NavGroup[] = [
  {
    id: 1,
    label: "ORVA Team",
    items: [
      {
        id: "login",
        title: "Login",
        url: "/confirm-desk/login",
        icon: LogIn,
      },
    ],
  },
];

export function isTeamNavActive(pathname: string, url: string): boolean {
  const current = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const target = url.length > 1 && url.endsWith("/") ? url.slice(0, -1) : url;
  if (target === "/confirm-desk") {
    return current === "/confirm-desk";
  }
  if (target === "/confirm-desk/logistics") {
    return current === target || current.startsWith(`${target}/`) || current === "/confirm-desk/delivery";
  }
  return current === target || current.startsWith(`${target}/`);
}
