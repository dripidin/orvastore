import { TopProducts } from "../ecommerce/_components/top-products";

export default function Page() {
  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <header className="space-y-1 border-b pb-4">
        <h1 className="font-extrabold text-2xl text-foreground sm:text-3xl">أفضل المنتجات مبيعاً</h1>
        <p className="text-muted-foreground text-sm">
          ترتيب أداء المنتجات الأكثر مبيعاً وطلباً استناداً إلى بيانات طلبيات المتجر الحقيقية والمبيعات المحصلة.
        </p>
      </header>
      <TopProducts showAll />
    </div>
  );
}
