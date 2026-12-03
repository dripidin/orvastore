"use client";

import type React from "react";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Home,
  Loader2,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
  User,
} from "lucide-react";

import { submitCodOrderAction } from "@/app/actions/checkout";
import communesRawData from "@/data/geoalgeria/communes.json";
import {
  ALGERIA_69_WILAYAS,
  type CodOrderSubmission,
  calculateDeliveryTariff,
  isValidAlgerianPhone,
  setLiveTariffs,
} from "@/lib/types/checkout";
import { useDeliveryOffices } from "@/lib/use-delivery-offices";

import { CommuneOfficeStatusBanner, HomeDeliveryIllustration, StopDeskIllustration } from "./delivery-illustrations";

interface RawCommune {
  id: number;
  commune_name_fr: string;
  commune_name_ar: string;
  daira_name_fr?: string;
  wilaya_code: number;
  wilaya_name_fr: string;
  wilaya_name_ar: string;
  postal_code?: string;
}

import {
  captureAttributionFromUrl,
  getStoredAttribution,
  readFbcFromCookie,
  readFbpFromCookie,
} from "@/lib/analytics/attribution-tracker";
import { readTtpFromCookie, StorefrontBehaviorTracker } from "@/lib/analytics/behavioral-telemetry";
import { trackMetaInitiateCheckout } from "@/lib/analytics/meta-pixel";
import { trackTikTokInitiateCheckout } from "@/lib/analytics/tiktok-pixel";
import { CheckoutKeyLifecycle } from "@/lib/idempotency-lifecycle";

type CodOrderSubmissionWithTelemetry = CodOrderSubmission & {
  fbp?: string;
  sourceUrl?: string;
};

const communesData = communesRawData as RawCommune[];

export interface EmbeddedCodOrderFormProps {
  packId?: string;
  lockedPackId?: string;
  productName?: string;
  defaultProductName?: string;
  productPrice?: number;
  defaultPrice?: number;
  originalPrice?: number;
  savings?: number;
  onOrderSuccess?: (result: { orderNumber: string }) => void;
  className?: string;
}

