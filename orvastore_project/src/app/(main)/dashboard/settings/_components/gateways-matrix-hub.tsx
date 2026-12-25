"use client";

import type { ReactNode } from "react";
import * as React from "react";

import { ArrowRight, Bot, Cable, Globe, LayoutGrid, MessageSquare, Search, Truck, Webhook } from "lucide-react";

import { IntegrationBeam } from "@/components/affectui/integration-beam";
import {
  FeatureIconTile,
  type GatewayHealthState,
  GatewayStatusBadge,
} from "@/components/dashboard/expressive-status-icon";
import { ThemedSpecularButton } from "@/components/reactbits/themed-specular-button";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type GatewayId,
  resolveGatewayIdFromQuery as resolveGatewayIdFromQueryShared,
} from "@/lib/navigation/gateways";
import { cn } from "@/lib/utils";

export type { GatewayId };
export const resolveGatewayIdFromQuery = resolveGatewayIdFromQueryShared;

export interface GatewayCardItem {
  id: GatewayId;
  title: string;
  subtitle: string;
  metaLabel?: string;
  icon: typeof Truck;
  tone: "primary" | "success" | "warning" | "info" | "destructive" | "neutral";
  state: GatewayHealthState;
  statusLabel?: string;
}

interface GatewaysMatrixHubProps {
  gateways: GatewayCardItem[];
  activeGateway: GatewayId | null;
  onOpenGateway: (id: GatewayId | null) => void;
  renderGatewayBody: (id: GatewayId) => ReactNode;
}

