"use client";

import * as React from "react";

import { AlertTriangle, Bot, Loader2, ShieldAlert, ShieldCheck, ShieldOff, ShieldQuestion } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

type RiskAction = "TRUST_SENDER" | "MOVE_TO_SPAMS" | "BLOCK_SENDER" | "MOVE_TO_ORDERS";

interface RiskOverrideDialogProps {
  order: OrderRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (orderId: string, patch: Partial<OrderRow>) => void;
}

export function RiskOverrideDialog({ order, open, onOpenChange, onUpdated }: RiskOverrideDialogProps) {
  const [busy, setBusy] = React.useState<RiskAction | null>(null);
  const [aiBusy, setAiBusy] = React.useState(false);
  const [aiVerdict, setAiVerdict] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setError(null);
      setAiVerdict(order?.aiRiskVerdict ?? null);
    }
  }, [open, order?.aiRiskVerdict]);

  if (!order) return null;

  const score = order.riskScore || 0;
  const decision = order.riskDecision || "ALLOW";
  const level = order.riskLevel || "LOW";
  const reasons =
    order.riskReasons && order.riskReasons.length > 0
      ? order.riskReasons
      : ["لا توجد مؤشرات خطر سلوكية مسجّلة — تقييم نظيف."];

  const requestAiVerdict = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setError(null);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(
        `/api/risk/orders/${encodeURIComponent(order.id)}/ai-verdict${isDemo ? "?demo=1" : ""}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ demo: isDemo }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { verdict?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.verdict) {
        setError(json?.error?.message || "تعذر استخراج حكم الوكيل الذكي.");
        return;
      }
      setAiVerdict(json.data.verdict);
      onUpdated?.(order.id, { aiRiskVerdict: json.data.verdict });
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطأ في الاتصال بالوكيل الذكي");
    } finally {
      setAiBusy(false);
    }
  };

  const runAction = async (action: RiskAction) => {
    if (busy) return;
    setBusy(action);
    setError(null);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(`/api/risk/orders/${encodeURIComponent(order.id)}${isDemo ? "?demo=1" : ""}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, demo: isDemo }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          isSpam: boolean;
          riskScore: number;
          riskLevel: string;
          riskDecision: string;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        const msg =
          res.status === 401
            ? "انتهت جلسة الإدارة. سجّل الدخول ثم أعد المحاولة."
            : json?.error?.message || "تعذر تطبيق إجراء المخاطر.";
        setError(msg);
        toast.add({ title: "فشل إجراء المخاطر", description: msg, type: "error" });
        return;
      }

      if (isDemo) {
        const repo = getOrdersRepository() as any;
        if (typeof repo.updateRiskDisposition === "function") {
          repo.updateRiskDisposition(order.id, {
            isSpam: json.data.isSpam,
            riskScore: json.data.riskScore,
            riskLevel: json.data.riskLevel,
            riskDecision: json.data.riskDecision,
          });
        }
      }

      onUpdated?.(order.id, {
        isSpam: json.data.isSpam,
        riskScore: json.data.riskScore,
        riskLevel: json.data.riskLevel,
        riskDecision: json.data.riskDecision,
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      }
      toast.add({
        title: json.data.isSpam ? "تم نقل الطلبية إلى جدول السبام" : "تم تحديث قرار المخاطر",
        description: `${order.id} → ${json.data.riskDecision}`,
        type: "success",
      });
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطأ شبكة";
      setError(msg);
      toast.add({ title: "فشل الاتصال", description: msg, type: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" className="max-h-[90dvh] overflow-y-auto text-right" dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldQuestion className="size-5 text-primary" />
            <span>فحص السلوك والمخاطر — #{order.id}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            تقييم سلوك الزبون وسجل التسليم وإدارة العزل بين الطلبيات وSpams.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-3 text-xs">
            <div>
              <span className="text-muted-foreground">الزبون</span>
              <p className="font-semibold">{order.customer}</p>
            </div>
            <div>
              <span className="text-muted-foreground">الهاتف</span>
              <p className="font-mono font-semibold" dir="ltr">
                {order.phone || "—"}
              </p>
            </div>
            <div>
              <span className="text-muted-foreground">الولاية</span>
              <p>{order.wilaya}</p>
            </div>
            <div>
              <span className="text-muted-foreground">المنتج</span>
              <p className="truncate">{order.items}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono">
                Score {score}/100
              </Badge>
              <Badge variant="secondary">{level}</Badge>
              <Badge
                className={
                  decision === "BLOCK"
                    ? "bg-rose-600 text-white"
                    : decision === "SPAM" || decision === "REVIEW"
                      ? "bg-amber-500 text-white"
                      : "bg-emerald-600 text-white"
                }
              >
                {decision}
              </Badge>
            </div>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="gap-1.5 text-xs"
              disabled={aiBusy}
              onClick={() => void requestAiVerdict()}
            >
              {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Bot className="size-3.5 text-primary" />}
              <span>تحليل الوكيل الذكي</span>
            </Button>
          </div>

          {aiVerdict ? (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs font-medium leading-relaxed text-foreground">
              {aiVerdict}
            </div>
          ) : null}

          <div className="rounded-md border p-3 text-xs space-y-1.5">
            <p className="font-bold mb-1">أسباب التقييم</p>
            {reasons.map((r) => (
              <div key={r} className="flex gap-2">
                <AlertTriangle className="size-3.5 shrink-0 text-amber-600 mt-0.5" />
                <span className="text-[11px] leading-relaxed">{r}</span>
              </div>
            ))}
          </div>

          {error ? (
            <Alert variant="destructive" className="py-2">
              <AlertTitle className="text-xs">تعذر التنفيذ</AlertTitle>
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={!!busy}
            onClick={() => void runAction("TRUST_SENDER")}
          >
            {busy === "TRUST_SENDER" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="size-3.5" />
            )}
            <span>توثيق الزبون (Trust)</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 border-amber-500/40 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
              disabled={!!busy}
              onClick={() => void runAction("MOVE_TO_SPAMS")}
            >
              {busy === "MOVE_TO_SPAMS" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="size-3.5" />
              )}
              <span>نقل إلى السبام</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="gap-1.5"
              disabled={!!busy}
              onClick={() => void runAction("BLOCK_SENDER")}
            >
              {busy === "BLOCK_SENDER" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ShieldOff className="size-3.5" />
              )}
              <span>حظر (Block)</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
