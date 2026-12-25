"use client";

import * as React from "react";

import Link from "next/link";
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
  PlusCircle,
  Settings2,
  Sparkles,
  Truck,
  Webhook,
} from "lucide-react";

import { IconButton } from "@/components/affectui/icon-button";
import {
  FeatureIconTile,
  type GatewayHealthState,
  GatewayStatusBadge,
} from "@/components/dashboard/expressive-status-icon";
import { WorkspaceWindowDrawer } from "@/components/dashboard/workspace-window-drawer";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Button } from "@/components/ui/button";
import { RAINBOW_BUTTON_CLASS } from "@/components/ui/rainbow-button";
import { gatewayHref } from "@/lib/navigation/gateways";
import { orvaFetch } from "@/lib/orva-api";
import type { StoreThemeTemplateId } from "@/lib/settings/storefront-theme";

interface QuickStatusResponse {
  themeTemplate?: StoreThemeTemplateId;
  spreeTheme?: { accentPreset?: string };
  redex?: { isConfigured?: boolean; enabled?: boolean };
  couriers?: Array<{ id?: string; isConfigured?: boolean; enabled?: boolean }>;
  metaPixel?: { isConfigured?: boolean; enabled?: boolean };
  tiktokPixel?: { isConfigured?: boolean; enabled?: boolean };
  googleAnalytics?: { isConfigured?: boolean; enabled?: boolean };
  telegram?: { isConfigured?: boolean; enabled?: boolean };
  whatsappSettings?: { enabled?: boolean; autoConfirmEnabled?: boolean };
  gemini?: { isConfigured?: boolean; enabled?: boolean };
  imageStudio?: { provider?: string };
  appsExtensions?: {
    outgoingWebhookEnabled?: boolean;
    catalogFeedEnabled?: boolean;
    googleSheetsSyncEnabled?: boolean;
  };
}

interface GatewayRowSummary {
  id: string;
  title: string;
  subtitle: string;
  icon: typeof Truck;
  tone: "primary" | "success" | "warning" | "info";
  state: GatewayHealthState;
  href: string;
}

/**
 * Compact header quick dock providing instant 1-click access to:
 * 1) Auxiliary Gateways Window (`بوابات`) without leaving the current page
 * 2) Spree Template quick window / direct customizer (`قالب سبري`)
 * 3) Quick-add shortcut menu / direct jump to Orders & Products
 */
