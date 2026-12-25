"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

// SSR-safe reduced-motion hook:
// Reports false during server render and initial hydration so HTML always matches,
// then immediately syncs to the user's prefers-reduced-motion media query.
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useHydrationSafeReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    () => false,
  );
}

export type TrackingStop = {
  label: string;
  /** What the latest scan said, shown while this is the current stop. */
  detail: string;
  /** ISO time the stop was reached. Stops after the current one have none. */
  at?: string;
};

export type OrderTrackerStatusOverride = {
  headline: string;
  tone?: "default" | "success" | "warning" | "danger";
};

type Point = { x: number; y: number };

// The map is drawn 1:1 at the card's full width (540 minus the 8px frame),
// so strokes and icons land on whole pixels on desktop.
const W = 524;
const H = 196;
// Room either side for a centred stop label (88px wide) to stay inside.
const INSET = 48;
// Each stop sits on its own street. Heights alternate so the route reads as
// a drive across town, never a straight progress bar.
const Y = [146, 96, 132, 64, 110];
// Corner radius where the route turns from one street onto the next.
const TURN = 14;
// Samples per turn for the arc-length table: enough that the parcel stays
// within a fraction of a pixel of the drawn curve.
const TURN_SAMPLES = 10;

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
// On-screen travel, so ease-in-out. It is the one thing to watch here, a
// journey between two places, so it runs longer than a UI change.
const TRAVEL = { duration: 1.1, ease: [0.77, 0, 0.175, 1] } as const;
const ROLL = { type: "spring", duration: 0.35, bounce: 0 } as const;
// Stamps lean like they were pressed by hand, each a little differently.
const TILT = [-4, 3, -2, 4, -3];

const DAY_MS = 86_400_000;

export function computeStopPoints(count: number, direction: "ltr" | "rtl" = "ltr"): Point[] {
  const safeCount = Math.max(2, count);
  return Array.from({ length: safeCount }, (_, i) => {
    const span = ((W - INSET * 2) * i) / Math.max(1, safeCount - 1);
    return {
      x: direction === "rtl" ? W - INSET - span : INSET + span,
      y: Y[i % Y.length],
    };
  });
}

// Streets meet at right angles, so each leg runs along the stop's street,
// turns onto a cross street halfway, then onto the next stop's street.
function corners(stops: Point[]) {
  const vertices: Point[] = [stops[0]];
  const stopAt = [0];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    const mid = (a.x + b.x) / 2;
    if (a.y !== b.y) vertices.push({ x: mid, y: a.y }, { x: mid, y: b.y });
    stopAt.push(vertices.length);
    vertices.push(b);
  }
  return { vertices, stopAt };
}

// Rounds every turn with a quadratic curve. Returns the path for drawing
// and a dense polyline for measuring, both from the same geometry.
export function buildRouteGeometry(stops: Point[]) {
  const { vertices, stopAt } = corners(stops);
  const f = (p: Point) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = `M${f(vertices[0])}`;
  const points: Point[] = [vertices[0]];
  const stopIndex = [0];
  for (let k = 1; k < vertices.length; k++) {
    const v = vertices[k];
    const prev = vertices[k - 1];
    const next = vertices[k + 1];
    const isStop = stopAt.includes(k);
    if (!next || isStop) {
      d += ` L${f(v)}`;
      points.push(v);
      if (isStop) stopIndex.push(points.length - 1);
      continue;
    }
    const inLen = Math.hypot(v.x - prev.x, v.y - prev.y);
    const outLen = Math.hypot(next.x - v.x, next.y - v.y);
    const r = Math.min(TURN, inLen / 2, outLen / 2);
    const a = { x: v.x - ((v.x - prev.x) / inLen) * r, y: v.y - ((v.y - prev.y) / inLen) * r };
    const b = { x: v.x + ((next.x - v.x) / outLen) * r, y: v.y + ((next.y - v.y) / outLen) * r };
    d += ` L${f(a)} Q${f(v)} ${f(b)}`;
    for (let s = 0; s <= TURN_SAMPLES; s++) {
      const t = s / TURN_SAMPLES;
      const u = 1 - t;
      points.push({
        x: u * u * a.x + 2 * u * t * v.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * v.y + t * t * b.y,
      });
    }
  }
  return { d, vertices, ...measurePolyline(points, stopIndex) };
}

