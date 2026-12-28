import { ShieldCheck, Truck, Wallet } from "lucide-react";
import type { Metadata } from "next";

import { ShopCatalogClient } from "@/components/storefront/shop/shop-catalog-client";
import { listPublishedProducts } from "@/lib/catalog/server";
import { publicListActiveCategories } from "@/lib/categories/server";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "كل المنتجات | متجر أورفا ORVA Store DZ",
  description:
    "جميع باقات وأدوات متجر أورفا الأصلية — توصيل لـ 69 ولاية مع مكتب استلام (Stop-Desk) في كل الولايات | شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة.",
  alternates: {
    canonical: "https://orva-store.com/shop/",
  },
};

const PROMISES = [
  { icon: Wallet, title: "الدفع عند الاستلام", text: "لا تدفع أي شيء قبل وصول الطرد" },
  { icon: ShieldCheck, title: "المعاينة قبل الدفع", text: "افحص السلعة يداً بيد" },
  { icon: Truck, title: "توصيل لـ 69 ولاية", text: "مكتب استلام (Stop-Desk) في كل الولايات" },
];

export default async function ShopPage({ searchParams }: { searchParams?: Promise<{ q?: string }> }) {
  const [products, categories, settings, resolvedSearch] = await Promise.all([
    listPublishedProducts(),
    publicListActiveCategories().catch(() => []),
    getCachedPublicSettingsSnapshot(),
    searchParams ?? Promise.resolve<{ q?: string }>({}),
  ]);
  const initialQuery = typeof resolvedSearch?.q === "string" ? resolvedSearch.q.trim() : "";

  return (
    <div className="space-y-6 pb-20 sm:space-y-10">
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-6 text-start sm:px-6 sm:py-12">
          <p className="mb-1.5 font-bold text-amber-700 text-sm">متجر أورفا</p>
          <h1 className="font-black text-3xl text-slate-900 sm:text-4xl">كل المنتجات</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 sm:text-base">
            {products.length} منتج أصلي متوفر الآن. اختر التصنيف أو الباقة التي تناسبك واطلب في أقل من دقيقة.
          </p>
          <div className="mt-6 hidden gap-3 md:grid md:grid-cols-3">
            {PROMISES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
                  <Icon className="size-5" />
                </span>
                <div>
                  <div className="font-bold text-slate-900 text-sm">{title}</div>
                  <div className="text-slate-600 text-xs">{text}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <ShopCatalogClient
          products={products}
          categories={categories}
          initialQuery={initialQuery}
          themeTemplate={settings.store.themeTemplate}
          spreeTheme={settings.store.spreeTheme}
        />
      </section>
    </div>
  );
}
