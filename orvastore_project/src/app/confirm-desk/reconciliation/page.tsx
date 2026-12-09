import { ReconciliationWorkspace } from "@/app/(main)/dashboard/reconciliation/_components/reconciliation-workspace";
import { orvaTeamMetadata } from "@/app/confirm-desk/_data/seo";

export const metadata = orvaTeamMetadata({
  title: "المطابقة",
  description: "Match store orders with courier Excel files and API pulls in ORVA Team.",
  path: "/confirm-desk/reconciliation",
});

export default function ConfirmDeskReconciliationPage() {
  return <ReconciliationWorkspace workspace="member" />;
}