// Arc length along the polyline, pure math, so the server and the client
// draw the parcel in the same place without measuring the DOM.
function measurePolyline(points: Point[], stopIndex: number[]) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = lengths[lengths.length - 1] || 1;
  const pointAt = (fraction: number): Point => {
    const target = Math.max(0, Math.min(1, fraction)) * total;
    let lo = 0;
    let hi = lengths.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] < target) lo = mid;
      else hi = mid;
    }
    const span = lengths[hi] - lengths[lo] || 1;
    const t = (target - lengths[lo]) / span;
    return {
      x: points[lo].x + (points[hi].x - points[lo].x) * t,
      y: points[lo].y + (points[hi].y - points[lo].y) * t,
    };
  };
  return { pointAt, stops: stopIndex.map((i) => lengths[i] / total) };
}

export function parseSafeTrackingDate(raw?: string | null): Date | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed) ? trimmed.replace(/\s+/, "T") : trimmed;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatArabicDaysUnit(days: number): string {
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومين";
  if (days >= 3 && days <= 10) return "أيام";
  return "يوماً";
}

export interface OrderTrackerProps {
  orderId: string;
  stops: TrackingStop[];
  /** Index of the latest stop reached. */
  current: number;
  /** ISO time of the promised delivery. */
  eta: string;
  /** Dates print in the carrier's zone, so server and client agree. */
  timeZone?: string;
  /** Locale for headlines and dates ("ar-DZ" for RTL Arabic dashboard, "en-US" default). */
  locale?: string;
  /** Route travel direction ("rtl" places origin warehouse on right and home on left). */
  direction?: "ltr" | "rtl";
  /** When true on mount (e.g. immediately after admin pushes order to courier), animates parcel from stop 0 -> current. */
  animateFromStart?: boolean;
  /** Optional status headline override for exception states (suspended, returned, cancelled). */
  statusOverride?: OrderTrackerStatusOverride | null;
  className?: string;
}

