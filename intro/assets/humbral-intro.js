/*
 * Humbral intro: isometric depth, the arch corridor swinging flat into the logo.
 *
 * One deterministic engine shared by the website (driven by requestAnimationFrame)
 * and the HyperFrames video render (driven by a seeked timeline). Everything on
 * screen is a pure function of `t` in seconds: no clocks, no randomness.
 *
 *   const intro = createHumbralIntro(rootEl, { background: true, fontFamily });
 *   await intro.ready;          // fonts measured, DOM built
 *   intro.render(1.25);         // draw the frame at 1.25 s
 *
 * Everything is laid out in the logo's own pixel space (the 1024px source art):
 * arch 137..417 x 351..672, wordmark 440..886, square 902..918.
 */

const INK = "#1d2420";
const SAGE = "#5f7363";
const CX = 527.5; // centre of the lockup in logo space
const CY = 511.5;
const FLOOR = 667; // arch base line
const DEFAULT_FONT = '"Geist", "Geist Fallback", ui-sans-serif, system-ui, sans-serif';
let uid = 0;

export const INTRO_DURATION = 4.5; // video length; the lockup is complete and still from ~2.9 s
export const INTRO_SETTLED = 2.9;

// ---------- easing ----------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (t, start, dur) => clamp((t - start) / dur);
const lerp = (a, b, k) => a + (b - a) * k;
const expoOut = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const p3Out = (x) => 1 - Math.pow(1 - x, 3);
const p4InOut = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - Math.pow(-2 * x + 2, 4) / 2);
const p2InOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
// closed-form damped spring, settles at 1 (zeta 0.72 reads premium, no cartoon bounce)
const spring = (x, zeta = 0.72, omega = 15) => {
  if (x <= 0) return 0;
  if (x >= 1.6) return 1;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * x) * (Math.cos(wd * x) + ((zeta * omega) / wd) * Math.sin(wd * x));
};

