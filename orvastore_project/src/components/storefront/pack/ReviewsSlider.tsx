"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import s from "./ReviewsSlider.module.css";

type Review = {
  name: string;
  source: string;
  text: string;
  image?: string;
  width?: number;
  height?: number;
  layout?: "cover" | "photo";
};

const FB = "تعليق على فيسبوك";
const MSG = "رسالة على ماسنجر";

// Real customers. Keep their words exactly as they wrote them.
const REVIEWS: Review[] = [
  {
    name: "سمير",
    source: FB,
    text: "شكرا بارك الله فيك",
    image: "/reviews/samir.webp",
    width: 700,
    height: 1259,
    layout: "cover",
  },
  {
    name: "حمزة",
    source: MSG,
    text: "تم استلام الطلبية اخي بارك الله فيك. سلعة ربي يبارك هايلة بالبزاف. بالتوفيق ان شاء الله ❤️❤️",
  },
  {
    name: "أمين",
    source: "صورة أرسلها الزبون",
    text: "وصلت الطلبية إلى وهران",
    image: "/reviews/amine.webp",
    width: 900,
    height: 404,
    layout: "photo",
  },
  { name: "نبيل", source: FB, text: "لحقتني الطلبية هادا وين ماشاء الله" },
  { name: "رفيق", source: MSG, text: "سلام عليكم خويا براك الله فيك راهي وصلتني الأمانة نتاع صاحبي" },
  { name: "موحا", source: FB, text: "لحقتني الطلبية وله مشاء الله صدق ومصدقية خاوتي" },
  { name: "عبد الحق", source: FB, text: "لحقتني عندها يومين شكرا" },
];

function Who({ r }: { r: Review }) {
  return (
    <div className={s.who}>
      <div className={s.avatar} aria-hidden="true">
        {r.name[0]}
      </div>
      <div>
        <b>{r.name}</b>
        <small>{r.source}</small>
      </div>
    </div>
  );
}

function Card({ r }: { r: Review }) {
  if (r.layout === "cover") {
    return (
      <>
        <img
          src={r.image}
          width={r.width}
          height={r.height}
          alt={`صورة من الزبون ${r.name}`}
          loading="lazy"
          draggable={false}
        />
        <div className={s.caption}>
          <b>{r.name}</b>
          <span>{r.text}</span>
        </div>
      </>
    );
  }
  if (r.layout === "photo") {
    return (
      <div className={s.photo}>
        <Who r={r} />
        <img
          src={r.image}
          width={r.width}
          height={r.height}
          alt={`صورة من الزبون ${r.name}`}
          loading="lazy"
          draggable={false}
        />
        <p>{r.text}</p>
      </div>
    );
  }
  return (
    <div className={s.message}>
      <Who r={r} />
      <div className={s.bubble}>{r.text}</div>
    </div>
  );
}

