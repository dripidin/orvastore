import type { Metadata } from "next";

import { RequestsInbox } from "./_components/requests-inbox";

export const metadata: Metadata = {
  title: "طلبات المنتجات | ORVA Store",
  description: "صندوق رسائل وطلبات الزبائن حول المنتجات غير المتوفرة.",
};

export default function Page() {
  return <RequestsInbox />;
}
