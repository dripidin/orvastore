"use client";

import type { ComponentProps } from "react";

import Link from "next/link";

import { TEAM_SIGNED_IN_NAV, TEAM_SIGNED_OUT_NAV } from "@/app/confirm-desk/_data/nav";
import { ORVA_TEAM_NAME } from "@/app/confirm-desk/_data/seo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";

import { ConfirmDeskNav } from "./confirm-desk-nav";
import { ConfirmDeskNavUser } from "./confirm-desk-nav-user";
import { useConfirmDeskSession } from "./confirm-desk-session";

export function ConfirmDeskSidebar(props: ComponentProps<typeof Sidebar>) {
  const { state } = useConfirmDeskSession();
  const items = state === "signed-in" ? TEAM_SIGNED_IN_NAV : TEAM_SIGNED_OUT_NAV;
  const homeHref = state === "signed-in" ? "/confirm-desk" : "/confirm-desk/login";

  return (
    <Sidebar side="right" variant="inset" collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link prefetch={false} href={homeHref} />}
              aria-label={ORVA_TEAM_NAME}
              className="min-h-11 md:min-h-9 group-data-[collapsible=icon]:min-h-8"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={OFFICIAL_STORE_LOGO_URL}
                alt=""
                width={24}
                height={24}
                className="size-6 shrink-0 rounded-full object-contain"
              />
              <span className="font-semibold text-base">{ORVA_TEAM_NAME}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <ConfirmDeskNav items={items} enabled={state === "signed-in"} />
      </SidebarContent>
      <SidebarFooter>
        <ConfirmDeskNavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
