"use client";

import * as React from "react";

import { format, parseISO } from "date-fns";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  CheckCircle2,
  Download,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { formatDzd, getAppRepositoryMode, getOrdersRepository, orvaFetch } from "@/lib/orva-api";
import type { RiskOrderMutationAction, SpamQuarantineItem, SpamsListResponse } from "@/lib/risk/contracts";

function formatSpamDate(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return format(parsed, "dd MMM yyyy, HH:mm");
  } catch {
    return dateStr;
  }
}

function RiskScoreBadge({ score, level }: { score: number; level: string }) {
  if (score >= 80 || level === "CRITICAL") {
    return (
      <Badge className="gap-1 bg-rose-600 font-mono text-white text-xs">
        <ShieldOff className="size-3" />
        <span>{score}/100 (حرج)</span>
      </Badge>
    );
  }
  if (score >= 60 || level === "HIGH") {
    return (
      <Badge className="gap-1 bg-orange-600 font-mono text-white text-xs">
        <ShieldAlert className="size-3" />
        <span>{score}/100 (عالي)</span>
      </Badge>
    );
  }
  return (
    <Badge className="gap-1 bg-amber-500 font-mono text-white text-xs">
      <AlertTriangle className="size-3" />
      <span>{score}/100 (متوسط)</span>
    </Badge>
  );
}

