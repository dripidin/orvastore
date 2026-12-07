import { AnalyticsOverview } from "./_components/analytics-overview";

export default function Page() {
  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <header className="space-y-1">
        <h1 className="font-bold text-2xl sm:text-3xl">التحليلات والأداء (Analytics)</h1>
        <p className="text-muted-foreground text-sm">
          مؤشرات تشغيلية من سجلات الطلبات الفعلية ومصادر البيانات المتاحة.
        </p>
      </header>
      <AnalyticsOverview />
    </div>
  );
}
