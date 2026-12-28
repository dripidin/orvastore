"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { ShoppingBag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AbandonedOrderRecord } from "@/lib/conversion/abandoned-orders";
import { formatDzd, orvaFetch } from "@/lib/orva-api";

export const ABANDONED_DIALOG_SEEN_KEY = "orva_abandoned_dialog_seen_v1";
const MAX_VISIBLE_ROWS = 5;

export function clearAbandonedDialogSeen(): void {
  try {
    window.sessionStorage.removeItem(ABANDONED_DIALOG_SEEN_KEY);
  } catch {
    // Ignore storage access failures (e.g., restricted browsing mode)
  }
}

export function AbandonedOrdersSessionDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<AbandonedOrderRecord[]>([]);

  React.useEffect(() => {
    let cancelled = false;

    try {
      if (window.sessionStorage.getItem(ABANDONED_DIALOG_SEEN_KEY) === "1") {
        return;
      }
    } catch {
      return;
    }

    orvaFetch("/api/admin/abandoned-orders/?status=abandoned", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { success?: boolean; abandonedOrders?: AbandonedOrderRecord[] } | null) => {
        if (cancelled || !data?.success || !Array.isArray(data.abandonedOrders)) return;
        const pending = data.abandonedOrders.filter((r) => r.status === "abandoned");
        if (pending.length === 0) return;
        try {
          window.sessionStorage.setItem(ABANDONED_DIALOG_SEEN_KEY, "1");
        } catch {
          // Ignore storage write failures
        }
        setRows(pending);
        setOpen(true);
      })
      .catch(() => {
        // Stay silent on network/auth failures
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (rows.length === 0) return null;

  const visibleRows = rows.slice(0, MAX_VISIBLE_ROWS);
  const remainingCount = Math.max(0, rows.length - visibleRows.length);

  const handleViewAll = () => {
    setOpen(false);
    router.push("/dashboard/orders/?tab=abandoned");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent dir="rtl" size="sm" className="gap-4 border-border bg-popover p-5 text-popover-foreground">
        <DialogHeader className="pe-8">
          <DialogTitle className="flex items-center gap-2 font-bold text-base text-foreground">
            <ShoppingBag className="size-4 text-warning" aria-hidden="true" />
            <span>الطلبيات المتروكة</span>
            <Badge variant="outline" className="border-warning/40 bg-warning/10 font-mono text-foreground tabular-nums">
              {rows.length}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[46dvh] divide-y divide-border overflow-y-auto overscroll-contain rounded-xl border border-border bg-background">
          {visibleRows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={handleViewAll}
              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start transition-colors duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-foreground text-sm">{row.customerName || "—"}</div>
                <div className="truncate text-muted-foreground text-xs">
                  {row.wilayaName || "—"} · {row.productName || "—"}
                </div>
              </div>
              <div className="shrink-0 font-bold text-foreground text-sm tabular-nums">
                {formatDzd(Number(row.estimatedTotalDzd) || 0)}
              </div>
            </button>
          ))}
        </div>

        {remainingCount > 0 ? (
          <div className="text-center font-medium text-muted-foreground text-xs tabular-nums">+{remainingCount}</div>
        ) : null}

        <DialogFooter className="flex flex-row items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(false)}
            className="min-h-10 sm:min-h-9"
          >
            إغلاق
          </Button>
          <Button type="button" size="sm" onClick={handleViewAll} className="min-h-10 sm:min-h-9">
            عرض الكل
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
