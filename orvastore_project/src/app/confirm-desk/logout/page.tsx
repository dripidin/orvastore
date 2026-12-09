import { TeamLogoutPanel } from "@/app/confirm-desk/_components/team-logout-panel";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "Sign out",
  description: "Sign out of ORVA Team and end your member session.",
  path: "/confirm-desk/logout",
});

export default function ConfirmDeskLogoutPage() {
  return <TeamLogoutPanel />;
}
