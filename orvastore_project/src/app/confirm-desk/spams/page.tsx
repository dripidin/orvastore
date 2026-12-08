import { SpamsQuarantineShell } from "@/app/(main)/dashboard/spams/_components/spams-quarantine-shell";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "السبام",
  description: "Review quarantined suspicious orders in ORVA Team.",
  path: "/confirm-desk/spams",
});

export default function ConfirmDeskSpamsPage() {
  return <SpamsQuarantineShell workspace="member" />;
}
