"use client";

import * as React from "react";

import { format, parseISO } from "date-fns";
import {
  AlertTriangle,
  Archive,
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
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "@/components/ui/toast";
import { formatDzd, getAppRepositoryMode, getOrdersRepository, orvaFetch } from "@/lib/orva-api";
import {
  workspaceSpamAiVerdictUrl,
  workspaceSpamOrderUrl,
  workspaceSpamsListUrl,
} from "@/lib/workspace/workspace-api";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";
import { isMemberWorkspace, useWorkspaceAudience, WorkspaceAudienceProvider } from "@/lib/workspace/workspace-audience";
import type {
  RiskOrderMutationAction,
  SpamAiJudgment,
  SpamAiReport,
  SpamQuarantineItem,
  SpamsListResponse,
} from "@/lib/risk/contracts";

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

function judgmentLabel(judgment: SpamAiJudgment | null): string | null {
  if (judgment === "SPAM") return "سبام";
  if (judgment === "SUSPICIOUS") return "مشبوه";
  if (judgment === "ALLOW") return "مسموح";
  return null;
}

function SpamJudgmentBlock({
  item,
  busy,
  showJudgeButton = true,
  onJudge,
}: {
  item: SpamQuarantineItem;
  busy: boolean;
  showJudgeButton?: boolean;
  onJudge: (orderId: string) => void;
}) {
  const label = judgmentLabel(item.aiJudgment);
  const hasVerdict = Boolean(item.aiJudgment || item.aiRiskVerdict);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {label ? (
        <Badge variant={item.aiJudgment === "SPAM" ? "destructive" : item.aiJudgment === "ALLOW" ? "secondary" : "outline"}>
          {label}
        </Badge>
      ) : null}
      {item.aiReport ? (
        <div className="flex flex-col gap-1 text-xs leading-relaxed">
          <p className="font-medium text-foreground">{item.aiReport.summary}</p>
          {item.aiReport.reasons.length > 0 ? (
            <ul className="flex flex-col gap-1 text-muted-foreground">
              {item.aiReport.reasons.map((reason) => (
                <li key={reason}>• {reason}</li>
              ))}
            </ul>
          ) : null}
          <p className="text-muted-foreground">{item.aiReport.recommendation}</p>
        </div>
      ) : item.aiRiskVerdict ? (
        <p className="text-xs leading-relaxed">{item.aiRiskVerdict}</p>
      ) : null}
      {showJudgeButton ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          className="w-fit gap-1.5"
          onClick={() => onJudge(item.orderId)}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Bot className="size-3.5" />}
          <span>{hasVerdict ? "إعادة الفحص" : "حكم الوكيل"}</span>
        </Button>
      ) : null}
    </div>
  );
}

