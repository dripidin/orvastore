"use client";

import { useEffect, useState } from "react";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

const UNITS = [
  { key: "days", label: "يوم", seconds: 86400 },
  { key: "hours", label: "ساعة", seconds: 3600 },
  { key: "minutes", label: "دقيقة", seconds: 60 },
  { key: "seconds", label: "ثانية", seconds: 1 },
] as const;

export function OfferCountdown({ endsAt }: { endsAt: string }) {
  const endMs = Date.parse(endsAt);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  useEffect(() => {
    if (!Number.isFinite(endMs)) return;
    const tick = () => setRemainingMs(Math.max(0, endMs - Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endMs]);

  if (!Number.isFinite(endMs) || remainingMs === 0) return null;
  if (remainingMs === null) {
    return <div className="mx-auto h-16 w-full max-w-sm" aria-hidden="true" />;
  }

  let leftover = Math.floor(remainingMs / 1000);
  const parts = UNITS.map((unit) => {
    const value = unit.key === "seconds" ? leftover : Math.floor(leftover / unit.seconds);
    if (unit.key !== "seconds") leftover -= value * unit.seconds;
    return { ...unit, value };
  });

  return (
    <section className="flex items-start justify-center gap-1 sm:gap-2" aria-label="ينتهي العرض">
      {parts.map((part, index) => (
        <div key={part.key} className="flex items-start gap-1 sm:gap-2">
          <div className="flex min-w-12 flex-col items-center gap-1">
            <span className="font-black font-mono text-2xl text-slate-900 tabular-nums sm:text-3xl">
              {pad(part.value)}
            </span>
            <span className="font-medium text-[11px] text-slate-500">{part.label}</span>
          </div>
          {index < parts.length - 1 ? (
            <span className="pt-0.5 font-black font-mono text-slate-300 text-xl sm:text-2xl" aria-hidden="true">
              :
            </span>
          ) : null}
        </div>
      ))}
    </section>
  );
}
