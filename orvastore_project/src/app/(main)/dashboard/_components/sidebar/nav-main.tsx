"use client";

import * as React from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { ChevronRight, MailIcon, PackagePlus, PlusCircleIcon, ShoppingBag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RAINBOW_BUTTON_CLASS } from "@/components/ui/rainbow-button";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useSpamQueueCount } from "@/hooks/use-spam-queue-count";
import { useTeamChatUnreadCount } from "@/hooks/use-team-chat-inbox";
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { orvaFetch } from "@/lib/orva-api";
import { requestTeamChatBrowserPermission } from "@/lib/team/team-chat-notify";
import { cn } from "@/lib/utils";
import type {
  NavBadge,
  NavGroup,
  NavMainItem,
  NavMainLinkItem,
  NavMainParentItem,
} from "@/navigation/sidebar/sidebar-items";

import { QuickOrderDialog } from "../quick-order-dialog";

interface NavMainProps {
  readonly items: readonly NavGroup[];
}

interface NavItemProps {
  readonly item: NavMainItem;
  readonly isItemActive: (item: NavMainItem) => boolean;
  readonly isSubItemActive: (url: string) => boolean;
  readonly isSubmenuOpen: (item: NavMainParentItem) => boolean;
  readonly chatUnread: number;
  readonly spamCount: number;
}

interface NavLinkItemProps {
  readonly item: NavMainLinkItem;
  readonly isActive: boolean;
  readonly showIconFallback: boolean;
  readonly liveUnread?: number;
  readonly spamCount?: number;
}

interface NavLinkIconProps {
  readonly item: NavMainLinkItem;
  readonly showFallback: boolean;
}

interface NavDropdownItemProps {
  readonly item: NavMainParentItem;
  readonly isActive: boolean;
  readonly isSubItemActive: (url: string) => boolean;
}

interface NavCollapsibleItemProps {
  readonly item: NavMainParentItem;
  readonly isActive: boolean;
  readonly defaultOpen: boolean;
  readonly isSubItemActive: (url: string) => boolean;
}

function CollapsedIconFallback({ title }: { title: string }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-xs font-medium text-[10px] outline">
      {title.slice(0, 1)}
    </span>
  );
}

function hasSubItems(item: NavMainItem): item is NavMainParentItem {
  return Boolean(item.subItems?.length);
}

/** Unread customer product requests, refreshed every minute and cleared when the inbox is opened. */
function useUnreadRequests(): number {
  const [unread, setUnread] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    const load = () =>
      orvaFetch("/api/product-requests?count=1", { credentials: "same-origin", cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (active && d?.success) setUnread(Number(d.unread) || 0);
        })
        .catch(() => undefined);
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    const clear = () => setUnread(0);
    window.addEventListener("orva:requests-read", clear);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener("orva:requests-read", clear);
    };
  }, []);
  return unread;
}

