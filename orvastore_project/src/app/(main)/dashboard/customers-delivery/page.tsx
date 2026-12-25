import type { Metadata } from "next";

import { CustomersDeliveryWorkspace } from "./_components/customers-delivery-workspace";

export const metadata: Metadata = {
  title: "الزبائن والتوصيل | ORVA Store",
  description: "متابعة استلام الزبائن ومزامنة شحنات شركات التوصيل عبر 69 ولاية.",
};

export default function CustomersDeliveryPage() {
  return <CustomersDeliveryWorkspace />;
}
