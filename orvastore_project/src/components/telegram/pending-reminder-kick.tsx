"use client";

import { useEffect } from "react";

import { orvaFetch } from "@/lib/orva-api";

/** Asks the server to send the pending-order Telegram reminder if the gate allows it. */
export function PendingReminderKick() {
  useEffect(() => {
    try {
      const last = Number(sessionStorage.getItem("orva-telegram-pending-kick") || 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem("orva-telegram-pending-kick", String(Date.now()));
    } catch {
      // Private mode can block session storage. The server gate still dedupes.
    }
    void orvaFetch("/api/telegram/pending-reminders", { method: "POST" }).catch(() => undefined);
  }, []);

  return null;
}
