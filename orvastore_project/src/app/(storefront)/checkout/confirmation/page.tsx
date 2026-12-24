"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Home,
  MessageCircle,
  Package,
  PhoneCall,
  ShieldCheck,
  Truck,
} from "lucide-react";

import { PostPurchaseEmailOptInCard } from "@/components/storefront/checkout/post-purchase-email-optin-card";
import { PostPurchaseUpsellCard } from "@/components/storefront/checkout/post-purchase-upsell-card";
import { applyMetaAdvancedMatching, trackMetaPurchase } from "@/lib/analytics/meta-pixel";
import { trackTikTokCompletePayment } from "@/lib/analytics/tiktok-pixel";

interface ConfirmSummary {
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  wilayaCode?: number;
  wilayaName?: string;
  communeName?: string;
  postalCode?: string;
  visitorId?: string;
  productName?: string;
}

const packLabels: Record<string, { ar: string; items: string }> = {
  PACK1: {
    ar: "باك كومبريسار و المفاتيح 4 في 1",
    items: "منفاخ TOYOTA + طقم مفاتيح 46 ق + مفك مرن 11 ق + طقم مفكات 6 ق",
  },
  PACK2: {
    ar: "باك الفيسوز كراون Elite 5 في 1",
    items: "ماكينة ثقب CROWN 20V + بطاريتين + حقيبة 29 ق + قفازات GILAN",
  },
  PACK3: {
    ar: "باك سودير كراون MMA-200 Mini",
    items: "ماكينة لحام CROWN CT33102 + نظام VRD + قفازات + طقم مفكات",
  },
};

