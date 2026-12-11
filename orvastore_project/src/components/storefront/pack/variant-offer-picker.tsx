"use client";

import * as React from "react";

import { Check, Minus, Plus, Sparkles, Truck } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import {
  formatShippingBadgeAr,
  type ProductOptionGroup,
  type ProductShippingPolicy,
  type ProductVariantOffer,
} from "@/lib/delivery/shipping-policy";

export interface VariantSelectionSnapshot {
  selectedVariant: ProductVariantOffer | null;
  quantity: number;
  effectivePriceDzd: number;
  effectiveOriginalPriceDzd: number | null;
  variantFreeShippingOverride: boolean;
  selectedVariantId?: string;
  selectedVariantLabel?: string;
}

interface VariantOfferPickerProps {
  basePriceDzd: number;
  originalPriceDzd: number | null;
  shippingPolicy?: ProductShippingPolicy;
  optionGroups?: ProductOptionGroup[];
  variants?: ProductVariantOffer[];
  onChange: (snapshot: VariantSelectionSnapshot) => void;
}

function formatDzd(value: number): string {
  return new Intl.NumberFormat("fr-DZ").format(Math.round(value));
}

export function VariantOfferPicker({
  basePriceDzd,
  originalPriceDzd,
  shippingPolicy,
  optionGroups = [],
  variants = [],
  onChange,
}: VariantOfferPickerProps) {
  const monochrome = useOrderFormStyle() === "monochrome";
  const availableVariants = React.useMemo(
    () => variants.filter((v) => v.isAvailable && (v.stock === null || v.stock === undefined || v.stock > 0)),
    [variants],
  );

  const [selectedVariantId, setSelectedVariantId] = React.useState<string>(() => availableVariants[0]?.id ?? "");
  const [quantity, setQuantity] = React.useState<number>(() => availableVariants[0]?.quantity ?? 1);

  // Sync shareable `?variant=` URL parameter on client mount (Hydrogen-style ad deep linking)
  React.useEffect(() => {
    if (typeof window === "undefined" || availableVariants.length === 0) return;
    const param = new URLSearchParams(window.location.search).get("variant")?.trim();
    if (!param) return;
    const match = availableVariants.find((v) => v.id === param || v.label.trim().toLowerCase() === param.toLowerCase());
    if (match) {
      setSelectedVariantId(match.id);
      setQuantity(match.quantity);
    }
  }, [availableVariants]);
  const [selectedOptions, setSelectedOptions] = React.useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const group of optionGroups) {
      if (group.values.length > 0) {
        initial[group.name] = group.values[0];
      }
    }
    return initial;
  });

  const handleSelectVariant = React.useCallback((variant: ProductVariantOffer) => {
    setSelectedVariantId(variant.id);
    setQuantity(variant.quantity);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("variant", variant.id);
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      } catch {
        // ignore URL update failures
      }
    }
  }, []);

  const activeVariant = React.useMemo(() => {
    if (availableVariants.length === 0) return null;
    return availableVariants.find((v) => v.id === selectedVariantId) ?? availableVariants[0] ?? null;
  }, [availableVariants, selectedVariantId]);

  const optionLabelSummary = React.useMemo(() => {
    const entries = Object.entries(selectedOptions).filter(([, val]) => val.trim().length > 0);
    if (entries.length === 0) return "";
    return entries.map(([k, v]) => `${k}: ${v}`).join(" • ");
  }, [selectedOptions]);

  React.useEffect(() => {
    if (activeVariant) {
      const combinedLabel = optionLabelSummary ? `${activeVariant.label} (${optionLabelSummary})` : activeVariant.label;
      onChange({
        selectedVariant: activeVariant,
        quantity: activeVariant.quantity,
        effectivePriceDzd: activeVariant.priceDzd,
        effectiveOriginalPriceDzd: activeVariant.originalPriceDzd ?? originalPriceDzd,
        variantFreeShippingOverride: Boolean(activeVariant.freeShippingOverride),
        selectedVariantId: activeVariant.id,
        selectedVariantLabel: combinedLabel,
      });
      return;
    }

    const totalPrice = Math.max(1, quantity) * basePriceDzd;
    const totalOrig =
      originalPriceDzd && originalPriceDzd > basePriceDzd ? Math.max(1, quantity) * originalPriceDzd : originalPriceDzd;
    onChange({
      selectedVariant: null,
      quantity,
      effectivePriceDzd: totalPrice,
      effectiveOriginalPriceDzd: totalOrig,
      variantFreeShippingOverride: false,
      selectedVariantId: undefined,
      selectedVariantLabel: optionLabelSummary || undefined,
    });
  }, [activeVariant, basePriceDzd, onChange, optionLabelSummary, originalPriceDzd, quantity]);

  const shippingBadge = formatShippingBadgeAr(shippingPolicy);
  const hasOptionGroups = optionGroups.length > 0;
  const hasVariants = availableVariants.length > 0;

  if (
    !hasOptionGroups &&
    !hasVariants &&
    shippingPolicy?.mode !== "free_above_qty" &&
    shippingPolicy?.mode !== "free_above_amount"
  ) {
    return null;
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs" dir="rtl">
      {hasOptionGroups && (
        <div className="space-y-3">
          {optionGroups.map((group) => (
            <div key={group.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800">{group.name}:</span>
                <span className={`font-semibold ${monochrome ? "text-neutral-800" : "text-amber-800"}`}>
                  {selectedOptions[group.name] ?? ""}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {group.values.map((val) => {
                  const isSelected = selectedOptions[group.name] === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedOptions((prev) => ({ ...prev, [group.name]: val }))}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        isSelected
                          ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                          : "border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-400 hover:bg-white"
                      }`}
                    >
                      {isSelected && <Check className="size-3 shrink-0" aria-hidden="true" />}
                      <span>{val}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {hasVariants ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-extrabold text-xs text-slate-900 sm:text-sm">
              <Sparkles className={`size-4 ${monochrome ? "text-neutral-700" : "text-amber-600"}`} aria-hidden="true" />
              <span>اختر العرض أو الباقة المناسبة لك:</span>
            </span>
            {shippingBadge && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold text-[10px] ${
                  monochrome ? "bg-neutral-200 text-neutral-900" : "bg-emerald-100 text-emerald-900"
                }`}
              >
                <Truck className="size-3" aria-hidden="true" />
                {shippingBadge}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {availableVariants.map((variant) => {
              const isSelected = activeVariant?.id === variant.id;
              const orig =
                variant.originalPriceDzd && variant.originalPriceDzd > variant.priceDzd
                  ? variant.originalPriceDzd
                  : null;
              return (
                <button
                  key={variant.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectVariant(variant)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-right transition ${
                    isSelected
                      ? monochrome
                        ? "border-2 border-neutral-900 bg-neutral-100 shadow-xs"
                        : "border-2 border-amber-500 bg-amber-50/70 shadow-xs"
                      : monochrome
                        ? "border-neutral-200 bg-neutral-50/60 hover:border-neutral-400 hover:bg-white"
                        : "border-slate-200 bg-slate-50/60 hover:border-amber-300 hover:bg-white"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${
                        isSelected
                          ? monochrome
                            ? "border-neutral-900 bg-neutral-900 text-white"
                            : "border-amber-600 bg-amber-500 text-slate-950"
                          : "border-slate-400 bg-white"
                      }`}
                    >
                      {isSelected && (
                        <span className={`size-1.5 rounded-full ${monochrome ? "bg-white" : "bg-slate-950"}`} />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-xs text-slate-900 sm:text-sm">{variant.label}</span>
                        {variant.badgeAr && (
                          <span
                            className={`rounded-full px-2 py-0.5 font-bold text-[10px] ${
                              monochrome ? "bg-neutral-200 text-neutral-900" : "bg-amber-500/20 text-amber-900"
                            }`}
                          >
                            {variant.badgeAr}
                          </span>
                        )}
                        {variant.freeShippingOverride && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold text-[10px] ${
                              monochrome ? "bg-neutral-200 text-neutral-800" : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            <Truck className="size-2.5" aria-hidden="true" />
                            توصيل مجاني
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        الكمية المشمولة: {variant.quantity} {variant.quantity > 1 ? "قطع" : "قطعة"}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-left">
                    <div className="font-black font-mono text-sm text-slate-950 sm:text-base">
                      {formatDzd(variant.priceDzd)} د.ج
                    </div>
                    {orig && (
                      <div className="font-mono text-[11px] text-slate-400 line-through">{formatDzd(orig)} د.ج</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-bold text-xs text-slate-900 sm:text-sm">الكمية المطلوبة</div>
            {shippingBadge && (
              <div
                className={`mt-0.5 font-semibold text-[11px] ${monochrome ? "text-neutral-700" : "text-emerald-700"}`}
              >
                {shippingBadge}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              aria-label="إنقاص الكمية"
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="grid size-8 cursor-pointer place-items-center rounded-lg bg-white text-slate-800 shadow-2xs transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-8 text-center font-black font-mono text-sm text-slate-950">{quantity}</span>
            <button
              type="button"
              aria-label="زيادة الكمية"
              disabled={quantity >= 20}
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="grid size-8 cursor-pointer place-items-center rounded-lg bg-white text-slate-800 shadow-2xs transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
