"use client";

import * as React from "react";

import { Loader2, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { orvaFetch } from "@/lib/orva-api";

export function SyncFeesCard() {
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState(true);
  const [syncedAt, setSyncedAt] = React.useState<string | null>(null);
  const inFlightRef = React.useRef(false);

  React.useEffect(() => {
    orvaFetch("/api/delivery-fees", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setSyncedAt(d?.syncedAt ?? null))
      .catch(() => undefined);
  }, []);

  const sync = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setMessage(null);
    try {
      const res = await orvaFetch("/api/delivery-fees", { method: "POST", credentials: "same-origin" });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.success) {
        window.dispatchEvent(new CustomEvent("orva:settings-sync"));
        setOk(true);
        setSyncedAt(d.syncedAt);
        setMessage(`تمت مزامنة تعريفات ${Object.keys(d.fees ?? {}).length} ولاية بنجاح.`);
      } else {
        setOk(false);
        setMessage(d?.error || "فشلت المزامنة مع EcoTrack.");
      }
    } catch {
      setOk(false);
      setMessage("تعذر الاتصال بالخادم.");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3.5" dir="rtl">
      <div className="space-y-0.5">
        <h2 className="font-semibold text-sm">مزامنة تعريفات الشحن (69 ولاية)</h2>
        <p className="text-muted-foreground text-xs">
          {syncedAt ? `آخر مزامنة: ${new Date(syncedAt).toLocaleString("ar-DZ")}` : "لم تتم المزامنة بعد."}
        </p>
        {message && (
          <p
            className={`text-xs font-medium ${ok ? "text-success-foreground dark:text-success" : "text-destructive-foreground dark:text-destructive"}`}
          >
            {message}
          </p>
        )}
      </div>
      <Button type="button" size="sm" variant="outline" onClick={sync} disabled={loading} className="gap-1.5">
        {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        مزامنة الآن
      </Button>
    </section>
  );
}
