"use client";

import * as React from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import {
  BarChart3,
  ExternalLink,
  MapPin,
  MessageCircle,
  MessageSquare,
  Package,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Truck,
  UserPlus,
  Users,
} from "lucide-react";

import { OrderMoneyReports } from "@/components/reports/order-money-reports";
import { TeamAdminBlockChat } from "@/components/team/team-admin-chat";
import type { TeamChatMessageItem } from "@/components/team/team-chat-thread";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useTeamChatUnread } from "@/hooks/use-team-chat-inbox";
import { orvaFetch } from "@/lib/orva-api";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";
import {
  getTeamChatUnreadSnapshot,
  markAdminMemberRead,
  requestTeamChatBrowserPermission,
  setTeamChatViewing,
} from "@/lib/team/team-chat-notify";

import {
  type ConfirmationMemberReportView,
  ConfirmationTeamInsights,
  type TeamAuditView,
} from "./confirmation-team-insights";

type Member = {
  id: string;
  name: string;
  username: string;
  active: boolean;
  createdAt?: string;
  payoutRateDzd?: number | null;
  maxDiscountPercent?: number;
};

type Kpi = {
  memberId: string;
  name: string;
  active?: boolean;
  revealed: number;
  confirmed: number;
  rejected: number;
  noAnswer: number;
  confirmationRate: number;
};

const TEAM_API = "/api/team/confirmation/";