export function ReviewsSlider({
  reviews = REVIEWS,
  heading = "آراء زبائننا",
}: {
  reviews?: Review[];
  heading?: string;
}) {
  const n = reviews.length;
  const stage = useRef<HTMLElement>(null);
  const startLoopRef = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(0);
  const m = useRef({
    pos: 0,
    target: 0,
    pointerDown: false,
    dragging: false,
    captured: false,
    pointerId: -1,
    startX: 0,
    startPos: 0,
    v: 0,
    lastX: 0,
    lastT: 0,
  });

  useEffect(() => {
    const el = stage.current;
    if (!el || n === 0) return;
    const cards = Array.from(el.children) as HTMLElement[];
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let shown = -1;
    let inView = true;

    const paint = () => {
      const st = m.current;
      const w = cards[0]?.offsetWidth ?? 290;
      cards.forEach((c, i) => {
        let d = (((i - st.pos) % n) + n) % n;
        if (d > n / 2) d -= n;
        const a = Math.abs(d);
        c.style.transform = `translate3d(${-d * w * 0.74}px,${Math.sin(d * 1.1) * 16}px,${-a * 150}px) rotateY(${d * 24}deg) rotateZ(${-d * 3}deg)`;
        c.style.zIndex = String(100 - Math.round(a * 10));
        c.style.opacity = String(a > 2.6 ? Math.max(0, 1 - (a - 2.6) * 2) : 1);
      });
      const k = ((Math.round(st.pos) % n) + n) % n;
      if (k !== shown) {
        shown = k;
        setActive(k);
      }
    };

    const frame = () => {
      const st = m.current;
      const calm = reducedQuery.matches;
      if (!st.dragging) {
        const diff = st.target - st.pos;
        if (calm || Math.abs(diff) < 0.001) {
          st.pos = st.target;
          paint();
          raf = 0;
          return;
        }
        st.pos += diff * 0.12;
      }
      paint();
      if (inView) {
        raf = requestAnimationFrame(frame);
      } else {
        raf = 0;
      }
    };

    const startLoop = () => {
      if (!inView) {
        paint();
        return;
      }
      if (!raf) {
        raf = requestAnimationFrame(frame);
      }
    };
    startLoopRef.current = startLoop;

    // Initial static paint (0% idle CPU after settle).
    paint();

    const ro = new ResizeObserver(() => paint());
    ro.observe(el);

    const io = new IntersectionObserver(([e]) => {
      inView = Boolean(e?.isIntersecting);
      if (!inView && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (inView && (m.current.dragging || Math.abs(m.current.target - m.current.pos) >= 0.001)) {
        startLoop();
      }
    });
    io.observe(el);

    return () => {
      startLoopRef.current = null;
      ro.disconnect();
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [n]);

  const step = () => {
    const first = stage.current?.firstElementChild as HTMLElement | null;
    return (first?.offsetWidth ?? 1) * 0.74;
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const st = m.current;
    st.pointerDown = true;
    st.dragging = false;
    st.captured = false;
    st.pointerId = e.pointerId;
    st.startX = e.clientX;
    st.lastX = e.clientX;
    st.startPos = st.pos;
    st.v = 0;
    st.lastT = e.timeStamp;
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const st = m.current;
    if (!st.pointerDown || e.pointerId !== st.pointerId) return;
    if (!st.dragging) {
      if (Math.abs(e.clientX - st.startX) <= 6) return;
      st.dragging = true;
      if (!st.captured) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          st.captured = true;
        } catch {
          // Ignore synthetic/expired pointer capture errors.
        }
      }
      e.currentTarget.classList.add(s.grabbing);
    }
    const w = step();
    st.pos = st.startPos + (e.clientX - st.startX) / w;
    const dt = e.timeStamp - st.lastT;
    if (dt > 0) st.v = 0.6 * st.v + (0.4 * (e.clientX - st.lastX)) / dt / w;
    st.lastX = e.clientX;
    st.lastT = e.timeStamp;
    startLoopRef.current?.();
  };
  const up = (e: PointerEvent<HTMLElement>) => {
    const st = m.current;
    if (!st.pointerDown || e.pointerId !== st.pointerId) return;
    if (st.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasDragging = st.dragging;
    st.pointerDown = false;
    st.dragging = false;
    st.captured = false;
    st.pointerId = -1;
    e.currentTarget.classList.remove(s.grabbing);
    if (wasDragging) {
      st.target = Math.round(st.pos + Math.max(-1.2, Math.min(1.2, st.v * 180)));
      startLoopRef.current?.();
    }
  };
  const key = (e: KeyboardEvent) => {
    let dir = 0;
    if (e.key === "ArrowLeft") dir = 1;
    else if (e.key === "ArrowRight") dir = -1;
    if (!dir) return;
    m.current.target = Math.round(m.current.target) + dir;
    startLoopRef.current?.();
  };
  const goTo = (index: number) => {
    const st = m.current;
    const currentReal = ((Math.round(st.pos) % n) + n) % n;
    let delta = (((index - currentReal) % n) + n) % n;
    if (delta > n / 2) delta -= n;
    st.target = Math.round(st.pos) + delta;
    startLoopRef.current?.();
  };

  if (n === 0) return null;
  const label = heading.trim() ? heading : "آراء زبائننا";
  return (
    <section className={s.section} dir="rtl" aria-label={label}>
      {heading ? <h2>{heading}</h2> : null}
      <p>اسحب بإصبعك وشوف آراءهم</p>
      <section
        ref={stage}
        className={s.stage}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Carousel viewport supports keyboard arrow navigation matching preview.html
        tabIndex={0}
        aria-roledescription="carousel"
        aria-label="آراء الزبائن"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
      >
        {reviews.map((r, i) => (
          <article key={`${r.image ?? r.name}-${i}`} className={s.card}>
            <Card r={r} />
          </article>
        ))}
      </section>
      <fieldset className={s.dots} aria-label="اختيار رأي زبون">
        {reviews.map((r, i) => (
          <button
            key={`dot-${r.image ?? r.name}-${i}`}
            type="button"
            onClick={() => goTo(i)}
            aria-label={`عرض رأي ${r.name}`}
            aria-current={i === active ? "true" : undefined}
            className={i === active ? s.active : undefined}
          >
            <span />
          </button>
        ))}
      </fieldset>
    </section>
  );
}
