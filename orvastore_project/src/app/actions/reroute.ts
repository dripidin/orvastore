"use server";

import { assertAdminOnDirectServerAction } from "@/lib/auth/admin-auth";
import { executeRerouteOrder } from "@/lib/delivery/reroute-service";
import type { OrderReRoutingPayload, OrderReRoutingResult } from "@/lib/types/re-routing";

export async function rerouteOrderAction(payload: OrderReRoutingPayload): Promise<OrderReRoutingResult> {
  await assertAdminOnDirectServerAction();
  return executeRerouteOrder(payload, { callerRole: "admin" });
}