export function GatewaysMatrixHub({
  gateways,
  activeGateway,
  onOpenGateway,
  renderGatewayBody,
}: GatewaysMatrixHubProps) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const selected = gateways.find((g) => g.id === activeGateway) ?? null;

  const filteredGateways = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return gateways;
    return gateways.filter(
      (gw) =>
        gw.title.toLowerCase().includes(q) ||
        gw.subtitle.toLowerCase().includes(q) ||
        (gw.metaLabel?.toLowerCase().includes(q) ?? false) ||
        gw.id.toLowerCase().includes(q),
    );
  }, [gateways, searchQuery]);

  if (selected) {
    return (
      <div className="flex flex-col gap-4" dir="rtl">
        {/* شريط علوي مختصر للتبديل بين البوابات على الشاشات الصغيرة */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenGateway(null)}
            className="shrink-0 gap-1.5"
          >
            <LayoutGrid className="size-3.5" />
            <span>كل البوابات</span>
          </Button>
          {gateways.map((gw) => {
            const Icon = gw.icon;
            const isActive = gw.id === selected.id;
            return (
              <Button
                key={gw.id}
                type="button"
                size="sm"
                variant={isActive ? "default" : "outline"}
                onClick={() => onOpenGateway(gw.id)}
                className="shrink-0 gap-1.5"
              >
                <Icon className="size-3.5" />
                <span>{gw.title}</span>
              </Button>
            );
          })}
        </div>

        {/* تقسيم سطح المكتب: شريط تنقل جانبي 260px + مساحة ضبط كاملة غير محصورة */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
          <aside className="hidden lg:sticky lg:top-20 lg:block">
            <Frame spacing="xs" className="w-full">
              <FramePanel className="space-y-3 bg-card/85 p-3 backdrop-blur-md">
                <ThemedSpecularButton
                  type="button"
                  size="sm"
                  radius={12}
                  tone="accent"
                  onClick={() => onOpenGateway(null)}
                  className="w-full justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <ArrowRight className="size-3.5" />
                    <span>كل البوابات</span>
                  </span>
                  <ReuiBadge variant="outline" size="xs">
                    {gateways.length}
                  </ReuiBadge>
                </ThemedSpecularButton>

                <div className="flex flex-col gap-1.5 border-t pt-2.5" role="tablist" aria-label="قائمة البوابات">
                  {gateways.map((gw) => {
                    const isActive = gw.id === selected.id;
                    return (
                      <button
                        key={gw.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onOpenGateway(gw.id)}
                        className={cn(
                          "group flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-start transition-colors",
                          isActive
                            ? "border-primary/40 bg-primary/8 text-foreground shadow-xs"
                            : "border-transparent hover:border-border hover:bg-muted/50",
                        )}
                      >
                        <FeatureIconTile icon={gw.icon} tone={gw.tone} size="sm" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate font-semibold text-foreground text-xs">{gw.title}</span>
                          </div>
                          <GatewayStatusBadge state={gw.state} label={gw.statusLabel} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </FramePanel>
            </Frame>
          </aside>

          {/* مساحة العمل الكاملة للبوابة النشطة */}
          <div className="min-w-0 flex-1 space-y-3 sm:space-y-4">
            <Frame spacing="xs">
              <FramePanel className="flex flex-row items-center justify-between gap-2.5 bg-card/85 px-3 py-2.5 backdrop-blur-md sm:px-4 sm:py-3">
                <div className="flex min-w-0 items-center gap-2.5 sm:items-start sm:gap-3">
                  <FeatureIconTile icon={selected.icon} tone={selected.tone} size="sm" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <h2 className="truncate font-semibold text-foreground text-sm tracking-tight sm:text-base">
                        {selected.title}
                      </h2>
                      <GatewayStatusBadge state={selected.state} label={selected.statusLabel} />
                      {selected.metaLabel ? (
                        <ReuiBadge variant="outline" size="xs" className="hidden sm:inline-flex">
                          {selected.metaLabel}
                        </ReuiBadge>
                      ) : null}
                    </div>
                    <p className="hidden text-muted-foreground text-xs leading-relaxed sm:block">{selected.subtitle}</p>
                  </div>
                </div>
                <ThemedSpecularButton
                  type="button"
                  size="sm"
                  radius={12}
                  tone="default"
                  onClick={() => onOpenGateway(null)}
                  className="shrink-0 gap-1.5 px-2.5 py-1.5 text-xs sm:px-3 sm:py-2"
                >
                  <LayoutGrid className="size-3.5" />
                  <span className="hidden sm:inline">كل البوابات</span>
                </ThemedSpecularButton>
              </FramePanel>
            </Frame>

            <div className="min-w-0">{renderGatewayBody(selected.id)}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" dir="rtl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <ReuiBadge variant="primary-light" size="lg" className="gap-1.5">
            <Cable className="size-3" />
            <span>بوابات المنصة والربط المباشر</span>
          </ReuiBadge>
          <span className="text-muted-foreground text-xs">{gateways.length} بوابات مستقلة</span>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 size-3.5 text-muted-foreground" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم البوابة أو الخدمة..."
            className="h-8 ps-8 text-xs"
            aria-label="ابحث باسم البوابة"
          />
        </div>
      </div>

      {/* مخطط الترابط البصري للبوابات (مخفي على الهاتف لتقليص التمرير) */}
      <div className="hidden md:block">
        <IntegrationBeam
          className="w-full"
          label="خريطة ارتباط المتجر بالبوابات النشطة"
          center={{ name: "المتجر", logo: <LayoutGrid className="size-4" /> }}
          left={[
            { name: "واتساب", logo: <MessageSquare className="size-4" /> },
            { name: "تيليجرام", logo: <MessageSquare className="size-4" /> },
            { name: "Meta & TikTok", logo: <Globe className="size-4" /> },
          ]}
          right={[
            { name: "الشحن 69", logo: <Truck className="size-4" /> },
            { name: "الذكاء الاصطناعي", logo: <Bot className="size-4" /> },
            { name: "Webhooks", logo: <Webhook className="size-4" /> },
          ]}
        />
      </div>

      {filteredGateways.length === 0 ? (
        <Frame spacing="sm">
          <FramePanel className="bg-card/85 py-10 text-center text-muted-foreground text-sm backdrop-blur-md">
            لا توجد بوابة مطابقة لبحثك «{searchQuery}».
          </FramePanel>
        </Frame>
      ) : (
        <Frame spacing="sm" className="w-full">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGateways.map((gw) => (
              <FramePanel
                key={gw.id}
                className="flex cursor-pointer flex-col justify-between gap-4 bg-card/85 backdrop-blur-md transition-colors hover:bg-card/95"
                onClick={() => onOpenGateway(gw.id)}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <FeatureIconTile icon={gw.icon} tone={gw.tone} size="default" />
                    <GatewayStatusBadge state={gw.state} label={gw.statusLabel} />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-base text-foreground tracking-tight">{gw.title}</h3>
                      {gw.metaLabel ? (
                        <ReuiBadge variant="outline" size="xs">
                          {gw.metaLabel}
                        </ReuiBadge>
                      ) : null}
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">{gw.subtitle}</p>
                  </div>
                </div>

                <ThemedSpecularButton
                  type="button"
                  size="sm"
                  radius={12}
                  tone="accent"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenGateway(gw.id);
                  }}
                  className="w-full justify-between px-3.5 py-2.5 text-xs"
                >
                  <span>فتح وضبط البوابة</span>
                  <ArrowRight className="size-3.5" />
                </ThemedSpecularButton>
              </FramePanel>
            ))}
          </div>
        </Frame>
      )}
    </div>
  );
}
