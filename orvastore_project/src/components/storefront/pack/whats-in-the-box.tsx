"use client";

import {
  CheckCircle2,
  Flame,
  Gauge,
  Hammer,
  HardHat,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Wrench,
  Zap,
} from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import type { PackBoxItem } from "@/data/storefront-packs";

const ICON_MAP = {
  Gauge,
  Wrench,
  RotateCcw,
  Hammer,
  Zap,
  ShieldCheck,
  Flame,
  Sliders,
  ShieldAlert,
  HardHat,
};

export interface WhatsInTheBoxProps {
  items: PackBoxItem[];
  packName: string;
  className?: string;
}

export function WhatsInTheBox({ items, packName, className = "" }: WhatsInTheBoxProps) {
  const monochrome = useOrderFormStyle() === "monochrome";

  const getColSpan = (index: number, total: number): string => {
    const remainder = total % 3;
    if (remainder === 2 && index === 0) return "lg:col-span-2";
    if (remainder === 1 && index === total - 1) return "lg:col-span-2";
    return "";
  };

  return (
    <section
      id="whats-in-the-box"
      aria-labelledby="whats-in-the-box-heading"
      className={`py-12 border-t border-slate-200 ${className}`}
      dir="rtl"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center gap-2 text-center">
          <h2 id="whats-in-the-box-heading" className="text-2xl sm:text-3xl font-black text-slate-900">
            ماذا ستجد داخل علبة {packName} عند الاستلام؟
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            جميع الأدوات والمعدات الموضحة أدناه ستجدها مطابقة 100% داخل طردك، مع حق فتح الطرد وفحصها قطعة قطعة قبل تسليم
            المستحقات.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item, index) => {
            const IconComponent = ICON_MAP[item.iconName] || Wrench;
            const colSpan = getColSpan(index, items.length);
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-3xl border-2 bg-white p-6 shadow-xs transition-all hover:shadow-lg group ${colSpan} ${
                  monochrome ? "border-slate-200 hover:border-neutral-400" : "border-slate-200 hover:border-amber-500"
                }`}
              >
                <div className="space-y-4">
                  {/* Top Bar: Index & Tag */}
                  <div className="flex items-center justify-between">
                    <span
                      className={`flex size-8 items-center justify-center rounded-xl bg-slate-900 font-mono text-xs font-black shadow-xs ${
                        monochrome ? "text-neutral-400" : "text-amber-400"
                      }`}
                    >
                      0{index + 1}
                    </span>
                    {item.tag ? (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                          monochrome
                            ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                            : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        {item.tag}
                      </span>
                    ) : null}
                  </div>

                  {/* Icon & Title */}
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-xs transition-transform group-hover:scale-105 ${
                        monochrome
                          ? "bg-neutral-900 text-white"
                          : "bg-gradient-to-br from-amber-500 to-amber-600 text-slate-950"
                      }`}
                    >
                      <IconComponent className="size-6 text-slate-950" />
                    </div>
                    <div>
                      <h3 className="font-black text-slate-900 text-base leading-snug">{item.name}</h3>
                    </div>
                  </div>

                  {/* Description */}
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>

                {/* Features List */}
                {item.features && item.features.length > 0 && (
                  <ul className="mt-4 pt-4 border-t border-slate-100 space-y-1.5 text-xs text-slate-700">
                    {item.features.map((feat, fIndex) => (
                      <li key={fIndex} className="flex items-center gap-2">
                        <CheckCircle2
                          className={`size-3.5 shrink-0 ${monochrome ? "text-neutral-700" : "text-emerald-600"}`}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
