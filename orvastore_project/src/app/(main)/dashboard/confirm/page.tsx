import { Suspense } from "react";

import type { Metadata } from "next";

import { ConfirmationTeamPanel } from "./_components/confirmation-team-panel";

export const metadata: Metadata = {
  title: "فريق التأكيد | ORVA Store",
  description: "إدارة موظفي التأكيد ومؤشرات الأداء والمحادثات المباشرة.",
};

export default function ConfirmationTeamPage() {
  return (
    <Suspense>
      <ConfirmationTeamPanel />
    </Suspense>
  );
}
