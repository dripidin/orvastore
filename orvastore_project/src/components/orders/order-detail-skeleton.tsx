"use client";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function OrderDetailSkeleton() {
  return (
    <div
      role="status"
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-3 pb-14 md:px-6"
      dir="rtl"
      aria-busy="true"
      aria-label="جارٍ تحميل تفاصيل الطلبية"
    >
      {/* Sticky anchor bar placeholder */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border bg-background/85 px-3 py-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-8 w-16 rounded-lg" />
        </div>
        <div className="hidden items-center gap-1.5 sm:flex">
          <Skeleton className="h-7 w-20 rounded-full" />
          <Skeleton className="h-7 w-24 rounded-full" />
          <Skeleton className="h-7 w-20 rounded-full" />
          <Skeleton className="h-7 w-24 rounded-full" />
        </div>
      </div>

      {/* Header summary card skeleton */}
      <Card className="overflow-hidden border-primary/15">
        <CardHeader className="gap-4 bg-muted/30">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-44" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Skeleton className="h-6 w-28 rounded-md" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-28" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-20 rounded-lg" />
              <Skeleton className="h-9 w-28 rounded-lg" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Skeleton className="h-8 w-20 rounded-lg" />
            <Skeleton className="h-8 w-20 rounded-lg" />
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        </CardHeader>
      </Card>

      {/* Section 2: Route Controls + Map skeleton */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader className="pb-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3.5 w-48" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          </CardContent>
        </Card>
        <Card className="lg:col-span-8">
          <CardHeader className="pb-3 border-b">
            <Skeleton className="h-5 w-52" />
            <Skeleton className="h-3.5 w-72" />
          </CardHeader>
          <CardContent className="p-0">
            <Skeleton className="h-[340px] sm:h-[430px] w-full rounded-none" />
          </CardContent>
        </Card>
      </div>

      {/* Section 3: Tracker + Customer details skeleton */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader>
            <Skeleton className="h-5 w-44" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-60 w-full rounded-2xl" />
          </CardContent>
        </Card>
        <Card className="lg:col-span-6">
          <CardHeader>
            <Skeleton className="h-5 w-48" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