function SpamRowActions({
  item,
  archived,
  busyAction,
  onAction,
}: {
  item: SpamQuarantineItem;
  archived: boolean;
  busyAction?: string;
  onAction: (item: SpamQuarantineItem, action: RiskOrderMutationAction) => void;
}) {
  if (archived) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={Boolean(busyAction)}
        className="gap-1"
        onClick={() => onAction(item, "UNARCHIVE")}
      >
        {busyAction === "UNARCHIVE" ? <Loader2 className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
        <span>إلغاء الأرشفة</span>
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={Boolean(busyAction)}
        className="justify-center gap-1"
        onClick={() => onAction(item, "MOVE_TO_ORDERS")}
      >
        {busyAction === "MOVE_TO_ORDERS" ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowLeftRight className="size-3.5" />}
        <span>إخراج للطلبيات</span>
      </Button>
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => onAction(item, "TRUST_SENDER")}>
          {busyAction === "TRUST_SENDER" ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
          <span>توثيق</span>
        </Button>
        {item.riskDecision !== "BLOCK" ? (
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => onAction(item, "BLOCK_SENDER")}>
            {busyAction === "BLOCK_SENDER" ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldOff className="size-3.5" />}
            <span>حظر</span>
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" disabled={Boolean(busyAction)} onClick={() => onAction(item, "ARCHIVE_FAKE_ORDER")}>
          {busyAction === "ARCHIVE_FAKE_ORDER" ? <Loader2 className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
          <span>أرشفة وهمية</span>
        </Button>
      </div>
    </div>
  );
}

function SpamsQuarantineWorkspace() {
  const audience = useWorkspaceAudience();
  const memberWorkspace = isMemberWorkspace(audience);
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
  const [section, setSection] = React.useState<"active" | "archived">("active");
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyById, setBusyById] = React.useState<Record<string, string>>({});
  const [aiBusyById, setAiBusyById] = React.useState<Record<string, boolean>>({});
  const [exportingCsv, setExportingCsv] = React.useState(false);

  const loadSpams = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const isDemo = getAppRepositoryMode() === "mock";
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "25",
        level: levelFilter,
        section,
      });
      if (searchQuery.trim()) qs.set("search", searchQuery.trim());
      if (isDemo) qs.set("demo", "1");

      const res = await orvaFetch(`${workspaceSpamsListUrl(audience)}?${qs.toString()}`);
      const json = (await res.json().catch(() => null)) as
        | SpamsListResponse
        | { success: false; error?: { message?: string } }
        | null;

      if (!res.ok || !json?.success) {
        setLoadError((json && "error" in json && json.error?.message) || "تعذر تحميل قائمة الطلبيات المعزولة (Spams).");
        setItems([]);
        return;
      }

      setItems(json.data);
      setSummary(json.summary);
      setTotalPages(json.pagination.totalPages);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "خطأ في الاتصال بالخادم.");
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  }, [page, levelFilter, searchQuery, section, audience]);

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
      const res = await orvaFetch(
        `${workspaceSpamOrderUrl(audience, item.orderId)}${isDemo && !memberWorkspace ? "?demo=1" : ""}`,
        {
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

      if (action === "ARCHIVE_FAKE_ORDER" || action === "UNARCHIVE" || action === "UNARCHIVE_FAKE_ORDER") {
        setItems((prev) => prev.filter((x) => x.orderId !== item.orderId));
        toast.add({
          title: action === "ARCHIVE_FAKE_ORDER" ? "تمت أرشفة الطلبية الوهمية" : "أُلغيت الأرشفة",
          description:
            action === "ARCHIVE_FAKE_ORDER"
              ? `الطلبية #${item.orderId} انتقلت إلى قسم المؤرشفة وبقيت سبام.`
              : `الطلبية #${item.orderId} عادت إلى السبام النشط.`,
          type: "success",
        });
      } else if (!updated.isSpam) {
        setItems((prev) => prev.filter((x) => x.orderId !== item.orderId));
        setSummary((prev) => ({
          ...prev,
          totalSpams: Math.max(0, prev.totalSpams - 1),
        }));
        toast.add({
          title: "تم نقل الطلبية إلى إدارة الطلبيات",
          description: !memberWorkspace && updated.leadSignalDispatched
            ? `أُعيدت الطلبية #${item.orderId} إلى Orders Management وتم إرسال إشارة Lead لـ Meta CAPI.`
            : `أُعيدت الطلبية #${item.orderId} إلى جدول إدارة الطلبيات بنجاح.`,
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
        `${workspaceSpamAiVerdictUrl(audience, orderId)}${isDemo && !memberWorkspace ? "?demo=1" : ""}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ demo: isDemo }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { verdict?: string; judgment?: SpamAiJudgment; report?: SpamAiReport };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.verdict || !json.data.judgment || !json.data.report) {
        toast.add({
          title: "تعذر استخراج تحليل الوكيل",
          description: json?.error?.message ?? "يرجى المحاولة لاحقاً.",
          type: "error",
        });
        return;
      }

      const verdictText = json.data.verdict;
      const judgment = json.data.judgment;
      const report = json.data.report;
      setItems((prev) =>
        prev.map((x) => (x.orderId === orderId ? { ...x, aiRiskVerdict: verdictText, aiJudgment: judgment, aiReport: report } : x)),
      );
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
    <div className="flex flex-col gap-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-6 text-rose-600" />
            <h1 className="font-bold text-xl sm:text-2xl">السبام</h1>
          </div>
          <p className="text-muted-foreground text-xs sm:text-sm">
            {memberWorkspace
              ? "الطلبيات المتوسطة والعالية الخطورة تُعزل هنا تلقائياً لحماية جدول إدارة الطلبيات."
              : "الطلبيات المتوسطة والعالية الخطورة تُعزل هنا تلقائياً لحماية جدول إدارة الطلبيات ومنع تسميم خوارزميات Meta CAPI وTikTok."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!memberWorkspace && (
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
          )}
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
            <CardDescription className="text-xs">
              {memberWorkspace ? "طلبيات محمية من الجدول الرئيسي" : "إشارات الإعلانات المحمية"}
            </CardDescription>
            <CardTitle className="font-bold text-2xl text-emerald-700 tabular-nums dark:text-emerald-400">
              {summary.blockedSignalsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            {memberWorkspace
              ? "هذه الطلبيات محجوبة عن جدول إدارة الطلبيات حتى تُراجع"
              : "أحداث Lead وCompletePayment وPurchase محجوبة عن البكسل وCAPI"}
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

      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="flex flex-col gap-3 border-b">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2">
              <CardTitle className="text-base">طلبيات السبام</CardTitle>
              <CardDescription className="text-xs">
                {section === "archived"
                  ? "الطلبيات الوهمية المؤرشفة تبقى ضمن السبام، وإلغاء الأرشفة يعيدها إلى القائمة النشطة فقط."
                  : "راجع أسباب العزل أو اطلب حكم الوكيل، ثم أخرج الطلبية أو أرشفها كوهمية."}
              </CardDescription>
              <ToggleGroup
                value={[section]}
                onValueChange={(next) => {
                  const values = Array.isArray(next) ? next : [];
                  const picked = values.find((value) => value !== section) ?? values[0];
                  if (picked === "active" || picked === "archived") {
                    setSection(picked);
                    setPage(1);
                    setItems([]);
                    setIsLoading(true);
                  }
                }}
                size="sm"
                variant="outline"
                spacing={0}
              >
                <ToggleGroupItem value="active">النشطة</ToggleGroupItem>
                <ToggleGroupItem value="archived">المؤرشفة</ToggleGroupItem>
              </ToggleGroup>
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
                  className="h-8 ps-8 text-xs"
                />
              </div>
              <Select
                value={levelFilter}
                onValueChange={(val) => {
                  setLevelFilter((val as typeof levelFilter) || "ALL");
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-40 text-xs">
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
          {isLoading ? (
            <div className="flex flex-col gap-3 p-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="hidden h-24 w-full md:block" />
            </div>
          ) : items.length === 0 ? (
            <Empty className="m-4 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CheckCircle2 />
                </EmptyMedia>
                <EmptyTitle>{section === "archived" ? "لا توجد طلبيات مؤرشفة" : "لا توجد طلبيات سبام نشطة"}</EmptyTitle>
                <EmptyDescription>
                  {section === "archived"
                    ? "الطلبيات الوهمية التي تؤرشفها تظهر هنا."
                    : "الطلبيات السليمة تبقى في جدول الطلبيات."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <div className="flex flex-col gap-3 p-3 md:hidden">
                {items.map((item) => (
                  <article key={item.orderId} className="flex flex-col gap-3 rounded-xl border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-bold">{item.orderId}</p>
                        <p className="truncate font-semibold">{item.customerName}</p>
                      </div>
                      <span className="font-bold text-sm tabular-nums">{formatDzd(item.totalDzd)}</span>
                    </div>
                    <RiskScoreBadge score={item.riskScore} level={item.riskLevel} />
                    {section === "active" ? (
                      <SpamJudgmentBlock
                        item={item}
                        busy={Boolean(aiBusyById[item.orderId])}
                        onJudge={(orderId) => void handleRequestAiVerdict(orderId)}
                      />
                    ) : item.aiJudgment || item.aiReport ? (
                      <SpamJudgmentBlock
                        item={item}
                        busy={false}
                        showJudgeButton={false}
                        onJudge={() => undefined}
                      />
                    ) : null}
                    <SpamRowActions
                      item={item}
                      archived={section === "archived"}
                      busyAction={busyById[item.orderId]}
                      onAction={(row, action) => void handleAction(row, action)}
                    />
                  </article>
                ))}
              </div>

              <div className="hidden min-w-0 max-w-full overflow-x-auto md:block">
                <Table className="w-full text-right">
                  <TableHeader className="bg-muted/40 text-xs">
                    <TableRow>
                      <TableHead className="text-right font-bold">الطلبية</TableHead>
                      <TableHead className="text-right font-bold">الزبون</TableHead>
                      <TableHead className="text-right font-bold">الأسباب والحكم</TableHead>
                      <TableHead className="hidden text-right font-bold xl:table-cell">حكم الوكيل</TableHead>
                      <TableHead className="text-right font-bold">الإجراءات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {items.map((item) => {
                      const fillSec =
                        item.behavioralSignals?.formFillDurationMs != null
                          ? (item.behavioralSignals.formFillDurationMs / 1000).toFixed(1)
                          : null;
                      return (
                        <TableRow key={item.orderId} className="align-top">
                          <TableCell className="px-3 py-3 whitespace-normal">
                            <div className="font-bold font-mono">{item.orderId}</div>
                            <div className="max-w-[180px] truncate text-muted-foreground">{item.productName}</div>
                            <div className="mt-1 font-bold tabular-nums">{formatDzd(item.totalDzd)}</div>
                            <div className="text-[10px] text-muted-foreground">{formatSpamDate(item.createdAt)}</div>
                          </TableCell>
                          <TableCell className="px-3 py-3 whitespace-normal">
                            <div className="font-semibold">{item.customerName}</div>
                            <div className="mt-1 hidden flex-col gap-1 xl:flex">
                              <div className="inline-flex items-center gap-1 font-mono text-primary" dir="ltr">
                                <Phone className="size-3" />
                                <span>{item.phone || "—"}</span>
                              </div>
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <MapPin className="size-3 shrink-0" />
                                <span>
                                  {item.wilaya} {item.commune ? `— ${item.commune}` : ""}
                                </span>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[280px] px-3 py-3 whitespace-normal">
                            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                              <RiskScoreBadge score={item.riskScore} level={item.riskLevel} />
                              {fillSec !== null ? (
                                <Badge variant="outline" className="font-mono text-[10px]">
                                  زمن الملء: {fillSec}s
                                </Badge>
                              ) : null}
                            </div>
                            <ul className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                              {item.riskReasons.map((reason) => (
                                <li key={reason} className="leading-snug">
                                  • {reason}
                                </li>
                              ))}
                            </ul>
                            <div className="mt-2 xl:hidden">
                              <SpamJudgmentBlock
                                item={item}
                                busy={Boolean(aiBusyById[item.orderId])}
                                showJudgeButton={section === "active"}
                                onJudge={(orderId) => void handleRequestAiVerdict(orderId)}
                              />
                            </div>
                          </TableCell>
                          <TableCell className="hidden max-w-[280px] px-3 py-3 whitespace-normal xl:table-cell">
                            <SpamJudgmentBlock
                              item={item}
                              busy={Boolean(aiBusyById[item.orderId])}
                              showJudgeButton={section === "active"}
                              onJudge={(orderId) => void handleRequestAiVerdict(orderId)}
                            />
                          </TableCell>
                          <TableCell className="px-3 py-3 whitespace-normal">
                            <SpamRowActions
                              item={item}
                              archived={section === "archived"}
                              busyAction={busyById[item.orderId]}
                              onAction={(row, action) => void handleAction(row, action)}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-muted-foreground text-xs">
              <span>
                صفحة {page} من {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  السابق
                </Button>
                <Button
                  type="button"
                  size="sm"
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

export function SpamsQuarantineShell({ workspace = "admin" }: { workspace?: WorkspaceAudience }) {
  return (
    <WorkspaceAudienceProvider audience={workspace}>
      <SpamsQuarantineWorkspace />
    </WorkspaceAudienceProvider>
  );
}
