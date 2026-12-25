import { Suspense } from "react";

import type { Metadata } from "next";

import { SettingsIntegrations } from "../settings/settings-integrations";

export const metadata: Metadata = {
  title: "البوبات الزمنية | متجر أورفا ORVA Store",
  description: "مركز البوابات المستقلة: WhatsApp وTelegram وMeta وTikTok وشركات التوصيل والذكاء الاصطناعي.",
};

export default function GatewaysPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-3 sm:gap-5 sm:px-6" dir="rtl">
      <header className="space-y-0.5">
        <h1 className="font-semibold text-xl tracking-tight sm:text-2xl">البوبات الزمنية</h1>
        <p className="hidden text-muted-foreground text-xs sm:block sm:text-sm">
          كل بوابة في مساحتها المستقلة — اختر البوابة التي تريد ضبطها دون تداخل مع باقي الإعدادات.
        </p>
      </header>

      <Suspense fallback={<div className="py-6 text-muted-foreground text-sm">جارٍ تحميل البوابات...</div>}>
        <SettingsIntegrations mode="gateways" />
      </Suspense>
    </div>
  );
}