export function EmbeddedCodOrderForm({
  packId,
  lockedPackId,
  productName,
  defaultProductName,
  productPrice,
  defaultPrice,
  originalPrice,
  savings,
  onOrderSuccess,
  className = "",
}: EmbeddedCodOrderFormProps) {
  const router = useRouter();
  const formId = useId();
  const [isPending, startTransition] = useTransition();

  const effectivePackId = lockedPackId || packId || "PACK1";
  const effectivePrice = defaultPrice ?? productPrice ?? 4950;
  const effectiveProductName = defaultProductName || productName || "باك الأدوات والصيانة";

  // Form State
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerPhone2, setCustomerPhone2] = useState("");
  const [wilayaCode, setWilayaCode] = useState<number>(16); // Default to Wilaya 16 (Alger)
  const [communeName, setCommuneName] = useState<string>("الجزائر الوسطى");
  const [deliveryType, setDeliveryType] = useState<"DOMICILE" | "STOP_DESK">("DOMICILE");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const keyLifecycleRef = useRef<CheckoutKeyLifecycle | null>(null);
  const getKeyLifecycle = () => {
    keyLifecycleRef.current ??= new CheckoutKeyLifecycle();
    return keyLifecycleRef.current;
  };
  const behaviorTrackerRef = useRef<StorefrontBehaviorTracker | null>(null);
  const getBehaviorTracker = () => {
    behaviorTrackerRef.current ??= new StorefrontBehaviorTracker();
    return behaviorTrackerRef.current;
  };
  const [formIdempotencyKey, setFormIdempotencyKey] = useState<string>(() => getKeyLifecycle().getOrCreateKey());

  useEffect(() => {
    setFormIdempotencyKey(getKeyLifecycle().getOrCreateKey());
    const tracker = getBehaviorTracker();
    const onPointerOrScroll = () => tracker.recordPointerOrScroll();
    window.addEventListener("pointerdown", onPointerOrScroll, { passive: true });
    window.addEventListener("scroll", onPointerOrScroll, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerOrScroll);
      window.removeEventListener("scroll", onPointerOrScroll);
    };
  }, []);

  // Validation & Server feedback
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Filtered Communes based on selected Wilaya
  const availableCommunes = useMemo(() => {
    return communesData.filter((c) => c.wilaya_code === wilayaCode);
  }, [wilayaCode]);

  // Selected Wilaya Record
  const currentWilaya = useMemo(() => {
    return ALGERIA_69_WILAYAS.find((w) => w.code === wilayaCode) || ALGERIA_69_WILAYAS[15];
  }, [wilayaCode]);

  // Delivery offices & live 69-wilaya tariffs
  const deliveryOffices = useDeliveryOffices(wilayaCode);
  const communeHasOffice = deliveryOffices.hasOffice(communeName);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/delivery-coverage", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.success || !Array.isArray(d.wilayas)) return;
        const feePatch: Record<number, { domicile: number; stopdesk: number }> = {};
        for (const row of d.wilayas) {
          feePatch[row.wilayaCode] = { domicile: row.tarifDomicile, stopdesk: row.tarifStopdesk };
        }
        setLiveTariffs(feePatch);
        setTariffVersion((v) => v + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Live EcoTrack tariffs (falls back to the static matrix when unavailable)
  const [tariffVersion, setTariffVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/delivery-fees", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d?.success && d.fees) {
          setLiveTariffs(d.fees);
          setTariffVersion((v) => v + 1);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Pre-compute both Home Delivery & Stop-Desk fees across all 69 wilayas
  const domicileFee = useMemo(() => {
    try {
      return calculateDeliveryTariff(wilayaCode, "DOMICILE");
    } catch {
      return 500;
    }
  }, [wilayaCode, tariffVersion]);

  const stopDeskFee = useMemo(() => {
    try {
      return calculateDeliveryTariff(wilayaCode, "STOP_DESK");
    } catch {
      return 400;
    }
  }, [wilayaCode, tariffVersion]);

  // Dynamic Shipping Fee
  const shippingFee = deliveryType === "STOP_DESK" ? stopDeskFee : domicileFee;

  // Total Net Payable
  const totalPayable = effectivePrice + shippingFee;

  const didFireInitiateCheckoutRef = useRef(false);
  const fireInitiateCheckoutOnce = () => {
    if (didFireInitiateCheckoutRef.current) return;
    didFireInitiateCheckoutRef.current = true;
    trackTikTokInitiateCheckout({
      contentId: effectivePackId,
      contentName: effectiveProductName,
      valueDzd: totalPayable,
    });
    trackMetaInitiateCheckout({
      contentId: effectivePackId,
      contentName: effectiveProductName,
      valueDzd: effectivePrice,
    });
  };

  // Handle Wilaya change
  const handleWilayaChange = (codeStr: string) => {
    const code = parseInt(codeStr, 10);
    setWilayaCode(code);
    setFieldErrors((prev) => ({ ...prev, wilayaCode: "" }));

    // Find communes for new wilaya
    const newCommunes = communesData.filter((c) => c.wilaya_code === code);
    if (newCommunes.length > 0) {
      setCommuneName(newCommunes[0].commune_name_ar || newCommunes[0].commune_name_fr);
    } else {
      setCommuneName("");
    }
  };

  // Handle Delivery Type toggle (both Home Delivery and Stop-Desk stay smoothly selectable across all wilayas & communes)
  const handleDeliveryTypeToggle = (type: "DOMICILE" | "STOP_DESK") => {
    setDeliveryType(type);
    setFieldErrors((prev) => ({ ...prev, deliveryType: "", deliveryAddress: "" }));
  };

  // Form Submit Handler
  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    // Client-side pre-validations
    const errors: Record<string, string> = {};

    if (honeypot.trim().length > 0) {
      setErrorMessage("تم رفض الطلب كإجراء أمني.");
      return;
    }

    if (customerName.trim().length < 2) {
      errors.customerName = "يرجى كتابة الاسم واللقب بشكل صحيح (حرفين على الأقل).";
    }

    if (!isValidAlgerianPhone(customerPhone)) {
      errors.customerPhone = "يرجى إدخال رقم هاتف محمول جزائري صحيح (يبدأ بـ 05، 06 أو 07 ويتكون من 10 أرقام).";
    }

    if (customerPhone2.trim() && !isValidAlgerianPhone(customerPhone2)) {
      errors.customerPhone2 = "رقم الهاتف الاحتياطي غير صحيح.";
    }

    if (!communeName.trim()) {
      errors.communeName = "يرجى اختيار البلدية.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const activeIdempotencyKey = getKeyLifecycle().getOrCreateKey();
    if (activeIdempotencyKey !== formIdempotencyKey) {
      setFormIdempotencyKey(activeIdempotencyKey);
    }

    const attribution = captureAttributionFromUrl() ?? getStoredAttribution();
    const fbp = attribution?.fbp ?? readFbpFromCookie();
    const fbc = attribution?.fbc ?? readFbcFromCookie();
    const ttclid = attribution?.ttclid;
    const ttp = attribution?.ttp ?? readTtpFromCookie();
    const behavioralSignals = getBehaviorTracker().snapshot({ ttclid, ttp });
    const cleanSourceUrl =
      typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null"
        ? `${window.location.origin}${window.location.pathname}`
        : undefined;
    fireInitiateCheckoutOnce();

    const submission: CodOrderSubmissionWithTelemetry = {
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerPhone2: customerPhone2.trim() || undefined,
      wilayaCode,
      wilayaName: currentWilaya.nameAr,
      communeName: communeName.trim(),
      deliveryType,
      deliveryAddress: deliveryType === "DOMICILE" ? deliveryAddress.trim() : "Bureau Stop-Desk",
      packId: effectivePackId,
      productName: effectiveProductName,
      productPrice: effectivePrice,
      shippingFee,
      totalPayable,
      honeypot: honeypot.trim() || undefined,
      idempotencyKey: activeIdempotencyKey,
      fbCampaignId: attribution?.fbCampaignId,
      fbAdsetId: attribution?.fbAdsetId,
      fbAdId: attribution?.fbAdId,
      fbclid: attribution?.fbclid,
      fbc,
      fbp,
      ttclid,
      ttp,
      behavioralSignals,
      sourceUrl: cleanSourceUrl,
      utmCampaign: attribution?.utmCampaign,
      attributionSource: attribution?.attributionSource || "direct",
    };

    startTransition(async () => {
      try {
        const result = await submitCodOrderAction(submission);
        if (result.success && result.redirectUrl) {
          // Key lifecycle: clear used session key and rotate to a fresh key upon successful completion
          const nextKey = getKeyLifecycle().rotateKeyOnSuccess();
          setFormIdempotencyKey(nextKey);

          if (typeof window !== "undefined") {
            const resolvedOrderNumber =
              result.orderNumber ??
              new URLSearchParams(result.redirectUrl.split("?")[1] ?? "").get("orderNumber") ??
              "";
            if (resolvedOrderNumber) {
              try {
                window.sessionStorage?.setItem(
                  `orva_confirm_summary_${resolvedOrderNumber}`,
                  JSON.stringify({
                    customerName: customerName.trim(),
                    customerPhone: customerPhone.trim(),
                    wilayaName: currentWilaya.nameAr,
                    communeName: communeName.trim(),
                    productName: effectiveProductName,
                  }),
                );
              } catch {
                // Ignore storage quota or private browsing restrictions
              }
            }
            try {
              const bc = new BroadcastChannel("orva_orders_channel");
              bc.postMessage({ type: "ORDER_CREATED", orderNumber: result.orderNumber });
              bc.close();
            } catch (_) {
              // ignore cross-tab sync failure in environments without BroadcastChannel
            }
            window.dispatchEvent(new CustomEvent("orva:orders-updated"));
          }
          if (onOrderSuccess && result.orderNumber) {
            onOrderSuccess({ orderNumber: result.orderNumber });
          }
          router.push(result.redirectUrl);
        } else {
          setErrorMessage(result.error || "حدث خطأ أثناء معالجة الطلب، يرجى المحاولة مرة أخرى.");
          if (result.validationErrors) {
            setFieldErrors(result.validationErrors);
          }
        }
      } catch (err: any) {
        setErrorMessage(err?.message || "تعذر الاتصال بالخادم، يرجى التأكد من اتصالك بالإنترنت.");
      }
    });
  };

  const inputClassName =
    "w-full bg-slate-50 border border-slate-300 focus:border-amber-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-600/35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-600 rounded-xl px-4 py-3 text-sm text-slate-900 placeholder:text-slate-500 transition";

  return (
    <div
      id="order-form-container"
      className={`bg-white border-2 border-amber-500 rounded-3xl p-5 sm:p-8 text-slate-900 shadow-xl relative overflow-hidden ${className}`}
      dir="rtl"
    >
      {/* Anchor for legacy template links */}
      <div id="order-form" className="sr-only" tabIndex={-1} />
      {/* Top Header Glow */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Form Header */}
      <div className="text-center space-y-2 mb-6 border-b border-slate-200 pb-5">
        <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-900 border border-amber-200/80 rounded-full px-3 py-1 text-xs font-bold shadow-2xs">
          <Truck className="size-3.5 text-amber-700" aria-hidden="true" />
          <span>توصيل سريع والدفع عند الاستلام (COD)</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">إستمارة تأكيد الطلب السريع</h2>
        <p className="text-xs sm:text-sm text-slate-600">
          املأ بياناتك أدناه واضغط على زر التأكيد، سيتصل بك فريقنا لتأكيد شحن الطرد فوراً.
        </p>
      </div>

      {/* Global Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 mb-5 text-xs sm:text-sm flex items-center gap-2"
        >
          <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        onFocusCapture={() => {
          getBehaviorTracker().recordFocus();
          fireInitiateCheckoutOnce();
        }}
        onKeyDownCapture={() => getBehaviorTracker().recordKeystroke()}
        className="space-y-4"
      >
        {/* Anti-spam Honeypot */}
        <input
          type="text"
          id="website_url"
          name="website_url"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          style={{ display: "none" }}
          tabIndex={-1}
          aria-hidden="true"
          autoComplete="off"
        />

        {/* 1. Customer Name */}
        <div className="space-y-1.5">
          <label
            htmlFor={`${formId}-name`}
            className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
          >
            <User className="size-4 text-amber-700" aria-hidden="true" />
            <span>الاسم واللقب الكريم</span>
            <span className="text-amber-700" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            required
            autoComplete="name"
            placeholder="اكتب اسمك ولقبك هنا"
            value={customerName}
            aria-invalid={Boolean(fieldErrors.customerName)}
            aria-describedby={fieldErrors.customerName ? `${formId}-name-error` : undefined}
            onPaste={() => getBehaviorTracker().recordPaste("name")}
            onChange={(e) => {
              setCustomerName(e.target.value);
              setFieldErrors((prev) => ({ ...prev, customerName: "" }));
            }}
            className={inputClassName}
          />
          {fieldErrors.customerName && (
            <p id={`${formId}-name-error`} role="alert" className="text-xs text-red-700 font-medium">
              {fieldErrors.customerName}
            </p>
          )}
        </div>

        {/* 2. Customer Phone (Algerian Mobile) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${formId}-phone`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
            >
              <Phone className="size-4 text-amber-700" aria-hidden="true" />
              <span>رقم الهاتف للتواصل</span>
              <span className="text-amber-700" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={`${formId}-phone`}
              type="tel"
              required
              autoComplete="tel"
              dir="ltr"
              placeholder="05 / 06 / 07 XX XX XX XX"
              value={customerPhone}
              aria-invalid={Boolean(fieldErrors.customerPhone)}
              aria-describedby={fieldErrors.customerPhone ? `${formId}-phone-error` : undefined}
              onPaste={() => getBehaviorTracker().recordPaste("phone")}
              onChange={(e) => {
                getBehaviorTracker().recordPhoneValue(e.target.value);
                setCustomerPhone(e.target.value);
                setFieldErrors((prev) => ({ ...prev, customerPhone: "" }));
              }}
              className={`${inputClassName} text-right font-mono`}
            />
            {fieldErrors.customerPhone && (
              <p id={`${formId}-phone-error`} role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.customerPhone}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${formId}-phone2`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-700"
            >
              <Phone className="size-4 text-slate-500" aria-hidden="true" />
              <span>رقم هاتف ثانٍ (اختياري)</span>
            </label>
            <input
              id={`${formId}-phone2`}
              type="tel"
              autoComplete="tel"
              dir="ltr"
              placeholder="05 / 06 / 07 XX XX XX XX (احتياطي)"
              value={customerPhone2}
              aria-invalid={Boolean(fieldErrors.customerPhone2)}
              aria-describedby={fieldErrors.customerPhone2 ? `${formId}-phone2-error` : undefined}
              onChange={(e) => {
                setCustomerPhone2(e.target.value);
                setFieldErrors((prev) => ({ ...prev, customerPhone2: "" }));
              }}
              className={`${inputClassName} text-right font-mono`}
            />
            {fieldErrors.customerPhone2 && (
              <p id={`${formId}-phone2-error`} role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.customerPhone2}
              </p>
            )}
          </div>
        </div>

        {/* 3. Cascading Geographic Selectors: 69 Wilayas & Communes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${formId}-wilaya`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
            >
              <MapPin className="size-4 text-amber-700" aria-hidden="true" />
              <span>الولاية (69 ولاية)</span>
              <span className="text-amber-700" aria-hidden="true">
                *
              </span>
            </label>
            <select
              id={`${formId}-wilaya`}
              value={wilayaCode}
              aria-invalid={Boolean(fieldErrors.wilayaCode)}
              aria-describedby={fieldErrors.wilayaCode ? `${formId}-wilaya-error` : undefined}
              onChange={(e) => handleWilayaChange(e.target.value)}
              className={`${inputClassName} appearance-none cursor-pointer`}
            >
              {ALGERIA_69_WILAYAS.map((w) => (
                <option key={w.code} value={w.code}>
                  {w.code.toString().padStart(2, "0")} - {w.nameAr} ({w.nameFr})
                </option>
              ))}
            </select>
            {fieldErrors.wilayaCode && (
              <p id={`${formId}-wilaya-error`} role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.wilayaCode}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${formId}-commune`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
            >
              <Building2 className="size-4 text-amber-700" aria-hidden="true" />
              <span>البلدية أو المدينة</span>
              <span className="text-amber-700" aria-hidden="true">
                *
              </span>
            </label>
            <select
              id={`${formId}-commune`}
              value={communeName}
              aria-invalid={Boolean(fieldErrors.communeName)}
              aria-describedby={fieldErrors.communeName ? `${formId}-commune-error` : undefined}
              onChange={(e) => {
                setCommuneName(e.target.value);
                setFieldErrors((prev) => ({ ...prev, communeName: "" }));
              }}
              className={`${inputClassName} appearance-none cursor-pointer`}
            >
              {availableCommunes.map((c) => (
                <option key={c.id} value={c.commune_name_ar || c.commune_name_fr}>
                  {c.commune_name_ar} {c.commune_name_fr ? `(${c.commune_name_fr})` : ""}
                  {deliveryOffices.hasOffice(c.commune_name_ar) ? " — مكتب استلام متوفر ✓" : ""}
                </option>
              ))}
            </select>
            {fieldErrors.communeName && (
              <p id={`${formId}-commune-error`} role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.communeName}
              </p>
            )}
          </div>
        </div>

        {/* Illustrator-Style Visual Notice for Selected Commune Office Availability */}
        <CommuneOfficeStatusBanner
          communeName={communeName}
          wilayaName={currentWilaya.nameAr}
          communeHasOffice={communeHasOffice}
          status={deliveryOffices.status}
          offices={deliveryOffices.offices}
          selectedDeliveryType={deliveryType}
          onSelectDeliveryType={handleDeliveryTypeToggle}
        />

        {/* 4. Delivery Mode Toggle: Domicile vs Stop-Desk (Illustrator Cards) */}
        <fieldset className="space-y-2.5 pt-1">
          <legend className="mb-2.5 block text-xs sm:text-sm font-bold text-slate-800">
            أين تفضل استلام طلبيتك؟{" "}
            <span className="text-amber-700" aria-hidden="true">
              *
            </span>
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Domicile Card */}
            <button
              type="button"
              aria-pressed={deliveryType === "DOMICILE"}
              onClick={() => handleDeliveryTypeToggle("DOMICILE")}
              className={`group relative min-w-0 overflow-hidden p-3.5 sm:p-4 rounded-2xl border text-right transition-all flex items-center gap-2.5 sm:gap-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 ${
                deliveryType === "DOMICILE"
                  ? "bg-amber-50/85 border-2 border-amber-500 text-slate-900 shadow-sm ring-2 ring-amber-500/20"
                  : "bg-slate-50/70 border border-slate-200 text-slate-700 hover:border-amber-300 hover:bg-amber-50/30"
              }`}
            >
              <HomeDeliveryIllustration className="w-14 h-12 sm:w-20 sm:h-16 shrink-0 transition-transform duration-200 group-hover:scale-105" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                    <div
                      aria-hidden="true"
                      className={`size-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        deliveryType === "DOMICILE"
                          ? "border-amber-500 bg-amber-500 text-slate-950"
                          : "border-slate-400"
                      }`}
                    >
                      {deliveryType === "DOMICILE" && <div className="size-1.5 rounded-full bg-slate-950" />}
                    </div>
                    <span>توصيل لباب المنزل</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  يسلمك موزع البريد الطرد مباشرة إلى عنوانك في {communeName || currentWilaya.nameAr}
                </p>
                <div className="pt-0.5 flex items-center gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900">
                    {domicileFee.toLocaleString()} د.ج
                  </span>
                  <span className="text-[10px] font-semibold text-amber-800">توصيل مباشر</span>
                </div>
              </div>
            </button>

            {/* Stop-Desk Card (Always Enabled across all wilayas & communes) */}
            <button
              type="button"
              aria-pressed={deliveryType === "STOP_DESK"}
              onClick={() => handleDeliveryTypeToggle("STOP_DESK")}
              className={`group relative min-w-0 overflow-hidden p-3.5 sm:p-4 rounded-2xl border text-right transition-all flex items-center gap-2.5 sm:gap-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                deliveryType === "STOP_DESK"
                  ? "bg-emerald-50/75 border-2 border-emerald-500 text-slate-900 shadow-sm ring-2 ring-emerald-500/20"
                  : "bg-slate-50/70 border border-slate-200 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/30"
              }`}
            >
              <StopDeskIllustration className="w-14 h-12 sm:w-20 sm:h-16 shrink-0 transition-transform duration-200 group-hover:scale-105" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                    <div
                      aria-hidden="true"
                      className={`size-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        deliveryType === "STOP_DESK"
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-slate-400"
                      }`}
                    >
                      {deliveryType === "STOP_DESK" && <div className="size-1.5 rounded-full bg-white" />}
                    </div>
                    <span>استلام من المكتب</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {communeHasOffice === true
                    ? `استلم طردك مباشرة من مكتب بلدية ${communeName}`
                    : communeHasOffice === false
                      ? `الاستلام من أقرب مكتب رئيسي في ولاية ${currentWilaya.nameAr}`
                      : `استلام سريع من مكتب التوصيل في ولاية ${currentWilaya.nameAr}`}
                </p>
                <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900">
                    {stopDeskFee.toLocaleString()} د.ج
                  </span>
                  <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[10px] font-bold">
                    {communeHasOffice === true ? "مكتب متوفر ✓" : "أوفر سعراً"}
                  </span>
                </div>
              </div>
            </button>
          </div>
        </fieldset>

        {/* 5. Street Address / Neighborhood (Optional) */}
        {deliveryType === "DOMICILE" && (
          <div className="space-y-1.5 pt-1">
            <label
              htmlFor={`${formId}-address`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
            >
              <MapPin className="size-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>الحي أو العنوان الدقيق (اختياري)</span>
            </label>
            <input
              id={`${formId}-address`}
              type="text"
              autoComplete="street-address"
              placeholder="مثال: حي النور، عمارة 4 (اختياري)"
              value={deliveryAddress}
              aria-invalid={Boolean(fieldErrors.deliveryAddress)}
              aria-describedby={fieldErrors.deliveryAddress ? `${formId}-address-error` : undefined}
              onChange={(e) => {
                setDeliveryAddress(e.target.value);
                setFieldErrors((prev) => ({ ...prev, deliveryAddress: "" }));
              }}
              className={inputClassName}
            />
            {fieldErrors.deliveryAddress && (
              <p id={`${formId}-address-error`} role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.deliveryAddress}
              </p>
            )}
          </div>
        )}

        {/* 6. Dynamic Transparent Price Breakdown */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3 mt-4">
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm text-slate-700">
            <span className="min-w-0 break-words">سعر الباقة ({effectiveProductName}):</span>
            <span className="shrink-0 font-mono font-bold text-slate-900">{effectivePrice.toLocaleString()} د.ج</span>
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm text-slate-700">
            <span className="min-w-0 flex items-center gap-1.5 break-words">
              <span>
                مصاريف التوصيل ({currentWilaya.nameAr} - {deliveryType === "DOMICILE" ? "منزل" : "مكتب"}):
              </span>
            </span>
            <span className="shrink-0 font-mono font-bold text-amber-700">{shippingFee.toLocaleString()} د.ج</span>
          </div>

          <div className="h-px bg-slate-200 my-1" />

          <div className="flex flex-wrap justify-between items-center gap-2">
            <span className="min-w-0 font-black text-xs sm:text-base text-slate-900">
              المبلغ الإجمالي الصافي المطلوب عند الاستلام:
            </span>
            <div className="shrink-0 text-left">
              <span className="font-mono font-black text-lg sm:text-2xl text-amber-700 whitespace-nowrap">
                {totalPayable.toLocaleString()} د.ج
              </span>
            </div>
          </div>
        </div>

        {/* 7. Primary Submission CTA */}
        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="w-full min-w-0 bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-600 hover:to-amber-800 text-slate-950 font-black py-3.5 sm:py-4 px-4 sm:px-6 rounded-2xl shadow-xl shadow-amber-600/30 transition-all text-sm sm:text-lg flex flex-wrap items-center justify-center gap-2 sm:gap-3 active:scale-[0.99] disabled:opacity-75 disabled:cursor-wait cursor-pointer text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
        >
          {isPending ? (
            <>
              <Loader2 className="size-5 shrink-0 animate-spin text-slate-950" aria-hidden="true" />
              <span>جاري تسجيل وتأكيد طلبيتك...</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="size-5 shrink-0 text-slate-950 fill-amber-300" aria-hidden="true" />
              <span>تأكيد الطلب الآن</span>
              <span className="inline-flex shrink-0 items-center rounded-lg bg-slate-950/15 px-2.5 py-0.5 font-mono text-xs sm:text-base font-black text-slate-950 whitespace-nowrap">
                {totalPayable.toLocaleString()} د.ج
              </span>
            </>
          )}
        </button>

        {/* Reassurance Footer under Button */}
        <div className="flex items-center justify-center gap-2 text-xs text-slate-700 pt-1 text-center font-medium">
          <ShieldCheck className="size-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>الدفع نقداً عند الاستلام بعد معاينة وفحص السلعة يداً بيد</span>
        </div>
      </form>
    </div>
  );
}
