import { Suspense } from "react";

import type { Metadata } from "next";

import { SettingsIntegrations } from "./settings-integrations";
import { SyncFeesCard } from "./sync-fees-card";

export const metadata: Metadata = {
  title: "الإعدادات والبوابات | متجر أورفا",
  description: "إعدادات المتجر، قالب سبري، وبوابات الشحن والإعلانات والذكاء الاصطناعي — متجر أورفا",
};

export default function Page() {
  return (
    <div className="flex flex-col gap-5" dir="rtl">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight">الإعدادات والبوابات</h1>
          <p className="text-muted-foreground text-xs sm:text-sm">
            التحكم بالمتجر، تخصيص قالب سبري، وإدارة بوابات الربط الخارجية من مركز واحد.
          </p>
        </div>
      </header>

      <SyncFeesCard />

      {/* Unified Settings & Integrations */}
      <div dir="rtl">
        <Suspense
          fallback={<div className="p-6 text-muted-foreground text-xs">جارٍ تحميل إعدادات النظام والتكاملات...</div>}
        >
          <SettingsIntegrations />
        </Suspense>
      </div>
    </div>
  );
}
