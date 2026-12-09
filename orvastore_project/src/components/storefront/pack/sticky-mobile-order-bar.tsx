"use client";

import { useEffect } from "react";

import { ChevronUp, ShoppingBag } from "lucide-react";

export interface StickyMobileOrderBarProps {
  priceDzd: number;
  originalPriceDzd: number;
  packName: string;
}

export function StickyMobileOrderBar({ priceDzd, originalPriceDzd, packName }: StickyMobileOrderBarProps) {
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
          <div className="text-[10px] text-amber-700 font-bold leading-tight">الدفع عند الاستلام</div>
          <div className="text-base sm:text-lg font-black text-slate-900 leading-tight whitespace-nowrap font-mono">
            {priceDzd.toLocaleString("fr-DZ")} <span className="text-[11px] font-sans text-amber-600">د.ج</span>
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
          className="min-w-0 flex-1 inline-flex items-center justify-center gap-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs sm:text-sm py-2.5 px-3 rounded-xl shadow-lg shadow-amber-500/20 active:scale-95 transition cursor-pointer leading-snug text-center"
        >
          <ShoppingBag className="size-4 shrink-0" />
          <span className="truncate sm:whitespace-normal">اطلب الآن — عند الاستلام</span>
          <ChevronUp className="size-4 shrink-0" />
        </button>
      </div>
    </aside>
  );
}
