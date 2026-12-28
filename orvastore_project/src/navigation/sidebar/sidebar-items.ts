import {
  Boxes,
  Cable,
  FolderTree,
  Forklift,
  Gauge,
  GitCompareArrows,
  Globe,
  Headset,
  Images,
  LayoutDashboard,
  LayoutTemplate,
  type LucideIcon,
  Mail,
  MapPin,
  Package,
  Palette,
  Settings2,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";

export type NavBadge = "new" | "soon";

export interface NavSubItem {
  id: string;
  title: string;
  url: string;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}

interface NavItemBase {
  id: string;
  title: string;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}

export interface NavMainLinkItem extends NavItemBase {
  url: string;
  subItems?: never;
}

export interface NavMainParentItem extends NavItemBase {
  subItems: NavSubItem[];
}

export type NavMainItem = NavMainLinkItem | NavMainParentItem;

export interface NavGroup {
  id: number;
  label?: string;
  items: NavMainItem[];
}

/** روابط لوحة تحكم متجر أورفا بالعربية المختصرة الموحّدة */
export const sidebarItems: NavGroup[] = [
  {
    id: 1,
    label: "التشغيل اليومي",
    items: [
      {
        id: "overview",
        title: "الرئيسية",
        url: "/dashboard/ecommerce",
        icon: LayoutDashboard,
      },
      {
        id: "orders",
        title: "الطلبيات",
        url: "/dashboard/orders",
        icon: ShoppingBag,
      },
      {
        id: "confirm-team",
        title: "فريق التأكيد",
        url: "/dashboard/confirm",
        icon: Headset,
      },
      {
        id: "spams",
        title: "الطلبات المزعجة",
        url: "/dashboard/spams",
        icon: ShieldAlert,
      },
      {
        id: "reconciliation",
        title: "مطابقة الطرود",
        url: "/dashboard/reconciliation",
        icon: GitCompareArrows,
      },
      {
        id: "requests",
        title: "الرسائل والطلبات",
        url: "/dashboard/requests",
        icon: Mail,
      },
    ],
  },
  {
    id: 2,
    label: "المتجر والمظهر",
    items: [
      {
        id: "products",
        title: "المنتجات",
        url: "/dashboard/products",
        icon: Boxes,
      },
      {
        id: "categories",
        title: "التصنيفات",
        url: "/dashboard/categories",
        icon: FolderTree,
      },
      {
        id: "product-designer",
        title: "مصمم الهبوط",
        url: "/dashboard/products/designer",
        icon: LayoutTemplate,
      },
      {
        id: "spree-studio",
        title: "قالب سبري",
        url: "/dashboard/settings?tab=theme",
        icon: Palette,
        badge: "new",
      },
      {
        id: "media-library",
        title: "مكتبة الوسائط",
        url: "/dashboard/media",
        icon: Images,
      },
    ],
  },
  {
    id: 3,
    label: "النمو والتحليل",
    items: [
      {
        id: "profitability",
        title: "ربحية الإعلانات",
        url: "/dashboard/profitability",
        icon: TrendingUp,
      },
      {
        id: "analytics",
        title: "التحليلات",
        url: "/dashboard/analytics",
        icon: Gauge,
      },
      {
        id: "product-demand",
        title: "خريطة الطلب",
        url: "/dashboard/products/demand/",
        icon: MapPin,
      },
      {
        id: "top-products",
        title: "الأكثر مبيعاً",
        url: "/dashboard/top-products",
        icon: Package,
      },
    ],
  },
  {
    id: 4,
    label: "البوابات والإعدادات",
    items: [
      {
        id: "gateways",
        title: "البوابات الزمنية",
        url: "/dashboard/gateways",
        icon: Cable,
        badge: "new",
      },
      {
        id: "delivery-management",
        title: "الشحن والولايات",
        url: "/dashboard/logistics",
        icon: Forklift,
      },
      {
        id: "store-pages-sitemap",
        title: "صفحات المتجر",
        url: "/dashboard/products/pages/",
        icon: Globe,
      },
      {
        id: "settings",
        title: "إعدادات المتجر",
        url: "/dashboard/settings",
        icon: Settings2,
      },
    ],
  },
];
