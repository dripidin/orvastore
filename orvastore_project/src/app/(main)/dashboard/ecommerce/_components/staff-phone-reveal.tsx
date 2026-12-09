"use client";

import * as React from "react";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { orvaFetch } from "@/lib/orva-api";
import { workspaceOrdersApi } from "@/lib/workspace/workspace-api";
import { isMemberWorkspace, useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import type { OrderRow } from "./recent-orders-table/schema";

export function StaffPhoneReveal({
  order,
  onRevealed,
  className,
}: {
  order: OrderRow;
  onRevealed?: (orderId: string, phone: string) => void;
  className?: string;
}) {
  const audience = useWorkspaceAudience();
  const memberWorkspace = isMemberWorkspace(audience);
  const [busy, setBusy] = React.useState(false);
  const revealed = !memberWorkspace || Boolean(order.phoneRevealed);

  if (revealed) {
    return order.phone ? (
      <a
        href={`tel:${order.phone}`}
        className={className ?? "text-primary hover:underline font-mono font-semibold"}
        dir="ltr"
      >
        {order.phone}
      </a>
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  }

  async function handleReveal(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const res = await orvaFetch(workspaceOrdersApi(audience), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reveal", orderId: order.id }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; phone?: string; error?: string } | null;
      const phone = String(json?.phone ?? "").trim();
      if (!res.ok || !json?.success || !phone) {
        toast.add({
          title: "تعذر إظهار الرقم",
          description: json?.error || "حاول مرة أخرى.",
          type: "error",
        });
        return;
      }
      onRevealed?.(order.id, phone);
    } catch (err) {
      toast.add({
        title: "تعذر إظهار الرقم",
        description: err instanceof Error ? err.message : "حاول مرة أخرى.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5" dir="ltr">
      <span className="font-mono text-[11px] text-muted-foreground">{order.phone || "••••••••••"}</span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="h-6 px-1.5 text-[10px]"
        disabled={busy}
        onClick={handleReveal}
      >
        {busy ? <Loader2 className="size-3 animate-spin" /> : "كشف"}
      </Button>
    </div>
  );
}
