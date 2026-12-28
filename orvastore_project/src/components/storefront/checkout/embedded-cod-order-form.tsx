"use client";

import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { AlertCircle, Building2, CheckCircle2, Loader2, MapPin, Phone, ShieldCheck, Truck, User } from "lucide-react";

import { submitCodOrderAction } from "@/app/actions/checkout";
import { resolveAccentPalette } from "@/components/storefront/catalog/spree-theme-primitives";
import { OrderFormStyleProvider } from "@/components/storefront/checkout/order-form-style";
import { type ProductShippingPolicy, resolveAuthoritativeDeliveryFee } from "@/lib/delivery/shipping-policy";
import { resolveClassicFormSkin, resolveFormContrastSkin } from "@/lib/settings/form-contrast";
import { type CodFormCustomizationConfig, DEFAULT_COD_FORM_CONFIG } from "@/lib/settings/storefront-theme";
import {
  ALGERIA_69_WILAYAS,
  type CodOrderSubmission,
  calculateDeliveryTariff,
  inspectAlgerianPhone,
  normalizeAlgerianPhone,
  setLiveTariffs,
  toAsciiPhoneDigits,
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
  resolveCheckoutMetaIdentifiers,
} from "@/lib/analytics/attribution-tracker";
import { readTtpFromCookie, StorefrontBehaviorTracker } from "@/lib/analytics/behavioral-telemetry";
import { passesInitiateCheckoutHumanGate, trackMetaInitiateCheckout } from "@/lib/analytics/meta-pixel";
import { trackTikTokInitiateCheckout } from "@/lib/analytics/tiktok-pixel";
import { CheckoutKeyLifecycle } from "@/lib/idempotency-lifecycle";

type CodOrderSubmissionWithTelemetry = CodOrderSubmission & {
  fbp?: string;
  sourceUrl?: string;
};

function formatFreeShippingLabel(label?: string): string {
  const base = (label ?? "").trim() || "مجاني";
  if (/[0٠]\s*(?:د\.?\s*ج|DA|DZD)|\b[0٠]\b/i.test(base)) {
    return base;
  }
  return `${base} (0 د.ج)`;
}

const wilayaCommunesCache = new Map<number, RawCommune[]>();
const wilayaCommunesInflight = new Map<number, Promise<RawCommune[]>>();

