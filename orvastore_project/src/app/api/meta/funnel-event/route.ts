import type { NextRequest } from "next/server";

import { handleMetaFunnelEventRequest } from "@/lib/integrations/meta/funnel-event-handler";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return handleMetaFunnelEventRequest(request);
}
