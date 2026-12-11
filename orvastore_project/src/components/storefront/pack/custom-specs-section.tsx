"use client";

import { CheckCircle2, ClipboardList } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import type { ProductCustomField } from "@/lib/delivery/shipping-policy";

interface CustomSpecsSectionProps {
  fields: ProductCustomField[];
  productName: string;
}

/**
 * Clean 2-column specification table inspired by Storefront Spree's ProductCustomFields,
 * localized to RTL Arabic with high-contrast alternating surfaces.
 */
export function CustomSpecsSection({ fields, productName }: CustomSpecsSectionProps) {
  const monochrome = useOrderFormStyle() === "monochrome";
  if (fields.length === 0) return null;

  return (
    <section aria-labelledby="product-specs-heading" className="mx-auto max-w-7xl px-4 sm:px-6" dir="rtl">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <span
              className={`grid size-9 place-items-center rounded-xl border ${
                monochrome
                  ? "border-neutral-200 bg-neutral-100 text-neutral-800"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              <ClipboardList className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="product-specs-heading" className="font-black text-lg text-slate-900 sm:text-xl">
                المواصفات الفنية والتقنية — {productName}
              </h2>
              <p className="text-xs text-slate-500">تفاصيل مطابقة للمنتج الحقيقي عند المعاينة والاستلام</p>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((field, index) => (
            <div
              key={field.id || `${field.label}-${index}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs sm:text-sm"
            >
              <dt className="font-bold text-slate-600">{field.label}</dt>
              <dd className="flex items-center gap-1.5 font-extrabold text-slate-950">
                {field.type === "boolean" && (
                  <CheckCircle2
                    className={`size-4 shrink-0 ${monochrome ? "text-neutral-700" : "text-emerald-600"}`}
                    aria-hidden="true"
                  />
                )}
                <span>{field.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
