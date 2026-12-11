"use client";

import { useEffect } from "react";

import { ChevronUp, ShoppingBag } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";

export interface StickyMobileOrderBarProps {
  priceDzd: number;
  originalPriceDzd: number;
  packName: string;
}

export function StickyMobileOrderBar({ priceDzd, originalPriceDzd, packName }: StickyMobileOrderBarProps) {
  const monochrome = useOrderFormStyle() === "monochrome";
  useEffect(() => {
    if (typeof window === "undefined") return;
    const rootStyle = document.documentElement.style;
    const media = window.matchMedia("(max-width: 767px)");

    const syncToastOffset = () => {
      if (media.matches) {
        rootStyle.setProperty("--orva-toast-bottom", "5rem");
      } else {
        rootStyle.removeProperty("--orva-toast-bottom");
      }
    };

    syncToastOffset();
    media.addEventListener("change", syncToastOffset);
    return () => {
      media.removeEventListener("change", syncToastOffset);
      rootStyle.removeProperty("--orva-toast-bottom");
    };
  }, []);

  const handleScrollToForm = () => {
    const formElement = document.getElementById("order-form-container") || document.getElementById("order-form");
    if (formElement) {
      formElement.scrollIntoView({ behavior: "smooth", block: "start" });
      const firstInput = formElement.querySelector<HTMLInputElement>('input[type="text"]');
      if (firstInput) {
        setTimeout(() => firstInput.focus(), 500);
      }
    }
  };

  return (
    <aside
      aria-label={`شريط الطلب السريع لـ ${packName}`}
      className="md:hidden fixed bottom-0 inset-x-0 z-40 w-full overflow-hidden bg-white/95 backdrop-blur-md border-t border-slate-200 px-2.5 py-2.5 shadow-xl"
      dir="rtl"
    >
      <div className="max-w-lg mx-auto flex min-w-0 items-center justify-between gap-2">
        {/* Price Column */}
        <div className="text-right shrink-0 min-w-0">
          <div
            className={`whitespace-nowrap font-mono text-base font-black leading-tight sm:text-lg ${
              monochrome ? "text-neutral-950" : "text-slate-900"
            }`}
          >
            {priceDzd.toLocaleString("fr-DZ")}{" "}
            <span className={`font-sans text-[11px] ${monochrome ? "text-neutral-500" : "text-amber-600"}`}>د.ج</span>
          </div>
          {originalPriceDzd > priceDzd && (
            <div className="text-[10px] text-slate-400 line-through whitespace-nowrap font-mono">
              {originalPriceDzd.toLocaleString("fr-DZ")} د.ج
            </div>
          )}
        </div>

        {/* CTA Button */}
        <button
          type="button"
          onClick={handleScrollToForm}
          className={`inline-flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-center font-black text-xs leading-snug shadow-lg transition active:scale-95 sm:text-sm ${
            monochrome
              ? "bg-neutral-950 text-white hover:bg-neutral-800"
              : "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-amber-500/20 hover:from-amber-600 hover:to-amber-700"
          }`}
        >
          <ShoppingBag className="size-4 shrink-0" />
          <span className="truncate sm:whitespace-normal">اطلب الآن — عند الاستلام</span>
          <ChevronUp className="size-4 shrink-0" />
        </button>
      </div>
    </aside>
  );
}
