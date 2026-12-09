import { Suspense } from "react";

import { ConfirmationTeamPanel } from "./_components/confirmation-team-panel";

export default function ConfirmationTeamPage() {
  return (
    <Suspense>
      <ConfirmationTeamPanel />
    </Suspense>
  );
}
