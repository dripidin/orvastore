import type { Metadata } from "next";

import { SpamsQuarantineShell } from "./_components/spams-quarantine-shell";

export const metadata: Metadata = {
  title: "الطلبات المزعجة | ORVA Store",
  description: "عزل الطلبيات المشبوهة ومراجعة المخاطر وتصدير قوائم الاستبعاد.",
};

export default function SpamsPage() {
  return <SpamsQuarantineShell />;
}
