import Image from "next/image";
import Link from "next/link";

import { ArrowLeft, CheckCircle2, PackageX, Star, Truck } from "lucide-react";

import { resolveAccentPalette } from "@/components/storefront/catalog/spree-theme-primitives";
import { formatDzd, type StoreProduct } from "@/lib/catalog/types";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import {
  DEFAULT_SPREE_THEME_CONFIG,
  type StorefrontSpreeThemeConfig,
  type StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";

export function ProductCard({
  product,
  priority = false,
  themeTemplate = "orva_classic",
  spreeTheme,
}: {
  product: StoreProduct;
  priority?: boolean;
  themeTemplate?: StoreThemeTemplateId;
  spreeTheme?: StorefrontSpreeThemeConfig;
}) {
  const { landing } = product;
  const outOfStock = product.showOutOfStock;
  const hasDiscount = landing.originalPriceDzd > landing.priceDzd;
  const discountPct = hasDiscount ? Math.round((landing.savingsDzd / landing.originalPriceDzd) * 100) : 0;
  const shippingBadgeAr = formatShippingBadgeAr(product.shippingPolicy);
  const cfg = spreeTheme ?? DEFAULT_SPREE_THEME_CONFIG;
  const accent = resolveAccentPalette(cfg.accentPreset);
  const isSpree = themeTemplate === "storefront_spree";

  let imageAspectClass = "aspect-4/5";
  if (isSpree) {
    imageAspectClass = cfg.cardAspectRatio === "portrait" ? "aspect-4/5" : "aspect-square";
  }

  return (
    <Link
      href={product.route}
      className={`group flex flex-col overflow-hidden border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-amber-500 ${
        isSpree ? "rounded-2xl hover:border-slate-400" : "rounded-3xl hover:border-amber-400"
      }`}
    >
      <div className={`relative ${imageAspectClass} overflow-hidden border-slate-100 border-b bg-slate-50`}>
        <Image
          src={landing.heroImage}
          alt={product.title}
          fill
          priority={priority}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 400px"
          unoptimized={shouldUseUnoptimizedImage(landing.heroImage)}
          className="object-contain p-4 transition-transform duration-300 group-hover:scale-105"
        />
        {landing.badgeAr?.trim() ? (
          <span className="absolute top-3 start-3 rounded-full bg-amber-700 px-3 py-1 font-bold text-[11px] text-white shadow-xs">
            {landing.badgeAr}
          </span>
        ) : null}
        {hasDiscount && cfg.showSaleBadge && (
          <span className="absolute top-3 end-3 rounded-full bg-red-600 px-2.5 py-1 font-black text-[11px] text-white shadow-xs">
            -{discountPct}%
          </span>
        )}
        {shippingBadgeAr && cfg.showFreeShippingBadge && !outOfStock && (
          <span className="absolute start-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-emerald-700/95 px-2.5 py-1 font-bold text-[10px] text-white shadow-xs">
            <Truck className="size-3 shrink-0" aria-hidden="true" />
            <span>{shippingBadgeAr}</span>
          </span>
        )}
        {outOfStock && (
          <span className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-1.5 rounded-xl bg-slate-900/85 py-1.5 font-bold text-white text-xs">
            <PackageX className="size-3.5" /> نفدت الكمية مؤقتاً
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5 text-start">
        {landing.reviewsCount > 0 && (
          <div className="flex items-center gap-1 text-slate-500 text-xs">
            <Star className="size-3.5 fill-amber-500 text-amber-500" />
            <span className="font-bold text-slate-900">{landing.rating}</span>
            <span>({landing.reviewsCount} تقييم)</span>
          </div>
        )}
        <h3 className="font-black text-lg text-slate-900 leading-snug group-hover:text-amber-700">{product.title}</h3>
        {landing.subtitleAr && (
          <p className="line-clamp-2 text-slate-600 text-sm leading-relaxed">{landing.subtitleAr}</p>
        )}

        {landing.highlightsAr.length > 0 && (
          <ul className="space-y-1.5 text-slate-700 text-xs">
            {landing.highlightsAr.slice(0, 3).map((h) => (
              <li key={h} className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-700" />
                <span className="line-clamp-1">{h}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto flex flex-wrap items-end justify-between gap-2 border-slate-100 border-t pt-4">
          <div className="min-w-0">
            <div
              className={`font-black font-mono text-xl sm:text-2xl ${isSpree ? accent.textAccent : "text-amber-700"}`}
            >
              {formatDzd(landing.priceDzd)}
            </div>
            {hasDiscount && (
              <div className="font-mono text-slate-500 text-xs line-through">{formatDzd(landing.originalPriceDzd)}</div>
            )}
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold text-xs transition sm:px-4 sm:py-2.5 ${
              isSpree
                ? accent.primaryBtn
                : "bg-slate-900 text-white group-hover:bg-amber-500 group-hover:text-slate-950"
            }`}
          >
            اطلب الآن
            <ArrowLeft className="size-3.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function ProductGrid({
  products,
  themeTemplate = "orva_classic",
  spreeTheme,
  mobileLayout = "peek",
}: {
  products: StoreProduct[];
  themeTemplate?: StoreThemeTemplateId;
  spreeTheme?: StorefrontSpreeThemeConfig;
  mobileLayout?: "peek" | "grid";
}) {
  if (products.length === 0) {
    return (
      <div className="rounded-3xl border border-slate-300 border-dashed bg-white p-10 text-center text-slate-500">
        لا توجد منتجات متاحة حالياً، عد قريباً.
      </div>
    );
  }
  const desktopColsClass =
    themeTemplate === "storefront_spree" && spreeTheme?.gridColumnsDesktop === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3";
  const useMobilePeek = mobileLayout === "peek" && products.length > 1;

  if (useMobilePeek) {
    return (
      <div
        dir="rtl"
        className={`flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:none] md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:pb-0 [&::-webkit-scrollbar]:hidden ${desktopColsClass}`}
      >
        {products.map((p, i) => (
          <div key={p.id} className="w-[86%] shrink-0 snap-start md:w-auto">
            <ProductCard product={p} priority={i === 0} themeTemplate={themeTemplate} spreeTheme={spreeTheme} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-1 gap-6 sm:grid-cols-2 ${desktopColsClass}`}>
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i === 0} themeTemplate={themeTemplate} spreeTheme={spreeTheme} />
      ))}
    </div>
  );
}
