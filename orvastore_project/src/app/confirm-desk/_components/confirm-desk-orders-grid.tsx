"use client";

import { useMemo } from "react";

import { type ColumnDef, useTable } from "@tanstack/react-table";

import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import { Badge } from "@/components/reui/badge";
import {
  DataGrid,
  DataGridContainer,
  type DataGridFeatures,
  dataGridFeatures,
} from "@/components/reui/data-grid/data-grid";
import { DataGridPagination } from "@/components/reui/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/reui/data-grid/data-grid-table";
import { Button } from "@/components/ui/button";
import type { StaffOrderQueueItem } from "@/lib/team/confirmation-team";

interface ConfirmDeskOrdersGridProps {
  orders: StaffOrderQueueItem[];
  loading: boolean;
  onReveal: (orderId: string) => void;
  onDiscount: (order: StaffOrderQueueItem) => void;
  onQuantity: (order: StaffOrderQueueItem) => void;
  onRemark: (orderId: string) => void;
}

export function ConfirmDeskOrdersGrid({
  orders,
  loading,
  onReveal,
  onDiscount,
  onQuantity,
  onRemark,
}: ConfirmDeskOrdersGridProps) {
  const columns = useMemo<ColumnDef<DataGridFeatures, StaffOrderQueueItem>[]>(
    () => [
      { accessorKey: "orderNumber", header: "الطلب" },
      { accessorKey: "customerName", header: "الزبون" },
      { accessorKey: "phone", header: "الهاتف" },
      { accessorKey: "wilaya", header: "الولاية" },
      {
        accessorKey: "status",
        header: "الحالة",
        cell: ({ row }) => (
          <Badge variant={row.original.status === "DELIVERED" ? "success-light" : "secondary"} size="sm">
            {row.original.isSpam ? "سبام" : row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "totalPayable",
        header: "المبلغ",
        cell: ({ row }) => <span className="tabular-nums">{row.original.totalPayable} د.ج</span>,
      },
      {
        id: "actions",
        header: "إجراءات",
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            <Button type="button" size="sm" variant="outline" onClick={() => onReveal(row.original.id)}>
              كشف
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => onDiscount(row.original)}>
              خصم
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => onQuantity(row.original)}>
              كمية
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onRemark(row.original.id)}>
              ملاحظة
            </Button>
            <OrderWhatsAppButton orderId={row.original.id} mode="member" compact />
          </div>
        ),
      },
    ],
    [onDiscount, onQuantity, onRemark, onReveal],
  );

  const table = useTable({
    features: dataGridFeatures,
    data: orders,
    columns,
    autoResetPageIndex: false,
    getRowId: (row) => row.id,
  });

  return (
    <DataGrid
      table={table}
      recordCount={orders.length}
      isLoading={loading}
      emptyMessage="لا توجد طلبيات ضمن هذا التصنيف حالياً"
    >
      <DataGridContainer>
        <DataGridTable />
      </DataGridContainer>
      <DataGridPagination />
    </DataGrid>
  );
}
