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
  footerPrivacy: string;
  footerCoverageHeading: string;
  footerCoverageWilayas: string;
  footerCoverageTiming: string;
  footerCoverageInspect: string;
  footerCoverageConfirm: string;
  footerRights: string;
  footerQuickLinksAria: string;
}

export const STOREFRONT_DICTIONARY: Record<StorefrontLocale, StorefrontChromeStrings> = {
  ar: {
    topNoticeMain: "توصيل لـ 69 ولاية — مكتب استلام (Stop-Desk) في كل الولايات | شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة",
    topNoticeAllWilayas: "الدفع عند الاستلام",
    topNoticeInspectFirst: "المعاينة قبل الدفع",
    topNoticeZeroAdvance: "0 د.ج تسبيق مالي",
    headerSlogan: "عتاد الورشة والصيانة الأصلي",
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
    footerAboutUs: "من نحن",
    footerContactUs: "اتصل بنا",
    footerTerms: "الشروط والأحكام",
    footerPrivacy: "سياسة الخصوصية",
    footerCoverageHeading: "التغطية والضمان",
    footerCoverageWilayas: "توصيل لـ 69 ولاية — مكتب استلام (Stop-Desk) في كل الولايات",
    footerCoverageTiming: "شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة",
    footerCoverageInspect: "المعاينة قبل الدفع يداً بيد",
    footerCoverageConfirm: "تأكيد هاتفي مباشر لجميع الطلبيات",
    footerRights: "جميع الحقوق محفوظة © 2026 ORVA Store",
    footerQuickLinksAria: "روابط سريعة",
  },
  fr: {
    topNoticeMain: "Livraison 69 wilayas — Stop-Desk partout | Nord 24–48h • Sud 48–72h",
    topNoticeAllWilayas: "Paiement à la livraison",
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
    footerTerms: "Conditions générales",
    footerPrivacy: "Politique de confidentialité",
    footerCoverageHeading: "Couverture & garanties",
    footerCoverageWilayas: "Livraison 69 wilayas — Stop-Desk partout",
    footerCoverageTiming: "Nord 24–48h • Sud 48–72h",
    footerCoverageInspect: "Vérification du colis avant paiement",
    footerCoverageConfirm: "Confirmation téléphonique directe",
    footerRights: "Tous droits réservés © 2026 ORVA Store",
    footerQuickLinksAria: "Liens rapides",
  },
  en: {
    topNoticeMain: "69-Wilaya Delivery — Stop-Desk in all 69 | North 24–48h • South 48–72h",
    topNoticeAllWilayas: "Cash on Delivery",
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
    footerTerms: "Terms & Conditions",
    footerPrivacy: "Privacy Policy",
    footerCoverageHeading: "Coverage & Guarantee",
    footerCoverageWilayas: "69-Wilaya Delivery — Stop-Desk in all 69",
    footerCoverageTiming: "North 24–48h • South 48–72h",
    footerCoverageInspect: "Inspect before paying in person",
    footerCoverageConfirm: "Direct phone confirmation for every order",
    footerRights: "All rights reserved © 2026 ORVA Store",
    footerQuickLinksAria: "Quick links",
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
