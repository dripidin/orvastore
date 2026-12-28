import { Suspense } from "react";

import type { Metadata } from "next";

import { SettingsIntegrations } from "../settings/settings-integrations";
import { GatewaysThreadsShell } from "./_components/gateways-threads-shell";

export const metadata: Metadata = {
  title: "البوابات الزمنية | متجر أورفا ORVA Store",
  description: "مركز البوابات المستقلة: WhatsApp وTelegram وMeta وTikTok وشركات التوصيل والذكاء الاصطناعي.",
};

export default function GatewaysPage() {
  return (
    <div className="relative" dir="rtl">
      <GatewaysThreadsShell />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-3 px-3 sm:gap-4 sm:px-6">
        <header className="space-y-0.5">
          <h1 className="font-semibold text-xl tracking-tight sm:text-2xl">البوابات الزمنية</h1>
          <p className="hidden text-muted-foreground text-xs sm:block">اختر بوابة لضبطها بشكل مستقل.</p>
        </header>

        <Suspense fallback={<div className="py-6 text-muted-foreground text-sm">جارٍ تحميل البوابات...</div>}>
          <SettingsIntegrations mode="gateways" />
        </Suspense>
      </div>
    </div>
  );
}
