import Image from "next/image";
import Link from "next/link";

import { Mail, MapPin, PhoneCall, ShieldCheck, Truck } from "lucide-react";

import { formatDzd, type NavProduct } from "@/lib/catalog/types";
import {
  resolveStorefrontLocale,
  STOREFRONT_DICTIONARY,
  type StorefrontLanguageMode,
  type StorefrontLocale,
} from "@/lib/i18n/storefront-dictionary";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import {
  ORVA_CONTACT_EMAIL,
  ORVA_CONTACT_PHONE,
  ORVA_CONTACT_PHONE_DISPLAY,
  ORVA_WHATSAPP_URL,
} from "@/lib/seo/storefront-schema";
import { normalizeStoreLogoUrl } from "@/lib/settings/settings-store";

import { PhoneBadge } from "./phone-badge";

export function StorefrontFooter({
  products = [],
  logoUrl,
  brandName = "ORVA Store",
  language = "ar",
  languageMode = "fixed",
}: {
  products?: NavProduct[];
  logoUrl?: string;
  brandName?: string;
  language?: StorefrontLocale;
  languageMode?: StorefrontLanguageMode;
}) {
  const activeLogoUrl = normalizeStoreLogoUrl(logoUrl);
  const t = STOREFRONT_DICTIONARY[resolveStorefrontLocale(language, languageMode)] || STOREFRONT_DICTIONARY.ar;
  return (
    <footer className="w-full overflow-x-clip bg-slate-950 text-slate-300 border-t border-slate-800 pt-10 sm:pt-12 pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8 sm:space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Col 1: Brand & Contact Links */}
          <div className="min-w-0 space-y-4">
            <div className="flex items-center gap-3">
              <Image
                src={activeLogoUrl}
                alt="شعار متجر أورفا الجزائر — ORVA Store Algeria"
                width={48}
                height={48}
                sizes="(max-width: 640px) 40px, 48px"
                unoptimized={shouldUseUnoptimizedImage(activeLogoUrl)}
                className="size-10 sm:size-12 rounded-full object-contain shrink-0 drop-shadow-md"
              />
              <div className="flex items-baseline gap-1">
                <span className="font-black text-xl sm:text-2xl text-white tracking-tight">{brandName}</span>
              </div>
            </div>

            <p className="text-amber-400 font-bold text-sm sm:text-base">&ldquo;{t.footerTagline}&rdquo;</p>

            <p className="text-slate-400 text-xs leading-relaxed">{t.footerDescription}</p>

            <div className="space-y-2 pt-1 text-xs max-w-full">
              <PhoneBadge
                phone="0798282495"
                className="bg-amber-400/15 text-amber-100 border-amber-300/50 hover:bg-amber-400/25"
              />
              <div className="flex flex-col items-start gap-1.5 pt-1 text-slate-300">
                <a
                  href={`tel:${ORVA_CONTACT_PHONE}`}
                  className="inline-flex max-w-full items-center gap-2 hover:text-amber-400 transition font-mono break-all"
                  dir="ltr"
                >
                  <PhoneCall className="size-3.5 text-amber-400 shrink-0" />
                  <span>{ORVA_CONTACT_PHONE_DISPLAY}</span>
                </a>
                <a
                  href={`mailto:${ORVA_CONTACT_EMAIL}`}
                  className="inline-flex max-w-full items-center gap-2 hover:text-amber-400 transition font-mono break-all"
                  dir="ltr"
                >
                  <Mail className="size-3.5 text-amber-400 shrink-0" />
                  <span>{ORVA_CONTACT_EMAIL}</span>
                </a>
                <a
                  href={ORVA_WHATSAPP_URL}
                  target="_blank"
                  rel="me noopener noreferrer"
                  className="inline-flex items-center gap-2 text-emerald-400 hover:underline transition"
                >
                  <span>{t.footerWhatsappSupport}</span>
                </a>
              </div>
            </div>
          </div>

          {/* Col 2: Quick Links */}
          <nav aria-label={t.footerPacksNavAria} className="min-w-0 space-y-3">
            <h3 className="text-white font-bold text-sm tracking-wide">{t.footerPacksHeading}</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              {products.slice(0, 6).map((p) => (
                <li key={p.id} className="min-w-0">
                  <Link href={p.route} className="hover:text-amber-400 transition inline-block max-w-full break-words">
                    {p.title} ({formatDzd(p.priceDzd)})
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/shop/" className="hover:text-amber-400 transition">
                  {t.footerFullCatalog}
                </Link>
              </li>
            </ul>
          </nav>

          {/* Col 3: About, Contact & Legal */}
          <nav aria-label={t.footerInfoNavAria} className="min-w-0 space-y-3">
            <h3 className="text-white font-bold text-sm tracking-wide">{t.footerInfoHeading}</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li>
                <Link href="/about/" className="hover:text-amber-400 transition">
                  {t.footerAboutUs}
                </Link>
              </li>
              <li>
                <Link href="/contact/" className="hover:text-amber-400 transition">
                  {t.footerContactUs}
                </Link>
              </li>
              <li>
                <Link href="/terms/" className="hover:text-amber-400 transition">
                  {t.footerTerms}
                </Link>
              </li>
              <li>
                <a href="/llms.txt" className="hover:text-amber-400 transition font-mono">
                  llms.txt
                </a>
              </li>
            </ul>
          </nav>

          {/* Col 4: Delivery & Reassurance */}
          <div className="min-w-0 space-y-3">
            <h3 className="text-white font-bold text-sm tracking-wide">التغطية والضمان</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li className="flex items-center gap-2">
                <MapPin className="size-3.5 text-amber-400 shrink-0" />
                <span>توصيل سريع لكافة 69 ولاية جزائرية</span>
              </li>
              <li className="flex items-center gap-2">
                <Truck className="size-3.5 text-amber-400 shrink-0" />
                <span>شحن خلال 24 إلى 48 ساعة فقط</span>
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-3.5 text-emerald-400 shrink-0" />
                <span>المعاينة قبل الدفع يداً بيد</span>
              </li>
              <li className="flex items-center gap-2">
                <PhoneCall className="size-3.5 text-amber-400 shrink-0" />
                <span>تأكيد هاتفي مباشر لجميع الطلبيات</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-6 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 text-center sm:text-right">
          <span>جميع الحقوق محفوظة © 2026 ORVA Store DZ</span>
          <nav aria-label="روابط سريعة" className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/about/" className="hover:text-slate-300 transition">
              من نحن
            </Link>
            <Link href="/contact/" className="hover:text-slate-300 transition">
              اتصل بنا
            </Link>
            <Link href="/terms/" className="hover:text-slate-300 transition">
              الشروط والأحكام
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
