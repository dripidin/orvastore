import type { ReactNode } from "react";

import type { Metadata } from "next";

import { ConfirmDeskShell } from "@/app/confirm-desk/_components/confirm-desk-shell";
import { ORVA_TEAM_DESCRIPTION, ORVA_TEAM_NAME, orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata: Metadata = {
  ...orvaTeamMetadata({
    title: ORVA_TEAM_NAME,
    description: ORVA_TEAM_DESCRIPTION,
    path: "/confirm-desk",
  }),
  title: {
    default: ORVA_TEAM_NAME,
    template: `%s · ${ORVA_TEAM_NAME}`,
  },
};

export default function ConfirmDeskLayout({ children }: { children: ReactNode }) {
  return <ConfirmDeskShell>{children}</ConfirmDeskShell>;
}
