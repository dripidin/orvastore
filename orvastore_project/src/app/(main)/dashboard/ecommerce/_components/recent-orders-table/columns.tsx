"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Subscribe } from "@tanstack/react-table";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  MoreHorizontal,
  Phone,
  ShoppingBag,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DataTableFeatures } from "@/lib/data-table-features";
import { isMemberWorkspace, useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import { StaffPhoneReveal } from "../staff-phone-reveal";
import { OrderOperateCluster } from "./order-operate-cluster";
import { matchesOrderFilter, type OrderFilter, type OrderRow, resolveOperationalOrderBucket } from "./schema";

function WilayaWarningButton({
  order,
  onOpenWilayaWarning,
  onViewRisk,
}: {
  order: OrderRow;
  onOpenWilayaWarning?: (order: OrderRow) => void;
  onViewRisk?: (order: OrderRow) => void;
}) {
  const memberWorkspace = isMemberWorkspace(useWorkspaceAudience());
  const title =
    order.wilayaDeliveryRate != null
      ? `تنبيه: نسبة التسليم في الولاية منخفضة (${order.wilayaDeliveryRate}%)`
      : "تنبيه: ولاية منخفضة التسليم";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (memberWorkspace) return;
        if (onOpenWilayaWarning) onOpenWilayaWarning(order);
        else onViewRisk?.(order);
      }}
      className="inline-flex size-5 items-center justify-center rounded-full border border-amber-500/60 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300 font-black text-[11px] leading-none shadow-2xs transition-colors cursor-pointer"
      title={memberWorkspace ? title : `${title} — اضغط للتفاصيل`}
      aria-label={`تنبيه ولاية منخفضة التسليم للطلبية ${order.id}`}
    >
      !
    </button>
  );
}

function RiskScoreBadge({
  order,
  riskHot,
  score,
  onViewRisk,
}: {
  order: OrderRow;
  riskHot: boolean;
  score: number;
  onViewRisk?: (order: OrderRow) => void;
}) {
  const memberWorkspace = isMemberWorkspace(useWorkspaceAudience());
  const badge = (
    <Badge
      variant="outline"
      className={
        riskHot
          ? "border-rose-300 bg-rose-50 text-rose-700 text-[10px]"
          : "border-emerald-300 bg-emerald-50 text-emerald-700 text-[10px]"
      }
    >
      {riskHot ? `⚠ ${score}/100` : `✓ ${score || 0}`}
    </Badge>
  );
  if (memberWorkspace) return badge;
  return (
    <button
      type="button"
      className="inline-flex cursor-pointer"
      onClick={() => onViewRisk?.(order)}
      title={(order.riskReasons || []).join(" · ") || "Risk score"}
    >
      {badge}
    </button>
  );
}

function formatOrderDate(date: string) {
  try {
    if (!date) return "-";
    const d = typeof date === "string" ? parseISO(date) : new Date(date);
    if (isNaN(d.getTime())) return String(date);
    return format(d, "dd MMM yyyy, HH:mm");
  } catch (e) {
    return String(date || "-");
  }
}

