import { type NextResponse } from "next/server";

import { stripAdSourceFields } from "@/lib/team/confirmation-payout";

export async function strippedJsonFromResponse(res: Response): Promise<NextResponse> {
  const { NextResponse: NextRes } = await import("next/server");
  const data = await res.json().catch(() => ({ success: false }));
  return NextRes.json(stripAdSourceFields(data), { status: res.status });
}
