import {
  Boxes,
  FolderTree,
  Forklift,
  Gauge,
  GitCompareArrows,
  Globe,
  Images,
  LayoutDashboard,
  LayoutTemplate,
  type LucideIcon,
  MapPin,
  Package,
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

/** Classic admin tools → Next.js routes (no demo/template fluff). */
export const sidebarItems: NavGroup[] = [
  {
    id: 1,
    label: "ORVA STORE",
    items: [
      {
        id: "overview",
        title: "Store Overview",
        url: "/dashboard/ecommerce",
        icon: LayoutDashboard,
      },
      {
        id: "orders",
        title: "Orders Management",
        url: "/dashboard/orders",
        icon: ShoppingBag,
      },
      {
        id: "confirm-team",
        title: "Confirmation Team",
        url: "/dashboard/confirm",
        icon: ShoppingBag,
      },
      {
        id: "spams",
        title: "Spams",
        url: "/dashboard/spams",
        icon: ShieldAlert,
        badge: "new",
      },
      {
        id: "reconciliation",
        title: "Orders Reconciliation",
        url: "/dashboard/reconciliation",
        icon: GitCompareArrows,
        badge: "new",
      },
      {
        id: "profitability",
        title: "Campaign Profitability",
        url: "/dashboard/profitability",
        icon: TrendingUp,
        badge: "new",
      },
      {
        id: "delivery-management",
        title: "Delivery & Tariffs (69 Wilayas)",
        url: "/dashboard/logistics",
        icon: Forklift,
      },
      {
        id: "analytics",
        title: "Analytics",
        url: "/dashboard/analytics",
        icon: Gauge,
      },
      {
        id: "settings",
        title: "Store Settings",
        url: "/dashboard/settings",
        icon: Settings2,
      },
    ],
  },
  {
    id: 2,
    label: "PRODUCT AND STOCK",
    items: [
      {
        id: "products",
        title: "Products & Inventory",
        url: "/dashboard/products",
        icon: Boxes,
      },
      {
        id: "categories",
        title: "Categories",
        url: "/dashboard/categories",
        icon: FolderTree,
        badge: "new",
      },
      {
        id: "media-library",
        title: "Media Library",
        url: "/dashboard/media",
        icon: Images,
      },
      {
        id: "top-products",
        title: "Top Products",
        url: "/dashboard/top-products",
        icon: Package,
      },
      {
        id: "product-designer",
        title: "Product Page Designer",
        url: "/dashboard/products/designer",
        icon: LayoutTemplate,
      },
      {
        id: "product-demand",
        title: "Demand by Wilaya",
        url: "/dashboard/products/demand/",
        icon: MapPin,
      },
      {
        id: "store-pages-sitemap",
        title: "Store Pages & Sitemap",
        url: "/dashboard/products/pages/",
        icon: Globe,
      },
    ],
  },
];