async function fetchCommunesForWilaya(code: number): Promise<RawCommune[]> {
  const cached = wilayaCommunesCache.get(code);
  if (cached) return cached;

  const inflight = wilayaCommunesInflight.get(code);
  if (inflight !== undefined) return inflight;

  const promise = fetch(`/api/delivery-communes/?wilaya=${encodeURIComponent(String(code))}`)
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
      const covRes = await fetch("/api/delivery-coverage/");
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
  suppressPriceSummary?: boolean;
  hideSubmitPrice?: boolean;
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
  suppressPriceSummary = false,
  hideSubmitPrice = false,
  onOrderSuccess,
  className = "",
}: EmbeddedCodOrderFormProps) {
  const router = useRouter();
  const formId = useId();
  const [isPending, startTransition] = useTransition();

  const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
  const monochrome = formCfg.formStyle === "monochrome";
  const accent = resolveAccentPalette(formCfg.accentColor);
  const contrast = monochrome
    ? resolveFormContrastSkin(formCfg.formContrast, formCfg.accentColor)
    : resolveClassicFormSkin(formCfg.accentColor);
  const showDeliveryChoice = formCfg.showDeliveryChoice !== false;
  const showCustomerAddress = formCfg.showCustomerAddress !== false;
  const showCustomerEmail = formCfg.showCustomerEmail === true;
  const showPickupOfficeWarning = formCfg.showPickupOfficeWarning !== false;
  const effectiveQuantity = Math.max(1, quantity ?? 1);
  const effectivePackId = lockedPackId ?? packId ?? "PACK1";
  const effectivePrice = defaultPrice ?? productPrice ?? 4950;
  const effectiveProductName = defaultProductName ?? productName ?? "باك الأدوات والصيانة";

  // Form State
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerPhone2, setCustomerPhone2] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [wilayaCode, setWilayaCode] = useState<number>(16); // Default to Wilaya 16 (Alger)
  const [communeName, setCommuneName] = useState<string>("الجزائر الوسطى");
  const [deliveryType, setDeliveryType] = useState<"DOMICILE" | "STOP_DESK">(
    () => codFormConfig?.defaultDeliveryType ?? "DOMICILE",
  );
  const fulfillmentType: "DOMICILE" | "STOP_DESK" = showDeliveryChoice ? deliveryType : formCfg.defaultDeliveryType;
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
  const submittingLockRef = useRef(false);
  const [isRedirecting, setIsRedirecting] = useState(false);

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
  const activePricing = fulfillmentType === "STOP_DESK" ? stopDeskPricing : domicilePricing;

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
      void fetch("/api/abandoned-orders/", {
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
  const fireInitiateCheckoutOnce = (overrideHoneypot?: string) => {
    if (didFireInitiateCheckoutRef.current) return;
    const snap = getBehaviorTracker().snapshot();
    const gate = passesInitiateCheckoutHumanGate({
      honeypot: overrideHoneypot ?? honeypot,
      keystrokeCount: snap.keystrokeCount,
      pointerOrScrollCount: snap.pointerOrScrollCount,
      pageDwellMs: snap.pageDwellMs,
    });
    if (!gate.allowed) return;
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
      gateSignals: {
        honeypot: overrideHoneypot ?? honeypot,
        keystrokeCount: snap.keystrokeCount,
        pointerOrScrollCount: snap.pointerOrScrollCount,
        pageDwellMs: snap.pageDwellMs,
      },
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
    if (submittingLockRef.current || orderSubmittedRef.current || isPending || isRedirecting) return;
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

    const primaryPhoneCheck = inspectAlgerianPhone(customerPhone);
    if (!primaryPhoneCheck.valid) {
      errors.customerPhone =
        primaryPhoneCheck.reason === "impossible_repeated_digits"
          ? "هذا الرقم غير حقيقي (أرقام مكررة). يرجى كتابة رقم هاتفك الفعلي لنتصل بك للتأكيد."
          : "يرجى إدخال رقم هاتف محمول جزائري صحيح (يبدأ بـ 05، 06 أو 07 ويتكون من 10 أرقام).";
    }

    if (customerPhone2.trim() && !inspectAlgerianPhone(customerPhone2).valid) {
      errors.customerPhone2 = "رقم الهاتف الاحتياطي غير صحيح.";
    }

    if (!communeName.trim()) {
      errors.communeName = "يرجى اختيار البلدية.";
    }

    const addressRequired = showCustomerAddress && formCfg.requireDeliveryAddress && fulfillmentType === "DOMICILE";
    if (addressRequired && deliveryAddress.trim().length < 3) {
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
    const { fbclid, fbc, fbp, visitorId } = resolveCheckoutMetaIdentifiers({ storedAttribution: attribution });
    const matchedCommuneMeta = availableCommunes.find(
      (c) => (c.commune_name_ar || c.commune_name_fr) === communeName.trim(),
    );
    const trimmedEmail = showCustomerEmail ? customerEmail.trim() || undefined : undefined;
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
      customerPhone: primaryPhoneCheck.normalized || customerPhone.trim(),
      customerPhone2: customerPhone2.trim() ? normalizeAlgerianPhone(customerPhone2.trim()) : undefined,
      customerEmail: trimmedEmail,
      wilayaCode,
      wilayaName: currentWilaya.nameAr,
      communeName: communeName.trim(),
      deliveryType: fulfillmentType,
      deliveryAddress:
        fulfillmentType !== "DOMICILE" ? "Bureau Stop-Desk" : showCustomerAddress ? deliveryAddress.trim() : "",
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
      adName: attribution?.adName,
      fbclid,
      fbc,
      fbp,
      visitorId,
      sessionId: attribution?.sessionId,
      landingUrl: attribution?.landingUrl ?? cleanSourceUrl,
      ttclid,
      ttp,
      behavioralSignals,
      sourceUrl: cleanSourceUrl,
      utmCampaign: attribution?.utmCampaign,
      utmSource: attribution?.utmSource,
      utmMedium: attribution?.utmMedium,
      utmContent: attribution?.utmContent,
      utmTerm: attribution?.utmTerm,
      attributionSource: attribution?.attributionSource ?? "direct",
    };

    submittingLockRef.current = true;
    startTransition(async () => {
      try {
        const result = await submitCodOrderAction(submission);
        if (result.success && result.redirectUrl) {
          orderSubmittedRef.current = true;
          setIsRedirecting(true);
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
                    customerEmail: trimmedEmail,
                    wilayaCode,
                    wilayaName: currentWilaya.nameAr,
                    communeName: communeName.trim(),
                    postalCode: matchedCommuneMeta?.postal_code,
                    visitorId,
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
          submittingLockRef.current = false;
          setErrorMessage(result.error ?? "حدث خطأ أثناء معالجة الطلب، يرجى المحاولة مرة أخرى.");
          if (result.validationErrors) {
            setFieldErrors(result.validationErrors);
          }
        }
      } catch (err: unknown) {
        submittingLockRef.current = false;
        const message = err instanceof Error ? err.message : undefined;
        setErrorMessage(message ?? "تعذر الاتصال بالخادم، يرجى التأكد من اتصالك بالإنترنت.");
      }
    });
  };

  let cardSurfaceClass = contrast.container;
  if (!monochrome) {
    cardSurfaceClass = `border-2 bg-white text-slate-900 shadow-xl ${accent.borderAccent}`;
    if (formCfg.cardStyle === "elevated") {
      cardSurfaceClass = `border-2 bg-white text-slate-900 shadow-2xl ring-4 ${accent.borderAccent} ${accent.ringAccent}`;
    } else if (formCfg.cardStyle === "borderless") {
      cardSurfaceClass = "border border-slate-200/80 bg-slate-50/90 text-slate-900 shadow-xs";
    }
  } else if (formCfg.cardStyle === "elevated") {
    cardSurfaceClass = `${contrast.container} shadow-xl`;
  } else if (formCfg.cardStyle === "card") {
    cardSurfaceClass = `${contrast.container} shadow-sm`;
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

  const inputClassName = `${contrast.input} min-h-11 text-base sm:text-sm ${fieldRadiusClass} px-4 ${formCfg.compactMode ? "py-2.5" : "py-3"}`;

  const fieldGridClass = monochrome ? "flex flex-col gap-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2";
  const freeChipClass = monochrome ? contrast.chip : "bg-emerald-100 text-emerald-900";
  const paidChipClass = monochrome ? contrast.chip : "border border-slate-200 bg-white text-slate-900";
  const homeCardClass =
    deliveryType === "DOMICILE"
      ? monochrome
        ? contrast.cardSelected
        : "border-2 border-amber-500 bg-amber-50/85 text-slate-900 shadow-sm ring-2 ring-amber-500/20"
      : monochrome
        ? contrast.cardIdle
        : "border border-slate-200 bg-slate-50/70 text-slate-700 hover:border-amber-300 hover:bg-amber-50/30";
  const deskCardClass =
    deliveryType === "STOP_DESK"
      ? monochrome
        ? contrast.cardSelected
        : "border-2 border-emerald-500 bg-emerald-50/75 text-slate-900 shadow-sm ring-2 ring-emerald-500/20"
      : monochrome
        ? contrast.cardIdle
        : "border border-slate-200 bg-slate-50/70 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/30";
  const homeRadioClass =
    deliveryType === "DOMICILE"
      ? monochrome
        ? contrast.radioSelected
        : "border-amber-500 bg-amber-500 text-slate-950"
      : monochrome
        ? "border-neutral-400"
        : "border-slate-400";
  const deskRadioClass =
    deliveryType === "STOP_DESK"
      ? monochrome
        ? contrast.radioSelected
        : "border-emerald-600 bg-emerald-600 text-white"
      : monochrome
        ? "border-neutral-400"
        : "border-slate-400";
  const homeDotClass = monochrome ? contrast.radioDot : "bg-slate-950";
  const deskDotClass = monochrome ? contrast.radioDot : "bg-white";

  return (
    <OrderFormStyleProvider style={monochrome ? "monochrome" : "default"}>
      <div
        id="order-form-container"
        data-form-style={monochrome ? "monochrome" : "default"}
        data-form-contrast={monochrome ? formCfg.formContrast : undefined}
        className={`${cardSurfaceClass} ${containerRadiusClass} ${
          formCfg.compactMode ? "p-4 sm:p-6" : monochrome ? "p-5 sm:p-6" : "p-5 sm:p-8"
        } relative flex flex-col gap-5 overflow-hidden ${className}`}
        dir="rtl"
      >
        {/* Anchor for legacy template links */}
        <div id="order-form" className="sr-only" tabIndex={-1} />

        {/* Form Header */}
        {formCfg.showHeaderSection && (
          <div className={`flex flex-col gap-2 border-b pb-5 text-center ${contrast.rule}`}>
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-2xs ${contrast.badge}`}
            >
              <Truck className="size-3.5" aria-hidden="true" />
              <span>{formCfg.headerBadgeAr}</span>
            </div>
            <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${contrast.title}`}>
              {formCfg.headerTitleAr}
            </h2>
            <p className={`text-xs sm:text-sm ${contrast.body}`}>
              املأ بياناتك أدناه واضغط على زر التأكيد، سيتصل بك فريقنا لتأكيد شحن الطرد فوراً.
            </p>
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div role="alert" className={`flex items-center gap-2 rounded-xl p-3 text-xs sm:text-sm ${contrast.error}`}>
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              e.target instanceof HTMLElement &&
              e.target.tagName === "INPUT" &&
              e.target.getAttribute("type") !== "submit"
            ) {
              e.preventDefault();
            }
          }}
          onFocusCapture={() => getBehaviorTracker().recordFocus()}
          onPointerDownCapture={() => {
            getBehaviorTracker().recordPointerOrScroll();
            fireInitiateCheckoutOnce();
          }}
          onKeyDownCapture={() => {
            getBehaviorTracker().recordKeystroke();
            fireInitiateCheckoutOnce();
          }}
          className="flex flex-col gap-4"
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
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${formId}-name`}
              className={`text-xs font-bold sm:text-sm flex items-center gap-1.5 ${contrast.label}`}
            >
              <User className={`size-4 ${contrast.icon}`} aria-hidden="true" />
              <span>الاسم واللقب الكريم</span>
              <span className={contrast.required} aria-hidden="true">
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
              <p id={`${formId}-name-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                {fieldErrors.customerName}
              </p>
            )}
          </div>

          {/* 2. Customer Phone (Algerian Mobile) */}
          <div className={fieldGridClass}>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-phone`}
                className={`text-xs font-bold sm:text-sm flex items-center gap-1.5 ${contrast.label}`}
              >
                <Phone className={`size-4 ${contrast.icon}`} aria-hidden="true" />
                <span>رقم الهاتف للتواصل</span>
                <span className={contrast.required} aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={`${formId}-phone`}
                type="tel"
                inputMode="tel"
                required
                autoComplete="tel"
                dir="ltr"
                placeholder="05 / 06 / 07 XX XX XX XX"
                value={customerPhone}
                aria-invalid={Boolean(fieldErrors.customerPhone)}
                aria-describedby={fieldErrors.customerPhone ? `${formId}-phone-error` : `${formId}-phone-hint`}
                onPaste={() => getBehaviorTracker().recordPaste("phone")}
                onChange={(e) => {
                  const nextVal = toAsciiPhoneDigits(e.target.value);
                  getBehaviorTracker().recordPhoneValue(nextVal);
                  setCustomerPhone(nextVal);
                  setFieldErrors((prev) => ({ ...prev, customerPhone: "" }));
                }}
                className={`${inputClassName} text-start font-mono`}
              />
              {(() => {
                const phoneStatus = inspectAlgerianPhone(customerPhone);
                if (!customerPhone.trim()) return null;
                if (phoneStatus.valid) {
                  return (
                    <p
                      id={`${formId}-phone-hint`}
                      className={`text-[11px] font-medium ${monochrome ? contrast.body : "text-emerald-700"}`}
                    >
                      رقم صحيح (10 / 10 أرقام ✓)
                    </p>
                  );
                }
                if (phoneStatus.reason === "impossible_repeated_digits") {
                  return (
                    <p id={`${formId}-phone-hint`} className={`text-[11px] font-semibold ${contrast.fieldError}`}>
                      الرقم يحتوي أرقاماً مكررة غير صحيحة
                    </p>
                  );
                }
                return (
                  <p id={`${formId}-phone-hint`} className={`text-[11px] ${contrast.muted}`}>
                    {phoneStatus.digitCount} / 10 أرقام (يبدأ بـ 05 أو 06 أو 07)
                  </p>
                );
              })()}
              {fieldErrors.customerPhone && (
                <p id={`${formId}-phone-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                  {fieldErrors.customerPhone}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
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
                placeholder="05 / 06 / 07 XX XX XX XX"
                value={customerPhone2}
                aria-invalid={Boolean(fieldErrors.customerPhone2)}
                aria-describedby={fieldErrors.customerPhone2 ? `${formId}-phone2-error` : undefined}
                onChange={(e) => {
                  setCustomerPhone2(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, customerPhone2: "" }));
                }}
                className={`${inputClassName} text-start font-mono`}
              />
              {fieldErrors.customerPhone2 && (
                <p id={`${formId}-phone2-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                  {fieldErrors.customerPhone2}
                </p>
              )}
            </div>
          </div>

          {/* 2B. Optional Email (hidden by default; toggled via Landing Page Designer) */}
          {showCustomerEmail ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-email`}
                className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-700"
              >
                <span>البريد الإلكتروني (اختياري — لإيصال الطلب)</span>
              </label>
              <input
                id={`${formId}-email`}
                type="email"
                inputMode="email"
                autoComplete="email"
                dir="ltr"
                placeholder="name@example.com"
                value={customerEmail}
                aria-invalid={Boolean(fieldErrors.customerEmail)}
                aria-describedby={fieldErrors.customerEmail ? `${formId}-email-error` : undefined}
                onChange={(e) => {
                  setCustomerEmail(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, customerEmail: "" }));
                }}
                className={`${inputClassName} text-start font-mono`}
              />
              {fieldErrors.customerEmail && (
                <p id={`${formId}-email-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                  {fieldErrors.customerEmail}
                </p>
              )}
            </div>
          ) : null}

          {/* 3. Cascading Geographic Selectors: 69 Wilayas & Communes */}
          <div className={fieldGridClass}>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-wilaya`}
                className={`text-xs font-bold sm:text-sm flex items-center gap-1.5 ${contrast.label}`}
              >
                <MapPin className={`size-4 ${contrast.icon}`} aria-hidden="true" />
                <span>الولاية</span>
                <span className={contrast.required} aria-hidden="true">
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
                <p id={`${formId}-wilaya-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                  {fieldErrors.wilayaCode}
                </p>
              )}
            </div>

            {formCfg.showCommuneField && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${formId}-commune`}
                  className={`text-xs font-bold sm:text-sm flex items-center gap-1.5 ${contrast.label}`}
                >
                  <Building2 className={`size-4 ${contrast.icon}`} aria-hidden="true" />
                  <span>البلدية أو المدينة</span>
                  <span className={contrast.required} aria-hidden="true">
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
                  <p
                    id={`${formId}-commune-error`}
                    role="alert"
                    className={`text-xs font-medium ${contrast.fieldError}`}
                  >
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
              selectedDeliveryType={fulfillmentType}
              onSelectDeliveryType={showDeliveryChoice ? handleDeliveryTypeToggle : undefined}
              showNoOfficeWarning={showPickupOfficeWarning}
            />
          )}

          {showDeliveryChoice ? (
            <fieldset className="flex flex-col gap-2.5 pt-1">
              <legend className={`block text-xs font-bold sm:text-sm ${contrast.label}`}>
                أين تفضل استلام طلبيتك؟{" "}
                <span className={contrast.required} aria-hidden="true">
                  *
                </span>
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={deliveryType === "DOMICILE"}
                  onClick={() => handleDeliveryTypeToggle("DOMICILE")}
                  className={`group relative flex min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl p-3.5 text-start transition-[border-color,background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-3 sm:p-4 ${
                    monochrome ? contrast.submitFocus : "focus-visible:outline-amber-600"
                  } ${homeCardClass}`}
                >
                  <HomeDeliveryIllustration className="h-12 w-14 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none sm:h-16 sm:w-20" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className={`flex items-center gap-1.5 text-sm font-extrabold ${contrast.title}`}>
                      <div
                        aria-hidden="true"
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${homeRadioClass}`}
                      >
                        {deliveryType === "DOMICILE" ? (
                          <div className={`size-1.5 rounded-full ${homeDotClass}`} />
                        ) : null}
                      </div>
                      <span>توصيل لباب المنزل</span>
                    </div>
                    <p className={`text-[11px] leading-relaxed ${contrast.body}`}>
                      يسلمك موزع البريد الطرد مباشرة إلى عنوانك في {communeName || currentWilaya.nameAr}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {domicilePricing.isFreeShipping ? (
                        <>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-bold text-[11px] ${freeChipClass}`}
                          >
                            {formatFreeShippingLabel(formCfg.freeShippingLabelAr)}
                          </span>
                          <span className={`font-mono text-[10px] line-through ${contrast.muted}`}>
                            {domicilePricing.baseTariffDzd.toLocaleString()} د.ج
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono font-bold text-[11px] ${paidChipClass}`}
                          >
                            {domicileFee.toLocaleString()} د.ج
                          </span>
                          <span
                            className={`font-semibold text-[10px] ${monochrome ? contrast.body : "text-amber-800"}`}
                          >
                            توصيل مباشر
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  aria-pressed={deliveryType === "STOP_DESK"}
                  onClick={() => handleDeliveryTypeToggle("STOP_DESK")}
                  className={`group relative flex min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl p-3.5 text-start transition-[border-color,background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-3 sm:p-4 ${
                    monochrome ? contrast.submitFocus : "focus-visible:outline-emerald-700"
                  } ${deskCardClass}`}
                >
                  <StopDeskIllustration className="h-12 w-14 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none sm:h-16 sm:w-20" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className={`flex items-center gap-1.5 text-sm font-extrabold ${contrast.title}`}>
                      <div
                        aria-hidden="true"
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${deskRadioClass}`}
                      >
                        {deliveryType === "STOP_DESK" ? (
                          <div className={`size-1.5 rounded-full ${deskDotClass}`} />
                        ) : null}
                      </div>
                      <span>استلام من المكتب</span>
                    </div>
                    <p className={`text-[11px] leading-relaxed ${contrast.body}`}>
                      {communeHasOffice === true
                        ? `استلم طردك مباشرة من مكتب بلدية ${communeName}`
                        : communeHasOffice === false
                          ? `الاستلام من أقرب مكتب رئيسي في ولاية ${currentWilaya.nameAr}`
                          : `استلام سريع من مكتب التوصيل في ولاية ${currentWilaya.nameAr}`}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {stopDeskPricing.isFreeShipping ? (
                        <>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-bold text-[11px] ${freeChipClass}`}
                          >
                            {formatFreeShippingLabel(formCfg.freeShippingLabelAr)}
                          </span>
                          <span className={`font-mono text-[10px] line-through ${contrast.muted}`}>
                            {stopDeskPricing.baseTariffDzd.toLocaleString()} د.ج
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono font-bold text-[11px] ${paidChipClass}`}
                          >
                            {stopDeskFee.toLocaleString()} د.ج
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-bold text-[10px] ${freeChipClass}`}
                          >
                            {communeHasOffice === true ? "مكتب متوفر ✓" : "أوفر سعراً"}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              </div>
              <p className={`text-[11px] leading-relaxed ${contrast.body}`}>
                69 ولاية — مكتب استلام (Stop-Desk) في كل الولايات | شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة
              </p>
            </fieldset>
          ) : null}

          {fulfillmentType === "DOMICILE" && showCustomerAddress ? (
            <div className="flex flex-col gap-1.5 pt-1">
              <label
                htmlFor={`${formId}-address`}
                className={`flex items-center gap-1.5 text-xs font-bold sm:text-sm ${contrast.label}`}
              >
                <MapPin className={`size-4 shrink-0 ${contrast.icon}`} aria-hidden="true" />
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
                  formCfg.requireDeliveryAddress
                    ? "مثال: حي النور، عمارة 4 (مطلوب)"
                    : "مثال: حي النور، عمارة 4 (اختياري)"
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
                <p id={`${formId}-address-error`} role="alert" className={`text-xs font-medium ${contrast.fieldError}`}>
                  {fieldErrors.deliveryAddress}
                </p>
              )}
            </div>
          ) : null}

          {formCfg.showSummaryBox && !suppressPriceSummary ? (
            <div
              data-testid="cod-pre-submit-summary"
              className={`mt-4 flex flex-col gap-3 rounded-2xl p-3.5 sm:p-5 ${contrast.summary}`}
            >
              <div className={`flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm ${contrast.body}`}>
                <span className="min-w-0 break-words">
                  سعر العرض ({effectiveProductName}
                  {selectedVariantLabel ? ` — ${selectedVariantLabel}` : ""}
                  {effectiveQuantity > 1 && !selectedVariantLabel ? ` × ${effectiveQuantity}` : ""}):
                </span>
                <span className={`flex shrink-0 items-center gap-2 font-mono font-bold ${contrast.title}`}>
                  {formCfg.showOriginalPriceComparison && originalPrice && originalPrice > effectivePrice && (
                    <span className={`text-xs line-through ${contrast.muted}`}>
                      {originalPrice.toLocaleString()} د.ج
                    </span>
                  )}
                  <span>{effectivePrice.toLocaleString()} د.ج</span>
                </span>
              </div>

              <div className={`flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm ${contrast.body}`}>
                <span className="min-w-0 break-words">
                  مصاريف التوصيل ({currentWilaya.nameAr} - {fulfillmentType === "DOMICILE" ? "منزل" : "مكتب"}):
                </span>
                {isFreeShipping ? (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 font-bold text-xs ${freeChipClass}`}
                  >
                    <span>{formatFreeShippingLabel(formCfg.freeShippingLabelAr)}</span>
                  </span>
                ) : (
                  <span className={`shrink-0 font-mono font-bold ${monochrome ? contrast.title : "text-amber-700"}`}>
                    {shippingFee.toLocaleString()} د.ج
                  </span>
                )}
              </div>

              {formCfg.showSavingsBadge && computedSavings > 0 && (
                <div className="flex justify-end">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-bold text-[11px] ${
                      monochrome ? contrast.chip : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    وفّرت {computedSavings.toLocaleString()} د.ج في هذا العرض
                  </span>
                </div>
              )}

              <div className={`h-px ${contrast.inverse ? "bg-white/15" : "bg-slate-200"}`} />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`min-w-0 font-black text-xs sm:text-base ${contrast.title}`}>
                  المبلغ الإجمالي الصافي المطلوب عند الاستلام:
                </span>
                <div className="shrink-0 text-end">
                  <span
                    className={`whitespace-nowrap font-mono font-black text-lg sm:text-2xl ${
                      monochrome ? contrast.title : accent.textAccent
                    }`}
                  >
                    {totalPayable.toLocaleString()} د.ج
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div
              data-testid="cod-pre-submit-summary"
              className={`mt-3 flex flex-col gap-1.5 rounded-xl p-3 text-xs ${contrast.summary}`}
            >
              <div className={`flex flex-wrap items-center justify-between gap-2 ${contrast.body}`}>
                <span>
                  المنتج: {effectivePrice.toLocaleString()} د.ج + التوصيل ({currentWilaya.nameAr} -{" "}
                  {fulfillmentType === "DOMICILE" ? "منزل" : "مكتب"}):{" "}
                  {isFreeShipping ? "مجاني (0 د.ج)" : `${shippingFee.toLocaleString()} د.ج`}
                </span>
                <span className={`font-mono font-black text-sm ${monochrome ? contrast.title : accent.textAccent}`}>
                  الإجمالي الصافي: {totalPayable.toLocaleString()} د.ج
                </span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isPending || isRedirecting}
            aria-busy={isPending || isRedirecting}
            className={`flex w-full min-w-0 cursor-pointer flex-wrap items-center justify-center gap-2 px-4 py-3.5 text-center font-black text-sm shadow-xl transition-[background-color,box-shadow,opacity,transform] duration-200 active:scale-[0.99] motion-reduce:transform-none disabled:cursor-wait disabled:opacity-75 sm:gap-3 sm:px-6 sm:py-4 sm:text-lg ${fieldRadiusClass} ${contrast.submit} focus-visible:outline-2 focus-visible:outline-offset-2 ${contrast.submitFocus}`}
          >
            {isPending || isRedirecting ? (
              <>
                <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
                <span>جاري تسجيل وتأكيد طلبيتك...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
                <span>{formCfg.submitButtonTextAr || "تأكيد الطلب الآن"}</span>
                {hideSubmitPrice ? null : (
                  <span
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-0.5 font-mono text-xs font-black whitespace-nowrap sm:text-base ${
                      monochrome ? "bg-black/15" : "bg-slate-950/15"
                    }`}
                  >
                    {totalPayable.toLocaleString()} د.ج
                  </span>
                )}
              </>
            )}
          </button>

          {/* Reassurance Footer under Button */}
          {formCfg.showReassuranceNote && (
            <div
              className={`flex items-center justify-center gap-2 pt-1 text-center font-medium text-xs ${contrast.body}`}
            >
              <ShieldCheck
                className={`size-4 shrink-0 ${monochrome ? contrast.icon : "text-emerald-700"}`}
                aria-hidden="true"
              />
              <span>{formCfg.reassuranceTextAr || "الدفع نقداً عند الاستلام بعد معاينة وفحص السلعة يداً بيد"}</span>
            </div>
          )}
        </form>
      </div>
    </OrderFormStyleProvider>
  );
}
