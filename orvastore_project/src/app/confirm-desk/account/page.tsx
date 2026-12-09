import { ConfirmDeskAccount } from "@/app/confirm-desk/_components/confirm-desk-account";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "Account",
  description: "Your ORVA Team member profile and session.",
  path: "/confirm-desk/account",
});

export default function ConfirmDeskAccountPage() {
  return <ConfirmDeskAccount />;
}
