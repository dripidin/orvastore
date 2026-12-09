"use client";

import * as React from "react";

import { CheckCircle2, Clock, Loader2, MessageCircle, RefreshCw, Send, ShoppingBag, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import type { AbandonedOrderRecord, AbandonedOrderStatus } from "@/lib/conversion/abandoned-orders";

interface AbandonedOrdersPanelProps {
  mode: "admin" | "member";
}

const FILTER_OPTIONS: Array<{ id: AbandonedOrderStatus | "all"; label: string }> = [
  { id: "abandoned", label: "بانتظار الاسترجاع" },
  { id: "recovered", label: "تم استرجاعها" },
  { id: "dismissed", label: "مستبعدة" },
  { id: "all", label: "الكل" },
];

export function AbandonedOrdersPanel({ mode }: AbandonedOrdersPanelProps) {
  const [statusFilter, setStatusFilter] = React.useState<AbandonedOrderStatus | "all">("abandoned");
  const [rows, setRows] = React.useState<AbandonedOrderRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const loadRows = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/abandoned-orders?status=${encodeURIComponent(statusFilter)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = (await res.json()) as { success?: boolean; abandonedOrders?: AbandonedOrderRecord[] };
      if (data.success && Array.isArray(data.abandonedOrders)) {
        setRows(data.abandonedOrders);
      }
    } catch {
      toast.add({ title: "تعذر تحميل قائمة السلات المتروكة.", type: "error" });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const handleStatusChange = async (id: string, nextStatus: AbandonedOrderStatus) => {
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/abandoned-orders", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        toast.add({ title: data.error ?? "تعذر تحديث الحالة.", type: "error" });
        return;
      }
      toast.add({
        title: nextStatus === "recovered" ? "تم تعليم السلة كمسترجعة." : "تم استبعاد السلة.",
        type: "success",
      });
      await loadRows();
    } catch {
      toast.add({ title: "حدث خطأ أثناء التحديث.", type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const handleWhatsAppFollowup = async (abandonedId: string, channel: "wa_me" | "cloud_api") => {
    setBusyId(abandonedId);
    try {
      const res = await fetch("/api/orders/whatsapp", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ abandonedId, templateKey: "abandoned", channel }),
      });
      const data = (await res.json()) as { success?: boolean; waUrl?: string; error?: string };
      if (!res.ok || !data.success) {
        toast.add({ title: data.error ?? "تعذر إرسال تذكير واتساب.", type: "error" });
        return;
      }
      if (channel === "wa_me" && data.waUrl) {
        window.open(data.waUrl, "_blank", "noopener,noreferrer");
      } else {
        toast.add({ title: "تم إرسال رسالة تذكير WhatsApp Cloud للعميل.", type: "success" });
      }
    } catch {
      toast.add({ title: "تعذر التواصل مع خدمة واتساب.", type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card dir="rtl">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <ShoppingBag className="size-4 text-amber-600" aria-hidden="true" />
              <span>الطلبيات والسلات المتروكة (Abandoned Checkouts)</span>
            </CardTitle>
            <CardDescription className="text-xs">
              {mode === "member"
                ? "الأرقام محمية تلقائياً لحماية خصوصية الزبائن — يمكنك تذكير العميل عبر WhatsApp Cloud API."
                : "التقاط تلقائي لأرقام الزبائن الذين بدأوا تعبئة النموذج ولم يكملوا الإرسال، مع تذكير واتساب فوري."}
            </CardDescription>
          </div>

          <Button type="button" size="sm" variant="outline" onClick={() => void loadRows()} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span className="mr-1.5">تحديث</span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2">
          {FILTER_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              size="sm"
              variant={statusFilter === opt.id ? "default" : "outline"}
              onClick={() => setStatusFilter(opt.id)}
              className="h-7 text-xs"
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground text-xs">
            <Loader2 className="ml-2 size-4 animate-spin" aria-hidden="true" />
            جاري تحميل السلات المتروكة...
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground text-xs">
            لا توجد طلبيات متروكة ضمن هذا الفلتر حالياً.
          </div>
        ) : (
          <div className="space-y-2.5">
            {rows.map((row) => (
              <div
                key={row.id}
                className="flex flex-col justify-between gap-3 rounded-xl border bg-muted/20 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-foreground">{row.customerName || "زائر غير مسمى"}</span>
                    <span className="rounded-md bg-background px-2 py-0.5 font-mono text-xs border" dir="ltr">
                      {mode === "admin" ? row.customerPhone : row.customerPhoneMasked}
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        row.status === "recovered"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
                          : row.status === "dismissed"
                            ? "text-muted-foreground"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-800"
                      }
                    >
                      {row.status === "recovered"
                        ? `تم استرجاعها (${row.recoveredOrderId ?? ""})`
                        : row.status === "dismissed"
                          ? "مستبعدة"
                          : "متروكة"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      المنتج: <strong className="text-foreground">{row.productName || row.packId}</strong>
                      {row.variantLabel ? ` (${row.variantLabel})` : ""}
                    </span>
                    <span>•</span>
                    <span>
                      {row.wilayaName || `ولاية ${row.wilayaCode}`}
                      {row.communeName ? ` — ${row.communeName}` : ""}
                    </span>
                    {row.estimatedTotalDzd > 0 && (
                      <>
                        <span>•</span>
                        <span className="font-mono font-bold text-amber-700">
                          {new Intl.NumberFormat("fr-DZ").format(row.estimatedTotalDzd)} د.ج
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Clock className="size-3" aria-hidden="true" />
                    <span>آخر تفاعل: {row.updatedAt ? new Date(row.updatedAt).toLocaleString("ar-DZ") : "—"}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {row.status === "abandoned" && mode === "admin" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === row.id}
                      onClick={() => void handleWhatsAppFollowup(row.id, "wa_me")}
                      className="h-8 gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 text-xs"
                    >
                      <MessageCircle className="size-3.5" aria-hidden="true" />
                      واتساب wa.me
                    </Button>
                  )}

                  {row.status === "abandoned" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === row.id}
                      onClick={() => void handleWhatsAppFollowup(row.id, "cloud_api")}
                      className="h-8 gap-1 text-xs"
                    >
                      <Send className="size-3.5 text-blue-600" aria-hidden="true" />
                      تذكير Cloud
                    </Button>
                  )}

                  {row.status !== "recovered" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === row.id}
                      onClick={() => void handleStatusChange(row.id, "recovered")}
                      className="h-8 gap-1 text-emerald-700 text-xs"
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      تعليم كمسترجع
                    </Button>
                  )}

                  {row.status === "abandoned" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busyId === row.id}
                      onClick={() => void handleStatusChange(row.id, "dismissed")}
                      className="h-8 gap-1 text-muted-foreground text-xs"
                    >
                      <XCircle className="size-3.5" aria-hidden="true" />
                      استبعاد
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
