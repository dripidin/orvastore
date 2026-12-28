"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import s from "./ReviewsSlider.module.css";

type Review = { name: string; source: string; text: string; image?: string; layout?: "cover" | "photo" };

const FB = "تعليق على فيسبوك";
const MSG = "رسالة على ماسنجر";

// Real customers. Keep their words exactly as they wrote them.
const REVIEWS: Review[] = [
  { name: "سمير", source: FB, text: "شكرا بارك الله فيك", image: "/reviews/samir.webp", layout: "cover" },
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
        <img src={r.image} alt={`صورة من الزبون ${r.name}`} loading="lazy" draggable={false} />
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
        <img src={r.image} alt={`صورة من الزبون ${r.name}`} loading="lazy" draggable={false} />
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
  const [active, setActive] = useState(0);
  const m = useRef({ pos: 0, target: 0, dragging: false, startX: 0, startPos: 0, v: 0, lastX: 0, lastT: 0, idle: 0 });

  useEffect(() => {
    const el = stage.current;
    if (!el || n === 0) return;
    const cards = Array.from(el.children) as HTMLElement[];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let shown = -1;
    let running = false;
    const frame = (now: number) => {
      const st = m.current;
      if (!st.dragging) {
        if (!calm && now - st.idle > 3200) {
          st.target = Math.round(st.target) + 1;
          st.idle = now;
        }
        st.pos += (st.target - st.pos) * (calm ? 1 : 0.085);
      }
      const w = cards[0].offsetWidth;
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
      raf = requestAnimationFrame(frame);
    };
    // Animate only while the section is on screen, to save weak phones.
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !running) {
        running = true;
        m.current.idle = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!e.isIntersecting && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [n]);

  const step = () => {
    const first = stage.current?.firstElementChild as HTMLElement | null;
    return (first?.offsetWidth ?? 1) * 0.74;
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    const st = m.current;
    Object.assign(st, {
      dragging: true,
      startX: e.clientX,
      lastX: e.clientX,
      startPos: st.pos,
      v: 0,
      lastT: e.timeStamp,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.classList.add(s.grabbing);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const st = m.current;
    if (!st.dragging) return;
    const w = step();
    st.pos = st.startPos + (e.clientX - st.startX) / w;
    const dt = e.timeStamp - st.lastT;
    if (dt > 0) st.v = 0.6 * st.v + (0.4 * (e.clientX - st.lastX)) / dt / w;
    st.lastX = e.clientX;
    st.lastT = e.timeStamp;
  };
  const up = (e: PointerEvent<HTMLElement>) => {
    const st = m.current;
    if (!st.dragging) return;
    st.dragging = false;
    st.target = Math.round(st.pos + Math.max(-1.2, Math.min(1.2, st.v * 180)));
    st.idle = performance.now() + 2500;
    e.currentTarget.classList.remove(s.grabbing);
  };
  const key = (e: KeyboardEvent) => {
    let dir = 0;
    if (e.key === "ArrowLeft") dir = 1;
    else if (e.key === "ArrowRight") dir = -1;
    if (!dir) return;
    m.current.target = Math.round(m.current.target) + dir;
    m.current.idle = performance.now() + 2500;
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
        {reviews.map((r) => (
          <article key={r.name} className={s.card}>
            <Card r={r} />
          </article>
        ))}
      </section>
      <div className={s.dots} aria-hidden="true">
        {reviews.map((r, i) => (
          <i key={r.name} className={i === active ? s.active : undefined} />
        ))}
      </div>
    </section>
  );
}
