import { Suspense } from "react";

import { ConfirmDeskPageSkeleton } from "@/app/confirm-desk/_components/confirm-desk-page-skeleton";
import { TeamLoginForm } from "@/app/confirm-desk/_components/team-login-form";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "تسجيل الدخول",
  description: "تسجيل دخول فريق تأكيد ORVA لإدارة المكالمات ومتابعة الطلبيات والتوصيل.",
  path: "/confirm-desk/login",
});

export default function ConfirmDeskLoginPage() {
  return (
    <Suspense fallback={<ConfirmDeskPageSkeleton />}>
      <TeamLoginForm />
    </Suspense>
  );
}
