import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";
import { OrderDetailRouteView } from "@/components/orders/order-detail-route-view";

export async function generateMetadata({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return orvaTeamMetadata({
    title: `طلبية ${decodeURIComponent(orderId)}`,
    description: "Order route map, live parcel tracking, and confirmation workspace.",
    path: `/confirm-desk/orders/${orderId}`,
  });
}

export default async function ConfirmDeskOrderDetailPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const decodedOrderId = decodeURIComponent(orderId);
  return <OrderDetailRouteView orderId={decodedOrderId} workspace="member" />;
}
