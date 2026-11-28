"use client";
// Particle flow-field background for "The internet is drowning in noise."
// Thousands of short vector dashes churn through a turbulent field. A wavy waterline rises with scroll, so the
// noise floods up around the headline. One clean sage sine wave (the signal) runs above the element marked
// [data-signal-anchor]; particles near it straighten out and calm, and nothing lives below it. Noise thins
// behind [data-noise-calm] text so it stays readable. The cursor pushes noise away. Pauses offscreen; draws one still frame under prefers-reduced-motion.
import { useEffect, useRef } from "react";

type P = { x: number; y: number; v: number; len: number; dot: boolean; a: number };

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const BUCKETS = 8;

export function NoiseFlood({ className = "" }: { className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const anchor = wrap.parentElement?.querySelector<HTMLElement>("[data-signal-anchor]") ?? null;
    let W = 0, H = 0, ps: P[] = [];
    const calmEls = Array.from(wrap.parentElement?.querySelectorAll<HTMLElement>("[data-noise-calm]") ?? []);
    let calmRects: { l: number; t: number; r: number; b: number }[] = [];
    let level = NaN, signalY = 0, energy = 0;
    let visible = false, raf = 0, last = 0, t = 0;
    const mouse = { x: -9999, y: -9999 };
    const paths: Path2D[] = [];
    const dots: Path2D[] = [];

    const spawn = (p: P, y?: number) => {
      p.x = Math.random() * W;
      p.y = y ?? Math.random() * H;
      p.v = 18 + Math.random() * 46;
      p.len = 3 + Math.random() * 9;
      p.dot = Math.random() < 0.18;
      p.a = 0.35 + Math.random() * 0.65;
    };

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = wrap.clientWidth; H = wrap.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(2800, Math.round((W * H) / 420));
      ps = Array.from({ length: n }, () => { const p = {} as P; spawn(p); return p; });
      measure();
      if (Number.isNaN(level)) level = signalY;
    };

    const measure = () => {
      const wr = wrap.getBoundingClientRect();
      signalY = anchor ? anchor.getBoundingClientRect().top - wr.top - 34 : H * 0.72;
      calmRects = calmEls.map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left - wr.left - 14, t: r.top - wr.top - 10, r: r.right - wr.left + 14, b: r.bottom - wr.top + 10 };
      });
    };

    // Waterline target from scroll: starts at the signal line and climbs to the top as the section scrolls in.
    const targetLevel = () => {
      const r = wrap.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh * 0.95 - r.top) / (r.height * 0.55)));
      energy = p;
      const e = 1 - Math.pow(1 - p, 3);
      return signalY + (H * 0.03 - signalY) * e;
    };
    const waterAt = (x: number) =>
      level + 20 * Math.sin(x * 0.0055 + t * 1.1) + 10 * Math.sin(x * 0.013 - t * 0.75) + 5 * Math.sin(x * 0.031 + t * 1.9);
    const signalAt = (x: number) => signalY + 7 * Math.sin(x * 0.011 - t * 1.4) + 3 * Math.sin(x * 0.004 + t * 0.5);

    // Cheap turbulent angle field; churns harder as the flood rises.
    const angle = (x: number, y: number) =>
      Math.sin(x * 0.0042 + t * 0.35) * Math.cos(y * 0.0051 - t * 0.28) * 3.2 +
      Math.sin((x - y) * 0.0021 + t * 0.6) * 1.6 +
      Math.sin(x * 0.019 + y * 0.017 + t * 2.1) * (0.4 + 0.9 * energy);

    const step = (dt: number) => {
      for (const p of ps) {
        let a = angle(p.x, p.y);
        // Near the signal, motion straightens to follow the line.
        const ds = p.y - signalAt(p.x);
        const calm = 1 - smooth(0, 70, Math.abs(ds));
        a = a * (1 - calm) + Math.atan(Math.cos(p.x * 0.011 - t * 1.4) * 0.077) * calm;
        const sp = p.v * (0.55 + 0.9 * energy);
        p.x += Math.cos(a) * sp * dt;
        p.y += Math.sin(a) * sp * dt * (1 - calm * 0.9);
        const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
        if (d2 < 130 * 130 && d2 > 0.01) {
          const d = Math.sqrt(d2), f = (130 - d) * 2.4 * dt;
          p.x += (dx / d) * f; p.y += (dy / d) * f;
        }
        if (p.x < -20) p.x += W + 40; else if (p.x > W + 20) p.x -= W + 40;
        if (p.y < -20 || p.y > H + 20) spawn(p);
      }
    };

    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      for (let b = 0; b < BUCKETS; b++) { paths[b] = new Path2D(); dots[b] = new Path2D(); }
      for (const p of ps) {
        const w = waterAt(p.x);
        let a = smooth(w - 20, w + 45, p.y);                 // below the waterline only
        a *= 1 - smooth(signalAt(p.x) - 30, signalAt(p.x) + 6, p.y); // fades out at the signal
        a *= smooth(0, H * 0.1, p.y);                         // soft top edge
        a *= p.a;
        for (const c of calmRects) if (p.x > c.l && p.x < c.r && p.y > c.t && p.y < c.b) { a *= 0.35; break; }
        if (a < 0.04) continue;
        const b = Math.min(BUCKETS - 1, Math.floor(a * BUCKETS));
        if (p.dot) dots[b].rect(p.x, p.y, 1.6, 1.6);
        else {
          const ang = angle(p.x, p.y);
          paths[b].moveTo(p.x, p.y);
          paths[b].lineTo(p.x - Math.cos(ang) * p.len, p.y - Math.sin(ang) * p.len);
        }
      }
      ctx.lineWidth = 1.1; ctx.lineCap = "round";
      for (let b = 0; b < BUCKETS; b++) {
        const alpha = ((b + 0.5) / BUCKETS) * 0.32;
        ctx.strokeStyle = `rgba(29, 36, 32, ${alpha})`;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.stroke(paths[b]);
        ctx.fill(dots[b]);
      }
      // The signal: one clean line through the noise.
      const line = new Path2D();
      line.moveTo(-10, signalAt(-10));
      for (let x = -4; x <= W + 10; x += 6) line.lineTo(x, signalAt(x));
      const fade = ctx.createLinearGradient(0, 0, W, 0);
      fade.addColorStop(0, "rgba(79, 110, 90, 0)");
      fade.addColorStop(0.15, "rgba(79, 110, 90, 0.75)");
      fade.addColorStop(0.85, "rgba(79, 110, 90, 0.75)");
      fade.addColorStop(1, "rgba(79, 110, 90, 0)");
      ctx.strokeStyle = "rgba(79, 110, 90, 0.10)"; ctx.lineWidth = 9; ctx.stroke(line);
      ctx.strokeStyle = fade; ctx.lineWidth = 1.6; ctx.stroke(line);
    };

    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now; t += dt;
      measure();
      level += (targetLevel() - level) * Math.min(1, dt * 2.2);
      step(dt);
      draw();
      raf = visible ? requestAnimationFrame(frame) : 0;
    };
    const start = () => { if (!raf && visible && !reduced) { last = 0; raf = requestAnimationFrame(frame); } };
    const staticFrame = () => { measure(); energy = 0.4; level = H * 0.03; draw(); };

    build();
    if (reduced) staticFrame();

    const ro = new ResizeObserver(() => {
      if (Math.abs(wrap.clientWidth - W) > 1 || Math.abs(wrap.clientHeight - H) > 1) { build(); if (reduced) staticFrame(); }
    });
    ro.observe(wrap);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start(); else { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(wrap);
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    };
    const onLeave = () => { mouse.x = mouse.y = -9999; };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={wrapRef} aria-hidden className={`pointer-events-none select-none ${className}`}>
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
