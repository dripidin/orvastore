"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Subscribe } from "@tanstack/react-table";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Eye,
  MoreHorizontal,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";

import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import { OrderStrengthBars } from "@/components/risk/order-strength-bars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DataTableFeatures } from "@/lib/data-table-features";
import { workspaceOrdersActionUrl } from "@/lib/workspace/workspace-api";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

import { matchesOrderFilter, type OrderFilter, type OrderRow, resolveOperationalOrderBucket } from "./schema";
import { getAvailableTransitions } from "./status-transitions";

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
        className="border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 font-semibold gap-1 text-[11px]"
      >
        <span className="size-1.5 rounded-full bg-emerald-700" />
        مسلّمة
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
        ملغاة
      </Badge>
    );
  }

  if (bucket === "Returned") {
    return (
      <Badge
        variant="outline"
        className="border-orange-600/30 bg-orange-500/10 text-orange-800 dark:text-orange-300 font-semibold gap-1 text-[11px]"
      >
        <RotateCcw className="size-3" />
        مرتجعة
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
          في التوصيل
        </Badge>
      );
    }

    return (
      <Badge
        variant="outline"
        className="border-purple-600/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 font-semibold gap-1 text-[11px]"
      >
        <Truck className="size-3" />
        مشحونة
      </Badge>
    );
  }

  if (bucket === "Pushed to Redex") {
    return (
      <Badge
        variant="outline"
        className="border-cyan-600/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300 font-semibold gap-1 text-[11px]"
      >
        <Truck className="size-3" />
        في التوصيل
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
        مؤكدة
      </Badge>
    );
  }

  if (s === "review" || s === "قيد المراجعة") {
    return (
      <Badge
        variant="outline"
        className="border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold gap-1 text-[11px]"
      >
        <AlertCircle className="size-3 text-amber-700 dark:text-amber-300" />
        قيد المراجعة
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold gap-1 text-[11px]"
    >
      <span className="size-1.5 rounded-full bg-amber-600" />
      قيد الانتظار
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
  onCopyOrderId?: (orderId: string) => void,
  onPushOrder?: (order: OrderRow) => void,
  onViewRisk?: (order: OrderRow) => void,
  onDeleteOrder?: (order: OrderRow) => void,
  onEditCustomerName?: (order: OrderRow) => void,
  onOpenWilayaWarning?: (order: OrderRow) => void,
  workspace: WorkspaceAudience = "admin",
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
      header: "رقم الطلبية",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <div className="font-mono font-bold text-xs flex items-center gap-1.5 text-foreground">
            <button
              type="button"
              dir="ltr"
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
      header: "الزبون والاتصال",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1 font-semibold text-xs text-foreground">
            <span>{row.original.customer}</span>
            {onEditCustomerName && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditCustomerName(row.original);
                }}
                className="inline-flex size-8 sm:size-6 items-center justify-center rounded text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
                title="تغيير اسم الزبون"
                aria-label={`تغيير اسم الزبون للطلبية ${row.original.id}`}
              >
                <Pencil className="size-3.5 sm:size-3" />
              </button>
            )}
          </div>
          <div className="text-muted-foreground font-mono text-[11px] flex items-center gap-1.5">
            <a
              href={row.original.phone ? `tel:${row.original.phone}` : undefined}
              dir="ltr"
              className="inline-block text-primary hover:underline font-mono font-semibold"
              onClick={(e) => e.stopPropagation()}
            >
              {row.original.phone || "—"}
            </a>
          </div>
        </div>
      ),
    },
    {
      id: "location",
      header: "الولاية والبلدية",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-foreground">{row.original.wilaya || "-"}</span>
            {row.original.wilayaWarning &&
              (onOpenWilayaWarning || onViewRisk ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onOpenWilayaWarning) {
                      onOpenWilayaWarning(row.original);
                    } else {
                      onViewRisk?.(row.original);
                    }
                  }}
                  className="inline-flex size-8 sm:size-6 items-center justify-center rounded-full border border-amber-500/60 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300 font-black text-[11px] leading-none shadow-2xs transition-colors cursor-pointer"
                  title={
                    row.original.wilayaDeliveryRate != null
                      ? `تنبيه: نسبة التسليم في الولاية منخفضة (${row.original.wilayaDeliveryRate}%) — اضغط للتفاصيل`
                      : "تنبيه: ولاية منخفضة التسليم — اضغط للتفاصيل"
                  }
                  aria-label={`تنبيه ولاية منخفضة التسليم للطلبية ${row.original.id}`}
                >
                  !
                </button>
              ) : (
                <span
                  className="inline-flex size-6 items-center justify-center rounded-full border border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-black text-[11px] leading-none"
                  title={
                    row.original.wilayaDeliveryRate != null
                      ? `تنبيه: نسبة التسليم في الولاية منخفضة (${row.original.wilayaDeliveryRate}%)`
                      : "تنبيه: ولاية منخفضة التسليم"
                  }
                >
                  !
                </span>
              ))}
          </div>
          <span className="text-[11px] text-muted-foreground">{row.original.commune || "-"}</span>
        </div>
      ),
    },
    {
      id: "statusSummary",
      header: "الحالة وقوة الطلبية",
      cell: ({ row }) => {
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
              <OrderStrengthBars
                riskScore={row.original.riskScore}
                riskLevel={row.original.riskLevel}
                riskDecision={row.original.riskDecision}
                riskReasons={row.original.riskReasons}
                status={row.original.status}
                isSpam={row.original.isSpam}
                wilayaWarning={row.original.wilayaWarning}
                customerDeliveredCount={row.original.customerDeliveredCount}
                customerReturnedCount={row.original.customerReturnedCount}
                customerCancelledCount={row.original.customerCancelledCount}
                customerTrustStatus={row.original.customerTrustStatus}
                onClick={() => onViewRisk?.(row.original)}
              />
            </div>
            {(row.original.courierStatusAr || row.original.driverName || row.original.courierName) && (
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                {row.original.courierName && <span className="font-mono uppercase">{row.original.courierName}</span>}
                {row.original.courierStatusAr && <span>• {row.original.courierStatusAr}</span>}
                {row.original.driverName && (
                  <span className="text-emerald-800 dark:text-emerald-300">• 🚚 {row.original.driverName}</span>
                )}
                {row.original.courierLocationStage === "suspended_switchable" && (
                  <Badge variant="outline" className="text-[9px] border-amber-500/50 text-amber-800 dark:text-amber-300 px-1 py-0">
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
      header: () => <div className="text-end w-24">المبلغ</div>,
      cell: ({ row }) => (
        <div className="w-24 text-end font-bold text-xs tabular-nums text-foreground">{row.original.total}</div>
      ),
    },
    {
      accessorKey: "date",
      header: () => <div className="w-36">التاريخ</div>,
      cell: ({ row }) => (
        <div className="w-36 text-muted-foreground text-[11px]">{formatOrderDate(row.original.date)}</div>
      ),
    },
    {
      id: "actions",
      header: () => <div className="flex w-full justify-end">الإجراءات</div>,
      cell: ({ row }) => {
        const statusLower = (row.original.status || "").toLowerCase();
        const bucket = resolveOperationalOrderBucket(row.original);
        const isTerminal = ["delivered", "deleted", "reconciled"].includes(statusLower);
        const handedToCourier = Boolean(row.original.in_redex || row.original.redex_tracking_code);
        const availableStatuses = getAvailableTransitions(row.original);
        const isUpdating = Boolean(pendingStatusById[row.original.id]);
        const isMemberUnconfirmed =
          workspace === "member" &&
          !handedToCourier &&
          (statusLower === "new" || statusLower === "pending" || statusLower === "no_answer") &&
          availableStatuses.includes("confirmed");
        const isSuspendedSwitchable =
          row.original.courierLocationStage === "suspended_switchable" ||
          Boolean(row.original.carrier_status?.toLowerCase().includes("suspend"));
        const labelPdfUrl = row.original.redex_tracking_code
          ? workspaceOrdersActionUrl(
              workspace,
              "label_pdf",
              `tracking=${encodeURIComponent(row.original.redex_tracking_code)}`,
            )
          : null;

        const openLabelPdf = () => {
          if (labelPdfUrl) {
            window.open(labelPdfUrl, "_blank", "noopener,noreferrer");
          }
        };

        return (
          <div className="flex w-full justify-end items-center gap-1">
            {/* Single stage-aware primary CTA (DESIGN.md <= 1 primary inline button) */}
            {isMemberUnconfirmed && onUpdateStatus ? (
              <Button
                size="xs"
                variant="default"
                onClick={() => onUpdateStatus(row.original.id, "confirmed")}
                disabled={isUpdating}
                className="min-h-11 sm:h-7 sm:min-h-0 gap-1 px-2.5 text-[11px] font-semibold bg-emerald-700 text-white hover:bg-emerald-800"
                title="تأكيد الطلبية بنقرة واحدة"
              >
                <CheckCircle2 className="size-3.5 sm:size-3" />
                <span>تأكيد</span>
              </Button>
            ) : !handedToCourier && !isTerminal && onPushOrder && bucket !== "Cancelled" && bucket !== "Returned" ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => onPushOrder(row.original)}
                disabled={isUpdating}
                className="min-h-11 sm:h-7 sm:min-h-0 gap-1 px-2.5 text-[11px] font-semibold border-emerald-500/40 text-emerald-800 hover:bg-emerald-500/10 dark:text-emerald-300"
                title="إرسال الطلبية لشركة التوصيل"
              >
                <Truck className="size-3.5 sm:size-3" />
                <span>إرسال</span>
              </Button>
            ) : handedToCourier && !isTerminal && isSuspendedSwitchable && onSwitchOrder ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => onSwitchOrder(row.original)}
                disabled={isUpdating}
                className="min-h-11 sm:h-7 sm:min-h-0 gap-1 px-2.5 text-[11px] font-semibold border-amber-500/40 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300"
                title="تحويل مسار الشحنة المعلّقة"
              >
                <RefreshCw className="size-3.5 sm:size-3" />
                <span>تحويل</span>
              </Button>
            ) : labelPdfUrl ? (
              <Button
                size="xs"
                variant="outline"
                onClick={openLabelPdf}
                disabled={isUpdating}
                className="min-h-11 sm:h-7 sm:min-h-0 gap-1 px-2.5 text-[11px] font-medium text-foreground hover:bg-muted"
                title="طباعة بوليصة الشحن"
              >
                <Printer className="size-3.5 sm:size-3" />
                <span>طباعة</span>
              </Button>
            ) : null}

            <OrderWhatsAppButton
              orderId={row.original.id}
              mode={workspace}
              compact
              className="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 sm:h-7"
            />

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    aria-label="إجراءات الطلبية"
                    size="icon-xs"
                    variant="ghost"
                    className="size-11 sm:size-7"
                  />
                }
              >
                <MoreHorizontal className="size-4 sm:size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56" dir="rtl">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-xs">إجراءات الطلبية</DropdownMenuLabel>
                  {onViewDetails && (
                    <DropdownMenuItem
                      onClick={() => onViewDetails(row.original)}
                      className="cursor-pointer font-medium flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Eye className="size-3.5 text-primary" />
                        <span>عرض التفاصيل</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {onEditCustomerName && (
                    <DropdownMenuItem
                      onClick={() => onEditCustomerName(row.original)}
                      className="cursor-pointer font-medium flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Pencil className="size-3.5 text-primary" />
                        <span>تغيير اسم الزبون</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {!isTerminal && onPushOrder && (
                    <DropdownMenuItem
                      onClick={() => onPushOrder(row.original)}
                      disabled={isUpdating}
                      className="cursor-pointer font-medium flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300"
                    >
                      <div className="flex items-center gap-2">
                        <Truck className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>{handedToCourier ? "تفاصيل الإرسال للتوصيل" : "إرسال للتوصيل"}</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {!isTerminal && onSwitchOrder && (
                    <DropdownMenuItem
                      onClick={() => onSwitchOrder(row.original)}
                      disabled={isUpdating}
                      className="cursor-pointer font-medium flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <RefreshCw className="size-3.5 text-primary" />
                        <span>تحويل</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator />

                  {onUpdateStatus && availableStatuses.includes("confirmed") && (
                    <DropdownMenuItem
                      onClick={() => onUpdateStatus(row.original.id, "confirmed")}
                      disabled={isUpdating}
                      className="cursor-pointer font-semibold flex items-center justify-between text-xs text-blue-700 dark:text-blue-300"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-blue-600 dark:text-blue-400" />
                        <span>تأكيد</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {workspace === "admin" && onUpdateStatus && availableStatuses.includes("delivered") && (
                    <DropdownMenuItem
                      onClick={() => onUpdateStatus(row.original.id, "delivered")}
                      disabled={isUpdating}
                      className="cursor-pointer font-semibold flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>مستلمة</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {workspace === "admin" && onUpdateStatus && availableStatuses.includes("returned") && (
                    <DropdownMenuItem
                      onClick={() => onUpdateStatus(row.original.id, "returned")}
                      disabled={isUpdating}
                      className="cursor-pointer font-semibold flex items-center justify-between text-xs text-orange-800 dark:text-orange-300"
                    >
                      <div className="flex items-center gap-2">
                        <RotateCcw className="size-3.5 text-orange-700 dark:text-orange-400" />
                        <span>مرتجعة</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {onUpdateStatus && availableStatuses.includes("cancelled") && (
                    <DropdownMenuItem
                      onClick={() => onUpdateStatus(row.original.id, "cancelled")}
                      disabled={isUpdating}
                      className="cursor-pointer flex items-center justify-between text-xs text-red-700 dark:text-red-300"
                    >
                      <div className="flex items-center gap-2">
                        <XCircle className="size-3.5 text-red-600 dark:text-red-400" />
                        <span>إلغاء</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {onUpdateStatus && availableStatuses.includes("pending") && (
                    <DropdownMenuItem
                      onClick={() => onUpdateStatus(row.original.id, "pending")}
                      disabled={isUpdating}
                      className="cursor-pointer flex items-center justify-between text-xs text-amber-800 dark:text-amber-300"
                    >
                      <div className="flex items-center gap-2">
                        <RotateCcw className="size-3.5 text-amber-700 dark:text-amber-400" />
                        <span>إعادة انتظار</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {labelPdfUrl && (
                    <DropdownMenuItem
                      onClick={openLabelPdf}
                      className="cursor-pointer font-semibold text-purple-700 dark:text-purple-400 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Printer className="size-3.5" />
                        <span>طباعة</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    onClick={() => onCopyOrderId?.(row.original.id)}
                    disabled={!onCopyOrderId}
                    className="cursor-pointer flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Copy className="size-3.5" />
                      <span>نسخ رقم الطلبية</span>
                    </div>
                  </DropdownMenuItem>

                  {workspace === "admin" && onDeleteOrder && (
                    <DropdownMenuItem
                      onClick={() => onDeleteOrder(row.original)}
                      disabled={isUpdating}
                      variant="destructive"
                      className="cursor-pointer flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Trash2 className="size-3.5" />
                        <span>حذف الطلبية نهائياً</span>
                      </div>
                    </DropdownMenuItem>
                  )}

                  {row.original.phone && (
                    <DropdownMenuItem
                      onClick={() => window.open(`tel:${row.original.phone}`, "_self")}
                      className="cursor-pointer flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Phone className="size-3.5" />
                        <span>اتصال بالزبون</span>
                      </div>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
      enableHiding: false,
      enableSorting: false,
    },
  ];
}

export const recentOrdersColumns = createRecentOrdersColumns();