export function OrderTracker({
  orderId,
  stops,
  current,
  eta,
  timeZone = "UTC",
  locale = "en-US",
  direction = "ltr",
  animateFromStart = false,
  statusOverride = null,
  className,
}: OrderTrackerProps) {
  const reduceMotion = useHydrationSafeReducedMotion();
  const isArabic = locale.toLowerCase().startsWith("ar");
  const effectiveStops = stops.length >= 2 ? stops : STOPS;
  const clampedCurrent = Math.max(0, Math.min(effectiveStops.length - 1, current));

  const geometry = useMemo(() => {
    const points = computeStopPoints(effectiveStops.length, direction);
    return { points, ...buildRouteGeometry(points) };
  }, [effectiveStops.length, direction]);

  const last = effectiveStops.length - 1;
  const delivered = clampedCurrent >= last && !statusOverride;

  // Fraction of the route travelled. The parcel and the solid line both
  // read it, so they never drift apart.
  const initialStopFraction =
    animateFromStart && !reduceMotion ? (geometry.stops[0] ?? 0) : (geometry.stops[clampedCurrent] ?? 0);
  const progress = useMotionValue(initialStopFraction);
  const hasMountedTravelRef = useRef(!animateFromStart);

  useEffect(() => {
    const target = geometry.stops[clampedCurrent] ?? 0;
    if (reduceMotion) {
      progress.jump(target);
      hasMountedTravelRef.current = true;
      return;
    }
    const run = animate(progress, target, TRAVEL);
    hasMountedTravelRef.current = true;
    return () => run.stop();
  }, [clampedCurrent, geometry, progress, reduceMotion]);

  const parcelX = useTransform(progress, (p) => geometry.pointAt(p).x);
  const parcelY = useTransform(progress, (p) => geometry.pointAt(p).y);

  const fmtLocale = isArabic ? "ar-DZ-u-nu-latn" : locale;

  const formatSafe = (
    iso: string | undefined,
    options: Intl.DateTimeFormatOptions,
    forceLatinStamp = false,
  ): string => {
    const dateObj = parseSafeTrackingDate(iso);
    if (!dateObj) return "—";
    try {
      return new Intl.DateTimeFormat(forceLatinStamp ? "en-US" : fmtLocale, {
        timeZone,
        ...options,
      }).format(dateObj);
    } catch {
      return new Intl.DateTimeFormat("en-US", { ...options }).format(dateObj);
    }
  };

  // Calendar day number in the carrier's zone, so "today" flips at their
  // midnight rather than at 24 hours.
  const calendarDayInZone = (iso: string | undefined): number | null => {
    const dateObj = parseSafeTrackingDate(iso);
    if (!dateObj) return null;
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
      }).formatToParts(dateObj);
      const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      return Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS;
    } catch {
      return Math.floor(dateObj.getTime() / DAY_MS);
    }
  };

  const reachedAt = effectiveStops[clampedCurrent]?.at;
  const etaDay = calendarDayInZone(eta);
  const todayDay = calendarDayInZone(new Date().toISOString());
  const reachedDay = calendarDayInZone(reachedAt);
  const refDay = todayDay !== null && reachedDay !== null ? Math.max(todayDay, reachedDay) : (reachedDay ?? todayDay);
  const daysLeft = etaDay !== null && refDay !== null ? Math.max(0, etaDay - refDay) : 0;
  const etaLabel = formatSafe(eta, { weekday: "long", month: "short", day: "numeric" });

  const headlineKey = statusOverride
    ? `override:${statusOverride.headline}`
    : delivered
      ? "delivered"
      : daysLeft === 0
        ? "today"
        : "days";

  const toneClass =
    statusOverride?.tone === "warning"
      ? "text-amber-600 dark:text-amber-400"
      : statusOverride?.tone === "danger"
        ? "text-rose-600 dark:text-rose-400"
        : statusOverride?.tone === "success" || delivered
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-foreground";

  const start = geometry.points[0];
  const end = geometry.points[last];
  const warehouseOffset = direction === "rtl" ? 30 : -30;
  const homeOffset = direction === "rtl" ? -30 : 30;
  const streetsY = [...new Set([...geometry.points.map((p) => p.y), 22, 184])];
  const streetsX = geometry.vertices.filter((v, i, all) => i > 0 && all[i - 1].x === v.x).map((v) => v.x);

  const srSummary = statusOverride
    ? statusOverride.headline
    : isArabic
      ? delivered
        ? "تم التسليم بنجاح"
        : daysLeft === 0
          ? "التوصيل متوقع اليوم"
          : `الوصول المتوقع خلال ${daysLeft} ${formatArabicDaysUnit(daysLeft)}، ${etaLabel}`
      : delivered
        ? "Delivered"
        : daysLeft === 0
          ? "Arriving today"
          : `Arriving in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}, ${etaLabel}`;

  return (
    <div
      dir={direction}
      className={cn(
        // 8px frame so the map's 20px corners sit concentric in the 28px card.
        "w-[min(540px,100%)] rounded-[28px] border border-border/70 bg-background p-2 shadow-sm dark:border-border/80",
        className,
      )}
    >
      <div className="px-3 pt-3 pb-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">
            {isArabic ? (
              <>
                <span>الطلبية </span>
                <span dir="ltr" className="font-mono text-foreground/85">
                  {orderId}
                </span>
              </>
            ) : (
              `Order ${orderId}`
            )}
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {delivered && reachedAt
              ? formatSafe(reachedAt, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : etaLabel}
          </p>
        </div>

        {/* Fixed height, so the map below never moves as the copy changes. */}
        <div className={cn("relative mt-1 h-8 font-semibold text-xl tracking-tight sm:text-2xl", toneClass)}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.p
              key={headlineKey}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(2px)", transition: { duration: 0.15, ease: EASE_OUT } }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
              className="absolute inset-x-0 top-0 flex items-baseline gap-[0.28em] truncate"
            >
              {statusOverride ? (
                statusOverride.headline
              ) : headlineKey === "delivered" ? (
                isArabic ? (
                  "تم التسليم بنجاح"
                ) : (
                  "Delivered"
                )
              ) : headlineKey === "today" ? (
                isArabic ? (
                  "التوصيل متوقع اليوم"
                ) : (
                  "Arriving today"
                )
              ) : isArabic ? (
                <>
                  <span>الوصول خلال</span>
                  <RollingNumber value={daysLeft} />
                  <span>{formatArabicDaysUnit(daysLeft)}</span>
                </>
              ) : (
                <>
                  <span>Arriving in</span>
                  <RollingNumber value={daysLeft} />
                  <span>{daysLeft === 1 ? "day" : "days"}</span>
                </>
              )}
            </motion.p>
          </AnimatePresence>
          <span className="sr-only">{srSummary}</span>
        </div>

        <div className="relative mt-1 h-5 text-muted-foreground text-xs sm:text-sm">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.p
              key={`${clampedCurrent}-${effectiveStops[clampedCurrent]?.detail ?? ""}`}
              aria-live="polite"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              // Waits for the parcel to arrive before the news does.
              transition={{
                duration: 0.25,
                ease: EASE_OUT,
                delay: reduceMotion || !hasMountedTravelRef.current ? 0 : TRAVEL.duration * 0.6,
              }}
              className="absolute inset-x-0 top-0 truncate"
            >
              {effectiveStops[clampedCurrent]?.detail}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>

      <div className="overflow-hidden rounded-[20px] bg-muted">
        <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} className="block w-full">
          {/* Town: a river, two parks, then the streets on top of them. */}
          <path
            d={
              direction === "rtl"
                ? `M${W + 20} 70 C ${W - 30} 52 ${W - 60} 20 ${W - 110} -20`
                : "M-20 70 C 30 52 60 20 110 -20"
            }
            fill="none"
            strokeWidth={22}
            className="stroke-sky-500/18 dark:stroke-sky-400/15"
          />
          <rect
            x={direction === "rtl" ? W - 180 - 96 : 180}
            y={-8}
            width={96}
            height={64}
            rx={10}
            className="fill-emerald-500/14 dark:fill-emerald-400/12"
          />
          <rect
            x={direction === "rtl" ? W - 332 - 120 : 332}
            y={146}
            width={120}
            height={70}
            rx={10}
            className="fill-emerald-500/14 dark:fill-emerald-400/12"
          />
          <g className="stroke-background" strokeLinecap="round">
            {streetsY.map((y) => (
              <line key={`h${y}`} x1={-10} x2={W + 10} y1={y} y2={y} strokeWidth={y === 22 || y === 184 ? 4 : 9} />
            ))}
            {streetsX.map((x) => (
              <line key={`v${x}`} x1={x} x2={x} y1={-10} y2={H + 10} strokeWidth={9} />
            ))}
            {geometry.points.map((p) => (
              <line key={`m${p.x}`} x1={p.x} x2={p.x} y1={-10} y2={H + 10} strokeWidth={4} />
            ))}
          </g>

          {/* The road still to drive, then the part already driven. */}
          <path
            d={geometry.d}
            fill="none"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-foreground/20"
          />
          <motion.path
            d={geometry.d}
            fill="none"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-foreground"
            style={{ pathLength: progress }}
          />

          {geometry.points.map((p, i) => {
            const reached = i <= clampedCurrent;
            const next = i === clampedCurrent + 1;
            return (
              <g key={`stop-node-${p.x}-${p.y}`} transform={`translate(${p.x} ${p.y})`}>
                {next ? (
                  <circle
                    r={8}
                    className="origin-center animate-ping fill-foreground/25 [transform-box:fill-box] motion-reduce:animate-none"
                  />
                ) : null}
                <circle
                  r={6}
                  strokeWidth={2.5}
                  className={cn(
                    "transition-[fill,stroke] duration-200 ease-out",
                    reached
                      ? "fill-foreground stroke-background"
                      : next
                        ? "fill-background stroke-foreground"
                        : "fill-background stroke-foreground/30",
                  )}
                />
              </g>
            );
          })}

          {/* Warehouse: flat roofline and a roller door, so it never reads
              as a second house. The destination is filled, like a map's
              "you are here". */}
          <LandmarkBadge x={start.x + warehouseOffset} y={start.y} label="warehouse">
            <path d="M-7.5 7v-9.5l7.5-4 7.5 4v9.5" />
            <path d="M-4.5 7v-6h9v6M-4.5 3h9" />
          </LandmarkBadge>
          <LandmarkBadge x={end.x + homeOffset} y={end.y} label="home" filled>
            <path d="M-7 0l7-6.5 7 6.5v7h-14z" />
            <path d="M-2 7v-4.5h4v4.5" />
          </LandmarkBadge>

          <motion.g style={{ x: parcelX, y: parcelY }}>
            <ParcelPin />
          </motion.g>
        </svg>
      </div>

      <ol className="relative mt-3 mb-2 h-[78px] overflow-x-clip">
        {effectiveStops.map((stop, i) => {
          const x = geometry.points[i].x / W;
          const hasValidAt = Boolean(parseSafeTrackingDate(stop.at));
          const reached = i <= clampedCurrent && hasValidAt;
          return (
            <li
              key={`${i}-${stop.label}`}
              aria-current={i === clampedCurrent ? "step" : undefined}
              style={{ left: `${x * 100}%` }}
              // INSET keeps a centred label inside the card, down to 375px.
              className="absolute top-0 flex w-[clamp(54px,16%,90px)] -translate-x-1/2 flex-col items-center gap-1.5 text-center"
            >
              <span
                className={cn(
                  "font-medium text-[11px] text-balance leading-tight transition-[color] duration-200 ease-out sm:text-[12px]",
                  i <= clampedCurrent ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {stop.label}
                <span className="sr-only">
                  {reached && stop.at
                    ? `, ${formatSafe(stop.at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                    : i === clampedCurrent + 1
                      ? isArabic
                        ? "، المحطة التالية"
                        : ", next"
                      : isArabic
                        ? "، قيد الانتظار"
                        : ", pending"}
                </span>
              </span>
              <AnimatePresence initial={Boolean(animateFromStart && i === clampedCurrent)}>
                {reached && stop.at ? (
                  <motion.span
                    key={stop.at}
                    aria-hidden="true"
                    dir="ltr"
                    // Pressed on like an ink stamp the moment the parcel
                    // gets there: a touch big, then down onto the paper.
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.4 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
                    transition={{
                      duration: 0.2,
                      ease: EASE_OUT,
                      delay: reduceMotion || i !== clampedCurrent ? 0 : TRAVEL.duration * 0.9,
                    }}
                    style={{ rotate: TILT[i % TILT.length] }}
                    className="flex flex-col items-center rounded-[5px] border border-foreground/45 bg-background/70 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80 uppercase leading-[13px] tabular-nums whitespace-nowrap sm:text-[11px]"
                  >
                    <span>{formatSafe(stop.at, { month: "short", day: "numeric" }, true)}</span>
                    <span>{formatSafe(stop.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, true)}</span>
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// A map pin carrying a parcel, its tip on the road, with a soft contact
// shadow so it reads as standing on the map rather than pasted over it.
function ParcelPin() {
  return (
    <g>
      <ellipse rx={6} ry={2.5} className="fill-foreground/25" />
      <path
        d="M0 0C-3 -7 -13 -12 -13 -24A13 13 0 1 1 13 -24C13 -12 3 -7 0 0Z"
        strokeWidth={2}
        className="fill-foreground stroke-background"
      />
      <g className="fill-none stroke-background" strokeWidth={1.5} strokeLinejoin="round">
        <rect x={-6} y={-30} width={12} height={11} rx={1.5} />
        <path d="M-6 -26h12M0 -30v4" />
      </g>
    </g>
  );
}

// Where the trip starts and ends, a landmark on the map like a real app's.
function LandmarkBadge({
  x,
  y,
  label,
  filled = false,
  children,
}: Point & { label: string; filled?: boolean; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`} data-landmark={label}>
      <circle
        r={15}
        strokeWidth={filled ? 2 : 1}
        className={filled ? "fill-foreground stroke-background" : "fill-background stroke-foreground/15"}
      />
      <g
        className={cn("fill-none", filled ? "stroke-background" : "stroke-foreground")}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {children}
      </g>
    </g>
  );
}

function RollingNumber({ value }: { value: number }) {
  const [previous, setPrevious] = useState(value);
  const [direction, setDirection] = useState(1);
  if (value !== previous) {
    setPrevious(value);
    setDirection(value > previous ? 1 : -1);
  }
  const chars = [...String(value)];
  return (
    <span aria-hidden="true" dir="ltr" className="inline-flex tabular-nums">
      {chars.map((char, i) => (
        <Digit key={chars.length - i} char={char} direction={direction} />
      ))}
    </span>
  );
}

function Digit({ char, direction }: { char: string; direction: number }) {
  const reduceMotion = useHydrationSafeReducedMotion();
  // Counting down, so the new day drops in from above.
  const offset = (d: number) => (reduceMotion ? "0%" : `${d * 100}%`);
  return (
    <span className="inline-grid overflow-hidden">
      <AnimatePresence initial={false} custom={direction}>
        <motion.span
          key={char}
          custom={direction}
          variants={{
            enter: (d: number) => ({ y: offset(d), opacity: 0 }),
            center: { y: "0%", opacity: 1 },
            exit: (d: number) => ({ y: offset(-d), opacity: 0 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={ROLL}
          className="col-start-1 row-start-1"
        >
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const STOPS: (TrackingStop & { at: string })[] = [
  { label: "Ordered", detail: "Order confirmed, payment received", at: "2026-09-21T09:14:00Z" },
  { label: "Packed", detail: "Packed at our Leeds warehouse", at: "2026-09-21T16:40:00Z" },
  { label: "Shipped", detail: "Handed to Parcelway, tracking PW 4471 2093", at: "2026-09-22T08:05:00Z" },
  { label: "Out for delivery", detail: "On the van, 14 stops before yours", at: "2026-09-24T07:12:00Z" },
  { label: "Delivered", detail: "Left with your neighbour at no. 12", at: "2026-09-24T13:36:00Z" },
];

export default function OrderTrackerDemo() {
  const [current, setCurrent] = useState(1);
  const done = current >= STOPS.length - 1;
  return (
    <div className="flex w-[min(540px,100%)] flex-col items-center gap-4">
      <OrderTracker
        orderId="#48213"
        stops={STOPS.map((s, i) => (i <= current ? s : { ...s, at: undefined }))}
        current={current}
        eta="2026-09-24T20:00:00Z"
      />
      <button
        type="button"
        onClick={() => setCurrent((c) => (done ? 0 : c + 1))}
        className="h-10 touch-manipulation rounded-full border border-border/70 bg-muted px-4 font-medium text-foreground text-sm shadow-xs outline-hidden transition-[scale] duration-150 ease-out select-none focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-offset-2 focus-visible:outline-solid enabled:active:scale-[0.96]"
      >
        {done ? "Start over" : "Simulate next update"}
      </button>
    </div>
  );
}
