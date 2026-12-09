"use client";

import type { ReactNode } from "react";

import { ArrowRight, Bot, Cable, Globe, LayoutGrid, MessageSquare, Sparkles, Truck, Webhook } from "lucide-react";

import { IntegrationBeam } from "@/components/affectui/integration-beam";
import {
  FeatureIconTile,
  type GatewayHealthState,
  GatewayStatusBadge,
} from "@/components/dashboard/expressive-status-icon";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type GatewayId = "delivery" | "analytics" | "notifications" | "gemini" | "apps";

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
  const selected = gateways.find((g) => g.id === activeGateway) ?? null;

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
          <aside className="hidden lg:block lg:sticky lg:top-20">
            <Frame spacing="xs" className="w-full">
              <FramePanel className="space-y-3 p-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenGateway(null)}
                  className="w-full justify-between gap-2"
                >
                  <span className="flex items-center gap-2">
                    <ArrowRight className="size-3.5" />
                    <span>كل البوابات</span>
                  </span>
                  <ReuiBadge variant="outline" size="xs">
                    {gateways.length}
                  </ReuiBadge>
                </Button>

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
                            <span className="truncate font-semibold text-xs text-foreground">{gw.title}</span>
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

          {/* مساحة العمل الكاملة للبوابة النشطة (دون تداخل Card داخل Frame) */}
          <div className="min-w-0 flex-1 space-y-4">
            <Frame spacing="xs">
              <FramePanel className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <FeatureIconTile icon={selected.icon} tone={selected.tone} size="default" />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-base text-foreground">{selected.title}</h2>
                      <GatewayStatusBadge state={selected.state} label={selected.statusLabel} />
                      {selected.metaLabel ? (
                        <ReuiBadge variant="outline" size="xs">
                          {selected.metaLabel}
                        </ReuiBadge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{selected.subtitle}</p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenGateway(null)}
                  className="shrink-0 gap-1.5 self-start sm:self-center"
                >
                  <LayoutGrid className="size-3.5" />
                  <span>كل البوابات</span>
                </Button>
              </FramePanel>
            </Frame>

            <div className="min-w-0">{renderGatewayBody(selected.id)}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5" dir="rtl">
      {/* خريطة اتصال بصرية موجزة توضّح تدفق البيانات من المتجر إلى البوابات */}
      <Frame spacing="sm">
        <FramePanel className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-base text-foreground">مركز البوابات الموحّد</h2>
              <ReuiBadge variant="info-light" size="sm">
                {gateways.length} بوابات مرتبطة
              </ReuiBadge>
            </div>
            <p className="max-w-xl text-xs text-muted-foreground leading-relaxed">
              تظهر كل البوابات الخارجية في بطاقات متساوية الوزن. اضغط على أي بوابة لفتحها في مساحة عمل كاملة العرض دون
              انضغاط أو تمرير أفقي مزعج.
            </p>
          </div>
          <div className="w-full max-w-md overflow-hidden rounded-xl border bg-background/70 p-2" dir="ltr">
            <IntegrationBeam
              center={{ name: "ORVA", logo: <Sparkles className="size-5 text-white" /> }}
              left={[
                { name: "المتجر وصفحة المنتج", logo: <Globe className="size-4 text-sky-600" /> },
                { name: "الذكاء الاصطناعي", logo: <Bot className="size-4 text-emerald-600" /> },
                { name: "الإعلانات والبكسل", logo: <Cable className="size-4 text-amber-600" /> },
              ]}
              right={[
                { name: "شركات الشحن", logo: <Truck className="size-4 text-slate-700 dark:text-slate-200" /> },
                { name: "تيليجرام وواتساب", logo: <MessageSquare className="size-4 text-emerald-600" /> },
                { name: "Webhooks وXML", logo: <Webhook className="size-4 text-sky-600" /> },
              ]}
              label="تدفق الربط بين متجر أورفا والبوابات الخارجية"
            />
          </div>
        </FramePanel>
      </Frame>

      {/* المنطقة الدافئة: مصفوفة البوابات الخمس بوزن بصري متوازن */}
      <Frame spacing="default" className="w-full">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {gateways.map((gw) => (
            <FramePanel key={gw.id} className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FeatureIconTile icon={gw.icon} tone={gw.tone} size="default" />
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-sm text-foreground">{gw.title}</h3>
                      {gw.metaLabel ? (
                        <ReuiBadge variant="outline" size="xs" className="mt-1">
                          {gw.metaLabel}
                        </ReuiBadge>
                      ) : null}
                    </div>
                  </div>
                  <GatewayStatusBadge state={gw.state} label={gw.statusLabel} />
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">{gw.subtitle}</p>
              </div>

              <div className="flex items-center justify-end border-t pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant={gw.state === "not_configured" ? "default" : "outline"}
                  onClick={() => onOpenGateway(gw.id)}
                  className="w-full sm:w-auto"
                >
                  {gw.state === "not_configured" ? "تهيئة البوابة" : "فتح مساحتها الكاملة"}
                </Button>
              </div>
            </FramePanel>
          ))}
        </div>
      </Frame>
    </div>
  );
}
