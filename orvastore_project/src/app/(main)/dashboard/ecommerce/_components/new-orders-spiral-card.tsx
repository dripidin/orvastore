"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { ArrowUpLeft, MapPin, Package, Sparkles } from "lucide-react";

import { resolveOperationalOrderBucket } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { InfiniteSpiral, type InfiniteSpiralItem } from "@/components/reactbits/infinite-spiral";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsMobile } from "@/hooks/use-mobile";
import { getOrderDetailHref, navigateWithOrderTransition } from "@/lib/navigation/order-detail-navigation";
import { mapOrvaOrderToOrderRow } from "@/lib/orders/order-row-mapper";
import { formatDzd, type OrvaOrder } from "@/lib/orva-api";
import { matchOrderToProduct, type Product } from "@/lib/repository/product-types";

import { useEcommerceOverview } from "./ecommerce-overview-context";

interface SpiralOrderPayload {
  order: OrvaOrder;
  title: string;
  href: string;
  statusLabel: string;
  statusTone: string;
  amountLabel: string;
}

function resolveStatusMeta(order: OrvaOrder): { label: string; tone: string } {
  const bucket = resolveOperationalOrderBucket(mapOrvaOrderToOrderRow(order));

  if (bucket === "Delivered") {
    return { label: "مسلّمة", tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" };
  }
  if (bucket === "Shipped") {
    return { label: "مشحونة", tone: "border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300" };
  }
  if (bucket === "Pushed to Redex") {
    return { label: "بالتوصيل", tone: "border-cyan-500/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300" };
  }
  if (bucket === "Confirmed") {
    return { label: "مؤكدة", tone: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300" };
  }
  if (bucket === "Returned") {
    return { label: "مرتجعة", tone: "border-orange-500/30 bg-orange-500/10 text-orange-800 dark:text-orange-300" };
  }
  if (bucket === "Cancelled") {
    return { label: "ملغاة", tone: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300" };
  }
  return { label: "جديدة", tone: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300" };
}

function firstNonEmpty(...values: Array<string | null | undefined>): string {
  for (const v of values) {
    if (typeof v === "string" && v.trim().length > 0) return v.trim();
  }
  return "طلبية";
}

function findMatchedProduct(order: OrvaOrder, products: Product[]): Product | null {
  const rawObj = order.raw && typeof order.raw === "object" ? (order.raw as Record<string, unknown>) : null;
  const rawProductRef = rawObj
    ? String(rawObj.product_id ?? rawObj.productId ?? rawObj.pack_id ?? rawObj.packId ?? "").trim()
    : "";

  if (rawProductRef) {
    const byId = products.find((p) => p.id === rawProductRef || p.slug === rawProductRef || p.sku === rawProductRef);
    if (byId) return byId;
  }

  const { matchedProductId, matchedSku } = matchOrderToProduct(order.productName);
  if (matchedProductId || matchedSku) {
    const byKnown = products.find((p) => {
      if (matchedProductId && p.id === matchedProductId) return true;
      return Boolean(matchedSku && p.sku === matchedSku);
    });
    if (byKnown) return byKnown;
  }

  const normalizedName = (order.productName ?? "").trim().toLowerCase();
  if (!normalizedName) return null;
  return (
    products.find((p) => normalizedName.includes(p.title.trim().toLowerCase())) ??
    products.find((p) => p.title.trim().toLowerCase().includes(normalizedName)) ??
    null
  );
}

function resolveProductVisual(order: OrvaOrder, products: Product[]): { src: string | null; title: string } {
  const matched = findMatchedProduct(order, products);
  const image =
    matched?.images?.find((img: string) => typeof img === "string" && img.trim().length > 0)?.trim() ?? null;
  const title = firstNonEmpty(matched?.title, order.productName, order.customer);
  return { src: image, title };
}

export function NewOrdersSpiralCard() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const { filteredOrders, allOrders, products, isLoadingOrders } = useEcommerceOverview();
  const [hoveredPayload, setHoveredPayload] = React.useState<SpiralOrderPayload | null>(null);

  const spiralItems = React.useMemo<Array<InfiniteSpiralItem<SpiralOrderPayload>>>(() => {
    const source = filteredOrders.length > 0 ? filteredOrders : allOrders;
    const latestTwenty = source.slice(0, 20);

    return latestTwenty.map((order) => {
      const { src, title } = resolveProductVisual(order, products);
      const { label: statusLabel, tone: statusTone } = resolveStatusMeta(order);
      const href = getOrderDetailHref(order.id, "admin");
      const amountLabel = formatDzd(order.grandTotalDzd);
      const payload: SpiralOrderPayload = {
        order,
        title,
        href,
        statusLabel,
        statusTone,
        amountLabel,
      };

      return {
        id: order.id,
        src,
        href,
        alt: `${title} — ${order.customer || order.id}`,
        label: `طلبية ${order.id} — ${order.customer || "عميل"} (${order.wilaya || "—"})`,
        fallbackText: title,
        payload,
      };
    });
  }, [filteredOrders, allOrders, products]);

  const activePreview = hoveredPayload ?? spiralItems[0]?.payload ?? null;

  return (
    <Card className="flex h-full flex-col overflow-hidden" dir="rtl">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-primary" />
            <CardTitle className="font-normal text-muted-foreground text-sm">الطلبيات الجديدة</CardTitle>
          </div>
          <Badge variant="outline" className="text-[11px] font-medium tabular-nums">
            أحدث {spiralItems.length}
          </Badge>
        </div>

        <CardDescription className="pt-1">
          {activePreview ? (
            <button
              type="button"
              onClick={() => navigateWithOrderTransition(router, activePreview.href, activePreview.order)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-start text-xs transition-[background-color,border-color,scale] duration-150 ease-out hover:border-primary/40 hover:bg-muted/70 active:scale-[0.99] sm:min-h-8"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold text-foreground">{activePreview.order.customer || "عميل"}</span>
                <span className="hidden truncate text-muted-foreground sm:inline" dir="ltr">
                  #{activePreview.order.id}
                </span>
                <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
                  <MapPin className="size-3" />
                  <span className="max-w-[90px] truncate">{activePreview.order.wilaya || "—"}</span>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="font-semibold text-foreground tabular-nums">{activePreview.amountLabel}</span>
                <Badge variant="outline" className={`px-1.5 py-0 text-[10px] ${activePreview.statusTone}`}>
                  {activePreview.statusLabel}
                </Badge>
              </div>
            </button>
          ) : (
            <span className="text-muted-foreground text-xs">اسحب للاستعراض · اضغط للتفاصيل</span>
          )}
        </CardDescription>
      </CardHeader>

      <CardContent className="relative min-h-[240px] flex-1 p-0 md:min-h-[270px]">
        {isLoadingOrders && spiralItems.length === 0 ? (
          <div className="flex h-[240px] items-center justify-center text-muted-foreground text-xs md:h-[270px]">
            جارٍ تجهيز الطلبيات الجديدة...
          </div>
        ) : spiralItems.length === 0 ? (
          <div className="mx-4 mb-4 flex h-[240px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground text-xs">
            <Package className="size-5 opacity-50" />
            <span>لا توجد طلبيات مسجلة حالياً ضمن التصفية الحالية.</span>
          </div>
        ) : (
          <div className="relative h-[240px] w-full overflow-hidden md:h-[270px]">
            <InfiniteSpiral<SpiralOrderPayload>
              items={spiralItems}
              animationMode="all"
              speed={0.62}
              radius={112}
              cardWidth={108}
              cardHeight={78}
              verticalSpacing={34}
              perspective={1380}
              cardRadius={12}
              centerScale={1.08}
              edgeBlur={isMobile ? 0 : 5}
              cardsPerTurn={isMobile ? 7 : 9}
              pauseOnHover
              rotation={-82}
              cardTilt={5}
              edgeFade={0.48}
              onHoverItemChange={(item) => {
                const next = item?.payload ?? null;
                setHoveredPayload(next);
                if (next?.href) {
                  router.prefetch(next.href);
                }
              }}
              onSelectItem={(item) => {
                if (!item.payload) return;
                navigateWithOrderTransition(router, item.payload.href, item.payload.order);
              }}
              renderFallback={(item) => (
                <div className="flex flex-col items-center justify-center gap-1 px-1.5 text-center">
                  <Package className="size-4 text-primary/70" />
                  <span className="line-clamp-2 font-medium text-[10px] leading-tight">
                    {item.fallbackText ?? item.label}
                  </span>
                </div>
              )}
            />

            <div className="pointer-events-none absolute inset-x-3 bottom-2 flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="rounded-full bg-background/80 px-2 py-0.5 backdrop-blur-sm">
                اسحب للاستعراض · اضغط للتفاصيل
              </span>
              <span className="flex items-center gap-0.5 rounded-full bg-background/80 px-2 py-0.5 backdrop-blur-sm">
                <span>انتقال سلس</span>
                <ArrowUpLeft className="size-3" />
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
