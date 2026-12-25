import { Suspense } from "react";

import type { Metadata } from "next";

import { SettingsIntegrations } from "../settings/settings-integrations";

export const metadata: Metadata = {
  title: "البوبات الزمنية | متجر أورفا ORVA Store",
  description: "مركز البوابات المستقلة: WhatsApp وTelegram وMeta وTikTok وشركات التوصيل والذكاء الاصطناعي.",
};

export default function GatewaysPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 md:px-6" dir="rtl">
      <header className="space-y-1 pb-1">
        <h1 className="font-semibold text-2xl tracking-tight">البوبات الزمنية</h1>
        <p className="text-muted-foreground text-sm">
          كل بوابة في مساحتها المستقلة — اختر البوابة التي تريد ضبطها دون تداخل مع باقي الإعدادات.
        </p>
      </header>

      <Suspense fallback={<div className="py-6 text-muted-foreground text-sm">جارٍ تحميل البوابات...</div>}>
        <SettingsIntegrations mode="gateways" />
      </Suspense>
    </div>
  );
}
