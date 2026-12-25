import { Suspense } from "react";

import type { Metadata } from "next";

import { SettingsIntegrations } from "./settings-integrations";

export const metadata: Metadata = {
  title: "إعدادات المتجر | متجر أورفا ORVA Store",
  description: "هوية المتجر، المظهر وقالب سبري، عروض التحويل، والحماية العامة — متجر أورفا ORVA Store",
};

export default function Page() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 md:px-6" dir="rtl">
      <header className="space-y-0.5 pb-1">
        <h1 className="font-semibold text-xl tracking-tight sm:text-2xl">إعدادات المتجر</h1>
        <p className="text-muted-foreground text-xs sm:text-sm">الهوية، المظهر، العروض والحماية.</p>
      </header>

      <Suspense fallback={<div className="py-6 text-muted-foreground text-sm">جارٍ تحميل الإعدادات...</div>}>
        <SettingsIntegrations mode="settings" />
      </Suspense>
    </div>
  );
}
