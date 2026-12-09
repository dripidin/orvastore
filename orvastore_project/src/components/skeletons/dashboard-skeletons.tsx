import { Skeleton } from "@/components/ui/skeleton";

const KPI_4 = ["kpi-1", "kpi-2", "kpi-3", "kpi-4"] as const;
const TABLE_ROWS = ["row-1", "row-2", "row-3", "row-4", "row-5", "row-6"] as const;
const TABLE_COLS = ["col-1", "col-2", "col-3", "col-4", "col-5"] as const;
const PRODUCT_CARDS = ["prod-1", "prod-2", "prod-3", "prod-4", "prod-5", "prod-6"] as const;
const SETTINGS_CARDS = ["set-1", "set-2", "set-3", "set-4"] as const;

export function DashboardOverviewSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-56 rounded-lg" />
          <Skeleton className="h-4 w-80 max-w-full rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_4.map((key) => (
          <div key={key} className="space-y-3 rounded-xl border bg-card p-4 shadow-2xs">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-8 w-32 rounded-lg" />
            <Skeleton className="h-3 w-40 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 rounded-xl border bg-card p-5 lg:col-span-8">
          <Skeleton className="h-6 w-44 rounded" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <div className="space-y-4 rounded-xl border bg-card p-5 lg:col-span-4">
          <Skeleton className="h-6 w-36 rounded" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function OrdersTableSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-60 rounded-lg" />
          <Skeleton className="h-4 w-72 max-w-full rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-32 rounded-lg" />
          <Skeleton className="h-9 w-24 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {KPI_4.map((key) => (
          <div key={key} className="space-y-2.5 rounded-xl border bg-card p-4">
            <Skeleton className="h-3.5 w-28 rounded" />
            <Skeleton className="h-7 w-20 rounded-md" />
            <Skeleton className="h-3 w-36 rounded" />
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
          <Skeleton className="h-9 w-full rounded-lg sm:w-64" />
          <div className="flex gap-2">
            <Skeleton className="h-9 w-36 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
        <div className="space-y-2.5">
          {TABLE_ROWS.map((rowKey) => (
            <div key={rowKey} className="grid grid-cols-5 gap-3 rounded-lg border p-3">
              {TABLE_COLS.map((colKey) => (
                <Skeleton key={`${rowKey}-${colKey}`} className="h-5 w-full rounded" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProductsGridSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-44 rounded-lg" />
          <Skeleton className="h-4 w-72 max-w-full rounded" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {KPI_4.map((key) => (
          <div key={key} className="space-y-2 rounded-xl border bg-card p-4">
            <Skeleton className="h-3.5 w-24 rounded" />
            <Skeleton className="h-7 w-28 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PRODUCT_CARDS.map((key) => (
          <div key={key} className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex items-center gap-3">
              <Skeleton className="size-16 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-3/4 rounded" />
                <Skeleton className="h-4 w-1/2 rounded" />
              </div>
            </div>
            <Skeleton className="h-4 w-full rounded" />
            <div className="flex justify-between pt-2">
              <Skeleton className="h-7 w-24 rounded" />
              <Skeleton className="h-8 w-20 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64 rounded-lg" />
        <Skeleton className="h-4 w-80 max-w-full rounded" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_4.map((key) => (
          <div key={key} className="space-y-2.5 rounded-xl border bg-card p-4">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-8 w-32 rounded-lg" />
            <Skeleton className="h-3 w-36 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-6 w-48 rounded" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-6 w-48 rounded" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function LogisticsSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-52 rounded-lg" />
          <Skeleton className="h-4 w-72 max-w-full rounded" />
        </div>
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-xl border bg-card p-5 lg:col-span-7">
          <Skeleton className="h-6 w-44 rounded" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
        <div className="space-y-3 rounded-xl border bg-card p-5 lg:col-span-5">
          <Skeleton className="h-6 w-40 rounded" />
          {TABLE_ROWS.map((key) => (
            <Skeleton key={key} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-5">
      <div className="space-y-2 border-b pb-4">
        <Skeleton className="h-8 w-52 rounded-lg" />
        <Skeleton className="h-4 w-96 max-w-full rounded" />
      </div>

      <Skeleton className="h-24 w-full rounded-xl" />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {SETTINGS_CARDS.map((key) => (
          <div key={key} className="space-y-4 rounded-xl border bg-card p-5">
            <Skeleton className="h-6 w-44 rounded" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminGateSkeleton() {
  return (
    <div
      data-testid="orva-skeleton"
      role="status"
      aria-live="polite"
      aria-label="جارٍ التحقق من جلسة الإدارة"
      dir="rtl"
      className="grid min-h-dvh place-items-center p-6"
    >
      <div className="w-full max-w-md space-y-5 rounded-xl border bg-card p-6 shadow-xs">
        <div className="space-y-2">
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-6 w-48 rounded-lg" />
          <Skeleton className="h-4 w-72 max-w-full rounded" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-4 w-28 rounded" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
        <span className="sr-only">جارٍ التحقق من جلسة الإدارة…</span>
      </div>
    </div>
  );
}
