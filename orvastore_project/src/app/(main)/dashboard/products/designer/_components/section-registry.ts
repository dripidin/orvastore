/**
 * ORVA Store Page Builder — Section Registry
 *
 * Maps each ProductPageSectionId to its DesignerNodeType, Arabic label, icon name, and metadata.
 */

import type { ProductPageSectionId, SectionDescriptor } from "@/lib/repository/layout-types";

import type { DesignerNodeType, SectionRegistryEntry } from "./types";

export const SECTION_REGISTRY: Record<ProductPageSectionId, SectionRegistryEntry> = {
  title: {
    type: "section_title",
    sectionId: "title",
    labelAr: "عنوان المنتج الرئيسي",
    descriptionAr: "الاسم الرسمي للباقة أو المنتج وسعر البيع البارز",
    icon: "Heading",
    isEssential: false,
    defaultVisible: true,
  },
  subtitle: {
    type: "section_subtitle",
    sectionId: "subtitle",
    labelAr: "الشارة والوصف الفرعي",
    descriptionAr: "شارة الباقة والتعريف الموجز لمحتوى العرض",
    icon: "Tag",
    isEssential: false,
    defaultVisible: true,
  },
  gallery: {
    type: "section_gallery",
    sectionId: "gallery",
    labelAr: "معرض الصور وصورة الغلاف",
    descriptionAr: "الصورة الرئيسية ومعرض الصور التوضيحية للسلعة",
    icon: "Image",
    isEssential: false,
    defaultVisible: true,
  },
  orderForm: {
    type: "section_order_form",
    sectionId: "orderForm",
    labelAr: "نموذج الطلب السريع",
    descriptionAr: "إستمارة تأكيد الطلب السريع مع اختيار الولاية والبلدية",
    icon: "ShoppingCart",
    isEssential: true,
    defaultVisible: true,
  },
  description: {
    type: "section_description",
    sectionId: "description",
    labelAr: "الوصف التفصيلي للمنتج",
    descriptionAr: "شرح كامل لمحتويات الباقة وطريقة الاستخدام",
    icon: "FileText",
    isEssential: false,
    defaultVisible: true,
  },
  features: {
    type: "section_features",
    sectionId: "features",
    labelAr: "قائمة المميزات والقطع المرفقة",
    descriptionAr: "تفصيل الأدوات أو الملحقات برؤوس نقاط وأيقونات توضيحية",
    icon: "ListChecks",
    isEssential: false,
    defaultVisible: true,
  },
  specs: {
    type: "section_specs",
    sectionId: "specs",
    labelAr: "جدول المواصفات المخصّص",
    descriptionAr: "عرض الحقول والخصائص الفنية للمنتج في جدول مرتب",
    icon: "Table",
    isEssential: false,
    defaultVisible: true,
  },
  promoBanner: {
    type: "section_promo_banner",
    sectionId: "promoBanner",
    labelAr: "بلوكات العرض وصور الهبوط",
    descriptionAr: "إدراج صور بانر إعلانية طويلة أو عدّاد ندرة العرض",
    icon: "Megaphone",
    isEssential: false,
    defaultVisible: true,
  },
  benefits: {
    type: "section_benefits",
    sectionId: "benefits",
    labelAr: "بطاقات الضمان ومزايا الشراء",
    descriptionAr: "حق المعاينة قبل الدفع، التوصيل السريع والدفع عند الاستلام",
    icon: "ShieldCheck",
    isEssential: false,
    defaultVisible: true,
  },
  reviews: {
    type: "section_reviews",
    sectionId: "reviews",
    labelAr: "آراء وتقييمات الزبائن",
    descriptionAr: "شهادات العملاء الموثوقة لكل منتج",
    icon: "Star",
    isEssential: false,
    defaultVisible: true,
  },
  faq: {
    type: "section_faq",
    sectionId: "faq",
    labelAr: "الأسئلة الشائعة للمنتج",
    descriptionAr: "إجابات سريعة حول الاستخدام والضمان والتوصيل",
    icon: "HelpCircle",
    isEssential: false,
    defaultVisible: true,
  },
  relatedProducts: {
    type: "section_related_products",
    sectionId: "relatedProducts",
    labelAr: "المنتجات المقترحة",
    descriptionAr: "عرض الباقات البديلة أو الملحقات الإضافية",
    icon: "Package",
    isEssential: false,
    defaultVisible: true,
  },
};

export const SECTION_TYPE_TO_ID: Record<DesignerNodeType, ProductPageSectionId> = {
  section_title: "title",
  section_subtitle: "subtitle",
  section_gallery: "gallery",
  section_order_form: "orderForm",
  section_description: "description",
  section_features: "features",
  section_specs: "specs",
  section_promo_banner: "promoBanner",
  section_benefits: "benefits",
  section_reviews: "reviews",
  section_faq: "faq",
  section_related_products: "relatedProducts",
};

export const SECTION_ID_TO_TYPE: Record<ProductPageSectionId, DesignerNodeType> = {
  title: "section_title",
  subtitle: "section_subtitle",
  gallery: "section_gallery",
  orderForm: "section_order_form",
  description: "section_description",
  features: "section_features",
  specs: "section_specs",
  promoBanner: "section_promo_banner",
  benefits: "section_benefits",
  reviews: "section_reviews",
  faq: "section_faq",
  relatedProducts: "section_related_products",
};

export function getSectionRegistry(sectionId: ProductPageSectionId): SectionRegistryEntry {
  return SECTION_REGISTRY[sectionId];
}

export function getSectionByType(nodeType: DesignerNodeType): SectionRegistryEntry | undefined {
  const sectionId = SECTION_TYPE_TO_ID[nodeType];
  return sectionId ? SECTION_REGISTRY[sectionId] : undefined;
}