const mix = (c1, c2, k) => {
  const a = parseInt(c1.slice(1), 16);
  const b = parseInt(c2.slice(1), 16);
  const ch = (s) => Math.round(lerp((a >> s) & 255, (b >> s) & 255, k));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

// ---------- the script ----------
const ARCH_COUNT = 11;
const ARCH_GAP = 30;
const ARCH_AT = 0.18; // first (deepest) arch starts to rise
const MARK_AT = 0.5; // wordmark letters rise
const SWING_AT = 1.0; // camera swings from isometric to front
const SWING_DUR = 1.0;
const DOT_AT = 1.92;
const TAG_AT = 2.25;
const SHEEN_AT = 2.4; // a soft light passes across the finished lockup
const HILITE = "#a3b5a8";

const ARCH_SVG = (stroke, w, sheenId) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="130 345 295 330" width="295" height="330" style="display:block;overflow:visible">
  ${sheenId ? `<defs><linearGradient id="${sheenId}" gradientUnits="userSpaceOnUse" x1="-3000" y1="0" x2="-2900" y2="60">
    <stop offset="0" stop-color="${stroke}"/><stop offset="0.5" stop-color="${HILITE}"/><stop offset="1" stop-color="${stroke}"/></linearGradient></defs>` : ""}
  <g fill="none" stroke="${sheenId ? `url(#${sheenId})` : stroke}" stroke-width="${w}" stroke-linejoin="round">
    <path d="M142,667 A30,30 0 0 0 172,637 L172,460.5 A104.5,104.5 0 0 1 381,460.5 L381,637 A30,30 0 0 0 411,667"/>
    <path d="M213,667 L213,466 A64,64 0 0 1 341,466 L341,667"/>
    <path d="M137,667 L417,667"/>
  </g>
</svg>`;

function el(tag, style, parent, html) {
  const n = document.createElement(tag);
  if (style) n.style.cssText = style;
  if (html != null) n.innerHTML = html;
  if (parent) parent.appendChild(n);
  return n;
}

/** Extruded letters: a front face in flow plus `layers` copies stacked behind it in z. */
function buildLetters(parent, text, { depth, layers, accent, sideFrom, sideTo, originY }) {
  const letters = [];
  [...text].forEach((ch, i) => {
    const isAccent = accent && i >= accent[0] && i < accent[1];
    const face = isAccent ? SAGE : INK;
    const wrap = el(
      "span",
      `display:inline-block;position:relative;transform-style:preserve-3d;transform-origin:50% ${originY}px 0;`,
      parent,
    );
    if (ch === " ") {
      wrap.innerHTML = "&nbsp;";
      letters.push({ wrap, layers: [], space: true });
      return;
    }
    const stack = [];
    for (let j = layers; j >= 1; j--) {
      const k = j / layers;
      const c = isAccent ? mix("#4b5f51", "#b9c6bc", k) : mix(sideFrom, sideTo, k);
      const l = el("span", `position:absolute;left:0;top:0;color:${c};backface-visibility:visible;`, wrap, ch);
      stack.push({ node: l, k });
    }
    const faceNode = el("span", `position:relative;display:inline-block;color:${face};transform:translateZ(0.5px);`, wrap, ch);
    letters.push({ wrap, face: faceNode, layers: stack, depth, space: false });
  });
  return letters;
}

// Opacity on a preserve-3d parent flattens it, so fade the leaves, never the letter wrapper.
function setDepth(letter, factor, opacity = 1) {
  const o = opacity.toFixed(3);
  const hidden = opacity < 0.003;
  letter.face.style.opacity = o;
  letter.face.style.visibility = hidden ? "hidden" : "visible";
  for (const { node, k } of letter.layers) {
    node.style.transform = `translateZ(${(-k * letter.depth * factor).toFixed(2)}px)`;
    node.style.opacity = o;
    node.style.visibility = factor < 0.002 || hidden ? "hidden" : "visible";
  }
}

/**
 * @param {HTMLElement} root
 * @param {{ background?: boolean, fontFamily?: string, scale?: number }} [opts]
 */
export function createHumbralIntro(root, opts = {}) {
  const background = opts.background !== false;
  const FONT = opts.fontFamily || DEFAULT_FONT;
  root.innerHTML = "";
  if (getComputedStyle(root).position === "static") root.style.position = "relative";
  root.style.overflow = "hidden";
  if (background) {
    root.style.background =
      "radial-gradient(1100px 650px at 10% -10%, rgba(184,199,192,.9), transparent 60%)," +
      "radial-gradient(900px 600px at 100% 0%, rgba(214,207,190,.85), transparent 60%)," +
      "radial-gradient(1200px 800px at 50% 115%, rgba(170,186,180,.7), transparent 60%), #e3e5df";
  }

  // light that slowly opens up behind the lockup (the "threshold" glow)
  const glow = background
    ? el(
        "div",
        "position:absolute;left:50%;top:46%;width:1400px;height:900px;margin:-450px 0 0 -700px;pointer-events:none;" +
          "background:radial-gradient(closest-side, rgba(250,249,244,.95), rgba(250,249,244,0) 70%);opacity:0;",
        root,
      )
    : null;

  const stage = el("div", "position:absolute;left:50%;top:50%;width:0;height:0;", root);
  const cam = el("div", "position:absolute;left:0;top:0;width:0;height:0;transform-style:preserve-3d;", stage);
  const world = el(
    "div",
    `position:absolute;left:${-CX}px;top:${-CY}px;width:1024px;height:1024px;transform-style:preserve-3d;font-family:${FONT};font-weight:500;`,
    cam,
  );
  const flat = el("div", `position:absolute;left:${-CX}px;top:${-CY}px;width:1024px;height:1024px;font-family:${FONT};`, stage);

  // isometric floor grid
  const floor = el(
    "div",
    `position:absolute;left:${CX - 1100}px;top:${FLOOR - 1100}px;width:2200px;height:2200px;transform:rotateX(90deg);` +
      "background-image:linear-gradient(rgba(29,36,32,.2) 1.5px, transparent 1.5px),linear-gradient(90deg, rgba(29,36,32,.2) 1.5px, transparent 1.2px);" +
      "background-size:60px 60px;background-position:center;" +
      "-webkit-mask-image:radial-gradient(closest-side, #000 25%, transparent 100%);mask-image:radial-gradient(closest-side, #000 25%, transparent 100%);opacity:0;",
    world,
  );

  // grain, same recipe as the site
  if (background) {
    el(
      "div",
      "position:absolute;inset:0;pointer-events:none;opacity:.06;mix-blend-mode:multiply;" +
        "background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\");",
      root,
    );
  }

  const state = { arches: [], mark: [], dot: null, tag: [], scale: 1, w: 0, h: 0 };

  const ready = (async () => {
    if (document.fonts) {
      try {
        await document.fonts.load(`500 100px ${FONT}`, "humbral");
        await document.fonts.ready;
      } catch {}
    }
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = `500 100px ${FONT}`;
    const asc = ctx.measureText("Hh").fontBoundingBoxAscent ?? 92;
    const desc = ctx.measureText("Hh").fontBoundingBoxDescent ?? 24;
    const hAsc = ctx.measureText("h").actualBoundingBoxAscent || 73;
    // baseline position inside a line-height:1 box of font-size F
    const baseIn = (F) => ((F - ((asc + desc) / 100) * F) / 2 + (asc / 100) * F);

    // ---- arch corridor (deepest first so it paints behind) ----
    const sheenId = `hsheen-${++uid}`;
    for (let i = ARCH_COUNT - 1; i >= 0; i--) {
      const k = i / (ARCH_COUNT - 1);
      const color = i === 0 ? INK : mix("#3b4842", "#aab6af", k);
      const a = el(
        "div",
        `position:absolute;left:130px;top:345px;width:295px;height:330px;transform-origin:50% ${FLOOR - 345}px 0;will-change:transform,opacity;`,
        world,
        ARCH_SVG(color, i === 0 ? 10 : 8, i === 0 ? sheenId : null),
      );
      state.arches.push({ node: a, i });
      if (i === 0) state.sheenGrad = a.querySelector("linearGradient");
    }

    // ---- wordmark, fitted to the source art ----
    const MF = (88 / hAsc) * 100;
    ctx.font = `500 ${MF}px ${FONT}`;
    const m = ctx.measureText("humbral");
    const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const ls = (446 - inkW) / 6;
    const mark = el(
      "div",
      `position:absolute;left:${440 + m.actualBoundingBoxLeft}px;top:${563 - baseIn(MF)}px;font-size:${MF}px;line-height:1;` +
        `letter-spacing:${ls}px;white-space:pre;display:flex;transform-style:preserve-3d;`,
      world,
    );
    state.mark = buildLetters(mark, "humbral", {
      size: MF,
      depth: 34,
      layers: 16,
      sideFrom: "#2d3833",
      sideTo: "#a7b3ac",
      originY: baseIn(MF),
    });
    // trailing letter-spacing must not shift the last glyph
    state.mark[state.mark.length - 1].wrap.style.marginRight = `${-ls}px`;
    // sheen on the wordmark faces: one wide gradient, offset per letter so it reads as a single light
    const markLeft = 440 + m.actualBoundingBoxLeft;
    for (const L of state.mark) {
      L.left = markLeft + L.wrap.offsetLeft;
      const f = L.face.style;
      f.backgroundImage = `linear-gradient(100deg, ${INK} calc(50% - 70px), ${HILITE} 50%, ${INK} calc(50% + 70px))`;
      f.backgroundSize = "6000px 100%";
      f.backgroundRepeat = "no-repeat";
      f.webkitBackgroundClip = "text";
      f.backgroundClip = "text";
      f.color = "transparent";
    }

    // ---- the square ----
    state.dot = el(
      "div",
      `position:absolute;left:902px;top:547px;width:16px;height:16px;background:${SAGE};transform-origin:50% 100%;will-change:transform,opacity;`,
      flat,
    );

    // ---- tagline ----
    const tag = el(
      "div",
      `position:absolute;left:0;width:1055px;top:722px;display:flex;justify-content:center;gap:0.5em;font-size:19.5px;font-weight:500;` +
        `letter-spacing:0.34em;text-transform:uppercase;color:#59625d;`,
      flat,
    );
    for (const word of "the internet, as people you trust see it".split(" ")) {
      state.tag.push(el("span", "display:inline-block;will-change:filter,opacity;", tag, word));
    }

    resize(root.clientWidth || 1920, root.clientHeight || 1080);
  })();

  function resize(w, h) {
    state.w = w;
    state.h = h;
    // logo space -> screen: the lockup (781 wide) fills ~59% of a 1920 frame
    // landscape: the lockup fills ~59% of the width; narrow screens get a wider share so the mark stays legible
    const fit = Math.min(Math.max(w / 1325, Math.min(w / 880, 1)), h / 745);
    state.scale = Math.max(0.05, fit) * (opts.scale || 1);
    stage.style.transform = `translate3d(0, ${(-0.035 * h).toFixed(1)}px, 0) scale(${state.scale.toFixed(4)})`;
  }

  function render(t) {
    if (!state.mark.length) return;

    // ---------- camera ----------
    const swing = p4InOut(seg(t, SWING_AT, SWING_DUR));
    const isoX = -28 + 2 * seg(t, 0, SWING_AT); // looking down on the floor
    const isoY = lerp(-36, -42, p2InOut(seg(t, 0, SWING_AT + 0.4))); // slow orbit while the arches rise
    const rx = lerp(isoX, 0, swing);
    const ry = lerp(isoY, 0, swing);
    const zoom = lerp(lerp(0.86, 0.92, p2InOut(seg(t, 0, SWING_AT))), 1, swing);
    const lift = lerp(6, 0, swing); // keeps the iso composition optically centred
    cam.style.transform =
      `translate3d(0, ${lift.toFixed(2)}px, 0) scale(${zoom.toFixed(4)}) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) ` +
      `translateZ(${(150 * (1 - swing)).toFixed(2)}px)`; // pivot on the middle of the corridor

    floor.style.opacity = (0.95 * p3Out(seg(t, 0, 0.5)) * (1 - p2InOut(seg(t, SWING_AT, SWING_DUR * 0.55)))).toFixed(3);
    if (glow) glow.style.opacity = (0.85 * p2InOut(seg(t, SWING_AT + 0.2, 1.4))).toFixed(3);

    // ---------- arch corridor ----------
    const settled = t >= SWING_AT + SWING_DUR;
    for (const A of state.arches) {
      const order = ARCH_COUNT - 1 - A.i; // deepest rises first
      const p = seg(t, ARCH_AT + order * 0.055, 0.7);
      const e = expoOut(p);
      const z = -A.i * ARCH_GAP;
      A.node.style.transform = `translate3d(0,0,${z}px) rotateX(${lerp(-90, 0, e).toFixed(2)}deg)`;
      let op = clamp(p * 3.5);
      if (A.i > 0) op *= 1 - clamp((t - (SWING_AT + SWING_DUR * 0.82)) / 0.15);
      A.node.style.opacity = op.toFixed(3);
      A.node.style.visibility = op < 0.003 || (settled && A.i > 0) ? "hidden" : "visible";
    }

    // ---------- wordmark ----------
    state.mark.forEach((L, i) => {
      const p = seg(t, MARK_AT + i * 0.05, 0.6);
      const e = expoOut(p);
      L.wrap.style.transform = `rotateX(${lerp(-92, 0, e).toFixed(2)}deg)`;
      const collapse = 1 - p2InOut(seg(t, SWING_AT + SWING_DUR * 0.7, 0.3));
      setDepth(L, expoOut(seg(t, MARK_AT + i * 0.05 + 0.1, 0.6)) * collapse, clamp(p * 4));
    });

    // ---------- sheen ----------
    const sx = lerp(60, 1020, p2InOut(seg(t, SHEEN_AT, 0.95))) + (t < SHEEN_AT ? -1600 : 0);
    for (const L of state.mark) L.face.style.backgroundPosition = `${(sx - L.left - 3000).toFixed(1)}px 0`;
    if (state.sheenGrad) {
      state.sheenGrad.setAttribute("x1", (sx - 90).toFixed(1));
      state.sheenGrad.setAttribute("x2", (sx + 90).toFixed(1));
      state.sheenGrad.setAttribute("y2", "40");
    }

    // ---------- the square lands ----------
    const pd = (t - DOT_AT) / 0.62;
    const s = spring(Math.max(0, pd) * 0.62, 0.7, 13);
    state.dot.style.opacity = clamp(pd * 6).toFixed(3);
    state.dot.style.transform = `translate3d(0, ${lerp(-150, 0, s).toFixed(2)}px, 0) rotate(${lerp(-90, 0, s).toFixed(2)}deg)`;

    // ---------- tagline, word by word ----------
    state.tag.forEach((n, i) => {
      const p = seg(t, TAG_AT + i * 0.067, 0.2);
      n.style.opacity = p3Out(p).toFixed(3);
      n.style.filter = `blur(${lerp(6, 0, p3Out(p)).toFixed(2)}px)`;
    });
  }

  return { ready, render, resize, duration: INTRO_DURATION, settled: INTRO_SETTLED };
}
