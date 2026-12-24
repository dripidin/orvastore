import type { NextRequest } from "next/server";

import { handleReceiptEmailRequest } from "@/lib/conversion/receipt-email-handler";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return handleReceiptEmailRequest(request);
}
