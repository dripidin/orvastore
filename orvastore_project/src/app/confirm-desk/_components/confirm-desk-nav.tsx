"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isTeamNavActive } from "@/app/confirm-desk/_data/nav";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useSpamQueueCount } from "@/hooks/use-spam-queue-count";
import type { NavGroup } from "@/navigation/sidebar/sidebar-items";

export function ConfirmDeskNav({ items, enabled = true }: { items: readonly NavGroup[]; enabled?: boolean }) {
  const pathname = usePathname();
  const spamCount = useSpamQueueCount(enabled);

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
                    >
                      {Icon ? <Icon /> : null}
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                    {item.id === "spams" && spamCount > 0 ? (
                      <SidebarMenuBadge className="rounded-sm border border-destructive/40 bg-destructive text-[10px] text-destructive-foreground">
                        {spamCount > 99 ? "99+" : spamCount}
                      </SidebarMenuBadge>
                    ) : null}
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
