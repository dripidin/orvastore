"use client";

import type { MemberPayoutSummary } from "@/app/confirm-desk/_data/types";
import { Frame, FrameDescription, FrameHeader, FramePanel } from "@/components/reui/frame";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDzd } from "@/lib/orva-api";

export function ConfirmDeskPayout({
  payout,
  loading,
  error,
  onRetry,
}: {
  payout: MemberPayoutSummary | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading && !payout) {
    return (
      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
        role="status"
        aria-busy="true"
        aria-label="جارٍ تحميل ملخص المستحقات"
      >
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (error && !payout) {
    return (
      <Alert variant="destructive" dir="rtl">
        <AlertTitle>ملخص المستحقات غير متاح</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <p>{error}</p>
          <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" onClick={onRetry}>
            إعادة المحاولة
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const delivered = payout?.deliveredCount ?? 0;
  const open = payout?.openCount ?? 0;
  const amount = payout?.payoutDzd ?? 0;
  const rate = payout?.rateDzd ?? 100;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" dir="rtl">
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>الطلبيات المسلمة</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{delivered}</p>
        </FramePanel>
      </Frame>
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>قيد التنفيذ</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{open}</p>
        </FramePanel>
      </Frame>
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>مستحقات التأكيد ({formatDzd(rate)} للطلبية)</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{formatDzd(amount)}</p>
        </FramePanel>
      </Frame>
    </div>
  );
}
