import type { Metadata } from "next";

import { OrderDetailRouteView } from "@/components/orders/order-detail-route-view";

export const metadata: Metadata = {
  title: "تفاصيل الطلبية ومسار الإرسال | متجر أورفا ORVA Store",
  description: "صفحة تفاصيل الطلبية وخريطة مسار التوصيل من المستودع إلى وجهة العميل.",
};

export default async function DashboardOrderDetailPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const decodedOrderId = decodeURIComponent(orderId);
  return <OrderDetailRouteView orderId={decodedOrderId} workspace="admin" />;
}