function parsePositiveOrZeroParam(raw: string | null, fallback: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseStrictQueryAmount(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function ConfirmationContent() {
  const searchParams = useSearchParams();

  const rawOrderNumber = searchParams.get("orderNumber")?.trim() || "";
  const orderNumber = rawOrderNumber || "ORVA-CONFIRM";
  const packId = searchParams.get("pack") || "PACK1";
  const rawTotalParam = searchParams.get("total");
  const rawSubtotalParam = searchParams.get("subtotal");
  const total = parsePositiveOrZeroParam(rawTotalParam, 4950);
  const subtotal = parsePositiveOrZeroParam(rawSubtotalParam, 4450);
  const strictMetaTotal = parseStrictQueryAmount(rawTotalParam);
  const strictMetaSubtotal = parseStrictQueryAmount(rawSubtotalParam);
  const shipping = parsePositiveOrZeroParam(searchParams.get("shipping"), 500);
  const urlProductName = searchParams.get("productName")?.trim() || "";
  const isStopDesk = searchParams.get("deliveryType") === "STOP_DESK";
  const isQuarantined = searchParams.get("q") === "1";
  const isDuplicate = searchParams.get("dup") === "1";
  const upsellToken = searchParams.get("upsell")?.trim() ?? "";
  const receiptEmailToken = searchParams.get("et")?.trim() ?? "";
  const [upsellTotalOverride, setUpsellTotalOverride] = useState<number | null>(null);
  const displayedTotal = upsellTotalOverride ?? total;

  const [sessionSummary, setSessionSummary] = useState<ConfirmSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const matchedPack = packLabels[packId];
  const resolvedProductName =
    sessionSummary?.productName?.trim() || urlProductName || matchedPack?.ar || "باقة ORVA المختارة";
  const resolvedProductItems = matchedPack?.items || "";

  const customerName = sessionSummary?.customerName?.trim() || "زبون ORVA الكريم";
  const displayPhone = sessionSummary?.customerPhone?.trim() || "";
  const wilayaName = sessionSummary?.wilayaName?.trim() || "";
  const communeName = sessionSummary?.communeName?.trim() || "";
  const destinationLabel =
    wilayaName && communeName
      ? `ولاية ${wilayaName} — بلدية ${communeName}`
      : wilayaName
        ? `ولاية ${wilayaName}`
        : communeName
          ? `بلدية ${communeName}`
          : "سيتم تأكيد العنوان عند الاتصال";

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyOrderNumber = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(orderNumber);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard permission denials cleanly
    }
  };

  // Client-Side Meta Pixel Purchase (USD subtotal + purchase:<orderNumber> dedup) & TikTok CompletePayment
  useEffect(() => {
    if (typeof window === "undefined") return;

    let summaryProductName: string | undefined;
    let parsedSummary: ConfirmSummary | null = null;
    try {
      const raw = window.sessionStorage?.getItem(`orva_confirm_summary_${orderNumber}`);
      if (raw) {
        const parsed = JSON.parse(raw) as ConfirmSummary;
        if (parsed && typeof parsed === "object") {
          parsedSummary = parsed;
          setSessionSummary(parsed);
          summaryProductName = parsed.productName?.trim() || undefined;
        }
      }
    } catch {
      // Ignore storage restrictions
    }

    // Shadow Quarantine Gate, Duplicate Guard & Placeholder Guard:
    // never emit Purchase when quarantined, duplicate, or missing/placeholder orderNumber
    if (isQuarantined || isDuplicate || !rawOrderNumber || rawOrderNumber.toUpperCase() === "ORVA-CONFIRM") {
      return;
    }

    const trackedProductName = summaryProductName || urlProductName || packLabels[packId]?.ar || packId;

    void (async () => {
      if (parsedSummary) {
        await applyMetaAdvancedMatching({
          email: parsedSummary.customerEmail,
          phone: parsedSummary.customerPhone,
          fullName: parsedSummary.customerName,
          wilayaCode: parsedSummary.wilayaCode,
          wilaya: parsedSummary.wilayaName,
          city: parsedSummary.communeName,
          postalCode: parsedSummary.postalCode,
          country: "dz",
          visitorId: parsedSummary.visitorId,
          orderNumber: rawOrderNumber,
        }).catch(() => undefined);
      }

      trackMetaPurchase({
        orderNumber: rawOrderNumber,
        contentId: packId,
        contentName: trackedProductName,
        subtotalDzd: strictMetaSubtotal,
        totalDzd: strictMetaTotal,
      });
    })();

    const ttDedupKey = `orva_tt_complete_${rawOrderNumber}`;
    let shouldFireTikTok = true;
    try {
      if (window.sessionStorage?.getItem(ttDedupKey) === "1") {
        shouldFireTikTok = false;
      } else {
        window.sessionStorage?.setItem(ttDedupKey, "1");
      }
    } catch {
      // Ignore storage restrictions and still attempt pixel event once per mount
    }

    if (shouldFireTikTok) {
      trackTikTokCompletePayment({
        orderNumber: rawOrderNumber,
        contentId: packId,
        contentName: trackedProductName,
        valueDzd: total,
      });
    }
  }, [
    isDuplicate,
    isQuarantined,
    orderNumber,
    packId,
    rawOrderNumber,
    strictMetaSubtotal,
    strictMetaTotal,
    total,
    urlProductName,
  ]);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* ── Celebratory Header ────────────────────────────────────────── */}
      <section
        aria-labelledby="confirmation-hero-heading"
        className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center shadow-2xl relative overflow-hidden text-white"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 mb-4 motion-safe:animate-bounce">
          <CheckCircle2 className="w-12 h-12" aria-hidden="true" />
        </div>

        <h1 id="confirmation-hero-heading" className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          تهانينا! تم تسجيل طلبيتك بنجاح
        </h1>
        <p className="mt-2 text-slate-300 text-sm sm:text-base leading-relaxed">
          شكراً لثقتكم في متجر <span className="text-amber-400 font-bold">ORVA STORE</span>. سنبدأ فوراً في تجهيز طردك
          لتسليمه في أقرب وقت.
        </p>

        {/* Tracking Number Badge */}
        <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-3 bg-slate-950/80 border border-slate-700/80 rounded-2xl px-5 py-3">
          <span className="text-xs text-slate-300 font-medium">رقم الطلبية الرسمي:</span>
          <span className="font-mono font-black text-amber-400 text-base sm:text-lg tracking-wider" dir="ltr">
            {orderNumber}
          </span>
          <button
            type="button"
            onClick={copyOrderNumber}
            aria-label={copied ? `تم النسخ — رقم الطلبية ${orderNumber}` : `نسخ الرقم ${orderNumber}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold min-h-[36px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-300">تم النسخ</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>نسخ الرقم</span>
              </>
            )}
          </button>
          <span role="status" aria-live="polite" className="sr-only">
            {copied ? `تم نسخ رقم الطلبية ${orderNumber}` : ""}
          </span>
        </div>
      </section>

      {/* ── Post-Purchase 1-Click Upsell (HMAC-Signed) ────────────────── */}
      {!isQuarantined && upsellToken && (
        <PostPurchaseUpsellCard
          orderNumber={orderNumber}
          token={upsellToken}
          onAccepted={(newTotal) => setUpsellTotalOverride(newTotal)}
        />
      )}

      {/* ── Optional Post-Purchase Email Marketing Opt-In ─────────────── */}
      {!isQuarantined && !isDuplicate && receiptEmailToken && rawOrderNumber && (
        <PostPurchaseEmailOptInCard orderNumber={rawOrderNumber} token={receiptEmailToken} />
      )}

      {/* ── Order Pack & Financial Summary ────────────────────────────── */}
      <section
        aria-labelledby="order-summary-heading"
        className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 text-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Package className="w-5 h-5 text-amber-700" aria-hidden="true" />
          <h2 id="order-summary-heading" className="font-bold text-lg text-slate-900">
            تفاصيل المنتج والمبلغ
          </h2>
        </div>

        <div className="flex justify-between items-start gap-4">
          <div>
            <p className="font-bold text-slate-900">{resolvedProductName}</p>
            {resolvedProductItems && (
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{resolvedProductItems}</p>
            )}
          </div>
          <span className="font-mono font-bold text-amber-700 whitespace-nowrap">{subtotal.toLocaleString()} د.ج</span>
        </div>

        <div className="border-t border-slate-100 pt-3 space-y-2 text-sm text-slate-700">
          <div className="flex justify-between items-center">
            <span>مصاريف الشحن والتوصيل:</span>
            <span className="font-mono font-medium text-slate-900">{shipping.toLocaleString()} د.ج</span>
          </div>
          <div className="flex justify-between items-center text-base font-extrabold text-slate-900 border-t border-slate-100 pt-2">
            <span>المبلغ الإجمالي عند الاستلام (COD):</span>
            <span className="text-amber-700 text-lg font-mono">{displayedTotal.toLocaleString()} د.ج</span>
          </div>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>لا تدفع أي دينار الآن! الدفع نقداً عند استلام الطرد ومعاينته.</span>
        </div>
      </section>

      {/* ── Delivery Destination & Dispatch Time ──────────────────────── */}
      <section
        aria-labelledby="delivery-info-heading"
        className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-3 text-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Truck className="w-5 h-5 text-amber-700" aria-hidden="true" />
          <h2 id="delivery-info-heading" className="font-bold text-lg text-slate-900">
            معلومات التوصيل
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <span className="text-slate-600 text-xs block">اسم المستلم:</span>
            <span className="font-medium text-slate-900">{customerName}</span>
          </div>
          <div>
            <span className="text-slate-600 text-xs block">الهاتف:</span>
            {displayPhone ? (
              <span className="font-mono text-slate-900" dir="ltr">
                {displayPhone}
              </span>
            ) : (
              <span className="font-medium text-slate-700">سيتم التواصل عبر الرقم المسجل</span>
            )}
          </div>
          <div>
            <span className="text-slate-600 text-xs block">الوجهة:</span>
            <span className="font-medium text-slate-900">{destinationLabel}</span>
          </div>
          <div>
            <span className="text-slate-600 text-xs block">طريقة الاستلام:</span>
            <span className="font-medium text-slate-900">
              {isStopDesk ? "استلام من مكتب شركة التوصيل (Stop-Desk Bureau)" : "توصيل مباشر لباب المنزل (À Domicile)"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 mt-3 text-xs text-slate-700">
          <Clock className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>
            مدة التوصيل التقديرية: <strong>24 إلى 48 ساعة</strong> لجميع ولايات الوطن.
          </span>
        </div>
      </section>

      {/* ── Urgent Instruction Notice ─────────────────────────────────── */}
      <section
        aria-labelledby="urgent-instructions-heading"
        className="bg-slate-900 text-white border border-slate-800 rounded-3xl p-6 shadow-lg space-y-3"
      >
        <h2 id="urgent-instructions-heading" className="font-bold text-amber-400 text-sm flex items-center gap-2">
          <PhoneCall className="w-4 h-4" aria-hidden="true" />
          <span>تعليمات هامة لضمان استلام سريع:</span>
        </h2>
        <ul className="text-xs text-slate-200 space-y-2.5 leading-relaxed">
          <li className="flex items-start gap-2">
            <span className="text-amber-400 font-bold" aria-hidden="true">
              •
            </span>
            <span>
              <strong>يرجى إبقاء هاتفك مفتوحاً:</strong> سيتصل بك فريق خدمة العملاء خلال ساعات لتأكيد الطلب وعنوان
              التسليم.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-amber-400 font-bold" aria-hidden="true">
              •
            </span>
            <span>
              <strong>المعاينة قبل الدفع:</strong> يحق لك فحص الطرد والتأكد من مطابقة الأدوات قبل تسليم المبلغ للموزع.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-amber-400 font-bold" aria-hidden="true">
              •
            </span>
            <span>
              <strong>اتصال موزع الشحن:</strong> عند وصول الطرد إلى منطقتك، سيتصل بك الموزع لتحديد توقيت التسليم المناسب
              لك.
            </span>
          </li>
        </ul>
      </section>

      {/* ── Customer Care & Quick Navigation Actions ──────────────────── */}
      <nav
        aria-label="إجراءات المتابعة وخدمة العملاء"
        className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2"
      >
        <a
          href="tel:0798282495"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-amber-700 hover:bg-amber-800 text-white font-bold py-3.5 px-6 rounded-2xl shadow-sm transition active:scale-95 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
        >
          <PhoneCall className="w-4 h-4" aria-hidden="true" />
          <span>اتصال بخدمة العملاء (0798282495)</span>
        </a>

        <a
          href={`https://wa.me/213798282495?text=${encodeURIComponent(
            `السلام عليكم، بخصوص طلبيتي رقم ${orderNumber}`,
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3.5 px-6 rounded-2xl shadow-sm transition active:scale-95 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" />
          <span>مراسلة واتساب</span>
        </a>

        <Link
          href="/"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-900 font-bold py-3.5 px-6 rounded-2xl border border-slate-300 shadow-2xs transition text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          <Home className="w-4 h-4" aria-hidden="true" />
          <span>العودة للمتجر</span>
        </Link>
      </nav>
    </div>
  );
}

export default function OrderConfirmationPage() {
  return (
    <div className="min-h-[80vh] py-10 px-4 sm:px-6 lg:px-8">
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="جاري تحميل تفاصيل الطلبية"
            className="flex items-center justify-center min-h-[50vh]"
          >
            <div className="size-8 border-2 border-amber-700 border-t-transparent rounded-full animate-spin" />
            <span className="sr-only">جاري تحميل تفاصيل الطلبية...</span>
          </div>
        }
      >
        <ConfirmationContent />
      </Suspense>
    </div>
  );
}
