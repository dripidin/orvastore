import { ConfirmDeskOverview } from "@/app/confirm-desk/_components/confirm-desk-overview";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "Overview",
  description: "Your ORVA Team profile, payout summary, and shortcuts to orders and delivery.",
  path: "/confirm-desk",
});

export default function ConfirmDeskOverviewPage() {
  return <ConfirmDeskOverview />;
}
