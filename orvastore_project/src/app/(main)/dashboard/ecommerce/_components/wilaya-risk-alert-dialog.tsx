"use client";

import * as React from "react";

import { AlertTriangle, CheckCircle2, Loader2, MapPin, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { getAppRepositoryMode, getOrdersRepository, orvaFetch } from "@/lib/orva-api";

import type { OrderRow } from "./recent-orders-table/schema";

interface WilayaRiskAlertDialogProps {
  order: OrderRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMovedToSpams?: (orderId: string) => void;
}

export function WilayaRiskAlertDialog({ order, open, onOpenChange, onMovedToSpams }: WilayaRiskAlertDialogProps) {
  const [moving, setMoving] = React.useState(false);

  if (!order) return null;

  const ratePct = order.wilayaDeliveryRate;
  const reasons =
    order.riskReasons && order.riskReasons.length > 0
      ? order.riskReasons
      : [
          ratePct != null
            ? `نسبة التسليم التاريخية في هذه الولاية منخفضة (${ratePct}%).`
            : "الولاية مصنّفة ضمن المناطق ذات نسبة التسليم المنخفضة (< 70%).",
        ];

  const handleMoveToSpams = async () => {
    if (moving) return;
    setMoving(true);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(`/api/risk/orders/${encodeURIComponent(order.id)}${isDemo ? "?demo=1" : ""}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "MOVE_TO_SPAMS",
          reason: "نقل يدوي من نافذة تنبيه الولاية منخفضة التسليم",
          demo: isDemo,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        toast.add({
          title: "تعذر النقل إلى السبام",
          description: json?.error?.message || "يرجى التحقق من الجلسة وإعادة المحاولة.",
          type: "error",
        });
        return;
      }

      if (isDemo) {
        const repo = getOrdersRepository() as any;
        if (typeof repo.updateRiskDisposition === "function") {
          repo.updateRiskDisposition(order.id, {
            isSpam: true,
            riskDecision: "SPAM",
            riskLevel: "MEDIUM",
            riskScore: 55,
          });
        }
      }

      onMovedToSpams?.(order.id);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      }
      toast.add({
        title: "تم نقل الطلبية إلى جدول السبام",
        description: `الطلبية #${order.id} أصبحت الآن في قسم Spams ويمكنك استعادتها في أي وقت.`,
        type: "success",
      });
      onOpenChange(false);
    } catch (err) {
      toast.add({
        title: "فشل الاتصال",
        description: err instanceof Error ? err.message : "خطأ في الشبكة",
        type: "error",
      });
    } finally {
      setMoving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" className="text-right" dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            <span>تنبيه نسبة التسليم في الولاية — #{order.id}</span>
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed pt-1">
            سلوك الزبون وسجله نظيفان لذلك لم تُعزل الطلبية في السبام تلقائياً، ولكن هذه الولاية تسجل نسبة توصيل منخفضة
            تستدعي تأكيداً هاتفياً واضحاً.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <MapPin className="size-3.5 text-amber-600" />
                {order.wilaya} — {order.commune}
              </span>
              {ratePct !== null && ratePct !== undefined ? (
                <Badge className="bg-amber-600 text-white font-mono">نسبة التسليم: {ratePct}%</Badge>
              ) : (
                <Badge variant="outline" className="border-amber-500 text-amber-700">
                  أقل من 70%
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-amber-500/15">
              <div>
                <span className="text-muted-foreground">الزبون:</span>{" "}
                <span className="font-semibold text-foreground">{order.customer}</span>
              </div>
              <div>
                <span className="text-muted-foreground">الهاتف:</span>{" "}
                <span className="font-mono font-semibold text-foreground" dir="ltr">
                  {order.phone || "—"}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
            <p className="font-semibold text-foreground">ملاحظة النظام:</p>
            {reasons.map((reason) => (
              <p key={reason} className="text-muted-foreground leading-relaxed">
                • {reason}
              </p>
            ))}
          </div>
        </div>

        <DialogFooter className="flex-row gap-2 sm:justify-between pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={moving}
            onClick={() => onOpenChange(false)}
          >
            <CheckCircle2 className="size-3.5 text-emerald-600" />
            <span>إبقاء في إدارة الطلبيات</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="gap-1.5"
            disabled={moving}
            onClick={() => void handleMoveToSpams()}
          >
            {moving ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldAlert className="size-3.5" />}
            <span>نقل إلى جدول السبام</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