export function HeaderQuickDock() {
  const pathname = usePathname();
  const router = useRouter();
  const [gatewaysOpen, setGatewaysOpen] = React.useState(false);
  const [spreeOpen, setSpreeOpen] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<QuickStatusResponse | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = React.useState(false);
  const [snapshotError, setSnapshotError] = React.useState<string | null>(null);

  const loadSnapshot = React.useCallback(async () => {
    setLoadingSnapshot(true);
    setSnapshotError(null);
    try {
      const res = await orvaFetch("/api/admin-settings/", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) {
        setSnapshotError("تعذر تحميل حالة البوابات");
        return;
      }
      const data = (await res.json()) as { settings?: QuickStatusResponse };
      if (data?.settings) {
        setSnapshot(data.settings);
      } else {
        setSnapshotError("تعذر تحميل حالة البوابات");
      }
    } catch {
      setSnapshotError("تعذر الاتصال بالخادم");
    } finally {
      setLoadingSnapshot(false);
    }
  }, []);

  React.useEffect(() => {
    const onOpenGateways = () => {
      setGatewaysOpen(true);
      void loadSnapshot();
    };
    const onOpenSpree = () => {
      setSpreeOpen(true);
      void loadSnapshot();
    };
    const onSync = () => {
      if (gatewaysOpen || spreeOpen || snapshot) {
        void loadSnapshot();
      }
    };
    window.addEventListener("orva:open-gateways-window", onOpenGateways);
    window.addEventListener("orva:open-spree-window", onOpenSpree);
    window.addEventListener("orva:settings-sync", onSync);
    return () => {
      window.removeEventListener("orva:open-gateways-window", onOpenGateways);
      window.removeEventListener("orva:open-spree-window", onOpenSpree);
      window.removeEventListener("orva:settings-sync", onSync);
    };
  }, [gatewaysOpen, spreeOpen, snapshot, loadSnapshot]);

  const gatewayRows = React.useMemo<GatewayRowSummary[]>(() => {
    const deliveryReady = Boolean(
      snapshot?.redex?.isConfigured || snapshot?.couriers?.some((c) => c.isConfigured && c.enabled !== false),
    );
    const _adsReady = Boolean(
      snapshot?.metaPixel?.isConfigured ||
        snapshot?.tiktokPixel?.isConfigured ||
        snapshot?.googleAnalytics?.isConfigured,
    );
    const _messagingReady = Boolean(snapshot?.telegram?.isConfigured || snapshot?.whatsappSettings?.enabled);
    const aiReady = Boolean(snapshot?.gemini?.isConfigured);
    const appsReady = Boolean(
      snapshot?.appsExtensions?.outgoingWebhookEnabled ||
        snapshot?.appsExtensions?.catalogFeedEnabled ||
        snapshot?.appsExtensions?.googleSheetsSyncEnabled,
    );

    return [
      {
        id: "whatsapp",
        title: "بوابة واتساب",
        subtitle: "روابط wa.me المجانية وWhatsApp Cloud API",
        icon: MessageSquare,
        tone: "success",
        state: snapshot?.whatsappSettings?.enabled ? "connected" : "not_configured",
        href: gatewayHref("whatsapp"),
      },
      {
        id: "telegram",
        title: "بوابة تيليجرام",
        subtitle: "إشعارات الطلبيات اللحظية للبوت الإداري",
        icon: MessageSquare,
        tone: "info",
        state: snapshot?.telegram?.isConfigured ? "connected" : "not_configured",
        href: gatewayHref("telegram"),
      },
      {
        id: "meta",
        title: "بوابة Meta (Pixel & Ads)",
        subtitle: "Pixel وConversions API وسجل الإرسال والحملات",
        icon: BarChart3,
        tone: "info",
        state: snapshot?.metaPixel?.isConfigured ? "connected" : "not_configured",
        href: gatewayHref("meta"),
      },
      {
        id: "tiktok",
        title: "بوابة TikTok",
        subtitle: "TikTok Pixel وأحداث الحملات والليدز",
        icon: BarChart3,
        tone: "warning",
        state: snapshot?.tiktokPixel?.isConfigured ? "connected" : "not_configured",
        href: gatewayHref("tiktok"),
      },
      {
        id: "delivery",
        title: "بوابة الشحن",
        subtitle: "Yalidine وZR Express وRedex لـ 69 ولاية",
        icon: Truck,
        tone: "primary",
        state: snapshot && deliveryReady ? "connected" : "not_configured",
        href: gatewayHref("delivery"),
      },
      {
        id: "ai",
        title: "بوابة الذكاء الاصطناعي",
        subtitle: "وكيل التأكيد، استوديو الصور، ومصمم الهبوط",
        icon: Bot,
        tone: "warning",
        state: !snapshot || !aiReady ? "not_configured" : snapshot.gemini?.enabled === false ? "paused" : "connected",
        href: gatewayHref("ai"),
      },
      {
        id: "apps",
        title: "بوابة التطبيقات والربط",
        subtitle: "XML Feed، Webhooks، وجداول Google Sheets",
        icon: Webhook,
        tone: "primary",
        state: snapshot && appsReady ? "connected" : "not_configured",
        href: gatewayHref("apps"),
      },
    ];
  }, [snapshot]);

  const activeTemplate = snapshot?.themeTemplate ?? "orva_classic";

  return (
    <>
      <div className="flex items-center gap-1.5">
        <IconButton
          icon={<Cable className="size-4" />}
          label="نافذة البوابات السريعة"
          variant="secondary"
          size="sm"
          pressed={gatewaysOpen}
          onClick={() => {
            setGatewaysOpen(true);
            void loadSnapshot();
          }}
        />
        <IconButton
          icon={<Palette className="size-4" />}
          label="نافذة قالب سبري السريعة"
          variant="secondary"
          size="sm"
          pressed={spreeOpen}
          onClick={() => {
            setSpreeOpen(true);
            void loadSnapshot();
          }}
        />
        <IconButton
          icon={<PlusCircle className="size-4" />}
          label="إضافة طلبية سريعة"
          variant="ghost"
          size="sm"
          onClick={() => window.dispatchEvent(new CustomEvent("orva:quick-order"))}
          className="hidden sm:inline-grid"
        />
      </div>

      {/* Auxiliary Gateways Window */}
      <WorkspaceWindowDrawer
        open={gatewaysOpen}
        onOpenChange={setGatewaysOpen}
        title="مركز البوابات السريع"
        description="راقب حالة جميع البوابات فورياً، واضغط «ضبط» لفتح البوابة في مساحة عمل موسّعة بعرض الصفحة الكامل."
        icon={Cable}
        iconTone="info"
        statusState={
          snapshot
            ? gatewayRows.some((g) => g.state === "connected")
              ? "connected"
              : "not_configured"
            : snapshotError
              ? "not_configured"
              : "paused"
        }
        statusLabel={loadingSnapshot ? "جارٍ الفحص..." : (snapshotError ?? "مراقبة فورية")}
        width="lg"
        footer={
          <>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/gateways" />}
              size="sm"
              onClick={() => setGatewaysOpen(false)}
              className={`${RAINBOW_BUTTON_CLASS} h-8 gap-1.5 rounded-lg px-4 text-xs`}
            >
              <Settings2 className="relative z-10 size-3.5" />
              <span className="relative z-10">فتح البوبات الزمنية</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadSnapshot()}
              disabled={loadingSnapshot}
            >
              تحديث الحالة
            </Button>
          </>
        }
      >
        {snapshotError ? (
          <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700 text-xs dark:text-amber-300">
            {snapshotError} — يمكنك المحاولة مجدداً بالضغط على «تحديث الحالة».
          </div>
        ) : null}
        <Frame spacing="sm" stacked className="w-full">
          {gatewayRows.map((row) => (
            <FramePanel key={row.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <FeatureIconTile icon={row.icon} tone={row.tone} size="sm" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-foreground text-sm">{row.title}</span>
                    <GatewayStatusBadge state={row.state} />
                  </div>
                  <p className="mt-0.5 truncate text-muted-foreground text-xs">{row.subtitle}</p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setGatewaysOpen(false);
                  router.push(row.href);
                }}
              >
                ضبط
              </Button>
            </FramePanel>
          ))}
        </Frame>
      </WorkspaceWindowDrawer>

      {/* Auxiliary Spree Quick Window */}
      <WorkspaceWindowDrawer
        open={spreeOpen}
        onOpenChange={setSpreeOpen}
        title="قالب سبري (Spree)"
        description="معاينة سريعة للثيم المفعّل والوصول الفوري لتخصيص الواجهة وصفحة المنتج."
        icon={Palette}
        iconTone="warning"
        statusState={activeTemplate === "storefront_spree" ? "connected" : "paused"}
        statusLabel={activeTemplate === "storefront_spree" ? "قالب سبري مفعّل" : "القالب الكلاسيكي"}
        width="md"
        footer={
          <>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/settings?tab=theme" />}
              size="sm"
              onClick={() => setSpreeOpen(false)}
              className="gap-1.5"
            >
              <Sparkles className="size-3.5" />
              <span>تخصيص قالب سبري</span>
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/" target="_blank" rel="noreferrer" />}
              size="sm"
              variant="outline"
              className="gap-1.5"
            >
              <ExternalLink className="size-3.5" />
              <span>معاينة المتجر</span>
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Frame spacing="sm">
            <FramePanel className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">القالب النشط حالياً</span>
                <ReuiBadge
                  variant={activeTemplate === "storefront_spree" ? "success-light" : "warning-light"}
                  size="sm"
                >
                  {activeTemplate === "storefront_spree" ? "قالب سبري (Spree)" : "القالب الكلاسيكي"}
                </ReuiBadge>
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed">
                يتحكّم قالب سبري بألوان المتجر، شريط الإعلانات، شبكة المنتجات، معرض الصور، وتصميم نموذج الدفع عند
                الاستلام.
              </p>
            </FramePanel>
          </Frame>

          <Frame spacing="sm" stacked>
            <FramePanel className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <FeatureIconTile icon={LayoutTemplate} tone="primary" size="sm" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm">مصمم الهبوط</div>
                  <div className="text-muted-foreground text-xs">ترتيب أقسام المنتج وتخصيص البلوكات</div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSpreeOpen(false);
                  router.push("/dashboard/products/designer");
                }}
              >
                فتح
              </Button>
            </FramePanel>

            <FramePanel className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <FeatureIconTile icon={PackagePlus} tone="success" size="sm" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm">منتج جديد</div>
                  <div className="text-muted-foreground text-xs">إضافة منتج جديد للكتالوج وتخصيصه</div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSpreeOpen(false);
                  if (pathname.replace(/\/$/, "") === "/dashboard/products") {
                    window.dispatchEvent(new CustomEvent("orva:new-product"));
                  } else {
                    router.push("/dashboard/products?create=1");
                  }
                }}
              >
                إضافة
              </Button>
            </FramePanel>
          </Frame>
        </div>
      </WorkspaceWindowDrawer>
    </>
  );
}
