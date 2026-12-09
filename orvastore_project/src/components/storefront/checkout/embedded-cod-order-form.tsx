"use client";

import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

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
import { resolveAccentPalette } from "@/components/storefront/catalog/spree-theme-primitives";
import { type ProductShippingPolicy, resolveAuthoritativeDeliveryFee } from "@/lib/delivery/shipping-policy";
import { type CodFormCustomizationConfig, DEFAULT_COD_FORM_CONFIG } from "@/lib/settings/storefront-theme";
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

const wilayaCommunesCache = new Map<number, RawCommune[]>();
const wilayaCommunesInflight = new Map<number, Promise<RawCommune[]>>();

async function fetchCommunesForWilaya(code: number): Promise<RawCommune[]> {
  const cached = wilayaCommunesCache.get(code);
  if (cached) return cached;

  const inflight = wilayaCommunesInflight.get(code);
  if (inflight !== undefined) return inflight;

  const promise = fetch(`/api/delivery-communes?wilaya=${encodeURIComponent(String(code))}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { ok?: boolean; communes?: RawCommune[] } | null) => {
      const list = data?.ok && Array.isArray(data.communes) ? data.communes : [];
      if (list.length > 0) {
        wilayaCommunesCache.set(code, list);
      }
      return list;
    })
    .catch(() => [] as RawCommune[])
    .finally(() => {
      wilayaCommunesInflight.delete(code);
    });

  wilayaCommunesInflight.set(code, promise);
  return promise;
}

let cachedLiveTariffs: Record<number, { domicile: number; stopdesk: number }> | null = null;
let inflightTariffsPromise: Promise<Record<number, { domicile: number; stopdesk: number }> | null> | null = null;

async function loadCoalescedTariffs(): Promise<Record<number, { domicile: number; stopdesk: number }> | null> {
  if (cachedLiveTariffs) return cachedLiveTariffs;
  if (inflightTariffsPromise !== null) return inflightTariffsPromise;

  inflightTariffsPromise = (async () => {
    try {
      const covRes = await fetch("/api/delivery-coverage");
      const covData = await covRes.json().catch(() => null);
      if (covRes.ok && covData?.success && Array.isArray(covData.wilayas) && covData.wilayas.length > 0) {
        const feePatch: Record<number, { domicile: number; stopdesk: number }> = {};
        for (const row of covData.wilayas) {
          feePatch[row.wilayaCode] = { domicile: row.tarifDomicile, stopdesk: row.tarifStopdesk };
        }
        cachedLiveTariffs = feePatch;
        return feePatch;
      }
    } catch {
      // Fall through to /api/delivery-fees fallback
    }

    try {
      const feeRes = await fetch("/api/delivery-fees");
      const feeData = await feeRes.json().catch(() => null);
      if (feeRes.ok && feeData?.success && feeData.fees) {
        cachedLiveTariffs = feeData.fees;
        return feeData.fees;
      }
    } catch {
      // Keep static tariff matrix fallback
    }

    return null;
  })().finally(() => {
    inflightTariffsPromise = null;
  });

  return inflightTariffsPromise;
}

export interface EmbeddedCodOrderFormProps {
  packId?: string;
  lockedPackId?: string;
  productName?: string;
  defaultProductName?: string;
  productPrice?: number;
  defaultPrice?: number;
  originalPrice?: number;
  savings?: number;
  codFormConfig?: CodFormCustomizationConfig;
  shippingPolicy?: ProductShippingPolicy;
  quantity?: number;
  selectedVariantId?: string;
  selectedVariantLabel?: string;
  variantFreeShippingOverride?: boolean;
  showCommuneOfficeNotice?: boolean;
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
  codFormConfig,
  shippingPolicy,
  quantity,
  selectedVariantId,
  selectedVariantLabel,
  variantFreeShippingOverride = false,
  showCommuneOfficeNotice = true,
  onOrderSuccess,
  className = "",
}: EmbeddedCodOrderFormProps) {
  const router = useRouter();
  const formId = useId();
  const [isPending, startTransition] = useTransition();

  const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
  const accent = resolveAccentPalette(formCfg.accentColor);
  const effectiveQuantity = Math.max(1, quantity ?? 1);
  const effectivePackId = lockedPackId ?? packId ?? "PACK1";
  const effectivePrice = defaultPrice ?? productPrice ?? 4950;
  const effectiveProductName = defaultProductName ?? productName ?? "باك الأدوات والصيانة";

  // Form State
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerPhone2, setCustomerPhone2] = useState("");
  const [wilayaCode, setWilayaCode] = useState<number>(16); // Default to Wilaya 16 (Alger)
  const [communeName, setCommuneName] = useState<string>("الجزائر الوسطى");
  const [deliveryType, setDeliveryType] = useState<"DOMICILE" | "STOP_DESK">(
    () => codFormConfig?.defaultDeliveryType ?? "DOMICILE",
  );
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const keyLifecycleRef = useRef<CheckoutKeyLifecycle | null>(null);
  const getKeyLifecycle = useCallback(() => {
    keyLifecycleRef.current ??= new CheckoutKeyLifecycle();
    return keyLifecycleRef.current;
  }, []);
  const behaviorTrackerRef = useRef<StorefrontBehaviorTracker | null>(null);
  const getBehaviorTracker = useCallback(() => {
    behaviorTrackerRef.current ??= new StorefrontBehaviorTracker();
    return behaviorTrackerRef.current;
  }, []);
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
  }, [getBehaviorTracker, getKeyLifecycle]);

  // Validation & Server feedback
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const orderSubmittedRef = useRef(false);

  // Lazy-loaded Communes per selected Wilaya (with module Map cache)
  const [availableCommunes, setAvailableCommunes] = useState<RawCommune[]>(() => wilayaCommunesCache.get(16) ?? []);
  const [isLoadingCommunes, setIsLoadingCommunes] = useState<boolean>(false);

  useEffect(() => {
    const cached = wilayaCommunesCache.get(wilayaCode);
    if (cached) {
      setAvailableCommunes(cached);
      setIsLoadingCommunes(false);
      setCommuneName((prev) => {
        const matches = cached.some((c) => (c.commune_name_ar || c.commune_name_fr) === prev);
        return matches ? prev : cached[0]?.commune_name_ar || cached[0]?.commune_name_fr || "";
      });
      return;
    }

    let cancelled = false;
    setIsLoadingCommunes(true);
    void fetchCommunesForWilaya(wilayaCode).then((list) => {
      if (cancelled) return;
      setAvailableCommunes(list);
      setIsLoadingCommunes(false);
      if (list.length > 0) {
        setCommuneName((prev) => {
          const matches = list.some((c) => (c.commune_name_ar || c.commune_name_fr) === prev);
          return matches ? prev : list[0].commune_name_ar || list[0].commune_name_fr || "";
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [wilayaCode]);

  // Selected Wilaya Record
  const currentWilaya = useMemo(() => {
    return ALGERIA_69_WILAYAS.find((w) => w.code === wilayaCode) || ALGERIA_69_WILAYAS[15];
  }, [wilayaCode]);

  // Delivery offices & coalesced live 69-wilaya tariffs
  const deliveryOffices = useDeliveryOffices(wilayaCode);
  const communeHasOffice = deliveryOffices.hasOffice(communeName);

  const [tariffVersion, setTariffVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void loadCoalescedTariffs().then((feePatch) => {
      if (cancelled || !feePatch) return;
      setLiveTariffs(feePatch);
      setTariffVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Pre-compute both Home Delivery & Stop-Desk fees across all 69 wilayas (honoring free delivery policies)
  const domicilePricing = useMemo(() => {
    void tariffVersion;
    try {
      return resolveAuthoritativeDeliveryFee({
        wilayaCode,
        deliveryType: "DOMICILE",
        quantity: effectiveQuantity,
        subtotalDzd: effectivePrice,
        shippingPolicy,
        variantFreeShippingOverride,
      });
    } catch {
      return { baseTariffDzd: 500, shippingFeeDzd: 500, isFreeShipping: false, reasonAr: null };
    }
  }, [wilayaCode, tariffVersion, effectiveQuantity, effectivePrice, shippingPolicy, variantFreeShippingOverride]);

  const stopDeskPricing = useMemo(() => {
    void tariffVersion;
    try {
      return resolveAuthoritativeDeliveryFee({
        wilayaCode,
        deliveryType: "STOP_DESK",
        quantity: effectiveQuantity,
        subtotalDzd: effectivePrice,
        shippingPolicy,
        variantFreeShippingOverride,
      });
    } catch {
      return { baseTariffDzd: 400, shippingFeeDzd: 400, isFreeShipping: false, reasonAr: null };
    }
  }, [wilayaCode, tariffVersion, effectiveQuantity, effectivePrice, shippingPolicy, variantFreeShippingOverride]);

  const domicileFee = domicilePricing.shippingFeeDzd;
  const stopDeskFee = stopDeskPricing.shippingFeeDzd;
  const activePricing = deliveryType === "STOP_DESK" ? stopDeskPricing : domicilePricing;

  // Dynamic Shipping Fee
  const shippingFee = activePricing.shippingFeeDzd;
  const isFreeShipping = activePricing.isFreeShipping;
  const computedSavings =
    savings ?? (originalPrice && originalPrice > effectivePrice ? originalPrice - effectivePrice : 0);

  // Total Net Payable
  const totalPayable = effectivePrice + shippingFee;

  // Silent Abandoned-Checkout capture once customer types valid Algerian mobile digits
  useEffect(() => {
    if (orderSubmittedRef.current) return;
    const digits = customerPhone.replace(/[^\d]/g, "");
    if (!/^(05|06|07)\d{6,8}$/.test(digits)) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (orderSubmittedRef.current) return;
      const wilayaRow = ALGERIA_69_WILAYAS.find((w) => w.code === wilayaCode) ?? ALGERIA_69_WILAYAS[15];
      void fetch("/api/abandoned-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          draftKey: formIdempotencyKey,
          customerName: customerName.trim(),
          customerPhone: digits,
          wilayaCode,
          wilayaName: wilayaRow.nameAr,
          communeName: communeName.trim(),
          packId: effectivePackId,
          productName: effectiveProductName,
          variantLabel: selectedVariantLabel ?? "",
          estimatedTotalDzd: totalPayable,
          honeypot: honeypot.trim(),
          sourceUrl:
            typeof window !== "undefined" && window.location?.origin !== "null"
              ? `${window.location.origin}${window.location.pathname}`
              : undefined,
        }),
      }).catch(() => undefined);
    }, 1100);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    communeName,
    customerName,
    customerPhone,
    effectivePackId,
    effectiveProductName,
    formIdempotencyKey,
    honeypot,
    selectedVariantLabel,
    totalPayable,
    wilayaCode,
  ]);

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
    setFieldErrors((prev) => ({ ...prev, wilayaCode: "", communeName: "" }));

    const cached = wilayaCommunesCache.get(code);
    if (cached && cached.length > 0) {
      setAvailableCommunes(cached);
      setCommuneName(cached[0].commune_name_ar || cached[0].commune_name_fr);
    } else {
      setAvailableCommunes([]);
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

    if (formCfg.requireDeliveryAddress && deliveryType === "DOMICILE" && deliveryAddress.trim().length < 3) {
      errors.deliveryAddress = "يرجى كتابة العنوان الدقيق أو اسم الحي للتوصيل للمنزل.";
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
      quantity: effectiveQuantity,
      variantId: selectedVariantId,
      variantLabel: selectedVariantLabel,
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
      attributionSource: attribution?.attributionSource ?? "direct",
    };

    startTransition(async () => {
      try {
        const result = await submitCodOrderAction(submission);
        if (result.success && result.redirectUrl) {
          orderSubmittedRef.current = true;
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
          setErrorMessage(result.error ?? "حدث خطأ أثناء معالجة الطلب، يرجى المحاولة مرة أخرى.");
          if (result.validationErrors) {
            setFieldErrors(result.validationErrors);
          }
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : undefined;
        setErrorMessage(message ?? "تعذر الاتصال بالخادم، يرجى التأكد من اتصالك بالإنترنت.");
      }
    });
  };

  let cardSurfaceClass = `bg-white border-2 ${accent.borderAccent} shadow-xl`;
  if (formCfg.cardStyle === "elevated") {
    cardSurfaceClass = `bg-white border-2 ${accent.borderAccent} shadow-2xl ring-4 ${accent.ringAccent}`;
  } else if (formCfg.cardStyle === "borderless") {
    cardSurfaceClass = "bg-slate-50/90 border border-slate-200/80 shadow-xs";
  }

  let containerRadiusClass = "rounded-3xl";
  let fieldRadiusClass = "rounded-xl";
  if (formCfg.cornerRadius === "sharp") {
    containerRadiusClass = "rounded-xl";
    fieldRadiusClass = "rounded-lg";
  } else if (formCfg.cornerRadius === "pill") {
    containerRadiusClass = "rounded-3xl";
    fieldRadiusClass = "rounded-2xl";
  }

  const inputClassName = `w-full bg-slate-50 border border-slate-300 focus:border-amber-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-600/35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-600 ${fieldRadiusClass} px-4 ${formCfg.compactMode ? "py-2.5" : "py-3"} text-sm text-slate-900 placeholder:text-slate-500 transition`;

  return (
    <div
      id="order-form-container"
      className={`${cardSurfaceClass} ${containerRadiusClass} ${
        formCfg.compactMode ? "p-4 sm:p-6" : "p-5 sm:p-8"
      } text-slate-900 relative overflow-hidden ${className}`}
      dir="rtl"
    >
      {/* Anchor for legacy template links */}
      <div id="order-form" className="sr-only" tabIndex={-1} />
      {/* Top Header Glow */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Form Header */}
      {formCfg.showHeaderSection && (
        <div className="text-center space-y-2 mb-6 border-b border-slate-200 pb-5">
          <div
            className={`inline-flex items-center gap-1.5 border rounded-full px-3 py-1 text-xs font-bold shadow-2xs ${accent.badgeSoft}`}
          >
            <Truck className="size-3.5" aria-hidden="true" />
            <span>{formCfg.headerBadgeAr}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">{formCfg.headerTitleAr}</h2>
          <p className="text-xs sm:text-sm text-slate-600">
            املأ بياناتك أدناه واضغط على زر التأكيد، سيتصل بك فريقنا لتأكيد شحن الطرد فوراً.
          </p>
        </div>
      )}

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
        <div className={`grid grid-cols-1 gap-4 ${formCfg.showCommuneField ? "sm:grid-cols-2" : ""}`}>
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

          {formCfg.showCommuneField && (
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
                {availableCommunes.length === 0 && (
                  <option value={communeName}>
                    {isLoadingCommunes ? "جاري تحميل البلديات..." : communeName || "اختر البلدية"}
                  </option>
                )}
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
          )}
        </div>

        {/* Illustrator-Style Visual Notice for Selected Commune Office Availability */}
        {showCommuneOfficeNotice && (
          <CommuneOfficeStatusBanner
            communeName={communeName}
            wilayaName={currentWilaya.nameAr}
            communeHasOffice={communeHasOffice}
            status={deliveryOffices.status}
            offices={deliveryOffices.offices}
            selectedDeliveryType={deliveryType}
            onSelectDeliveryType={handleDeliveryTypeToggle}
          />
        )}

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
                <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                  {domicilePricing.isFreeShipping ? (
                    <>
                      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-[11px] text-emerald-900">
                        {formCfg.freeShippingLabelAr || "مجاني"} (0 د.ج)
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 line-through">
                        {domicilePricing.baseTariffDzd.toLocaleString()} د.ج
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center rounded-full bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900">
                        {domicileFee.toLocaleString()} د.ج
                      </span>
                      <span className="text-[10px] font-semibold text-amber-800">توصيل مباشر</span>
                    </>
                  )}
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
                  {stopDeskPricing.isFreeShipping ? (
                    <>
                      <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[11px] font-bold">
                        {formCfg.freeShippingLabelAr || "مجاني"} (0 د.ج)
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 line-through">
                        {stopDeskPricing.baseTariffDzd.toLocaleString()} د.ج
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center rounded-full bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900">
                        {stopDeskFee.toLocaleString()} د.ج
                      </span>
                      <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[10px] font-bold">
                        {communeHasOffice === true ? "مكتب متوفر ✓" : "أوفر سعراً"}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </button>
          </div>
        </fieldset>

        {/* 5. Street Address / Neighborhood */}
        {deliveryType === "DOMICILE" && (
          <div className="space-y-1.5 pt-1">
            <label
              htmlFor={`${formId}-address`}
              className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-800"
            >
              <MapPin className="size-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                {formCfg.requireDeliveryAddress ? "الحي أو العنوان الدقيق *" : "الحي أو العنوان الدقيق (اختياري)"}
              </span>
            </label>
            <input
              id={`${formId}-address`}
              type="text"
              required={formCfg.requireDeliveryAddress}
              autoComplete="street-address"
              placeholder={
                formCfg.requireDeliveryAddress ? "مثال: حي النور، عمارة 4 (مطلوب)" : "مثال: حي النور، عمارة 4 (اختياري)"
              }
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
        {formCfg.showSummaryBox && (
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 sm:p-5 space-y-3 mt-4">
            <div className="flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm text-slate-700">
              <span className="min-w-0 break-words">
                سعر العرض ({effectiveProductName}
                {selectedVariantLabel ? ` — ${selectedVariantLabel}` : ""}
                {effectiveQuantity > 1 && !selectedVariantLabel ? ` × ${effectiveQuantity}` : ""}):
              </span>
              <span className="shrink-0 flex items-center gap-2 font-mono font-bold text-slate-900">
                {formCfg.showOriginalPriceComparison && originalPrice && originalPrice > effectivePrice && (
                  <span className="text-xs text-slate-400 line-through">{originalPrice.toLocaleString()} د.ج</span>
                )}
                <span>{effectivePrice.toLocaleString()} د.ج</span>
              </span>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 text-xs sm:text-sm text-slate-700">
              <span className="min-w-0 flex items-center gap-1.5 break-words">
                <span>
                  مصاريف التوصيل ({currentWilaya.nameAr} - {deliveryType === "DOMICILE" ? "منزل" : "مكتب"}):
                </span>
              </span>
              {isFreeShipping ? (
                <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-xs text-emerald-900">
                  <span>{formCfg.freeShippingLabelAr || "مجاني"}</span>
                  <span className="font-mono text-[11px]">(0 د.ج)</span>
                </span>
              ) : (
                <span className="shrink-0 font-mono font-bold text-amber-700">{shippingFee.toLocaleString()} د.ج</span>
              )}
            </div>

            {formCfg.showSavingsBadge && computedSavings > 0 && (
              <div className="flex justify-end">
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-[11px] text-emerald-800">
                  وفّرت {computedSavings.toLocaleString()} د.ج في هذا العرض
                </span>
              </div>
            )}

            <div className="h-px bg-slate-200 my-1" />

            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="min-w-0 font-black text-xs sm:text-base text-slate-900">
                المبلغ الإجمالي الصافي المطلوب عند الاستلام:
              </span>
              <div className="shrink-0 text-left">
                <span className={`font-mono font-black text-lg sm:text-2xl whitespace-nowrap ${accent.textAccent}`}>
                  {totalPayable.toLocaleString()} د.ج
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 7. Primary Submission CTA */}
        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className={`w-full min-w-0 ${accent.submitGradient} font-black py-3.5 sm:py-4 px-4 sm:px-6 ${fieldRadiusClass} shadow-xl transition-all text-sm sm:text-lg flex flex-wrap items-center justify-center gap-2 sm:gap-3 active:scale-[0.99] disabled:opacity-75 disabled:cursor-wait cursor-pointer text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700`}
        >
          {isPending ? (
            <>
              <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
              <span>جاري تسجيل وتأكيد طلبيتك...</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
              <span>{formCfg.submitButtonTextAr || "تأكيد الطلب الآن"}</span>
              <span className="inline-flex shrink-0 items-center rounded-lg bg-black/15 px-2.5 py-0.5 font-mono text-xs sm:text-base font-black whitespace-nowrap">
                {totalPayable.toLocaleString()} د.ج
              </span>
            </>
          )}
        </button>

        {/* Reassurance Footer under Button */}
        {formCfg.showReassuranceNote && (
          <div className="flex items-center justify-center gap-2 text-xs text-slate-700 pt-1 text-center font-medium">
            <ShieldCheck className="size-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>{formCfg.reassuranceTextAr || "الدفع نقداً عند الاستلام بعد معاينة وفحص السلعة يداً بيد"}</span>
          </div>
        )}
      </form>
    </div>
  );
}
