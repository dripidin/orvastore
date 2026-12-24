"use client";

import * as React from "react";

import { usePathname, useRouter } from "next/navigation";

import {
  BarChart3,
  Bot,
  Cable,
  ExternalLink,
  LayoutTemplate,
  MessageSquare,
  PackagePlus,
  Palette,
  Search,
  ShoppingBag,
  Truck,
  Webhook,
} from "lucide-react";

import { Kbd } from "@/components/caliper/kbd";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import type { NavMainItem } from "@/navigation/sidebar/sidebar-items";
import { sidebarItems } from "@/navigation/sidebar/sidebar-items";

type SearchActionItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  url?: string;
  eventName?: string;
  icon?: NavMainItem["icon"];
  disabled?: boolean;
  newTab?: boolean;
};

const QUICK_ACTION_ITEMS: SearchActionItem[] = [
  {
    id: "act-quick-order",
    group: "إجراءات سريعة",
    label: "إضافة طلبية جديدة",
    hint: "نافذة سريعة",
    eventName: "orva:quick-order",
    icon: ShoppingBag,
  },
  {
    id: "act-new-product",
    group: "إجراءات سريعة",
    label: "إضافة منتج جديد",
    hint: "الكتالوج",
    url: "/dashboard/products?create=1",
    eventName: "orva:new-product",
    icon: PackagePlus,
  },
  {
    id: "act-open-gateways",
    group: "إجراءات سريعة",
    label: "فتح نافذة البوابات السريعة",
    hint: "معاينة فورية",
    eventName: "orva:open-gateways-window",
    icon: Cable,
  },
  {
    id: "act-open-spree",
    group: "إجراءات سريعة",
    label: "تخصيص قالب سبري (Spree)",
    hint: "المظهر والفورم",
    url: "/dashboard/settings?tab=theme",
    icon: Palette,
  },
  {
    id: "act-designer",
    group: "إجراءات سريعة",
    label: "فتح مصمم صفحات الهبوط",
    url: "/dashboard/products/designer",
    icon: LayoutTemplate,
  },
  {
    id: "act-live-store",
    group: "إجراءات سريعة",
    label: "زيارة المتجر المباشر",
    url: "/",
    newTab: true,
    icon: ExternalLink,
  },
];

const GATEWAY_ITEMS: SearchActionItem[] = [
  {
    id: "gw-whatsapp",
    group: "البوابات",
    label: "بوابة واتساب (wa.me & Cloud API)",
    url: "/dashboard/gateways?gw=whatsapp",
    icon: MessageSquare,
  },
  {
    id: "gw-telegram",
    group: "البوابات",
    label: "بوابة تيليجرام (إشعارات الطلبيات)",
    url: "/dashboard/gateways?gw=telegram",
    icon: MessageSquare,
  },
  {
    id: "gw-meta",
    group: "البوابات",
    label: "بوابة Meta (Pixel, CAPI & Ads)",
    url: "/dashboard/gateways?gw=meta",
    icon: BarChart3,
  },
  {
    id: "gw-tiktok",
    group: "البوابات",
    label: "بوابة TikTok (Pixel & Leads)",
    url: "/dashboard/gateways?gw=tiktok",
    icon: BarChart3,
  },
  {
    id: "gw-delivery",
    group: "البوابات",
    label: "بوابة الشحن والتوصيل (69 ولاية)",
    url: "/dashboard/gateways?gw=delivery",
    icon: Truck,
  },
  {
    id: "gw-ai",
    group: "البوابات",
    label: "بوابة الذكاء الاصطناعي واستوديو الصور",
    url: "/dashboard/gateways?gw=ai",
    icon: Bot,
  },
  {
    id: "gw-apps",
    group: "البوابات",
    label: "بوابة التطبيقات والربط الخارجي",
    url: "/dashboard/gateways?gw=apps",
    icon: Webhook,
  },
];

const SIDEBAR_SEARCH_ITEMS: SearchActionItem[] = sidebarItems.flatMap((group) =>
  group.items.flatMap((item) => {
    if (item.subItems) {
      return item.subItems.map((sub) => ({
        id: sub.id,
        group: group.label ?? "الصفحات",
        label: sub.title,
        url: sub.url,
        icon: sub.icon ?? item.icon,
        disabled: sub.disabled,
        newTab: sub.newTab,
      }));
    }
    return [
      {
        id: item.id,
        group: group.label ?? "الصفحات",
        label: item.title,
        url: item.url,
        icon: item.icon,
        disabled: item.disabled,
        newTab: item.newTab,
      },
    ];
  }),
);

const ALL_COMMAND_ITEMS: SearchActionItem[] = [
  ...QUICK_ACTION_ITEMS,
  ...GATEWAY_ITEMS,
  ...SIDEBAR_SEARCH_ITEMS.filter((item) => !item.disabled && !item.url?.includes("coming-soon")),
];

function groupBy(items: SearchActionItem[]) {
  const groups = [...new Set(items.map((item) => item.group))];
  return groups.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  }));
}

export function SearchDialog() {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((key === "k" || key === "j") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const handleOpenChange = (value: boolean) => {
    setOpen(value);
    if (!value) setQuery("");
  };

  const handleSelect = (item: SearchActionItem) => {
    if (item.disabled) return;
    handleOpenChange(false);

    if (item.eventName === "orva:new-product") {
      if (pathname.replace(/\/$/, "") === "/dashboard/products") {
        window.dispatchEvent(new CustomEvent("orva:new-product"));
        return;
      }
    } else if (item.eventName && !item.url) {
      window.dispatchEvent(new CustomEvent(item.eventName));
      return;
    }

    if (!item.url) return;
    if (item.newTab) {
      window.open(item.url, "_blank", "noopener,noreferrer");
    } else {
      router.push(item.url);
    }
  };

  const renderGroups = (items: SearchActionItem[]) =>
    groupBy(items).map(({ group, items: groupItems }, index) => (
      <React.Fragment key={group}>
        {index > 0 && <CommandSeparator />}
        <CommandGroup heading={group}>
          {groupItems.map((item) => (
            <CommandItem
              disabled={item.disabled}
              key={`${group}-${item.id}`}
              value={`${item.group} ${item.label} ${item.hint ?? ""}`}
              onSelect={() => handleSelect(item)}
            >
              <span className="flex min-w-0 items-center gap-2">
                {item.icon && <item.icon className="size-4 text-muted-foreground" />}
                <span className="truncate">{item.label}</span>
              </span>
              {item.hint ? (
                <CommandShortcut className="ms-auto me-0 tracking-normal">{item.hint}</CommandShortcut>
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
      </React.Fragment>
    ));

  return (
    <>
      <Button
        onClick={() => handleOpenChange(true)}
        variant="outline"
        size="sm"
        className="h-8 gap-2 px-2.5 font-normal text-muted-foreground"
        aria-keyshortcuts="Meta+K Control+K"
      >
        <Search data-icon="inline-start" className="size-3.5" />
        <span className="hidden text-xs sm:inline">بحث واختصارات...</span>
        <Kbd keys="mod+k" size="sm" />
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={handleOpenChange}
        title="الأوامر والاختصارات"
        description="انتقل بسرعة إلى أي صفحة أو بوابة أو إجراء في متجر أورفا"
      >
        <Command dir="rtl">
          <CommandInput placeholder="ابحث عن صفحة، بوابة، أو إجراء سريع..." value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>لا توجد نتائج مطابقة.</CommandEmpty>
            {renderGroups(ALL_COMMAND_ITEMS)}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
