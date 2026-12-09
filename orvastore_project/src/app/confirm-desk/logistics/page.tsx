import { Logistics } from "@/app/(main)/dashboard/logistics/_components/logistics";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

import "@/styles/flag-icons/flags.css";

export const metadata = orvaTeamMetadata({
  title: "اللوجستيك",
  description: "Track shipments and logistics in ORVA Team.",
  path: "/confirm-desk/logistics",
});

export default function ConfirmDeskLogisticsPage() {
  return <Logistics workspace="member" />;
}
