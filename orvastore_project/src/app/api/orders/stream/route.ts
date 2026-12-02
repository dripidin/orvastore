import type { NextRequest } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { isDatabaseConfigured, queryRows } from "@/lib/db/mysql";

export const dynamic = "force-dynamic";

const STREAM_MAX_LIFETIME_MS = 55_000;
const POLL_INTERVAL_MS = 3_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

interface WatermarkRow {
  total: number;
  max_updated: string | Date | null;
  max_created: string | Date | null;
}

async function readOrdersWatermark(): Promise<string> {
  if (!isDatabaseConfigured()) return "unconfigured";
  const rows = await queryRows<WatermarkRow>(
    "SELECT COUNT(*) AS total, MAX(updated_at) AS max_updated, MAX(created_at) AS max_created FROM orders",
  );
  const r = rows[0];
  if (!r) return "0";
  const upd = r.max_updated instanceof Date ? r.max_updated.toISOString() : String(r.max_updated || "");
  const crt = r.max_created instanceof Date ? r.max_created.toISOString() : String(r.max_created || "");
  return `${Number(r.total || 0)}|${upd}|${crt}`;
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let lastWatermark = await readOrdersWatermark().catch(() => "init");
      let lastHeartbeat = Date.now();
      const startedAt = Date.now();

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      safeEnqueue(`event: connected\ndata: ${JSON.stringify({ watermark: lastWatermark, ts: Date.now() })}\n\n`);

      const intervalId = setInterval(async () => {
        if (closed) {
          clearInterval(intervalId);
          return;
        }

        if (Date.now() - startedAt >= STREAM_MAX_LIFETIME_MS) {
          closed = true;
          clearInterval(intervalId);
          try {
            controller.close();
          } catch {
            // already closed
          }
          return;
        }

        try {
          const nextWatermark = await readOrdersWatermark();
          if (closed) return;

          if (nextWatermark !== lastWatermark) {
            lastWatermark = nextWatermark;
            safeEnqueue(
              `event: orders_changed\ndata: ${JSON.stringify({ watermark: nextWatermark, ts: Date.now() })}\n\n`,
            );
            lastHeartbeat = Date.now();
          } else if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
            safeEnqueue(`: keepalive ${Date.now()}\n\n`);
            lastHeartbeat = Date.now();
          }
        } catch {
          // Transient DB read blip; next tick or browser reconnect handles recovery
        }
      }, POLL_INTERVAL_MS);

      const onAbort = () => {
        if (closed) return;
        closed = true;
        clearInterval(intervalId);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      request.signal.addEventListener("abort", onAbort, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
