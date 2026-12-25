"use client";

import { Suspense, useEffect, useState } from "react";

import Image from "next/image";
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
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import { normalizeStoreLogoUrl, OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";
import { sidebarItems } from "@/navigation/sidebar/sidebar-items";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { NavMain } from "./nav-main";
import { NavUser } from "./nav-user";
import { OrvaAgentContextButton } from "./orva-agent-sidebar-button";

interface CachedBranding {
  brandName: string;
  logoUrl: string;
  fetchedAt: number;
}

const BRANDING_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedSidebarBranding: CachedBranding | null = null;
let inflightSidebarBranding: Promise<CachedBranding | null> | null = null;

async function loadSidebarBranding(force = false): Promise<CachedBranding | null> {
  if (!force && cachedSidebarBranding && Date.now() - cachedSidebarBranding.fetchedAt < BRANDING_CACHE_TTL_MS) {
    return cachedSidebarBranding;
  }
  if (!force && inflightSidebarBranding !== null) {
    return inflightSidebarBranding;
  }

  inflightSidebarBranding = fetch("/api/store-branding")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { brandName?: string; logoUrl?: string } | null) => {
      if (!data) return cachedSidebarBranding;
      const cleanBrand = typeof data.brandName === "string" && data.brandName.trim() ? data.brandName : APP_CONFIG.name;
      const next: CachedBranding = {
        brandName: cleanBrand,
        logoUrl: data.logoUrl ? normalizeStoreLogoUrl(data.logoUrl) : OFFICIAL_STORE_LOGO_URL,
        fetchedAt: Date.now(),
      };
      cachedSidebarBranding = next;
      return next;
    })
    .catch(() => cachedSidebarBranding)
    .finally(() => {
      inflightSidebarBranding = null;
    });

  return inflightSidebarBranding;
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { sidebarVariant, sidebarCollapsible, isSynced } = usePreferencesStore(
    useShallow((s) => ({
      sidebarVariant: s.values.sidebar_variant,
      sidebarCollapsible: s.values.sidebar_collapsible,
      isSynced: s.isSynced,
    })),
  );

  const [brandName, setBrandName] = useState(() => cachedSidebarBranding?.brandName ?? APP_CONFIG.name);
  const [logoUrl, setLogoUrl] = useState(() => cachedSidebarBranding?.logoUrl ?? OFFICIAL_STORE_LOGO_URL);

  useEffect(() => {
    let active = true;
    void loadSidebarBranding().then((branding) => {
      if (!active || !branding) return;
      setBrandName(branding.brandName);
      setLogoUrl(branding.logoUrl);
    });

    const handleBrandingUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ brandName?: string; logoUrl?: string } | undefined>).detail;
      if (detail && (detail.brandName || detail.logoUrl)) {
        setBrandName((prev) => {
          const nextName = detail.brandName || prev;
          setLogoUrl((prevLogo) => {
            const nextLogo = detail.logoUrl ? normalizeStoreLogoUrl(detail.logoUrl) : prevLogo;
            cachedSidebarBranding = {
              brandName: nextName,
              logoUrl: nextLogo,
              fetchedAt: Date.now(),
            };
            return nextLogo;
          });
          return nextName;
        });
        return;
      }
      cachedSidebarBranding = null;
      void loadSidebarBranding(true).then((branding) => {
        if (!active || !branding) return;
        setBrandName(branding.brandName);
        setLogoUrl(branding.logoUrl);
      });
    };

    window.addEventListener("orva:branding-updated", handleBrandingUpdated);
    return () => {
      active = false;
      window.removeEventListener("orva:branding-updated", handleBrandingUpdated);
    };
  }, []);

  const { dir } = useAdminLocale();
  const variant = isSynced ? sidebarVariant : props.variant;
  const collapsible = isSynced ? sidebarCollapsible : props.collapsible;
  const side = props.side ?? (dir === "rtl" ? "right" : "left");

  return (
    <Sidebar {...props} dir={dir} side={side} variant={variant} collapsible={collapsible}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link prefetch={false} href="/dashboard/ecommerce" />}>
              <Image
                src={logoUrl}
                alt={`${brandName} Logo`}
                width={24}
                height={24}
                sizes="24px"
                unoptimized={shouldUseUnoptimizedImage(logoUrl)}
                className="size-6 shrink-0 rounded-full object-contain"
              />
              <span className="font-semibold text-base">{brandName}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <Suspense fallback={null}>
          <NavMain items={sidebarItems} />
        </Suspense>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border/60">
        <OrvaAgentContextButton />
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
