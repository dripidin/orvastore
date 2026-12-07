export type StorefrontLocale = "ar" | "fr" | "en";
export type StorefrontLanguageMode = "fixed" | "device";

export interface StorefrontChromeStrings {
  topNoticeMain: string;
  topNoticeAllWilayas: string;
  topNoticeInspectFirst: string;
  topNoticeZeroAdvance: string;
  headerSlogan: string;
  headerAllProducts: string;
  headerMobileProducts: string;
  headerNavAria: string;
  footerTagline: string;
  footerDescription: string;
  footerWhatsappSupport: string;
  footerPacksHeading: string;
  footerPacksNavAria: string;
  footerFullCatalog: string;
  footerInfoHeading: string;
  footerInfoNavAria: string;
  footerAboutUs: string;
  footerContactUs: string;
  footerTerms: string;
}

export const STOREFRONT_DICTIONARY: Record<StorefrontLocale, StorefrontChromeStrings> = {
  ar: {
    topNoticeMain: "توصيل سريع 24-48 ساعة لـ 69 ولاية | الدفع عند الاستلام",
    topNoticeAllWilayas: "التوصيل لجميع الولايات.",
    topNoticeInspectFirst: "المعاينة قبل الدفع",
    topNoticeZeroAdvance: "0 د.ج تسبيق مالي",
    headerSlogan: "عتاد الورشة والصيانة الأصلي DZ",
    headerAllProducts: "كل المنتجات",
    headerMobileProducts: "المنتجات",
    headerNavAria: "تصفح باقات ومنتجات متجر أورفا",
    footerTagline: "الباك ما يتعاودش فيه كل لي تحتاجو",
    footerDescription:
      "وجهتك الموثوقة للحصول على باقات أدوات وعتاد الصيانة الأصلية بأفضل الأسعار وضمان المعاينة قبل الدفع عبر 69 ولاية.",
    footerWhatsappSupport: "واتساب خدمة الزبائن",
    footerPacksHeading: "باقات العتاد المتوفرة",
    footerPacksNavAria: "باقات العتاد المتوفرة",
    footerFullCatalog: "الكتالوج الكامل للمتجر",
    footerInfoHeading: "معلومات المتجر والسياسات",
    footerInfoNavAria: "معلومات المتجر والسياسات",
    footerAboutUs: "من نحن (About Us)",
    footerContactUs: "اتصل بنا (Contact Us)",
    footerTerms: "الشروط والأحكام وسياسة الخصوصية (Terms)",
  },
  fr: {
    topNoticeMain: "Livraison rapide 24-48h vers 69 wilayas | Paiement à la livraison",
    topNoticeAllWilayas: "Livraison dans toutes les wilayas.",
    topNoticeInspectFirst: "Vérification avant paiement",
    topNoticeZeroAdvance: "0 DA d'acompte",
    headerSlogan: "Équipement d'atelier & outillage original DZ",
    headerAllProducts: "Tous les produits",
    headerMobileProducts: "Produits",
    headerNavAria: "Parcourir les packs et produits de la boutique",
    footerTagline: "Le pack complet avec tout ce dont vous avez besoin",
    footerDescription:
      "Votre boutique de confiance pour l'outillage professionnel en Algérie avec paiement à la livraison sur 69 wilayas.",
    footerWhatsappSupport: "Support client WhatsApp",
    footerPacksHeading: "Packs disponibles",
    footerPacksNavAria: "Packs disponibles",
    footerFullCatalog: "Catalogue complet",
    footerInfoHeading: "Informations & politiques",
    footerInfoNavAria: "Informations et politiques",
    footerAboutUs: "À propos de nous",
    footerContactUs: "Contactez-nous",
    footerTerms: "Conditions générales & confidentialité",
  },
  en: {
    topNoticeMain: "Fast 24-48h Delivery Across 69 Wilayas | Cash on Delivery",
    topNoticeAllWilayas: "Nationwide delivery across Algeria.",
    topNoticeInspectFirst: "Inspect before paying",
    topNoticeZeroAdvance: "0 DZD upfront payment",
    headerSlogan: "Genuine Workshop & Maintenance Gear DZ",
    headerAllProducts: "All Products",
    headerMobileProducts: "Shop",
    headerNavAria: "Browse store packs and products",
    footerTagline: "The all-in-one pack built for real work",
    footerDescription:
      "Your trusted destination for genuine workshop tools and packs across all 69 wilayas with Cash-on-Delivery.",
    footerWhatsappSupport: "WhatsApp Customer Support",
    footerPacksHeading: "Available Packs",
    footerPacksNavAria: "Available Packs",
    footerFullCatalog: "Full Store Catalog",
    footerInfoHeading: "Store Info & Policies",
    footerInfoNavAria: "Store Info & Policies",
    footerAboutUs: "About Us",
    footerContactUs: "Contact Us",
    footerTerms: "Terms & Privacy Policy",
  },
};

export function resolveStorefrontLocale(
  language: StorefrontLocale = "ar",
  languageMode: StorefrontLanguageMode = "fixed",
  navigatorLang?: string,
): StorefrontLocale {
  if (languageMode === "device" && navigatorLang) {
    const code = navigatorLang.slice(0, 2).toLowerCase();
    if (code === "ar" || code === "fr" || code === "en") {
      return code;
    }
  }
  return language === "fr" || language === "en" ? language : "ar";
}
