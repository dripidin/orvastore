"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isTeamNavActive } from "@/app/confirm-desk/_data/nav";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import type { NavGroup } from "@/navigation/sidebar/sidebar-items";

export function ConfirmDeskNav({ items }: { items: readonly NavGroup[]; enabled?: boolean }) {
  const pathname = usePathname();

  return (
    <>
      {items.map((group) => (
        <SidebarGroup key={group.id}>
          {group.label ? (
            <SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">
              {group.label}
            </SidebarGroupLabel>
          ) : null}
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) => {
                if ("subItems" in item && item.subItems) return null;
                const Icon = item.icon;
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      render={<Link prefetch={false} href={item.url} />}
                      tooltip={item.title}
                      isActive={isTeamNavActive(pathname, item.url)}
                      aria-current={isTeamNavActive(pathname, item.url) ? "page" : undefined}
                      className="min-h-11 md:min-h-9 group-data-[collapsible=icon]:min-h-8"
                    >
                      {Icon ? <Icon /> : null}
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}
