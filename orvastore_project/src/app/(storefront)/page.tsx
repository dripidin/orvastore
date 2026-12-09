import dynamicImport from "next/dynamic";
import Link from "next/link";

import {
  ArrowLeft,
  ChevronDown,
  Headphones,
  HelpCircle,
  PhoneCall,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import type { Metadata } from "next";

import { ProductGrid } from "@/components/storefront/catalog/product-card";
import { SpreeHeroSection } from "@/components/storefront/catalog/spree-theme-primitives";
import { CrownPartnerSection } from "@/components/storefront/home/crown-partner-section";
import { ProductRequestForm } from "@/components/storefront/home/product-request-form";
import { listPublishedProducts } from "@/lib/catalog/server";
import { safeJsonForScript } from "@/lib/security/html-csv-sanitize";
import { buildStorefrontHomeJsonLd, ORVA_CANONICAL_ORIGIN } from "@/lib/seo/storefront-schema";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";

const WaveMesh = dynamicImport(() => import("@/components/ui/wave-mesh"), {
  loading: () => <div className="h-full w-full" aria-hidden="true" />,
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "متجر أورفا | ORVA STORE DZ — عتاد ومعدات الصيانة والورشة الأصلية",
  description:
    "المتجر الجزائري المتخصص في باقات العتاد وأدوات الصيانة الأصلية من كراون (CROWN) وستاركل برو (STARCLE PRO). الدفع عند الاستلام مع حق المعاينة والتوصيل لـ 69 ولاية.",
  alternates: {
    canonical: `${ORVA_CANONICAL_ORIGIN}/`,
  },
  openGraph: {
    title: "متجر أورفا | ORVA STORE DZ — عتاد ومعدات الصيانة والورشة الأصلية",
    description:
      "باقات العتاد وأدوات الصيانة الأصلية من CROWN و STARCLE PRO في الجزائر — الدفع عند الاستلام وحق المعاينة قبل الدفع.",
    url: `${ORVA_CANONICAL_ORIGIN}/`,
    siteName: "ORVA Store Algeria",
    locale: "ar_DZ",
    type: "website",
  },
};

export default async function StorefrontHomePage() {
  const [products, settings] = await Promise.all([listPublishedProducts(), getCachedPublicSettingsSnapshot()]);
  const bestSeller = products.find((p) => p.stockQuantity > 0) ?? products[0];
  const jsonLd = buildStorefrontHomeJsonLd(products);
  const themeTemplate = settings.store.themeTemplate ?? "orva_classic";
  const spreeTheme = settings.store.spreeTheme;

  if (themeTemplate === "storefront_spree") {
    const featuredProducts = products.filter((p) => p.isFeatured);
    const gridProducts = spreeTheme.showFeaturedSection && featuredProducts.length > 0 ? featuredProducts : products;

    return (
      <div className="space-y-14 sm:space-y-20" dir="rtl">
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Serializes escaped Schema.org JSON-LD graph via safeJsonForScript
          dangerouslySetInnerHTML={{ __html: safeJsonForScript(jsonLd) }}
        />
        <SpreeHeroSection
          spreeTheme={spreeTheme}
          brandName={settings.store.brandName}
          bestSellerRoute={bestSeller?.route ?? "/shop/"}
          totalProducts={products.length}
        />

        <section
          id="packs-section"
          aria-labelledby="spree-home-packs-heading"
          className="mx-auto max-w-7xl px-4 sm:px-6"
        >
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 id="spree-home-packs-heading" className="font-black text-2xl text-slate-950 sm:text-3xl">
                {spreeTheme.showFeaturedSection && featuredProducts.length > 0
                  ? "منتجاتنا المميزة المختارة"
                  : "تشكيلة المتجر الكاملة"}
              </h2>
              <p className="mt-1 text-slate-600 text-xs sm:text-sm">
                اختر المنتج المناسب واطلب مباشرة عبر إستمارة الدفع عند الاستلام.
              </p>
            </div>
            <Link
              href="/shop/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 font-bold text-slate-900 text-xs transition hover:bg-slate-100 sm:text-sm"
            >
              <span>تصفح كل المنتجات ({products.length})</span>
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <ProductGrid products={gridProducts} themeTemplate="storefront_spree" spreeTheme={spreeTheme} />
        </section>

        <ProductRequestForm />
        <CrownPartnerSection />
      </div>
    );
  }

  return (
    <div className="space-y-16 sm:space-y-24">
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Serializes escaped Schema.org JSON-LD graph via safeJsonForScript
        dangerouslySetInnerHTML={{ __html: safeJsonForScript(jsonLd) }}
      />
      {/* 1. Hero Banner */}
      <section
        aria-labelledby="home-hero-heading"
        className="relative overflow-hidden border-slate-200 border-b bg-white pt-12 pb-16 sm:pt-20"
      >
        <div className="pointer-events-none absolute inset-0 z-0">
          <WaveMesh colors={["#f8fafc", "#334155", "#f59e0b"]} className="h-full w-full" />
        </div>
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-6 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-100/80 px-4 py-1.5 font-bold text-amber-900 text-xs shadow-2xs sm:text-sm">
              <Sparkles className="size-4 text-amber-600" />
              <span>متجر أورفا الرسمي لأدوات الورشة والصيانة</span>
            </div>

            <h1
              id="home-hero-heading"
              className="font-black text-3xl text-slate-900 leading-tight sm:text-5xl lg:text-6xl"
            >
              عتاد متين وقوي لكل ورشة
            </h1>

            <p className="text-base text-slate-600 leading-relaxed sm:text-lg">
              أدوات أصلية من <strong className="text-slate-900">CROWN</strong> و{" "}
              <strong className="text-slate-900">STARCLE PRO</strong>، مختارة للأشغال اليومية الشاقة. اطلب بسهولة واستفد
              من التوصيل والدفع عند الاستلام.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <a
                href="#packs-section"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-6 py-3.5 font-bold text-base text-white shadow-amber-600/25 shadow-md transition hover:bg-amber-700 active:scale-95"
              >
                <span>اكتشف الباقات</span>
                <ChevronDown className="size-5" />
              </a>
              <Link
                href={bestSeller?.route ?? "/shop/"}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-bold text-base text-slate-800 shadow-2xs transition hover:bg-slate-50"
              >
                <span>شاهد الباقة الأكثر طلباً</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Featured 3 Packs Grid */}
      <section id="packs-section" aria-labelledby="home-packs-heading" className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-12 text-center">
          <div className="mb-2 inline-block rounded-full bg-amber-100 px-3 py-1 font-bold text-amber-800 text-xs">
            عروض حصرية لفترة محدودة
          </div>
          <h2 id="home-packs-heading" className="font-black text-3xl text-slate-900 sm:text-4xl">
            منتجات أورفا الجاهزة للتوصيل
          </h2>
          <p className="mt-2 text-slate-600 text-sm sm:text-base">
            اختر الباقة المناسبة لاحتياجاتك واضغط عليها لتعبئة إستمارة الطلب السريع في ثوانٍ.
          </p>
        </div>

        <ProductGrid products={products} />

        <div className="mt-10 text-center">
          <Link
            href="/shop/"
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 font-bold text-white transition hover:bg-amber-500 hover:text-slate-950"
          >
            شاهد كل المنتجات ({products.length})
            <ArrowLeft className="size-4" />
          </Link>
        </div>
      </section>

      {/* 4. 4-Pillar Buyer Reassurance Grid */}

      {/* 5. Key Advantages */}
      <section
        id="advantages-section"
        aria-labelledby="home-advantages-heading"
        className="mx-auto max-w-7xl px-4 sm:px-6"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-7 shadow-sm sm:col-span-2 sm:p-9">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{ background: "radial-gradient(ellipse 60% 100% at 75% 50%, rgba(245,158,11,0.12), transparent)" }}
            />
            <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-[10px] text-amber-800 uppercase tracking-widest">
                  ضمانات أورفا
                </span>
                <h2
                  id="home-advantages-heading"
                  className="mt-4 font-black text-2xl text-slate-900 tracking-tight sm:text-3xl"
                >
                  ضمانات متجر أورفا الرسمية
                </h2>
                <p className="mt-3 text-slate-600 text-sm leading-relaxed">
                  التزامنا الصارم بتقديم تجربة شراء مريحة ومحمية لكل مواطن جزائري
                </p>
              </div>
              <a
                href="#packs-section"
                className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl bg-amber-600 px-5 py-3 font-bold text-white shadow-sm transition hover:bg-amber-700"
              >
                تصفح الباقات <ArrowLeft className="size-4" />
              </a>
            </div>
          </div>
          <div className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-slate-50/70 p-7">
            <div className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-amber-600">
              <Truck className="size-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-slate-900">حاجة متينة و قوية</h3>
              <p className="mt-2 text-slate-600 text-sm leading-relaxed">
                أدوات قوية ومتينة مصممة لترافقك في الورشة وتتحمل ضغط الأشغال اليومية.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-slate-50/70 p-7">
            <div className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-emerald-600">
              <RotateCcw className="size-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-slate-900">حق الاستبدال في حالة وجود عيب</h3>
              <p className="mt-2 text-slate-600 text-sm leading-relaxed">
                إذا وجدت أي نقص أو خلل مصنعي عند الاستلام، نوفر لك خدمة استبدال فورية دون أي تعقيد.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-slate-50/70 p-7 sm:col-span-2">
            <div className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-violet-600">
              <Headphones className="size-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-slate-900">متابعة هاتفية خطوة بخطوة</h3>
              <p className="mt-2 text-slate-600 text-sm leading-relaxed">
                فريق خدمة العملاء متواجد لمرافقتك منذ لحظة تأكيد الطلبية عبر الهاتف وحتى تسلم الطرد بين يديك.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Frequently Asked Questions (FAQ) */}
      <section id="faq-section" aria-labelledby="home-faq-heading" className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
            <div className="space-y-2 text-right">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700 text-xs">
                <HelpCircle className="size-3.5 text-amber-600" />
                <span>إجابات لجميع استفساراتكم</span>
              </div>
              <h2 id="home-faq-heading" className="font-black text-2xl text-slate-900 sm:text-3xl">
                الأسئلة الشائعة حول الطلب والتوصيل
              </h2>
            </div>

            <div className="space-y-4 divide-y divide-slate-100 pt-2 text-right">
              <div className="space-y-1.5 pt-4">
                <h3 className="font-bold text-base text-slate-900">هل يمكنني فتح الطرد وفحصه قبل أن أدفع؟</h3>
                <p className="text-slate-600 text-xs leading-relaxed sm:text-sm">
                  نعم، بكل تأكيد! نحن نعتمد سياسة المعاينة قبل الدفع. يحق لك فتح الطرد والتأكد من مطابقة جميع الأدوات
                  المذكورة في العرض قبل تسليم أي سنتيم للموزع.
                </p>
              </div>

              <div className="space-y-1.5 pt-4">
                <h3 className="font-bold text-base text-slate-900">كم يستغرق وصول الطرد إلى ولايتي؟</h3>
                <p className="text-slate-600 text-xs leading-relaxed sm:text-sm">
                  يصل الطرد عادةً خلال 24 إلى 48 ساعة لكافة ولايات الشمال والهضاب، ومن 48 إلى 72 ساعة كأقصى تقدير
                  للولايات الجنوبية.
                </p>
              </div>

              <div className="space-y-1.5 pt-4">
                <h3 className="font-bold text-base text-slate-900">كيف يتم تأكيد طلبيتي بعد التسجيل في الموقع؟</h3>
                <p className="text-slate-600 text-xs leading-relaxed sm:text-sm">
                  بمجرد إرسال الإستمارة، يتصل بك أحد مسؤولي خدمة العملاء عبر رقمك المسجل لتأكيد العنوان واختيار طريقة
                  التوصيل (إلى المنزل أو مكتب التوصيل).
                </p>
              </div>

              <div className="space-y-1.5 pt-4">
                <h3 className="font-bold text-base text-slate-900">هل المنتجات أصلية؟</h3>
                <p className="text-slate-600 text-xs leading-relaxed sm:text-sm">
                  نعم، جميع ماكينات وأدوات CROWN و STARCLE PRO المعروضة في المتجر أصلية ومطابقة للمواصفات الفنية
                  المذكورة.
                </p>
              </div>
            </div>
          </div>
          <aside className="rounded-3xl bg-slate-950 p-7 text-white shadow-lg lg:sticky lg:top-28">
            <div className="mb-4 grid size-11 place-items-center rounded-xl bg-amber-500/15 text-amber-400">
              <PhoneCall className="size-5" />
            </div>
            <p className="font-bold text-amber-300 text-sm">مزلت حاب تأكد ؟</p>
            <h3 className="mt-2 font-black text-2xl leading-snug">اطلب الباك القوي من عند Orva</h3>
            <p className="mt-3 text-slate-300 text-sm leading-relaxed">
              اختار الباقة المناسبة، ونكملوا معاك تأكيد الطلب هاتفياً بكل سهولة.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <Link
                href="/shop/"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-black text-slate-950 transition hover:bg-amber-400"
              >
                اكتشف الباقات <ArrowLeft className="size-4" />
              </Link>
              <a
                href="tel:0798282495"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 font-bold text-sm text-white transition hover:bg-white/10"
              >
                اتصل بنا <PhoneCall className="size-4" />
              </a>
            </div>
          </aside>
        </div>
      </section>

      {/* Product-focused animated callout */}
      <section aria-labelledby="home-brands-callout-heading" className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm sm:py-20">
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-4 py-2 font-bold text-amber-800 text-sm">
            <ShieldCheck className="size-4" /> عتاد أصلي، اختيار مضمون
          </span>
          <h2
            id="home-brands-callout-heading"
            className="mx-auto mt-6 max-w-4xl font-black text-3xl text-slate-900 tracking-tight sm:text-5xl"
          >
            جهّز ورشتك بـ <span className="text-amber-600">CROWN</span> و{" "}
            <span className="text-amber-600">STARCLE PRO</span>
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-base text-slate-600 leading-relaxed sm:text-lg">
            باقات عملية تجمع الأدوات الأساسية، مع توصيل إلى ولايتك والدفع عند الاستلام.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="#packs-section"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-6 py-3.5 font-black text-white transition hover:bg-amber-700"
            >
              شوف الباقات <ArrowLeft className="size-4" />
            </Link>
            <a
              href="tel:0798282495"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-6 py-3.5 font-bold text-slate-800 transition hover:bg-slate-50"
            >
              كلمنا الآن <PhoneCall className="size-4" />
            </a>
          </div>
        </div>
      </section>

      {/* Customer product requests */}
      <ProductRequestForm />

      {/* CROWN partner trust band (white, right before the footer) */}
      <CrownPartnerSection />
    </div>
  );
}
