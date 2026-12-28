import type { Metadata } from "next";

import { TopProducts } from "../ecommerce/_components/top-products";

export const metadata: Metadata = {
  title: "أفضل المنتجات مبيعاً | ORVA Store",
};

export default function Page() {
  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <header className="space-y-0.5 border-b pb-3">
        <h1 className="font-semibold text-foreground text-xl tracking-tight sm:text-2xl">أفضل المنتجات مبيعاً</h1>
        <p className="text-muted-foreground text-xs sm:text-sm">مرتبة حسب الإيراد المحصّل والطلبيات الفعلية.</p>
      </header>
      <TopProducts showAll />
    </div>
  );
}
