"use client";

import * as React from "react";

import Image from "next/image";

import { CheckCircle2, Loader2, Sparkles, Truck } from "lucide-react";

import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";

interface UpsellOfferPreview {
  headlineAr: string;
  subheadlineAr: string;
  offerPackId: string;
  offerProductName: string;
  offerPriceDzd: number;
  offerOriginalPriceDzd: number;
  offerImageUrl: string;
  ctaTextAr: string;
  expMs: number;
}

interface PostPurchaseUpsellCardProps {
  orderNumber: string;
  token: string;
  onAccepted?: (newTotalDzd: number) => void;
}

export function PostPurchaseUpsellCard({ orderNumber, token, onAccepted }: PostPurchaseUpsellCardProps) {
  const [offer, setOffer] = React.useState<UpsellOfferPreview | null>(null);
  const [alreadyAccepted, setAlreadyAccepted] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!orderNumber || !token) return;
    let active = true;
    fetch(`/api/checkout/upsell?orderNumber=${encodeURIComponent(orderNumber)}&token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((data: { success?: boolean; active?: boolean; alreadyAccepted?: boolean; offer?: UpsellOfferPreview }) => {
        if (!active || !data.success || !data.active || !data.offer) return;
        setOffer(data.offer);
        setAlreadyAccepted(Boolean(data.alreadyAccepted));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [orderNumber, token]);

  if (!offer) return null;

  const handleAcceptUpsell = async () => {
    setSubmitting(true);
    setErrorText(null);
    try {
      const res = await fetch("/api/checkout/upsell", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, token }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        newTotalDzd?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        setErrorText(data.error ?? "تعذر إضافة العرض الإضافي حالياً.");
        return;
      }
      setAlreadyAccepted(true);
      if (typeof data.newTotalDzd === "number" && onAccepted) {
        onAccepted(data.newTotalDzd);
      }
    } catch {
      setErrorText("تعذر الاتصال بالخادم لتأكيد العرض الإضافي.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="post-purchase-upsell-heading"
      className="relative overflow-hidden rounded-3xl border-2 border-amber-400 bg-gradient-to-br from-amber-50 via-white to-emerald-50/40 p-5 shadow-lg sm:p-6"
      dir="rtl"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3 py-1 font-black text-slate-950 text-xs">
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>عرض حصري بعد الشراء</span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-[11px] text-emerald-900">
          <Truck className="size-3.5" aria-hidden="true" />
          <span>0 د.ج مصاريف توصيل إضافية</span>
        </span>
      </div>

      <h2 id="post-purchase-upsell-heading" className="font-black text-lg text-slate-950 sm:text-xl">
        {offer.headlineAr}
      </h2>
      <p className="mt-1 text-xs text-slate-600 leading-relaxed sm:text-sm">{offer.subheadlineAr}</p>

      <div className="mt-4 flex flex-col items-start gap-4 rounded-2xl border border-amber-200/80 bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <Image
            src={offer.offerImageUrl || "/images/orva-logo.png"}
            alt={offer.offerProductName}
            fill
            sizes="80px"
            unoptimized={shouldUseUnoptimizedImage(offer.offerImageUrl || "/images/orva-logo.png")}
            className="object-contain p-1.5"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-extrabold text-sm text-slate-900 sm:text-base">{offer.offerProductName}</div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-black font-mono text-lg text-amber-700">
              +{new Intl.NumberFormat("fr-DZ").format(offer.offerPriceDzd)} د.ج
            </span>
            {offer.offerOriginalPriceDzd > offer.offerPriceDzd && (
              <span className="font-mono text-xs text-slate-400 line-through">
                {new Intl.NumberFormat("fr-DZ").format(offer.offerOriginalPriceDzd)} د.ج
              </span>
            )}
          </div>
        </div>
      </div>

      {errorText && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 font-medium text-red-800 text-xs"
        >
          {errorText}
        </p>
      )}

      <div className="mt-4">
        {alreadyAccepted ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-100 px-4 py-3 font-black text-emerald-900 text-sm">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            <span>تمت إضافة العرض إلى طلبيتك بنجاح! سيُشحن مع نفس الطرد.</span>
          </div>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleAcceptUpsell()}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-slate-950 px-5 py-3.5 font-black text-sm text-white shadow-md transition hover:bg-amber-500 hover:text-slate-950 disabled:cursor-wait disabled:opacity-70"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>جاري إضافة العرض للطلبية...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>{offer.ctaTextAr}</span>
                <span className="rounded-lg bg-white/15 px-2 py-0.5 font-mono text-xs">
                  +{new Intl.NumberFormat("fr-DZ").format(offer.offerPriceDzd)} د.ج
                </span>
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
