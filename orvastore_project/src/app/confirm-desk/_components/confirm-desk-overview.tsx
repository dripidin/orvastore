"use client";

import * as React from "react";

import Link from "next/link";

import { Forklift, Package, ShieldAlert } from "lucide-react";

import type { MemberPayoutSummary } from "@/app/confirm-desk/_data/types";
import { OrderMoneyReports } from "@/components/reports/order-money-reports";
import { Button } from "@/components/ui/button";

import { ConfirmDeskPageSkeleton } from "./confirm-desk-page-skeleton";
import { ConfirmDeskPayout } from "./confirm-desk-payout";
import { ConfirmDeskProfile } from "./confirm-desk-profile";
import { useConfirmDeskSession } from "./confirm-desk-session";

export function ConfirmDeskOverview() {
  const { member, state, handleUnauthorized } = useConfirmDeskSession();
  const [payout, setPayout] = React.useState<MemberPayoutSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadPayout = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/confirm-desk/orders/?scope=active", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (res.status === 401 || res.status === 403) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        setError("Could not load your payout summary.");
        return;
      }
      const json = (await res.json()) as { payout?: MemberPayoutSummary };
      if (json.payout) {
        setPayout({
          deliveredCount: Number(json.payout.deliveredCount) || 0,
          openCount: Number(json.payout.openCount) || 0,
          payoutDzd: Number(json.payout.payoutDzd) || 0,
          rateDzd: Number(json.payout.rateDzd) || 100,
        });
      }
    } catch {
      setError("Could not load your payout summary.");
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized]);

  React.useEffect(() => {
    if (state !== "signed-in") return;
    void loadPayout();
  }, [loadPayout, state]);

  if (state !== "signed-in" || !member) {
    return <ConfirmDeskPageSkeleton />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-0.5">
        <h1 className="font-semibold tracking-tight">Overview</h1>
        <p className="text-muted-foreground text-sm">Your ORVA Team profile and confirmation payout.</p>
      </div>

      <ConfirmDeskProfile member={member} />
      <ConfirmDeskPayout payout={payout} loading={loading} error={error} onRetry={() => void loadPayout()} />
      <OrderMoneyReports />

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" nativeButton={false} render={<Link prefetch={false} href="/confirm-desk/orders" />}>
          <Package data-icon="inline-start" />
          الطلبيات
        </Button>
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={<Link prefetch={false} href="/confirm-desk/logistics" />}
        >
          <Forklift data-icon="inline-start" />
          اللوجستيك
        </Button>
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={<Link prefetch={false} href="/confirm-desk/spams" />}
        >
          <ShieldAlert data-icon="inline-start" />
          السبام
        </Button>
      </div>
    </div>
  );
}
