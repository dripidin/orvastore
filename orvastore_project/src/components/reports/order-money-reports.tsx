"use client";

import * as React from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDzd, orvaFetch } from "@/lib/orva-api";

type CompanyRow = {
  courierId: string;
  courierName: string;
  returnedCount: number;
  lossDzd: number;
  missingTariffCount: number;
};

type MoneyReport = {
  income: { orderCount: number; totalDzd: number };
  returnLoss: {
    returnedCount: number;
    totalLossDzd: number;
    missingTariffCount: number;
    byCompany: CompanyRow[];
  };
};

export function OrderMoneyReports() {
  const [report, setReport] = React.useState<MoneyReport | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await orvaFetch("/api/reports/order-money");
      const json = (await response.json().catch(() => null)) as
        | (MoneyReport & { success?: boolean; error?: string })
        | null;
      if (!response.ok || !json?.success || !json.income || !json.returnLoss) {
        setError(json?.error ?? "تعذر تحميل التقرير.");
        return;
      }
      setReport({ income: json.income, returnLoss: json.returnLoss });
    } catch {
      setError("تعذر تحميل التقرير.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="grid gap-4 md:grid-cols-2" dir="rtl">
        <Card>
          <CardHeader>
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-8 w-32" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-4 w-24" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-8 w-32" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-4 w-24" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !report) {
    return (
      <Alert dir="rtl">
        <AlertTitle>تعذر تحميل التقرير</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <span>{error || "حاول مرة أخرى."}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            إعادة المحاولة
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const { income, returnLoss } = report;

  return (
    <div className="grid gap-4 md:grid-cols-2" dir="rtl">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>إجمالي المدخول من الطلبيات المسلّمة</CardTitle>
            <Badge variant="outline">{income.orderCount}</Badge>
          </div>
          <CardDescription>المبلغ الذي دفعه الزبون عند التسليم</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="font-semibold text-2xl tabular-nums tracking-tight">{formatDzd(income.totalDzd)}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>سعر الخسارة للطلبيات المرتجعة</CardTitle>
            <Badge variant="outline">{returnLoss.returnedCount}</Badge>
          </div>
          <CardDescription>حسب تعريفة الإرجاع لكل شركة وولاية</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="font-semibold text-2xl tabular-nums tracking-tight">{formatDzd(returnLoss.totalLossDzd)}</p>
          {returnLoss.missingTariffCount > 0 ? (
            <Badge variant="destructive">بدون تعريفة: {returnLoss.missingTariffCount}</Badge>
          ) : null}
          {returnLoss.returnedCount === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>لا توجد مرتجعات</EmptyTitle>
                <EmptyDescription>ستظهر الخسارة هنا عند تسجيل طلبيات مرتجعة.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {returnLoss.byCompany.map((company) => (
                <div key={company.courierId} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{company.courierName}</span>
                  <span className="text-muted-foreground text-xs tabular-nums">{company.returnedCount}</span>
                  <span className="text-sm tabular-nums">{formatDzd(company.lossDzd)}</span>
                  {company.missingTariffCount > 0 ? (
                    <Badge variant="destructive">{company.missingTariffCount}</Badge>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
