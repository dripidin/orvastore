import { redirect } from "next/navigation";

import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "اللوجستيك",
  description: "Track shipments and logistics in ORVA Team.",
  path: "/confirm-desk/logistics",
});

export default function ConfirmDeskDeliveryPage() {
  redirect("/confirm-desk/logistics");
}