function OperationalStatusBadge({
  status,
  inRedex,
  carrierStatus,
  trackingCode,
}: {
  status: string;
  inRedex?: boolean;
  carrierStatus?: string | null;
  trackingCode?: string | null;
}) {
  const s = (status || "").toLowerCase();
  const cs = (carrierStatus || "").toLowerCase();
  const bucket = resolveOperationalOrderBucket({
    status,
    in_redex: inRedex,
    carrier_status: carrierStatus,
    redex_tracking_code: trackingCode,
  });

  if (bucket === "Delivered") {
    return (
      <Badge
        variant="outline"
        className="border-green-600/30 bg-green-500/10 text-green-700 dark:text-green-300 font-semibold gap-1 text-[11px]"
      >
        <span className="size-1.5 rounded-full bg-green-600" />
        مسلّمة (Delivered)
      </Badge>
    );
  }

  if (bucket === "Cancelled") {
    return (
      <Badge
        variant="outline"
        className="border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-300 font-semibold gap-1 text-[11px]"
      >
        <XCircle className="size-3" />
        ملغاة (Cancelled)
      </Badge>
    );
  }

  if (bucket === "Returned") {
    return (
      <Badge
        variant="outline"
        className="border-orange-600/30 bg-orange-500/10 text-orange-700 dark:text-orange-300 font-semibold gap-1 text-[11px]"
      >
        <RotateCcw className="size-3" />
        مرتجعة / مرفوضة (Returned)
      </Badge>
    );
  }

  if (bucket === "Shipped") {
    if (s === "redex_station" || cs === "vers_station" || cs === "vers_hub") {
      return (
        <Badge
          variant="outline"
          className="border-purple-600/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 font-semibold gap-1 text-[11px]"
        >
          <Truck className="size-3" />
          Redex Station
        </Badge>
      );
    }

    return (
      <Badge
        variant="outline"
        className="border-purple-600/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 font-semibold gap-1 text-[11px]"
      >
        <Truck className="size-3" />
        مشحونة (Shipped)
      </Badge>
    );
  }

  if (bucket === "Pushed to Redex") {
    return (
      <Badge
        variant="outline"
        className="border-cyan-600/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 font-semibold gap-1 text-[11px]"
      >
        <Truck className="size-3" />
        Pushed to Redex
      </Badge>
    );
  }

  if (bucket === "Confirmed") {
    return (
      <Badge
        variant="outline"
        className="border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 font-semibold gap-1 text-[11px]"
      >
        <CheckCircle2 className="size-3" />
        Confirmed not pushed
      </Badge>
    );
  }

  if (s === "review" || s === "قيد المراجعة") {
    return (
      <Badge
        variant="outline"
        className="border-amber-600/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold gap-1 text-[11px]"
      >
        <AlertCircle className="size-3 text-amber-600" />
        قيد المراجعة (Review)
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-amber-600/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold gap-1 text-[11px]"
    >
      <span className="size-1.5 rounded-full bg-amber-500" />
      قيد الانتظار (Pending)
    </Badge>
  );
}

function SwitchStatusBadge({ isSwitched, count }: { isSwitched: boolean; count: number }) {
  if (isSwitched) {
    return (
      <Badge
        variant="outline"
        className="border-cyan-600/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 font-semibold gap-1 text-[11px]"
      >
        <RefreshCw className="size-3" />
        محوّل (#{count})
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="border-border text-muted-foreground text-[10px] py-0">
      أصلي
    </Badge>
  );
}

export function createRecentOrdersColumns(
  onViewDetails?: (order: OrderRow) => void,
  onSwitchOrder?: (order: OrderRow) => void,
  onUpdateStatus?: (orderId: string, newStatus: string) => void,
  pendingStatusById: Record<string, boolean> = {},
  onPushOrder?: (order: OrderRow) => void,
  onViewRisk?: (order: OrderRow) => void,
  onDeleteOrder?: (order: OrderRow) => void,
  onOpenWilayaWarning?: (order: OrderRow) => void,
  onPhoneRevealed?: (orderId: string, phone: string) => void,
): ColumnDef<DataTableFeatures, OrderRow>[] {
  return [
    {
      id: "select",
      header: ({ table }) => (
        <div className="w-8">
          <Subscribe source={table.atoms.rowSelection}>
            {() => (
              <Checkbox
                aria-label="Select all orders"
                checked={table.getIsAllPageRowsSelected()}
                indeterminate={!table.getIsAllPageRowsSelected() && table.getIsSomePageRowsSelected()}
                onCheckedChange={(value) => table.toggleAllPageRowsSelected(value)}
              />
            )}
          </Subscribe>
        </div>
      ),
      cell: ({ row }) => (
        <div className="w-8">
          <Subscribe source={row.table.atoms.rowSelection} selector={(selection) => Boolean(selection?.[row.id])}>
            {(checked) => (
              <Checkbox
                aria-label={`Select order ${row.original.id}`}
                checked={checked}
                onCheckedChange={(value) => row.toggleSelected(value)}
              />
            )}
          </Subscribe>
        </div>
      ),
      enableHiding: false,
      enableSorting: false,
    },
    {
      accessorKey: "id",
      header: "رقم الطلبية (Order ID)",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <div className="font-mono font-bold text-xs flex items-center gap-1.5 text-foreground">
            <button
              type="button"
              className="cursor-pointer hover:underline text-primary"
              onClick={() => onViewDetails && onViewDetails(row.original)}
              title="عرض التفاصيل"
            >
              {row.original.id}
            </button>
          </div>
          <div className="text-muted-foreground text-[11px] truncate max-w-[140px]" title={row.original.items}>
            {row.original.items}
          </div>
        </div>
      ),
      enableHiding: false,
    },
    {
      accessorKey: "customer",
      header: "الزبون والاتصال (Customer)",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1 font-semibold text-xs text-foreground">
            <span>{row.original.customer}</span>
          </div>
          <div className="hidden text-muted-foreground font-mono text-[11px] xl:flex items-center gap-1.5">
            <StaffPhoneReveal order={row.original} onRevealed={onPhoneRevealed} />
          </div>
        </div>
      ),
    },
    {
      id: "location",
      header: "الولاية والبلدية (Location)",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-foreground">{row.original.wilaya || "-"}</span>
            {row.original.wilayaWarning && (
              <WilayaWarningButton
                order={row.original}
                onOpenWilayaWarning={onOpenWilayaWarning}
                onViewRisk={onViewRisk}
              />
            )}
          </div>
          <span className="text-[11px] text-muted-foreground">{row.original.commune || "-"}</span>
        </div>
      ),
    },
    {
      id: "statusSummary",
      header: "الحالة والتحويل (Status & Switch)",
      cell: ({ row }) => {
        const score = row.original.riskScore || 0;
        const decision = row.original.riskDecision || "ALLOW";
        const riskHot =
          score >= 40 || row.original.riskLevel === "HIGH" || decision === "BLOCK" || decision === "REVIEW";
        return (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <OperationalStatusBadge
                status={row.original.status}
                inRedex={row.original.in_redex}
                carrierStatus={row.original.carrier_status}
                trackingCode={row.original.redex_tracking_code || row.original.redex_tracking_id}
              />
              <SwitchStatusBadge isSwitched={row.original.isSwitched} count={row.original.conversionCount} />
              <RiskScoreBadge order={row.original} riskHot={riskHot} score={score} onViewRisk={onViewRisk} />
            </div>
            {(row.original.courierStatusAr || row.original.driverName || row.original.courierName) && (
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                {row.original.courierName && <span className="font-mono uppercase">{row.original.courierName}</span>}
                {row.original.courierStatusAr && <span>• {row.original.courierStatusAr}</span>}
                {row.original.driverName && (
                  <span className="text-emerald-700 dark:text-emerald-300">• 🚚 {row.original.driverName}</span>
                )}
                {row.original.courierLocationStage === "suspended_switchable" && (
                  <Badge variant="outline" className="text-[9px] border-amber-400 text-amber-700 px-1 py-0">
                    قابلة للتحويل
                  </Badge>
                )}
              </div>
            )}
          </div>
        );
      },
      filterFn: (row, _columnId, value) => {
        if (!value || value === "All") return true;
        return matchesOrderFilter(row.original, String(value) as OrderFilter | "Redex Station");
      },
    },
    {
      accessorKey: "total",
      header: () => <div className="text-end w-24">المبلغ (Total)</div>,
      cell: ({ row }) => (
        <div className="w-24 text-end font-bold text-xs tabular-nums text-foreground">{row.original.total}</div>
      ),
    },
    {
      accessorKey: "date",
      header: () => <div className="w-36">التاريخ (Date)</div>,
      cell: ({ row }) => (
        <div className="w-36 text-muted-foreground text-[11px]">{formatOrderDate(row.original.date)}</div>
      ),
    },
    {
      id: "actions",
      header: () => <div className="flex w-full justify-end">الإجراءات</div>,
      cell: ({ row }) => {
        const isUpdating = Boolean(pendingStatusById[row.original.id]);

        return (
          <div className="flex max-w-full flex-wrap items-center justify-end gap-1 whitespace-normal">
            <OrderOperateCluster
              order={row.original}
              pending={isUpdating}
              onUpdateStatus={onUpdateStatus}
              onSwitchOrder={onSwitchOrder}
              onPushOrder={onPushOrder}
            />
            {(onDeleteOrder || row.original.phone) && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button aria-label="مزيد من إجراءات الطلبية" size="icon-sm" variant="ghost" />}
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48" dir="rtl">
                  <DropdownMenuGroup>
                    {onDeleteOrder && (
                      <DropdownMenuItem
                        onClick={() => onDeleteOrder(row.original)}
                        disabled={isUpdating}
                        variant="destructive"
                        className="cursor-pointer text-xs"
                      >
                        <Trash2 className="size-3.5" />
                        <span>حذف الطلبية نهائياً</span>
                      </DropdownMenuItem>
                    )}
                    {row.original.phone && (
                      <DropdownMenuItem
                        onClick={() => window.open(`tel:${row.original.phone}`)}
                        className="cursor-pointer text-xs"
                      >
                        <Phone className="size-3.5" />
                        <span>اتصال بالزبون</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        );
      },
      enableHiding: false,
      enableSorting: false,
    },
  ];
}

export const recentOrdersColumns = createRecentOrdersColumns();
