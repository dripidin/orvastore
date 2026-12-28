import type { Metadata } from "next";

import { AnalyticsOverview } from "./_components/analytics-overview";

export const metadata: Metadata = {
  title: "التحليلات والأداء | ORVA Store",
};

export default function Page() {
  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <header className="space-y-0.5">
        <h1 className="font-semibold text-xl tracking-tight sm:text-2xl">التحليلات والأداء</h1>
        <p className="text-muted-foreground text-xs sm:text-sm">مؤشرات تشغيلية من سجلات الطلبات الفعلية.</p>
      </header>
      <AnalyticsOverview />
    </div>
  );
}
