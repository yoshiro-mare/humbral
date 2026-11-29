"use client";
// Landing intro: kinetic type on an isometric stage, the arch corridor swinging flat into the logo.
// Plays once per browser session, skippable, and never for people who ask for reduced motion.
// The animation itself lives in lib/intro/humbral-intro.js, the same file the video asset is rendered from.
import { useEffect, useRef, useState } from "react";
import { createHumbralIntro, INTRO_SETTLED } from "@/lib/intro/humbral-intro.js";

const KEY = "humbral-intro-seen";
const EXIT_MS = 750;

// Runs during HTML parse, before first paint: returning visitors never see a flash of the overlay.
const preflight = `try{if(sessionStorage.getItem("${KEY}")||matchMedia("(prefers-reduced-motion: reduce)").matches){var e=document.getElementById("humbral-intro");if(e)e.style.display="none"}}catch(_){}`;

export function Intro() {
  const [gone, setGone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const skip = useRef<() => void>(() => setLeaving(true));

  useEffect(() => {
    const root = stage.current;
    const el = shell.current;
    if (!root || !el) return;
    let seen = false;
    try {
      seen = !!sessionStorage.getItem(KEY);
    } catch {}
    if (seen || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGone(true);
      return;
    }
    el.style.display = "";

    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = "hidden";

    const intro = createHumbralIntro(root, {
      background: true,
      scale: 0.88,
      fontFamily: getComputedStyle(document.body).fontFamily,
    });
    let raf = 0;
    let start = 0;
    let exiting = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      if (exiting) return;
      exiting = true;
      cancelAnimationFrame(raf);
      // marked here, not on start: dev Strict Mode mounts twice and would skip its own intro
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {}
      setLeaving(true);
      html.style.overflow = prevOverflow;
      exitTimer = setTimeout(() => setGone(true), EXIT_MS + 100);
    };
    skip.current = finish;

    const onResize = () => intro.resize(root.clientWidth, root.clientHeight);
    const skipKeys = (e: KeyboardEvent) => {
      if (["Escape", "Enter", " ", "ArrowDown", "PageDown"].includes(e.key)) finish();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", skipKeys);
    window.addEventListener("wheel", finish, { passive: true });

    intro.ready.then(() => {
      if (exiting) return;
      onResize();
      const tick = (now: number) => {
        if (!start) start = now;
        const t = (now - start) / 1000;
        intro.render(Math.min(t, INTRO_SETTLED + 1));
        if (t >= INTRO_SETTLED + 0.35) finish();
        else raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(exitTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", skipKeys);
      window.removeEventListener("wheel", finish);
      html.style.overflow = prevOverflow;
    };
  }, []);

  if (gone) return null;
  return (
    <>
      <div
        id="humbral-intro"
        ref={shell}
        suppressHydrationWarning
        role="presentation"
        onClick={() => skip.current()}
        className="fixed inset-0 z-[100] cursor-pointer bg-bg transition-[opacity,filter,transform] ease-[cubic-bezier(.65,0,.35,1)]"
        style={{
          transitionDuration: `${EXIT_MS}ms`,
          opacity: leaving ? 0 : 1,
          filter: leaving ? "blur(10px)" : "none",
          transform: leaving ? "scale(1.04)" : "none",
          pointerEvents: leaving ? "none" : "auto",
        }}
      >
        <div ref={stage} aria-hidden className="absolute inset-0" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            skip.current();
          }}
          className="eyebrow absolute bottom-6 right-6 rounded-full px-3 py-2 transition hover:text-fg"
        >
          Skip
        </button>
        <span className="sr-only">Humbral: the internet, as people you trust see it</span>
      </div>
      <script dangerouslySetInnerHTML={{ __html: preflight }} />
    </>
  );
}