export function SpamsQuarantineShell() {
  const [items, setItems] = React.useState<SpamQuarantineItem[]>([]);
  const [summary, setSummary] = React.useState({
    totalSpams: 0,
    blockedSignalsCount: 0,
    criticalCount: 0,
    todaySpamsCount: 0,
  });
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [levelFilter, setLevelFilter] = React.useState<"ALL" | "MEDIUM" | "HIGH" | "CRITICAL">("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(true);
  const hasLoadedRef = React.useRef(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyById, setBusyById] = React.useState<Record<string, string>>({});
  const [aiBusyById, setAiBusyById] = React.useState<Record<string, boolean>>({});
  const [exportingCsv, setExportingCsv] = React.useState(false);

  const loadSpams = React.useCallback(async () => {
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "25",
        level: levelFilter,
      });
      if (searchQuery.trim()) qs.set("search", searchQuery.trim());
      if (isDemo) qs.set("demo", "1");

      const res = await orvaFetch(`/api/risk/spams?${qs.toString()}`);
      const json = (await res.json().catch(() => null)) as
        | SpamsListResponse
        | { success: false; error?: { message?: string } }
        | null;

      if (!res.ok || !json?.success) {
        setLoadError((json && "error" in json && json.error?.message) || "تعذر تحميل قائمة الطلبيات المعزولة (Spams).");
        if (!hasLoadedRef.current) {
          setItems([]);
        }
        return;
      }

      hasLoadedRef.current = true;
      setItems(json.data);
      setSummary(json.summary);
      setTotalPages(json.pagination.totalPages);
      if (page > json.pagination.totalPages && json.pagination.totalPages >= 1) {
        setPage(json.pagination.totalPages);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "خطأ في الاتصال بالخادم.");
      if (!hasLoadedRef.current) {
        setItems([]);
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, levelFilter, searchQuery]);

  React.useEffect(() => {
    void loadSpams();
  }, [loadSpams]);

  React.useEffect(() => {
    const handleSync = () => {
      void loadSpams();
    };
    window.addEventListener("orva:orders-updated", handleSync);
    window.addEventListener("orva:repository-mode-changed", handleSync);
    return () => {
      window.removeEventListener("orva:orders-updated", handleSync);
      window.removeEventListener("orva:repository-mode-changed", handleSync);
    };
  }, [loadSpams]);

  const handleAction = async (item: SpamQuarantineItem, action: RiskOrderMutationAction) => {
    if (busyById[item.orderId]) return;
    setBusyById((prev) => ({ ...prev, [item.orderId]: action }));
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(`/api/risk/orders/${encodeURIComponent(item.orderId)}${isDemo ? "?demo=1" : ""}`, {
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
          leadSignalDispatched: boolean;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        toast.add({
          title: "تعذر تنفيذ الإجراء",
          description: json?.error?.message ?? "يرجى المحاولة مرة أخرى.",
          type: "error",
        });
        return;
      }

      const updated = json.data;
      if (isDemo) {
        const repo = getOrdersRepository() as any;
        if (typeof repo.updateRiskDisposition === "function") {
          repo.updateRiskDisposition(item.orderId, {
            isSpam: updated.isSpam,
            riskScore: updated.riskScore,
            riskLevel: updated.riskLevel,
            riskDecision: updated.riskDecision,
          });
        }
      }

      if (!updated.isSpam) {
        setItems((prev) => prev.filter((x) => x.orderId !== item.orderId));
        setSummary((prev) => ({
          ...prev,
          totalSpams: Math.max(0, prev.totalSpams - 1),
        }));
        toast.add({
          title: "تم نقل الطلبية إلى إدارة الطلبيات",
          description: updated.leadSignalDispatched
            ? `أُعيدت الطلبية #${item.orderId} إلى Orders Management وتم إرسال إشارة Lead لـ Meta CAPI.`
            : `أُعيدت الطلبية #${item.orderId} إلى جدول Orders Management بنجاح.`,
          type: "success",
        });
      } else {
        setItems((prev) =>
          prev.map((x) =>
            x.orderId === item.orderId
              ? {
                  ...x,
                  riskScore: updated.riskScore,
                  riskLevel: updated.riskLevel as SpamQuarantineItem["riskLevel"],
                  riskDecision: updated.riskDecision as SpamQuarantineItem["riskDecision"],
                }
              : x,
          ),
        );
        toast.add({
          title: "تم حظر الرقم والجهاز نهائياً",
          description: `أُدرج صاحب الطلبية #${item.orderId} في قائمة الحظر وجمهور الاستبعاد الإعلاني.`,
          type: "success",
        });
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      }
    } catch (err) {
      toast.add({
        title: "فشل الاتصال",
        description: err instanceof Error ? err.message : "خطأ شبكة",
        type: "error",
      });
    } finally {
      setBusyById((prev) => {
        const next = { ...prev };
        delete next[item.orderId];
        return next;
      });
    }
  };

  const handleRequestAiVerdict = async (orderId: string) => {
    if (aiBusyById[orderId]) return;
    setAiBusyById((prev) => ({ ...prev, [orderId]: true }));
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(
        `/api/risk/orders/${encodeURIComponent(orderId)}/ai-verdict${isDemo ? "?demo=1" : ""}`,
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
        toast.add({
          title: "تعذر استخراج تحليل الوكيل",
          description: json?.error?.message ?? "يرجى المحاولة لاحقاً.",
          type: "error",
        });
        return;
      }

      const verdictText = json.data.verdict;
      setItems((prev) => prev.map((x) => (x.orderId === orderId ? { ...x, aiRiskVerdict: verdictText } : x)));
    } catch (err) {
      toast.add({
        title: "خطأ في الاتصال بالوكيل الذكي",
        description: err instanceof Error ? err.message : "خطأ شبكة",
        type: "error",
      });
    } finally {
      setAiBusyById((prev) => ({ ...prev, [orderId]: false }));
    }
  };

  const handleExportExclusionCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const res = await orvaFetch(`/api/risk/exclusion-export${isDemo ? "?demo=1" : ""}`);
      if (!res.ok) {
        toast.add({ title: "تعذر تصدير الملف", description: "تحقق من جلسة الإدارة.", type: "error" });
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `orva-ad-exclusion-sha256-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.add({
        title: "تم تصدير جمهور الاستبعاد (SHA-256)",
        description: "الملف جاهز للرفع في Meta Custom Audiences وTikTok Audience Manager لاستبعاد حسابات السبام.",
        type: "success",
      });
    } catch (err) {
      toast.add({
        title: "فشل تصدير الملف",
        description: err instanceof Error ? err.message : "خطأ شبكة",
        type: "error",
      });
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-6 text-rose-600" />
            <h1 className="font-bold text-xl sm:text-2xl">عزل الطلبيات الوهمية والمشبوهة (Spams)</h1>
          </div>
          <p className="text-muted-foreground text-xs sm:text-sm">
            الطلبيات المتوسطة والعالية الخطورة تُعزل هنا تلقائياً لحماية جدول إدارة الطلبيات ومنع تسميم خوارزميات Meta
            CAPI وTikTok.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            disabled={exportingCsv}
            onClick={() => void handleExportExclusionCsv()}
          >
            {exportingCsv ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            <span>تصدير جمهور الاستبعاد (SHA-256 CSV)</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5 text-xs"
            disabled={isLoading}
            onClick={() => void loadSpams()}
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-rose-500/25 bg-rose-500/[0.03]">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">إجمالي المعزول في Spams</CardDescription>
            <CardTitle className="font-bold text-2xl tabular-nums">{summary.totalSpams}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            مخفية تماماً من جدول Orders Management وإحصائيات المبيعات
          </CardContent>
        </Card>

        <Card className="border-emerald-500/25 bg-emerald-500/[0.03]">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">إشارات الإعلانات المحمية</CardDescription>
            <CardTitle className="font-bold text-2xl text-emerald-700 tabular-nums dark:text-emerald-400">
              {summary.blockedSignalsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            أحداث Lead وCompletePayment وPurchase محجوبة عن البكسل وCAPI
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">خطورة حرجة / حظر تلقائي (80+)</CardDescription>
            <CardTitle className="font-bold text-2xl text-rose-600 tabular-nums">{summary.criticalCount}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            سلوك بوت، أرقام وهمية، أو بصمات أجهزة مكررة
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">معزول خلال اليوم</CardDescription>
            <CardTitle className="font-bold text-2xl tabular-nums">{summary.todaySpamsCount}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            يمكن استعادة أي طلبية سليمة بضغطة زر واحدة
          </CardContent>
        </Card>
      </div>

      {loadError ? (
        <Alert variant="destructive">
          <AlertTitle>خطأ في التحميل</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : null}

      {/* Main Quarantine Table */}
      <Card>
        <CardHeader className="border-b pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">جدول الطلبيات المعزولة (Spam Quarantine)</CardTitle>
              <CardDescription className="text-xs">
                راجع أسباب العزل السلوكي أو اطلب حكم الوكيل الذكي المباشر، ثم أخرج الطلبية للطلبيات العادية أو احظر
                المرسل.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-2.5 start-2.5 size-4 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="بحث بالرقم، الاسم، الهاتف، الولاية..."
                  className="h-9 ps-8 text-xs"
                />
              </div>
              <Select
                value={levelFilter}
                onValueChange={(val) => {
                  setLevelFilter((val as typeof levelFilter) || "ALL");
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-9 w-40 text-xs">
                  <SelectValue placeholder="مستوى الخطورة" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">جميع المستويات</SelectItem>
                  <SelectItem value="CRITICAL">حرج (Critical 80+)</SelectItem>
                  <SelectItem value="HIGH">عالي (High 60–79)</SelectItem>
                  <SelectItem value="MEDIUM">متوسط (Medium 40–59)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table className="w-full table-auto text-right">
              <TableHeader className="bg-muted/40 text-xs">
                <TableRow>
                  <TableHead className="text-right font-bold">الطلبية والمنتج</TableHead>
                  <TableHead className="text-right font-bold">الزبون والولاية</TableHead>
                  <TableHead className="text-right font-bold">درجة الخطورة والمؤشرات السلوكية</TableHead>
                  <TableHead className="text-right font-bold">حكم الوكيل الذكي (مباشر)</TableHead>
                  <TableHead className="text-left font-bold">الإجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {isLoading ? (
                  (["spams-sk-1", "spams-sk-2", "spams-sk-3", "spams-sk-4", "spams-sk-5"] as const).map(
                    (skKey, idx) => (
                      <TableRow key={skKey} data-testid={idx === 0 ? "orva-skeleton" : undefined}>
                        <TableCell className="px-3 py-3">
                          <div className="space-y-2">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-3 w-32" />
                            <Skeleton className="h-4 w-20" />
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <div className="space-y-2">
                            <Skeleton className="h-4 w-28" />
                            <Skeleton className="h-3.5 w-24" />
                            <Skeleton className="h-3 w-32" />
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <div className="space-y-2">
                            <Skeleton className="h-5 w-24 rounded-full" />
                            <Skeleton className="h-3 w-44" />
                            <Skeleton className="h-3 w-36" />
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <Skeleton className="h-8 w-36 rounded-md" />
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <div className="space-y-1.5">
                            <Skeleton className="h-7 w-full rounded-md" />
                            <div className="flex gap-1.5">
                              <Skeleton className="h-7 flex-1 rounded-md" />
                              <Skeleton className="h-7 flex-1 rounded-md" />
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    ),
                  )
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-36 text-center text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <CheckCircle2 className="size-7 text-emerald-500/80" />
                        <span className="font-semibold text-foreground">لا توجد طلبيات سبام معزولة حالياً</span>
                        <span className="text-[11px]">
                          جميع الطلبيات السليمة تمر مباشرة إلى جدول Orders Management.
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => {
                    const rowBusy = busyById[item.orderId];
                    const aiBusy = Boolean(aiBusyById[item.orderId]);
                    const fillSec =
                      item.behavioralSignals?.formFillDurationMs != null
                        ? (item.behavioralSignals.formFillDurationMs / 1000).toFixed(1)
                        : null;

                    return (
                      <TableRow key={item.orderId} className="align-top hover:bg-muted/25">
                        <TableCell className="min-w-[165px] px-3 py-3">
                          <div className="font-bold font-mono text-foreground">{item.orderId}</div>
                          <div className="max-w-[180px] truncate text-[11px] text-muted-foreground">
                            {item.productName}
                          </div>
                          <div className="mt-1 font-bold text-primary tabular-nums">{formatDzd(item.totalDzd)}</div>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            {formatSpamDate(item.createdAt)}
                          </div>
                        </TableCell>

                        <TableCell className="min-w-[175px] px-3 py-3">
                          <div className="font-semibold text-foreground">{item.customerName}</div>
                          <a
                            href={item.phone ? `tel:${item.phone}` : undefined}
                            dir="ltr"
                            className="mt-0.5 inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
                          >
                            <Phone className="size-3" />
                            <span>{item.phone || "—"}</span>
                          </a>
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                            <MapPin className="size-3 shrink-0" />
                            <span>
                              {item.wilaya} {item.commune ? `— ${item.commune}` : ""}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="min-w-[220px] max-w-[300px] whitespace-normal break-words px-3 py-3 align-top">
                          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                            <RiskScoreBadge score={item.riskScore} level={item.riskLevel} />
                            {fillSec !== null && (
                              <Badge variant="outline" className="font-mono text-[10px]">
                                زمن الملء: {fillSec}s
                              </Badge>
                            )}
                            {item.wilayaWarning && item.wilayaDeliveryRate !== null && (
                              <Badge variant="outline" className="border-amber-500/50 text-[10px] text-amber-700">
                                تسليم الولاية: {item.wilayaDeliveryRate}%
                              </Badge>
                            )}
                          </div>
                          <ul className="space-y-1 text-[11px] text-muted-foreground">
                            {item.riskReasons.map((reason) => (
                              <li key={reason} className="break-words leading-snug">
                                • {reason}
                              </li>
                            ))}
                          </ul>
                        </TableCell>

                        <TableCell className="min-w-[230px] max-w-[320px] whitespace-normal break-words px-3 py-3 align-top">
                          {item.aiRiskVerdict ? (
                            <div className="w-full min-w-0 space-y-1.5">
                              <div className="w-full whitespace-normal break-words rounded-lg border border-primary/25 bg-primary/5 p-2.5 font-medium text-foreground text-xs leading-relaxed">
                                {item.aiRiskVerdict}
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="h-6 gap-1 text-[11px] text-muted-foreground"
                                disabled={aiBusy}
                                onClick={() => void handleRequestAiVerdict(item.orderId)}
                              >
                                {aiBusy ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                                <span>إعادة فحص الوكيل</span>
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              className="h-8 gap-1.5 border-primary/30 text-xs hover:bg-primary/10"
                              disabled={aiBusy}
                              onClick={() => void handleRequestAiVerdict(item.orderId)}
                            >
                              {aiBusy ? (
                                <Loader2 className="size-3.5 animate-spin text-primary" />
                              ) : (
                                <Bot className="size-3.5 text-primary" />
                              )}
                              <span>تحليل الوكيل الذكي</span>
                            </Button>
                          )}
                        </TableCell>

                        <TableCell className="w-[180px] min-w-[175px] whitespace-normal px-3 py-3 text-left align-top">
                          <div className="flex flex-col items-stretch gap-1.5">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              className="h-7 w-full justify-center gap-1 border-emerald-500/40 px-2.5 font-semibold text-[11px] text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                              disabled={Boolean(rowBusy)}
                              onClick={() => void handleAction(item, "MOVE_TO_ORDERS")}
                              title="إخراج من السبام ونقلها إلى جدول إدارة الطلبيات"
                            >
                              {rowBusy === "MOVE_TO_ORDERS" ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <ArrowLeftRight className="size-3" />
                              )}
                              <span>إخراج للطلبيات</span>
                            </Button>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                className="h-7 min-w-[74px] flex-1 justify-center gap-1 border-blue-500/40 px-2 text-[11px] text-blue-700 hover:bg-blue-500/10 dark:text-blue-300"
                                disabled={Boolean(rowBusy)}
                                onClick={() => void handleAction(item, "TRUST_SENDER")}
                                title="توثيق الزبون ونقل الطلبية إلى إدارة الطلبيات"
                              >
                                {rowBusy === "TRUST_SENDER" ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  <ShieldCheck className="size-3" />
                                )}
                                <span>توثيق</span>
                              </Button>

                              {item.riskDecision !== "BLOCK" && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="destructive"
                                  className="h-7 min-w-[74px] flex-1 justify-center gap-1 px-2 text-[11px]"
                                  disabled={Boolean(rowBusy)}
                                  onClick={() => void handleAction(item, "BLOCK_SENDER")}
                                  title="حظر الهاتف والجهاز نهائياً"
                                >
                                  {rowBusy === "BLOCK_SENDER" ? (
                                    <Loader2 className="size-3 animate-spin" />
                                  ) : (
                                    <ShieldOff className="size-3" />
                                  )}
                                  <span>حظر</span>
                                </Button>
                              )}
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-muted-foreground text-xs">
              <span>
                صفحة {page} من {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  التالي
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