export function NavMain({ items }: NavMainProps) {
  const path = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const unread = useUnreadRequests();
  const chatUnread = useTeamChatUnreadCount();
  const spamCount = useSpamQueueCount();
  const [quickOrderOpen, setQuickOrderOpen] = React.useState(false);

  React.useEffect(() => {
    const onQuickOrder = () => setQuickOrderOpen(true);
    window.addEventListener("orva:quick-order", onQuickOrder);
    return () => window.removeEventListener("orva:quick-order", onQuickOrder);
  }, []);

  const matchesUrl = (targetUrl: string) => {
    const [targetPath, targetQuery] = targetUrl.split("?");
    if (targetQuery) {
      const targetParams = new URLSearchParams(targetQuery);
      const targetTab = targetParams.get("tab");
      const targetGw = targetParams.get("gw");
      if (targetTab) {
        return path === targetPath && searchParams.get("tab") === targetTab;
      }
      if (targetGw) {
        return path === targetPath && searchParams.get("gw") === targetGw;
      }
    }
    if (targetPath === "/dashboard/settings") {
      return path === targetPath && searchParams.get("tab") !== "theme";
    }
    return path === targetPath;
  };

  const isItemActive = (item: NavMainItem) => {
    if (hasSubItems(item)) {
      return item.subItems.some((sub) => path.startsWith(sub.url));
    }

    return matchesUrl(item.url);
  };

  const isSubItemActive = (url: string) => {
    return path === url;
  };

  const isSubmenuOpen = (item: NavMainParentItem) => {
    return item.subItems.some((sub) => path.startsWith(sub.url));
  };

  return (
    <>
      <SidebarGroup>
        <SidebarGroupContent className="flex flex-col gap-2">
          <SidebarMenu>
            <SidebarMenuItem className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <SidebarMenuButton
                      tooltip="إنشاء سريع"
                      className="h-auto min-h-11 min-w-8 rounded-lg bg-primary px-2.5 text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground md:min-h-9"
                    />
                  }
                >
                  <PlusCircleIcon />
                  <span>إنشاء سريع</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => setQuickOrderOpen(true)} className="cursor-pointer gap-2">
                      <ShoppingBag className="size-4 text-primary" />
                      <span>طلبية جديدة</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        path.replace(/\/$/, "") === "/dashboard/products"
                          ? window.dispatchEvent(new CustomEvent("orva:new-product"))
                          : router.push("/dashboard/products?create=1")
                      }
                      className="cursor-pointer gap-2"
                    >
                      <PackagePlus className="size-4 text-primary" />
                      <span>منتج جديد</span>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                size="icon"
                className="relative h-11 w-11 shrink-0 group-data-[collapsible=icon]:hidden md:h-9 md:w-9"
                variant="outline"
                render={<Link prefetch={false} href="/dashboard/requests" />}
                title="طلبات المنتجات من الزبائن"
              >
                <MailIcon />
                {unread > 0 && (
                  <span className="absolute -top-1.5 -end-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-red-700 px-1 font-bold text-[10px] text-white tabular-nums">
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
                <span className="sr-only">طلبات الزبائن ({unread} جديدة)</span>
              </Button>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      <QuickOrderDialog open={quickOrderOpen} onOpenChange={setQuickOrderOpen} />
      {items.map((group) => (
        <SidebarGroup key={group.id}>
          {group.label && (
            <SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">
              {group.label}
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) => (
                <NavItem
                  key={item.id}
                  item={item}
                  isItemActive={isItemActive}
                  isSubItemActive={isSubItemActive}
                  isSubmenuOpen={isSubmenuOpen}
                  chatUnread={chatUnread}
                  spamCount={spamCount}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}

function NavItem({ item, isItemActive, isSubItemActive, isSubmenuOpen, chatUnread, spamCount }: NavItemProps) {
  const { state, isMobile } = useSidebar();
  const isCollapsedDesktop = state === "collapsed" && !isMobile;
  const liveUnread = item.id === "confirm-team" ? chatUnread : 0;
  const liveSpam = item.id === "spams" ? spamCount : 0;

  if (!hasSubItems(item)) {
    return (
      <NavLinkItem
        item={item}
        isActive={isItemActive(item)}
        showIconFallback={isCollapsedDesktop}
        liveUnread={liveUnread}
        spamCount={liveSpam}
      />
    );
  }

  if (isCollapsedDesktop) {
    return <NavDropdownItem item={item} isActive={isItemActive(item)} isSubItemActive={isSubItemActive} />;
  }

  return (
    <NavCollapsibleItem
      item={item}
      isActive={isItemActive(item)}
      defaultOpen={isSubmenuOpen(item)}
      isSubItemActive={isSubItemActive}
    />
  );
}

function NavLinkItem({ item, isActive, showIconFallback, liveUnread = 0, spamCount = 0 }: NavLinkItemProps) {
  const href = item.id === "confirm-team" && liveUnread > 0 ? "/dashboard/confirm?chat=1" : item.url;
  const hasTrailingBadge = liveUnread > 0 || spamCount > 0 || Boolean(item.badge);
  const isTemporalGateways = item.id === "gateways";

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        className={cn(
          "min-h-11 md:min-h-9",
          hasTrailingBadge && "pe-14",
          isTemporalGateways &&
            cn(
              RAINBOW_BUTTON_CLASS,
              "h-auto min-h-11 w-full justify-start rounded-lg px-2.5 py-2 shadow-sm md:min-h-9 md:py-1.5 [&>span]:relative [&>span]:z-10 [&>svg]:relative [&>svg]:z-10",
            ),
        )}
        render={
          <Link
            prefetch={false}
            href={href}
            target={item.newTab ? "_blank" : undefined}
            rel={item.newTab ? "noreferrer" : undefined}
            onClick={() => {
              if (item.id === "confirm-team") requestTeamChatBrowserPermission();
            }}
          />
        }
        aria-disabled={item.disabled}
        tooltip={item.title}
        isActive={isActive}
      >
        <NavLinkIcon item={item} showFallback={showIconFallback} />
        <span className={cn(isTemporalGateways && "font-semibold")}>{item.title}</span>
      </SidebarMenuButton>
      {liveUnread > 0 ? (
        <SidebarMenuBadge className="z-10 rounded-sm border border-red-800/40 bg-red-700 font-bold text-[10px] text-white">
          {liveUnread > 99 ? "99+" : liveUnread}
        </SidebarMenuBadge>
      ) : spamCount > 0 ? (
        <SidebarMenuBadge className="z-10 rounded-sm border border-red-800/40 bg-red-700 font-bold text-[10px] text-white">
          {spamCount > 99 ? "99+" : spamCount}
        </SidebarMenuBadge>
      ) : (
        <NavItemBadge badge={item.badge} onTemporalBg={isTemporalGateways} />
      )}
    </SidebarMenuItem>
  );
}

function NavLinkIcon({ item, showFallback }: NavLinkIconProps) {
  const Icon = item.icon;

  if (Icon) {
    return <Icon />;
  }

  if (showFallback) {
    return <CollapsedIconFallback title={item.title} />;
  }

  return null;
}

function NavDropdownItem({ item, isActive, isSubItemActive }: NavDropdownItemProps) {
  const Icon = item.icon;
  const { dir } = useAdminLocale();

  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SidebarMenuButton
              className="min-h-11 md:min-h-9"
              tooltip={item.title}
              isActive={isActive}
              disabled={item.disabled}
            />
          }
        >
          {Icon ? <Icon /> : <CollapsedIconFallback title={item.title} />}
          <span>{item.title}</span>
        </DropdownMenuTrigger>

        <DropdownMenuContent side={dir === "rtl" ? "left" : "right"} align="start" sideOffset={12} className="w-48">
          <DropdownMenuGroup>
            {item.subItems.map((subItem) => {
              const SubIcon = subItem.icon;

              return (
                <DropdownMenuItem
                  key={subItem.id}
                  render={
                    <Link
                      prefetch={false}
                      href={subItem.url}
                      target={subItem.newTab ? "_blank" : undefined}
                      rel={subItem.newTab ? "noreferrer" : undefined}
                      aria-current={isSubItemActive(subItem.url) ? "page" : undefined}
                      className="flex items-center gap-2"
                    />
                  }
                  disabled={subItem.disabled}
                >
                  {SubIcon && <SubIcon />}
                  <span>{subItem.title}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

function NavCollapsibleItem({ item, isActive, defaultOpen, isSubItemActive }: NavCollapsibleItemProps) {
  const Icon = item.icon;

  return (
    <Collapsible
      render={<li data-slot="sidebar-menu-item" data-sidebar="menu-item" className="group/menu-item relative" />}
      defaultOpen={defaultOpen}
      className="group/collapsible"
    >
      <CollapsibleTrigger
        render={
          <SidebarMenuButton
            className="min-h-11 md:min-h-9"
            tooltip={item.title}
            isActive={isActive}
            disabled={item.disabled}
          />
        }
      >
        {Icon && <Icon />}
        <span>{item.title}</span>
        <ChevronRight className="ms-auto transition-transform duration-200 group-data-panel-open/menu-button:rotate-90 rtl:rotate-180 rtl:group-data-panel-open/menu-button:rotate-90" />
      </CollapsibleTrigger>
      <NavItemBadge badge={item.badge} />

      <CollapsibleContent>
        <SidebarMenuSub>
          {item.subItems.map((subItem) => {
            const SubIcon = subItem.icon;

            return (
              <SidebarMenuSubItem key={subItem.id}>
                <SidebarMenuSubButton
                  className="min-h-11 md:min-h-9"
                  render={
                    <Link
                      prefetch={false}
                      href={subItem.url}
                      target={subItem.newTab ? "_blank" : undefined}
                      rel={subItem.newTab ? "noreferrer" : undefined}
                    />
                  }
                  aria-disabled={subItem.disabled}
                  isActive={isSubItemActive(subItem.url)}
                >
                  {SubIcon && <SubIcon />}
                  <span>{subItem.title}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

function NavItemBadge({ badge, onTemporalBg = false }: { badge?: NavBadge; onTemporalBg?: boolean }) {
  if (!badge) {
    return null;
  }

  return (
    <SidebarMenuBadge
      className={cn(
        "z-10 rounded-sm border backdrop-blur-xs",
        badge === "new" &&
          (onTemporalBg
            ? "border-white/25 bg-white/15 text-white! peer-hover/menu-button:text-white! peer-data-active/menu-button:text-white! dark:border-zinc-950/20 dark:bg-zinc-950/10 dark:text-zinc-950! dark:peer-hover/menu-button:text-zinc-950! dark:peer-data-active/menu-button:text-zinc-950!"
            : "border-success/25 bg-success/10 text-success-foreground peer-hover/menu-button:text-success-foreground peer-data-active/menu-button:text-success-foreground dark:text-success"),
        badge === "soon" && "border-border text-muted-foreground",
      )}
    >
      {badge === "new" ? "جديد" : "قريباً"}
    </SidebarMenuBadge>
  );
}
