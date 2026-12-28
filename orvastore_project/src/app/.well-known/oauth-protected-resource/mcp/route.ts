import { NextResponse } from "next/server";

import { buildProtectedResourceMetadata, getMcpServerConfig } from "@/lib/mcp/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const metadata = buildProtectedResourceMetadata(getMcpServerConfig());
  return NextResponse.json(metadata, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
