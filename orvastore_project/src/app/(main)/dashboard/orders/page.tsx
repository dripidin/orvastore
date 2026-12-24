import type { Metadata } from "next";

import { OrdersManagementShell } from "./_components/orders-management-shell";

export const metadata: Metadata = {
  title: "الطلبيات | ORVA Store",
  description: "متابعة الطلبيات المسجلة والطلبيات المتروكة غير المكتملة.",
};

export default function OrdersPage() {
  return <OrdersManagementShell />;
}
