"use client";

import type { MemberPayoutSummary } from "@/app/confirm-desk/_data/types";
import { Frame, FrameDescription, FrameHeader, FramePanel } from "@/components/reui/frame";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

function formatDzd(amount: number): string {
  return `${new Intl.NumberFormat("fr-DZ").format(amount)} DA`;
}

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
        aria-label="Loading payout summary"
      >
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (error && !payout) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Payout summary unavailable</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <p>{error}</p>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            Retry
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
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>Delivered orders</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{delivered}</p>
        </FramePanel>
      </Frame>
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>Not delivered yet</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{open}</p>
        </FramePanel>
      </Frame>
      <Frame spacing="sm">
        <FramePanel>
          <FrameHeader>
            <FrameDescription>Confirmation payout ({formatDzd(rate)} each)</FrameDescription>
          </FrameHeader>
          <p className="font-semibold text-2xl tracking-tight tabular-nums">{formatDzd(amount)}</p>
        </FramePanel>
      </Frame>
    </div>
  );
}
