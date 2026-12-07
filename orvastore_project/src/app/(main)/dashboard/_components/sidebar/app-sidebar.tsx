"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { useShallow } from "zustand/react/shallow";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { APP_CONFIG } from "@/config/app-config";
import { normalizeStoreLogoUrl, OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";
import { sidebarItems } from "@/navigation/sidebar/sidebar-items";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { NavMain } from "./nav-main";
import { NavUser } from "./nav-user";
import { SupportCard } from "./support-card";

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { sidebarVariant, sidebarCollapsible, isSynced } = usePreferencesStore(
    useShallow((s) => ({
      sidebarVariant: s.values.sidebar_variant,
      sidebarCollapsible: s.values.sidebar_collapsible,
      isSynced: s.isSynced,
    })),
  );

  const [brandName, setBrandName] = useState(APP_CONFIG.name);
  const [logoUrl, setLogoUrl] = useState(OFFICIAL_STORE_LOGO_URL);
  useEffect(() => {
    fetch("/api/store-branding")
      .then((r) => r.json())
      .then((data: { brandName?: string; logoUrl?: string }) => {
        if (data.brandName) setBrandName(data.brandName);
        if (data.logoUrl) setLogoUrl(normalizeStoreLogoUrl(data.logoUrl));
      })
      .catch(() => undefined);
  }, []);

  const variant = isSynced ? sidebarVariant : props.variant;
  const collapsible = isSynced ? sidebarCollapsible : props.collapsible;

  return (
    <Sidebar {...props} variant={variant} collapsible={collapsible}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link prefetch={false} href="/dashboard/ecommerce" />}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoUrl}
                alt={`${brandName} Logo`}
                width={24}
                height={24}
                className="size-6 shrink-0 rounded-full object-contain"
              />
              <span className="font-semibold text-base">{brandName}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={sidebarItems} />
      </SidebarContent>
      <SidebarFooter>
        <SupportCard brandName={brandName} />
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