export function ConfirmationTeamPanel() {
  const searchParams = useSearchParams();
  const chatUnread = useTeamChatUnread();
  const [members, setMembers] = React.useState<Member[]>([]);
  const [kpi, setKpi] = React.useState<Kpi[]>([]);
  const [messages, setMessages] = React.useState<TeamChatMessageItem[]>([]);
  const [selectedMemberId, setSelectedMemberId] = React.useState<string>("");
  const [activeTab, setActiveTab] = React.useState<"team" | "reports" | "chat">(
    searchParams.get("chat") === "1" ? "chat" : "team",
  );
  const [audit, setAudit] = React.useState<TeamAuditView[]>([]);
  const [reports, setReports] = React.useState<ConfirmationMemberReportView[]>([]);
  const [memberPayoutDrafts, setMemberPayoutDrafts] = React.useState<Record<string, string>>({});
  const [inspectedOrder, setInspectedOrder] = React.useState<ChatOrderMentionSummary | null>(null);

  const [name, setName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [createPayoutRate, setCreatePayoutRate] = React.useState("");
  const [payoutRate, setPayoutRate] = React.useState("100");
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [resettingPassword, setResettingPassword] = React.useState<string | null>(null);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await orvaFetch(`${TEAM_API}?actor=admin`);
      const data = await response.json();
      if (!response.ok) {
        if (!silent) setError(data.error || "تعذر تحميل بيانات فريق التأكيد");
        return;
      }
      const nextMembers: Member[] = Array.isArray(data.members) ? data.members : [];
      setMembers(nextMembers);
      setKpi(Array.isArray(data.kpi) ? data.kpi : []);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setAudit(Array.isArray(data.audit) ? data.audit : []);
      setReports(Array.isArray(data.reports) ? data.reports : []);
      if (!silent) {
        const nextDrafts: Record<string, string> = {};
        for (const member of nextMembers) {
          nextDrafts[member.id] = member.payoutRateDzd == null ? "" : String(member.payoutRateDzd);
        }
        setMemberPayoutDrafts(nextDrafts);
      }
      if (data.payoutRateDzd != null) {
        setPayoutRate(String(data.payoutRateDzd));
        setCreatePayoutRate((prev) => (prev ? prev : String(data.payoutRateDzd)));
      }
      setSelectedMemberId((prev) => {
        if (prev && nextMembers.some((m) => m.id === prev)) return prev;
        const unreadEntries = Object.entries(getTeamChatUnreadSnapshot().byMember).sort((a, b) => b[1] - a[1]);
        const topUnread = unreadEntries.find(([id, count]) => count > 0 && nextMembers.some((m) => m.id === id));
        return topUnread?.[0] ?? nextMembers[0]?.id ?? "";
      });
    } catch {
      if (!silent) setError("تعذر تحميل بيانات فريق التأكيد");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load().catch(() => undefined);
  }, [load]);

  React.useEffect(() => {
    if (searchParams.get("chat") === "1") setActiveTab("chat");
  }, [searchParams]);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load(true).catch(() => undefined);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  React.useEffect(() => {
    const open = activeTab === "chat" && Boolean(selectedMemberId);
    setTeamChatViewing({ open, memberId: open ? selectedMemberId : undefined });
  }, [activeTab, selectedMemberId]);

  React.useEffect(() => {
    if (activeTab === "chat") requestTeamChatBrowserPermission();
  }, [activeTab]);

  React.useEffect(() => {
    if (activeTab === "chat" && selectedMemberId) {
      markAdminMemberRead(messages, selectedMemberId);
    }
  }, [activeTab, messages, selectedMemberId]);

  React.useEffect(() => {
    return () => setTeamChatViewing({ open: false });
  }, []);

  const handleSaveMemberSettings = React.useCallback(
    async (memberId: string, patch: { payoutRateDzd?: string; maxDiscountPercent?: number }) => {
      setError("");
      try {
        const res = await orvaFetch(TEAM_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            actor: "admin",
            action: "update_member_settings",
            id: memberId,
            payoutRateDzd: patch.payoutRateDzd,
            maxDiscountPercent: patch.maxDiscountPercent,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "تعذر حفظ إعدادات العضو");
          return;
        }
        await load(true);
      } catch {
        setError("تعذر حفظ إعدادات العضو");
      }
    },
    [load],
  );

  const handleToggleMemberActive = React.useCallback(
    async (memberId: string, active: boolean) => {
      setError("");
      try {
        const res = await orvaFetch(TEAM_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: "admin", action: "active", id: memberId, active }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "تعذر تحديث حالة العضو");
          return;
        }
        await load();
      } catch {
        setError("تعذر تحديث حالة العضو");
      }
    },
    [load],
  );

  const handleResetPassword = React.useCallback(
    async (memberId: string) => {
      setResettingPassword(memberId);
      setError("");
      try {
        const res = await orvaFetch(TEAM_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: "admin", action: "reset_password", id: memberId }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "تعذر إعادة توليد كلمة المرور");
          return;
        }
        if (data.newPassword) {
          navigator.clipboard?.writeText(data.newPassword).catch(() => undefined);
          setError("");
          toast.add({
            title: "تم إعادة توليد كلمة المرور",
            description: `تم النسخ إلى الحافظة: ${data.newPassword}`,
            type: "success",
          });
        }
        await load(true);
      } catch {
        setError("تعذر إعادة توليد كلمة المرور");
      } finally {
        setResettingPassword(null);
      }
    },
    [load],
  );

  const handleSendAdminMessage = React.useCallback(
    async (memberId: string, body: string) => {
      setError("");
      const res = await orvaFetch(TEAM_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: "admin", action: "message", memberId, body }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || "تعذر إرسال الرسالة";
        setError(msg);
        throw new Error(msg);
      }
      await load(true);
    },
    [load],
  );

  const chatMembers = React.useMemo(
    () =>
      members.map((m) => ({
        ...m,
        confirmationRate: kpi.find((k) => k.memberId === m.id)?.confirmationRate ?? 0,
      })),
    [members, kpi],
  );

  const activeCount = members.filter((m) => m.active).length;
  const totalReveals = kpi.reduce((sum, k) => sum + k.revealed, 0);
  const totalConfirmed = kpi.reduce((sum, k) => sum + k.confirmed, 0);
  const avgRate = kpi.length > 0 ? Math.round(kpi.reduce((sum, k) => sum + k.confirmationRate, 0) / kpi.length) : 0;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="flex items-center gap-2 font-bold text-xl sm:text-2xl">
            <ShieldCheck className="size-6 shrink-0 text-emerald-600" />
            <span>فريق تأكيد الطلبيات</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>
          <Button
            nativeButton={false}
            render={<Link href="/confirm-desk/" target="_blank" />}
            className="gap-1.5 font-semibold text-xs"
          >
            <span>فتح مكتب موظف التأكيد (/confirm-desk)</span>
            <ExternalLink className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="payout-rate" className="text-xs">
            السعر الافتراضي للطلبية المسلّمة (د.ج)
          </Label>
          <Input
            id="payout-rate"
            type="number"
            min={0}
            value={payoutRate}
            onChange={(e) => setPayoutRate(e.target.value)}
            className="h-8 w-32 text-xs"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            void orvaFetch(TEAM_API, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ actor: "admin", action: "set_payout_rate", rateDzd: Number(payoutRate) }),
            }).then(() => load(true))
          }
        >
          حفظ سعر التأكيد
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive text-xs"
        >
          {error}
        </p>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">الأعضاء النشطون</CardDescription>
            <CardTitle className="font-bold text-2xl tabular-nums">
              {activeCount} / {members.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            إيقاف أي حساب يُبطل جلسته فوراً في نفس الثانية
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">إجمالي كشوفات الهواتف</CardDescription>
            <CardTitle className="font-bold text-2xl tabular-nums">{totalReveals}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            مقيد مرة واحدة لكل طلبية وموظف لمنع التلاعب
          </CardContent>
        </Card>
        <Card className="border-emerald-500/25 bg-emerald-500/[0.03]">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">الطلبيات المؤكدة</CardDescription>
            <CardTitle className="font-bold text-2xl text-emerald-700 tabular-nums dark:text-emerald-400">
              {totalConfirmed}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            تتحول حالتها تلقائياً في جدول إدارة الطلبيات
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">متوسط نسبة التأكيد</CardDescription>
            <CardTitle className="font-bold text-2xl tabular-nums">{avgRate}%</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[11px] text-muted-foreground">
            سري للأدمن فقط — محجوب تماماً عن واجهة الموظفين
          </CardContent>
        </Card>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "team" | "reports" | "chat")}
        className="space-y-4"
      >
        <TabsList className="h-10 w-full max-w-full justify-start gap-2 overflow-x-auto sm:w-fit [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <TabsTrigger value="team" className="shrink-0 gap-1.5 px-4 font-semibold text-xs">
            <Users className="size-3.5" />
            <span>الفريق والمؤشرات</span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {members.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="reports" className="shrink-0 gap-1.5 px-4 font-semibold text-xs">
            <BarChart3 className="size-3.5" />
            <span>الأداء والتدقيق</span>
          </TabsTrigger>
          <TabsTrigger
            value="chat"
            className="shrink-0 gap-1.5 px-4 font-semibold text-xs"
            onClick={() => requestTeamChatBrowserPermission()}
          >
            <MessageSquare className="size-3.5" />
            <span>المحادثات المباشرة</span>
            {chatUnread.count > 0 ? (
              <Badge variant="destructive" className="font-mono text-[10px]">
                {chatUnread.count > 99 ? "99+" : chatUnread.count}
              </Badge>
            ) : (
              <Badge variant="secondary" className="font-mono text-[10px]">
                {messages.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="team" className="space-y-5">
          {/* 1. Create Confirmation Agent */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 font-bold text-sm">
                <UserPlus className="size-4 text-primary" />
                إضافة عضو جديد لفريق التأكيد
              </CardTitle>
              <CardDescription className="text-xs">
                يدخل العضو عبر <code dir="ltr">/confirm-desk/</code> بجلسة معزولة ومحمية ضد التخمين وإبطال فوري عند
                الإيقاف.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid items-end gap-3 sm:grid-cols-5"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setError("");
                  try {
                    const response = await orvaFetch(TEAM_API, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        actor: "admin",
                        action: "create",
                        name,
                        username,
                        password,
                        payoutRateDzd: createPayoutRate ? Number(createPayoutRate) : Number(payoutRate),
                      }),
                    });
                    const data = await response.json();
                    if (!response.ok) {
                      setError(data.error || "تعذر إضافة العضو");
                      return;
                    }
                    setName("");
                    setUsername("");
                    setPassword("");
                    setCreatePayoutRate("");
                    if (data.member?.id) {
                      setSelectedMemberId(data.member.id);
                    }
                    await load();
                  } catch {
                    setError("تعذر إضافة العضو");
                  }
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-agent-name" className="text-xs">
                    الاسم الكامل
                  </Label>
                  <Input
                    id="confirm-agent-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: سارة بن علي"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-agent-username" className="text-xs">
                    اسم الدخول (username)
                  </Label>
                  <Input
                    id="confirm-agent-username"
                    required
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="sara_conf (3+ chars)"
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-agent-password" className="text-xs">
                    كلمة المرور (6 أحرف+)
                  </Label>
                  <Input
                    id="confirm-agent-password"
                    required
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    type="password"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-agent-payout" className="text-xs">
                    سعر المسلّمة (د.ج)
                  </Label>
                  <Input
                    id="confirm-agent-payout"
                    type="number"
                    min={0}
                    value={createPayoutRate}
                    onChange={(e) => setCreatePayoutRate(e.target.value)}
                    placeholder={payoutRate}
                    className="h-9 text-xs"
                  />
                </div>
                <Button type="submit" size="sm" className="h-9 font-semibold">
                  إضافة عضو
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* 2. Admin-Only KPI & Active Control Table */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="font-bold text-sm">مؤشرات الأداء وحالة الحسابات (سري للأدمن)</CardTitle>
              <CardDescription className="text-xs">
                انقر على اسم أي عضو لفتح محادثته المباشرة في تبويب المحادثات.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto border-t">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-muted-foreground">
                      <th className="p-3 text-start">العضو</th>
                      <th className="p-3 text-center">الحالة</th>
                      <th className="p-3 text-center">كشف الهاتف</th>
                      <th className="p-3 text-center">تأكيد</th>
                      <th className="p-3 text-center">رفض</th>
                      <th className="p-3 text-center">دون رد</th>
                      <th className="p-3 text-center">نسبة التأكيد</th>
                      <th className="p-3 text-center">سعر المسلّمة</th>
                      <th className="p-3 text-center">سقف الخصم</th>
                      <th className="p-3 text-end">تواصل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kpi.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-muted-foreground">
                          لا يوجد أعضاء مسجّلون بعد. أضف أول موظف تأكيد أعلاه.
                        </td>
                      </tr>
                    ) : (
                      kpi.map((row) => {
                        const memberInfo = members.find((m) => m.id === row.memberId);
                        const isActive = memberInfo ? memberInfo.active : true;
                        return (
                          <tr
                            key={row.memberId}
                            className="border-b transition-colors last:border-b-0 hover:bg-muted/25"
                          >
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMemberId(row.memberId);
                                  setActiveTab("chat");
                                }}
                                className="text-right hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <div className="font-semibold text-foreground">{row.name}</div>
                                {memberInfo && (
                                  <div className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                                    @{memberInfo.username}
                                  </div>
                                )}
                              </button>
                            </td>
                            <td className="whitespace-nowrap p-3 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                <Switch
                                  aria-label={`حالة ${row.name}`}
                                  checked={isActive}
                                  onCheckedChange={(checked) => void handleToggleMemberActive(row.memberId, checked)}
                                />
                                <Badge variant={isActive ? "secondary" : "outline"} className="text-[10px]">
                                  {isActive ? "نشط" : "موقوف"}
                                </Badge>
                              </div>
                            </td>
                            <td className="p-3 text-center font-mono font-semibold tabular-nums">{row.revealed}</td>
                            <td className="p-3 text-center font-mono font-semibold text-emerald-600 tabular-nums">
                              {row.confirmed}
                            </td>
                            <td className="p-3 text-center font-mono font-semibold text-destructive tabular-nums">
                              {row.rejected}
                            </td>
                            <td className="p-3 text-center font-mono text-muted-foreground tabular-nums">
                              {row.noAnswer}
                            </td>
                            <td className="p-3 text-center">
                              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                                {row.confirmationRate}%
                              </Badge>
                            </td>
                            <td className="p-3 text-center">
                              <div className="inline-flex items-center gap-1">
                                <Input
                                  aria-label={`سعر المسلّمة لـ ${row.name}`}
                                  type="number"
                                  min={0}
                                  value={memberPayoutDrafts[row.memberId] ?? ""}
                                  placeholder={payoutRate}
                                  onChange={(e) =>
                                    setMemberPayoutDrafts((prev) => ({ ...prev, [row.memberId]: e.target.value }))
                                  }
                                  onBlur={() =>
                                    void handleSaveMemberSettings(row.memberId, {
                                      payoutRateDzd: memberPayoutDrafts[row.memberId] ?? "",
                                    })
                                  }
                                  className="h-7 w-20 text-center text-[11px]"
                                />
                                <span className="text-[10px] text-muted-foreground">د.ج</span>
                              </div>
                            </td>
                            <td className="p-3 text-center">
                              <Select
                                value={String(memberInfo?.maxDiscountPercent ?? 10)}
                                onValueChange={(val) => {
                                  if (!val) return;
                                  void handleSaveMemberSettings(row.memberId, { maxDiscountPercent: Number(val) });
                                }}
                              >
                                <SelectTrigger aria-label={`سقف خصم ${row.name}`} className="h-7 w-28 text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="10">10% = 800 د.ج</SelectItem>
                                  <SelectItem value="5">5% = 400 د.ج</SelectItem>
                                  <SelectItem value="0">بدون خصم</SelectItem>
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="whitespace-nowrap p-3 text-end">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() => {
                                    setSelectedMemberId(row.memberId);
                                    setActiveTab("chat");
                                  }}
                                  className="h-7 gap-1 text-[11px]"
                                >
                                  <MessageSquare className="size-3" />
                                  <span>مراسلة</span>
                                  {(chatUnread.byMember[row.memberId] || 0) > 0 ? (
                                    <Badge variant="destructive" className="font-mono text-[10px]">
                                      {chatUnread.byMember[row.memberId]}
                                    </Badge>
                                  ) : null}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => {
                                    setSelectedMemberId(row.memberId);
                                    setActiveTab("reports");
                                  }}
                                  className="h-7 gap-1 text-[11px]"
                                >
                                  <BarChart3 className="size-3" />
                                  <span>تقرير</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => void handleResetPassword(row.memberId)}
                                  disabled={resettingPassword === row.memberId}
                                  className="h-7 gap-1 text-[11px] text-amber-600"
                                  title="إعادة توليد كلمة المرور"
                                >
                                  <RefreshCw
                                    className={`size-3 ${resettingPassword === row.memberId ? "animate-spin" : ""}`}
                                  />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reports">
          <div className="flex flex-col gap-4">
            <OrderMoneyReports />
            <ConfirmationTeamInsights reports={reports} audit={audit} selectedMemberId={selectedMemberId} />
          </div>
        </TabsContent>

        <TabsContent value="chat">
          <TeamAdminBlockChat
            members={chatMembers}
            messages={messages}
            selectedMemberId={selectedMemberId}
            unreadByMember={chatUnread.byMember}
            onSelectMember={setSelectedMemberId}
            onSendMessage={handleSendAdminMessage}
            onToggleActive={handleToggleMemberActive}
            onSelectOrderMention={setInspectedOrder}
          />
        </TabsContent>
      </Tabs>

      {/* Quick Order Inspect Dialog (opened via @mention chip/card in chat) */}
      <Dialog
        open={Boolean(inspectedOrder)}
        onOpenChange={(open) => {
          if (!open) setInspectedOrder(null);
        }}
      >
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-6 font-bold text-base">
              <Package className="size-4 text-primary" />
              <span>تفاصيل الطلبية</span>
              {inspectedOrder && (
                <span dir="ltr" className="rounded bg-muted px-2 py-0.5 font-mono text-xs">
                  {inspectedOrder.orderNumber}
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs">
              معاينة سريعة للطلبية المستدعاة عبر المحادثة المباشرة.
            </DialogDescription>
          </DialogHeader>

          {inspectedOrder && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-2 rounded-xl border bg-muted/25 p-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <span className="text-muted-foreground">الزبون: </span>
                  <span className="font-bold text-foreground">{inspectedOrder.customerName}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-muted-foreground">الحالة: </span>
                  <Badge variant="outline" className="text-[11px]">
                    {inspectedOrder.carrierStatusAr || inspectedOrder.status}
                  </Badge>
                </div>
                <div className="flex min-w-0 items-center gap-1">
                  <MapPin className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate font-semibold">
                    {inspectedOrder.wilaya} — {inspectedOrder.commune}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-muted-foreground">الإجمالي: </span>
                  <span className="font-bold text-primary">
                    {inspectedOrder.totalPayable.toLocaleString("en-US")} دج
                  </span>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <span className="text-muted-foreground">المنتج: </span>
                  <span className="font-semibold">
                    {inspectedOrder.productName} ({inspectedOrder.quantity}×)
                  </span>
                </div>
                {inspectedOrder.trackingCode && (
                  <div className="flex min-w-0 items-center gap-1.5 sm:col-span-2">
                    <Truck className="size-3.5 shrink-0 text-sky-600" />
                    <span className="text-muted-foreground">التتبع:</span>
                    <span dir="ltr" className="font-bold font-mono text-sky-700">
                      {inspectedOrder.trackingCode}
                    </span>
                    {inspectedOrder.courierName && <span>({inspectedOrder.courierName})</span>}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span dir="ltr" className="rounded border bg-muted/40 px-2.5 py-1 font-bold font-mono">
                  {inspectedOrder.phone}
                </span>
                <a
                  href={`tel:${inspectedOrder.phone}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 font-semibold text-primary-foreground text-xs hover:bg-primary/90"
                >
                  <PhoneCall className="size-3.5" />
                  اتصال
                </a>
                <a
                  href={`https://wa.me/${inspectedOrder.phone.replace(/[^\d]/g, "").replace(/^0/, "213")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 font-semibold text-white text-xs hover:bg-emerald-700"
                >
                  <MessageCircle className="size-3.5" />
                  واتساب
                </a>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setInspectedOrder(null)}>
              إغلاق
            </Button>
            {inspectedOrder && (
              <Button
                nativeButton={false}
                render={<Link href={`/dashboard/orders/?search=${encodeURIComponent(inspectedOrder.orderNumber)}`} />}
                className="gap-1.5 font-semibold"
              >
                <ExternalLink className="size-3.5" />
                <span>فتح في إدارة الطلبيات</span>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
