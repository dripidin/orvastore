"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { useNetworkQuality } from "@/lib/network/connection-monitor";

type Props = {
  colors?: [string, string, string];
  crests?: boolean;
  className?: string;
  children?: ReactNode;
};

const CAM = 0.62;
const NEAR = 0.35;
const FAR = 3.4;

export function WaveMesh({
  colors = ["#06070a", "#c9d6ea", "#f0b37a"],
  crests = false,
  className = "",
  children,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const quality = useNetworkQuality();
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mql.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const isPaused = reducedMotion || quality !== "fast";
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const controlRef = useRef<{ pause: () => void; resume: () => void } | null>(null);

  useEffect(() => {
    if (isPaused) {
      controlRef.current?.pause();
    } else {
      controlRef.current?.resume();
    }
  }, [isPaused]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:0";
    host.prepend(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return () => canvas.remove();

    const coarse = !matchMedia("(hover: hover) and (pointer: fine)").matches;
    const dpr = Math.min(devicePixelRatio, coarse ? 1.5 : 2);
    const REST_TIME = 3;
    const RING_DECAY_SECONDS = 3;
    const hex = (value: string) => {
      const n = Number.parseInt(value.slice(1), 16);
      return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    };
    const dot = hex(colors[1]);
    const accent = hex(colors[2]);
    let W = 0;
    let H = 0;
    let cols = 0;
    let rows = 0;
    let f = 0;
    let hz = 0;
    let raf = 0;
    let visible = true;
    let last = 0;
    const t0 = performance.now();
    const ptr = { x: 0, z: 1.4, s: 0, tx: 0, tz: 1.4, ts: 0 };
    const rings: { x: number; z: number; t: number }[] = [];

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w === W && h === H) return;
      W = w;
      H = h;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      f = Math.max(W, H * 1.2) * 0.55;
      hz = H * 0.3;
      cols = Math.round(Math.min(150, Math.max(56, W / 9)));
      rows = Math.round(Math.min(90, Math.max(48, H / 9.5)));
    };
    const half = () => (W / 2 / f) * FAR * 1.05;
    const height = (x: number, z: number, t: number) => {
      let y =
        0.085 * Math.sin(x * 2.2 + REST_TIME * 0.7) +
        0.07 * Math.sin(z * 2.9 - REST_TIME * 0.9 + x * 0.8) +
        0.03 * Math.sin((x + z) * 6.1 + REST_TIME * 1.6);
      if (ptr.s > 0.005) {
        const d2 = (x - ptr.x) ** 2 + (z - ptr.z) ** 2;
        y += 0.24 * ptr.s * Math.exp(-d2 / 0.07);
      }
      for (const ring of rings) {
        const age = t - ring.t;
        if (age >= RING_DECAY_SECONDS) continue;
        const d = Math.hypot(x - ring.x, z - ring.z);
        const front = age * 1.15;
        y += 0.2 * Math.exp(-((d - front) ** 2) / 0.014) * Math.exp(-age * 0.95);
      }
      return y;
    };
    const frame = (t: number) => {
      ctx.clearRect(0, 0, W, H);
      ptr.x += (ptr.tx - ptr.x) * 0.1;
      ptr.z += (ptr.tz - ptr.z) * 0.1;
      ptr.s += (ptr.ts - ptr.s) * 0.08;
      if (ptr.ts === 0 && ptr.s <= 0.005) ptr.s = 0;
      while (rings.length && t - rings[0].t >= RING_DECAY_SECONDS) rings.shift();
      const hw = half();
      const hot: number[] = [];
      for (let j = 0; j < rows; j++) {
        const z = FAR * (NEAR / FAR) ** (j / (rows - 1));
        const fog = (1 - (z - NEAR) / (FAR - NEAR)) ** 1.25;
        const size = Math.max(0.8, Math.min(3.2, 2.3 / z));
        ctx.fillStyle = `rgba(${dot},${(0.12 + fog * 0.85).toFixed(3)})`;
        for (let i = 0; i < cols; i++) {
          const x = -hw + (i / (cols - 1)) * hw * 2;
          const y = height(x, z, t);
          const sx = W / 2 + (x / z) * f;
          if (sx < -4 || sx > W + 4) continue;
          const sy = hz + ((CAM - y) / z) * f;
          if (crests && y > 0.12) {
            hot.push(sx, sy, size, fog);
            continue;
          }
          ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
        }
      }
      for (let k = 0; k < hot.length; k += 4) {
        ctx.fillStyle = `rgba(${accent},${(0.2 + hot[k + 3] * 0.8).toFixed(3)})`;
        const size = hot[k + 2] * 1.15;
        ctx.fillRect(hot[k] - size / 2, hot[k + 1] - size / 2, size, size);
      }
    };
    const now = () => (performance.now() - t0) / 1000;
    const isInteractiveActive = (t: number) => {
      if (rings.some((ring) => t - ring.t < RING_DECAY_SECONDS)) return true;
      if (Math.abs(ptr.ts - ptr.s) > 0.005) return true;
      if (ptr.s > 0.005 && (Math.abs(ptr.tx - ptr.x) > 0.002 || Math.abs(ptr.tz - ptr.z) > 0.002)) {
        return true;
      }
      return false;
    };
    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const loop = (ms: number) => {
      if (pausedRef.current || !visible || document.hidden) {
        raf = 0;
        return;
      }
      if (coarse && ms - last < 30) {
        raf = requestAnimationFrame(loop);
        return;
      }
      last = ms;
      resize();
      const t = now();
      frame(t);
      if (isInteractiveActive(t)) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
      }
    };
    const wake = () => {
      if (pausedRef.current || !visible || document.hidden) {
        stopLoop();
        return;
      }
      if (!raf && isInteractiveActive(now())) {
        raf = requestAnimationFrame(loop);
      }
    };
    const pause = () => {
      stopLoop();
      rings.length = 0;
      ptr.s = 0;
      ptr.ts = 0;
      resize();
      frame(REST_TIME);
    };
    controlRef.current = { pause, resume: wake };

    const ground = (event: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height || sy <= hz + 4) return null;
      const z = Math.min(FAR, Math.max(NEAR, (CAM * f) / (sy - hz)));
      return { x: ((sx - W / 2) * z) / f, z };
    };
    const onMove = (event: PointerEvent) => {
      if (pausedRef.current) return;
      const point = ground(event);
      if (point) {
        ptr.tx = point.x;
        ptr.tz = point.z;
        if (ptr.s < 0.05) {
          ptr.x = point.x;
          ptr.z = point.z;
        }
      }
      ptr.ts = point ? 1 : 0;
      wake();
    };
    const onDown = (event: PointerEvent) => {
      if (pausedRef.current) return;
      const point = ground(event);
      if (point) {
        rings.push({ ...point, t: now() });
        wake();
      }
    };

    resize();
    frame(REST_TIME);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        wake();
      } else {
        stopLoop();
      }
    });
    io.observe(host);
    const ro = new ResizeObserver(() => {
      resize();
      if (!raf) frame(REST_TIME);
    });
    ro.observe(host);
    document.addEventListener("visibilitychange", wake);
    if (!coarse) window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });

    return () => {
      controlRef.current = null;
      stopLoop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      canvas.remove();
    };
  }, [colors, crests]);

  const rgb = `${Number.parseInt(colors[1].slice(1, 3), 16)} ${Number.parseInt(colors[1].slice(3, 5), 16)} ${Number.parseInt(colors[1].slice(5, 7), 16)}`;
  return (
    <div
      ref={hostRef}
      className={`relative overflow-hidden ${className}`}
      style={{
        background: `radial-gradient(120% 60% at 50% 30%, rgb(${rgb} / 0.07), transparent 60%), ${colors[0]}`,
      }}
    >
      {children && <div className="relative z-[1] h-full">{children}</div>}
    </div>
  );
}

export default WaveMesh;
