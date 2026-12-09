import { getOrdersRepository } from "@/lib/repository/orders-repository-factory";
import { StaffApiOrdersRepository } from "@/lib/repository/staff-api-orders-repository";
import type { IOrdersRepository } from "@/lib/repository/types";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

export function getWorkspaceOrdersRepository(audience: WorkspaceAudience): IOrdersRepository {
  return audience === "member" ? new StaffApiOrdersRepository() : getOrdersRepository();
}

export function workspaceOrdersApi(audience: WorkspaceAudience): string {
  return audience === "member" ? "/api/confirm-desk/orders" : "/api/delivery";
}

export function workspaceOrdersActionUrl(audience: WorkspaceAudience, action: string, extra?: string): string {
  const base = workspaceOrdersApi(audience);
  const suffix = extra ? `&${extra}` : "";
  return `${base}?action=${encodeURIComponent(action)}${suffix}`;
}

export function workspaceConvertedOrdersUrl(audience: WorkspaceAudience): string {
  return audience === "member"
    ? "/api/confirm-desk/orders?action=get_all_orders&scope=converted"
    : "/api/delivery?scope=converted";
}

export function workspaceSpamsListUrl(audience: WorkspaceAudience): string {
  return audience === "member" ? "/api/confirm-desk/spams" : "/api/risk/spams";
}

export function workspaceSpamOrderUrl(audience: WorkspaceAudience, orderId: string): string {
  const id = encodeURIComponent(orderId);
  return audience === "member" ? `/api/confirm-desk/spams/${id}` : `/api/risk/orders/${id}`;
}

export function workspaceSpamAiVerdictUrl(audience: WorkspaceAudience, orderId: string): string {
  const id = encodeURIComponent(orderId);
  return audience === "member" ? `/api/confirm-desk/spams/${id}/ai-verdict` : `/api/risk/orders/${id}/ai-verdict`;
}

export function workspaceReconciliationUrl(audience: WorkspaceAudience): string {
  return audience === "member" ? "/api/confirm-desk/reconciliation" : "/api/reconciliation";
}

export function workspaceReconciliationActionsUrl(audience: WorkspaceAudience): string {
  return audience === "member" ? "/api/confirm-desk/reconciliation/actions" : "/api/reconciliation/actions";
}

export function workspaceReconciliationAiSummaryUrl(audience: WorkspaceAudience): string {
  return audience === "member" ? "/api/confirm-desk/reconciliation/ai-summary" : "/api/reconciliation/ai-summary";
}
