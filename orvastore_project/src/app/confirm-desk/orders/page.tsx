import { OrdersManagementShell } from "@/app/(main)/dashboard/orders/_components/orders-management-shell";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "الطلبيات",
  description: "Confirm and manage customer orders in ORVA Team.",
  path: "/confirm-desk/orders",
});

export default function ConfirmDeskOrdersPage() {
  return <OrdersManagementShell workspace="member" />;
}
