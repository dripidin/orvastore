import { Skeleton } from "@/components/ui/skeleton";

const HOME_CARDS = ["home-card-1", "home-card-2", "home-card-3"] as const;
const SHOP_CARDS = ["shop-1", "shop-2", "shop-3", "shop-4", "shop-5", "shop-6"] as const;
const PROMISE_PILLARS = ["promise-1", "promise-2", "promise-3"] as const;
const THUMB_SLOTS = ["thumb-1", "thumb-2", "thumb-3", "thumb-4"] as const;
const FORM_FIELDS = ["field-1", "field-2", "field-3", "field-4"] as const;

export function StorefrontHomeSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-16 pb-16 sm:space-y-24">
      {/* Hero section skeleton */}
      <section className="border-slate-200 border-b bg-white pt-12 pb-16 sm:pt-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mx-auto flex max-w-3xl flex-col items-center space-y-6 text-center">
            <Skeleton className="h-7 w-56 rounded-full" />
            <Skeleton className="h-12 w-full max-w-xl rounded-xl sm:h-14" />
            <Skeleton className="h-5 w-full max-w-lg rounded-lg" />
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <Skeleton className="h-12 w-40 rounded-xl" />
              <Skeleton className="h-12 w-48 rounded-xl" />
            </div>
          </div>
        </div>
      </section>

      {/* Featured packs grid skeleton */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-10 flex flex-col items-center space-y-3 text-center">
          <Skeleton className="h-6 w-40 rounded-full" />
          <Skeleton className="h-9 w-72 rounded-xl" />
          <Skeleton className="h-4 w-96 max-w-full rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {HOME_CARDS.map((key) => (
            <div key={key} className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs">
              <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
              <Skeleton className="h-6 w-3/4 rounded-lg" />
              <Skeleton className="h-4 w-full rounded-lg" />
              <div className="flex items-center justify-between pt-2">
                <Skeleton className="h-7 w-24 rounded-lg" />
                <Skeleton className="h-10 w-32 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function ShopCatalogSkeleton() {
  return (
    <div data-testid="orva-skeleton" dir="rtl" aria-busy="true" className="space-y-10 pb-20">
      <section className="border-slate-200 border-b bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 text-right sm:px-6 sm:py-14">
          <Skeleton className="mb-2 h-4 w-24 rounded" />
          <Skeleton className="h-10 w-48 rounded-xl" />
          <Skeleton className="mt-3 h-4 w-96 max-w-full rounded" />
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {PROMISE_PILLARS.map((key) => (
              <div key={key} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <Skeleton className="size-10 shrink-0 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="h-3 w-36 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-20 rounded-full" />
            <Skeleton className="h-9 w-28 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl sm:w-72" />
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {SHOP_CARDS.map((key) => (
            <div key={key} className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs">
              <Skeleton className="aspect-square w-full rounded-2xl" />
              <Skeleton className="h-5 w-4/5 rounded-lg" />
              <Skeleton className="h-4 w-2/3 rounded-lg" />
              <div className="flex items-center justify-between pt-2">
                <Skeleton className="h-6 w-24 rounded-lg" />
                <Skeleton className="h-10 w-28 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function ProductLandingSkeleton() {
  return (
    <div
      data-testid="orva-skeleton"
      dir="rtl"
      aria-busy="true"
      className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-12"
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Product gallery & highlights column */}
        <div className="space-y-6 lg:col-span-7">
          <Skeleton className="aspect-square w-full rounded-3xl" />
          <div className="grid grid-cols-4 gap-3">
            {THUMB_SLOTS.map((key) => (
              <Skeleton key={key} className="aspect-square w-full rounded-xl" />
            ))}
          </div>
          <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-6">
            <Skeleton className="h-7 w-2/3 rounded-lg" />
            <Skeleton className="h-4 w-full rounded" />
            <Skeleton className="h-4 w-5/6 rounded" />
            <Skeleton className="h-4 w-4/6 rounded" />
          </div>
        </div>

        {/* Sticky COD form column */}
        <div className="lg:col-span-5">
          <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <Skeleton className="h-7 w-40 rounded-lg" />
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
            <div className="space-y-3">
              {FORM_FIELDS.map((key) => (
                <div key={key} className="space-y-1.5">
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
              ))}
            </div>
            <Skeleton className="h-12 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ConfirmationSkeleton() {
  return (
    <div
      data-testid="orva-skeleton"
      dir="rtl"
      aria-busy="true"
      className="mx-auto max-w-2xl space-y-6 px-4 py-10 sm:px-6"
    >
      <div className="flex flex-col items-center space-y-4 rounded-3xl border border-slate-800 bg-slate-950 p-6 text-center sm:p-8">
        <Skeleton className="size-20 rounded-full bg-slate-800" />
        <Skeleton className="h-8 w-64 rounded-xl bg-slate-800" />
        <Skeleton className="h-4 w-80 max-w-full rounded bg-slate-800" />
        <Skeleton className="h-12 w-72 rounded-2xl bg-slate-800" />
      </div>

      <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <Skeleton className="h-6 w-44 rounded-lg" />
        <Skeleton className="h-5 w-full rounded" />
        <Skeleton className="h-5 w-3/4 rounded" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </div>

      <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <Skeleton className="h-6 w-40 rounded-lg" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
