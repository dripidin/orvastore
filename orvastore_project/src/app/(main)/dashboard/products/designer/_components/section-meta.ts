import {
  FileText,
  Heading,
  HelpCircle,
  Image,
  ListChecks,
  type LucideIcon,
  Megaphone,
  Package,
  ShieldCheck,
  ShoppingCart,
  Star,
  Table,
  Tag,
} from "lucide-react";

import type { ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";

export type SectionChildToggleKey =
  | "showCommuneOfficeNotice"
  | "showTitleBadge"
  | "showTitleRating"
  | "showTitleSubtitle"
  | "showTitlePriceBox"
  | "showTitleTrustStrip"
  | "showTitleQuickCta"
  | "showFormHeader"
  | "showFormSummary"
  | "showFormPriceComparison"
  | "showFormSavingsBadge"
  | "showFormReassurance"
  | "showFormDeliveryChoice"
  | "showFormCommuneField"
  | "showFormCustomerAddress"
  | "showFormPickupWarning"
  | "showFormTimer";

export interface SectionChildToggle {
  key: SectionChildToggleKey;
  labelAr: string;
  /** When set, the toggle reads/writes this key on CodFormCustomizationConfig instead of the layout config. */
  codKey?: keyof CodFormCustomizationConfig;
}

export const SECTION_ICONS: Record<ProductPageSectionId, LucideIcon> = {
  title: Heading,
  subtitle: Tag,
  gallery: Image,
  orderForm: ShoppingCart,
  description: FileText,
  features: ListChecks,
  specs: Table,
  promoBanner: Megaphone,
  benefits: ShieldCheck,
  reviews: Star,
  faq: HelpCircle,
  relatedProducts: Package,
};

export const SECTION_CHILD_TOGGLES: Partial<Record<ProductPageSectionId, readonly SectionChildToggle[]>> = {
  title: [
    { key: "showTitleBadge", labelAr: "شارة العرض" },
    { key: "showTitleRating", labelAr: "تقييم الزبائن والنجوم" },
    { key: "showTitleSubtitle", labelAr: "الوصف الفرعي" },
    { key: "showTitlePriceBox", labelAr: "بطاقة السعر والتوصيل" },
    { key: "showTitleTrustStrip", labelAr: "بطاقتا المعاينة والتوصيل" },
    { key: "showTitleQuickCta", labelAr: "زر «اطلب الآن»" },
  ],
  orderForm: [
    { key: "showFormHeader", labelAr: "رأس النموذج (العنوان والشارة)", codKey: "showHeaderSection" },
    { key: "showFormSummary", labelAr: "ملخص السعر والمجموع", codKey: "showSummaryBox" },
    { key: "showFormPriceComparison", labelAr: "مقارنة السعر السابق", codKey: "showOriginalPriceComparison" },
    { key: "showFormSavingsBadge", labelAr: "شارة التوفير", codKey: "showSavingsBadge" },
    { key: "showFormReassurance", labelAr: "نص الطمأنة أسفل الزر", codKey: "showReassuranceNote" },
    { key: "showFormCommuneField", labelAr: "حقل البلدية أو المدينة", codKey: "showCommuneField" },
    { key: "showFormDeliveryChoice", labelAr: "خيار التوصيل (منزل/مكتب)", codKey: "showDeliveryChoice" },
    { key: "showFormCustomerAddress", labelAr: "حقل عنوان التوصيل", codKey: "showCustomerAddress" },
    { key: "showFormPickupWarning", labelAr: "تنبيه عدم وجود مكتب استلام", codKey: "showPickupOfficeWarning" },
    { key: "showFormTimer", labelAr: "عدّاد ندرة العرض", codKey: "showOfferTimer" },
    { key: "showCommuneOfficeNotice", labelAr: "إشعار مكتب الاستلام" },
  ],
};
