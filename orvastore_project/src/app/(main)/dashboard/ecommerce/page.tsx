import type { Metadata } from "next";

import { EcommerceOverviewShell } from "./_components/ecommerce-overview-shell";

export const metadata: Metadata = {
  title: "الرئيسية | ORVA Store",
  description: "ملخص المبيعات والطلبيات وحالة الشحن والأداء اليومي للمتجر.",
};

export default function Page() {
  return <EcommerceOverviewShell />;
}
