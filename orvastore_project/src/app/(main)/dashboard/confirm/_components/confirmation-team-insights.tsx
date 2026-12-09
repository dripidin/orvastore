"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { formatDzd } from "@/lib/orva-api";

export type ConfirmationMemberReportView = {
  memberId: string;
  name: string;
  username: string;
  active: boolean;
  revealed: number;
  confirmed: number;
  rejected: number;
  noAnswer: number;
  confirmationRate: number;
  deliveredCount: number;
  openCount: number;
  payoutDzd: number;
  payoutRateDzd: number;
  maxDiscountPercent: number;
};

export type TeamAuditView = {
  id: string;
  memberId: string;
  memberName?: string;
  orderId: string;
  action: string;
  detail: string;
  createdAt: string;
};

const outcomesConfig = {
  confirmed: { label: "تأكيد", color: "var(--chart-2)" },
  rejected: { label: "رفض", color: "var(--destructive)" },
  noAnswer: { label: "دون رد", color: "var(--chart-4)" },
} satisfies ChartConfig;

const payoutConfig = {
  payoutDzd: { label: "مستحقات المسلّمة", color: "var(--chart-1)" },
  confirmationRate: { label: "نسبة التأكيد", color: "var(--chart-3)" },
} satisfies ChartConfig;

function auditLabel(action: string): string {
  if (action === "reveal") return "كشف الهاتف";
  if (action === "discount") return "خصم";
  if (action === "confirmed") return "تأكيد";
  if (action === "rejected") return "رفض";
  if (action === "no_answer") return "دون رد";
  return action;
}

export function ConfirmationTeamInsights({
  reports,
  audit,
  selectedMemberId,
}: {
  reports: ConfirmationMemberReportView[];
  audit: TeamAuditView[];
  selectedMemberId: string;
}) {
  const selected = reports.find((row) => row.memberId === selectedMemberId) ?? reports[0] ?? null;
  const outcomeData = reports.map((row) => ({
    name: row.name,
    confirmed: row.confirmed,
    rejected: row.rejected,
    noAnswer: row.noAnswer,
  }));
  const payoutData = reports.map((row) => ({
    name: row.name,
    payoutDzd: row.payoutDzd,
    confirmationRate: row.confirmationRate,
  }));
  const memberAudit = selected
    ? audit.filter((item) => item.memberId === selected.memberId).slice(0, 12)
    : audit.slice(0, 12);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">نتائج التأكيد حسب العضو</CardTitle>
            <CardDescription className="text-xs">تأكيد، رفض، ودون رد لكل موظف.</CardDescription>
          </CardHeader>
          <CardContent>
            {outcomeData.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground text-xs">لا توجد بيانات بعد.</p>
            ) : (
              <ChartContainer config={outcomesConfig} className="h-56 w-full">
                <BarChart data={outcomeData} accessibilityLayer>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="confirmed" fill="var(--color-confirmed)" radius={4} />
                  <Bar dataKey="rejected" fill="var(--color-rejected)" radius={4} />
                  <Bar dataKey="noAnswer" fill="var(--color-noAnswer)" radius={4} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">مستحقات الطلبيات المسلّمة</CardTitle>
            <CardDescription className="text-xs">كل عضو بسعره الخاص للطلبية المسلّمة.</CardDescription>
          </CardHeader>
          <CardContent>
            {payoutData.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground text-xs">لا توجد بيانات بعد.</p>
            ) : (
              <ChartContainer config={payoutConfig} className="h-56 w-full">
                <BarChart data={payoutData} accessibilityLayer>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="payoutDzd" fill="var(--color-payoutDzd)" radius={4} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {selected ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">تقرير {selected.name}</CardTitle>
            <CardDescription className="text-xs">
              سعر المسلّمة {formatDzd(selected.payoutRateDzd)} · سقف الخصم {selected.maxDiscountPercent}%
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border p-3">
              <p className="text-[11px] text-muted-foreground">نسبة التأكيد</p>
              <p className="font-bold text-xl tabular-nums">{selected.confirmationRate}%</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-[11px] text-muted-foreground">مؤكدة</p>
              <p className="font-bold text-xl tabular-nums">{selected.confirmed}</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-[11px] text-muted-foreground">مسلّمة</p>
              <p className="font-bold text-xl tabular-nums">{selected.deliveredCount}</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-[11px] text-muted-foreground">المستحق</p>
              <p className="font-bold text-xl tabular-nums">{formatDzd(selected.payoutDzd)}</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">سجل التدقيق (Audit)</CardTitle>
          <CardDescription className="text-xs">كشف الهاتف، نتائج التأكيد، والخصومات.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto border-t">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-muted-foreground">
                  <th className="p-3 text-start">الوقت</th>
                  <th className="p-3 text-start">العضو</th>
                  <th className="p-3 text-start">الإجراء</th>
                  <th className="p-3 text-start">الطلبية</th>
                  <th className="p-3 text-start">التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {memberAudit.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      لا يوجد سجل بعد.
                    </td>
                  </tr>
                ) : (
                  memberAudit.map((item) => (
                    <tr key={item.id} className="border-b last:border-b-0">
                      <td className="whitespace-nowrap p-3 font-mono text-[11px] text-muted-foreground">
                        {item.createdAt.replace("T", " ").slice(0, 16)}
                      </td>
                      <td className="p-3 font-semibold">{item.memberName || item.memberId}</td>
                      <td className="p-3">
                        <Badge variant="outline" className="text-[10px]">
                          {auditLabel(item.action)}
                        </Badge>
                      </td>
                      <td className="p-3 font-mono" dir="ltr">
                        {item.orderId || "—"}
                      </td>
                      <td className="p-3 text-muted-foreground">{item.detail || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
