"use client";

import * as React from "react";

import { LayoutGrid, Search, Truck } from "lucide-react";

import { CategoryIcon } from "@/components/categories/category-icon";
import { ProductGrid } from "@/components/storefront/catalog/product-card";
import type { StoreProduct } from "@/lib/catalog/types";
import type { CategoryRecord } from "@/lib/categories/types";
import type { StorefrontSpreeThemeConfig, StoreThemeTemplateId } from "@/lib/settings/storefront-theme";

export function ShopCatalogClient({
  products,
  categories,
  initialQuery = "",
  themeTemplate = "orva_classic",
  spreeTheme,
}: {
  products: StoreProduct[];
  categories: CategoryRecord[];
  initialQuery?: string;
  themeTemplate?: StoreThemeTemplateId;
  spreeTheme?: StorefrontSpreeThemeConfig;
}) {
  const [selectedRootId, setSelectedRootId] = React.useState<string>("all");
  const [selectedChildId, setSelectedChildId] = React.useState<string>("all");
  const [searchQuery, setSearchQuery] = React.useState<string>(initialQuery);
  const [freeShippingOnly, setFreeShippingOnly] = React.useState<boolean>(false);
  const [sortOrder, setSortOrder] = React.useState<"featured" | "price_asc" | "price_desc">("featured");

  const showFilterBar = themeTemplate === "storefront_spree" ? (spreeTheme?.enableShopFilters ?? true) : true;

  const roots = React.useMemo(() => {
    const usedIds = new Set(products.map((p) => p.categoryId).filter(Boolean));
    return categories.filter((c) => {
      if (c.parent_id) return false;
      const children = categories.filter((ch) => ch.parent_id === c.id);
      return usedIds.has(c.id) || children.some((ch) => usedIds.has(ch.id));
    });
  }, [categories, products]);

  const activeChildren = React.useMemo(() => {
    if (selectedRootId === "all") return [];
    const usedIds = new Set(products.map((p) => p.categoryId).filter(Boolean));
    return categories.filter((c) => c.parent_id === selectedRootId && usedIds.has(c.id));
  }, [categories, products, selectedRootId]);

  const filteredProducts = React.useMemo(() => {
    let list = products;
    if (selectedRootId !== "all") {
      if (selectedChildId !== "all") {
        list = list.filter((p) => p.categoryId === selectedChildId);
      } else {
        const validIds = new Set<string>([selectedRootId]);
        for (const c of categories) {
          if (c.parent_id === selectedRootId) validIds.add(c.id);
        }
        list = list.filter((p) => p.categoryId && validIds.has(p.categoryId));
      }
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
      );
    }

    if (freeShippingOnly) {
      list = list.filter((p) => Boolean(p.shippingPolicy && p.shippingPolicy.mode !== "standard"));
    }

    if (sortOrder === "price_asc") {
      return [...list].sort((a, b) => a.priceDzd - b.priceDzd);
    }
    if (sortOrder === "price_desc") {
      return [...list].sort((a, b) => b.priceDzd - a.priceDzd);
    }
    return list;
  }, [products, categories, selectedRootId, selectedChildId, searchQuery, freeShippingOnly, sortOrder]);

  return (
    <div className="space-y-6">
      {showFilterBar && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
          dir="rtl"
        >
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم أو الكود..."
              aria-label="تصفية المنتجات"
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-slate-900 text-xs placeholder:text-slate-400 focus:border-amber-500 focus:bg-white focus:outline-hidden"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={freeShippingOnly}
              onClick={() => setFreeShippingOnly((prev) => !prev)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold text-xs transition ${
                freeShippingOnly
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-white"
              }`}
            >
              <Truck className="size-3.5" aria-hidden="true" />
              <span>توصيل مجاني فقط</span>
            </button>

            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "featured" | "price_asc" | "price_desc")}
              aria-label="ترتيب المنتجات"
              className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-3 font-bold text-slate-800 text-xs focus:border-amber-500 focus:outline-hidden"
            >
              <option value="featured">الترتيب الافتراضي</option>
              <option value="price_asc">الأقل سعراً</option>
              <option value="price_desc">الأعلى سعراً</option>
            </select>
          </div>
        </div>
      )}
      {roots.length > 0 && (
        <div className="space-y-3" dir="rtl">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedRootId("all");
                setSelectedChildId("all");
              }}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 font-bold text-xs transition ${
                selectedRootId === "all"
                  ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50/50"
              }`}
            >
              <LayoutGrid className="size-3.5" />
              <span>الكل ({products.length})</span>
            </button>

            {roots.map((cat) => {
              const isSelected = selectedRootId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedRootId(cat.id);
                    setSelectedChildId("all");
                  }}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 font-bold text-xs transition ${
                    isSelected
                      ? "border-amber-600 bg-amber-600 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50/50"
                  }`}
                >
                  <CategoryIcon name={cat.icon_name} className="size-3.5" />
                  <span>{cat.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {cat.totalProductCount}
                  </span>
                </button>
              );
            })}
          </div>

          {activeChildren.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pr-2">
              <button
                type="button"
                onClick={() => setSelectedChildId("all")}
                className={`cursor-pointer rounded-full border px-3 py-1 font-semibold text-xs transition ${
                  selectedChildId === "all"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-white"
                }`}
              >
                كل فروع القسم
              </button>
              {activeChildren.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedChildId(child.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-semibold text-xs transition ${
                    selectedChildId === child.id
                      ? "border-amber-600 bg-amber-100 text-amber-900"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-white"
                  }`}
                >
                  <CategoryIcon name={child.icon_name} className="size-3" />
                  <span>{child.name}</span>
                  <span className="text-[10px] text-slate-500">({child.productCount})</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <ProductGrid
        products={filteredProducts}
        themeTemplate={themeTemplate}
        spreeTheme={spreeTheme}
        mobileLayout="grid"
      />
    </div>
  );
}
