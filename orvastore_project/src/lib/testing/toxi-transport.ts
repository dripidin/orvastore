/**
 * ORVA Store — ToxiTransport Chaos & Fault-Injection Proxy
 *
 * Inspired by Shopify/toxiproxy: injects deterministic latency, timeouts, HTTP 502/429
 * upstream outages, or corrupted JSON responses inside automated reliability tests for
 * Courier dispatchers, Meta CAPI Outbox, and WhatsApp Cloud API workers.
 */

export type ToxicFault =
  | { type: "latency"; delayMs: number }
  | { type: "timeout"; message?: string }
  | { type: "http_error"; status: number; body?: unknown }
  | { type: "malformed_json" }
  | { type: "fail_first_n"; failuresBeforeSuccess: number; status?: number };

export class ToxiTransport {
  private readonly queue: ToxicFault[];
  private callCount = 0;

  constructor(faults: ToxicFault[] = []) {
    this.queue = [...faults];
  }

  getCallCount(): number {
    return this.callCount;
  }

  async wrapFetch(target: () => Promise<Response>): Promise<Response> {
    this.callCount += 1;
    const fault = this.queue.length > 0 ? this.queue[0] : null;
    if (!fault) {
      return target();
    }

    if (fault.type === "fail_first_n") {
      if (this.callCount <= fault.failuresBeforeSuccess) {
        return new Response(JSON.stringify({ error: "Simulated upstream outage" }), {
          status: fault.status ?? 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      this.queue.shift();
      return target();
    }

    this.queue.shift();

    if (fault.type === "latency") {
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, fault.delayMs)));
      return target();
    }

    if (fault.type === "timeout") {
      const err = new Error(fault.message ?? "ToxiTransport: simulated upstream timeout");
      err.name = "TimeoutError";
      throw err;
    }

    if (fault.type === "malformed_json") {
      return new Response("<html>502 Bad Gateway", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      });
    }

    return new Response(JSON.stringify(fault.body ?? { error: `Simulated HTTP ${fault.status}` }), {
      status: fault.status,
      headers: { "Content-Type": "application/json" },
    });
  }
}
