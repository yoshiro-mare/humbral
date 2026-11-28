"use client";
// Share a curator, one of their slices, or a whole topic across curators (no `curator`). The link carries the
// sharer's wallet (?ref=): anyone who unlocks through it within 7 days sends the sharer 10% of the price, paid in the
// same split transaction as the curators.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Link as LinkIcon, Share } from "./icons";
import { useWallet } from "./wallet";
import { REF_DAYS, REFERRER_PCT } from "@/lib/pricing";

const TEXTS = {
  a: (name: string, topic?: string) => `A verified human's portion of the internet.\n${name}${topic ? ` · ${topic}` : ""}`,
  b: (name: string) => `See the exact portion of the internet ${name} is watching right now.\nVerified human signal on Humbral`,
} as const;
/** The same two voices, for a topic across every curator. */
const TOPIC_TEXTS = {
  a: (topic: string) => `Verified humans' portion of the internet.\n${topic}, picked by real people`,
  b: (topic: string) => `See exactly what verified humans in ${topic.toLowerCase()} are watching right now.\nVerified human signal on Humbral`,
} as const;

export function ShareButton({ curator, name, topic, topicLabel, onPhoto = false }: {
  /** Omit to share a whole topic (Discover → a topic); then `name` is the topic's label. */
  curator?: string; name: string; topic?: string; topicLabel?: string; onPhoto?: boolean;
}) {
  const { account } = useWallet();
  const [open, setOpen] = useState(false);
  const [which, setWhich] = useState<"a" | "b">("a");
  const [copied, setCopied] = useState(false);
  // Only read inside the panel, which never renders on the server.
  const [canNative] = useState(() => typeof navigator !== "undefined" && !!navigator.share);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  // The curator sharing their own page earns nothing extra, so their link carries no ref.
  const ref = account && account.address !== curator ? account.address : null;
  const link = () => {
    const qs = new URLSearchParams();
    if (topic) qs.set("topic", topic);
    if (ref) qs.set("ref", ref);
    return `${window.location.origin}${curator ? `/c/${curator}` : "/discover"}${qs.size ? `?${qs}` : ""}`;
  };
  const texts = curator
    ? { a: TEXTS.a(name, topicLabel), b: TEXTS.b(name) }
    : { a: TOPIC_TEXTS.a(name), b: TOPIC_TEXTS.b(name) };
  const text = texts[which];
  const card = curator ? `/api/share/card?wallet=${curator}${topic ? `&topic=${topic}` : ""}` : `/api/share/card?topic=${topic}`;
  const fileName = `humbral-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}${topic ? `-${topic}` : ""}.png`;

  const copy = async () => {
    await navigator.clipboard.writeText(link());
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const postOnX = () => window.open(`https://x.com/intent/post?text=${encodeURIComponent(`${text}\n${link()}`)}`, "_blank", "noopener,noreferrer");
  const shareCard = async () => {
    // Phones: hand the image to the share sheet (Instagram, Stories, Messages…). Desktop: download it.
    try {
      const blob = await (await fetch(card)).blob();
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: `${text}\n${link()}` });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      if ((e as Error).name !== "AbortError") console.error("share card", e);
    }
  };
  const native = () => navigator.share({ title: `${name} on Humbral`, text, url: link() }).catch(() => {});

  return (
    <>
      <button className={onPhoto ? "btn-veil" : "btn-ghost"} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Share className="h-4 w-4" /> Share
      </button>
      {/* Rendered on <body>: nothing on the page (cards, clipped heroes) can cover or cut it. Sheet on phones, dialog on desktop. */}
      {open && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#1d2420]/35 backdrop-blur-sm sm:items-center sm:p-6">
        <div ref={box} role="dialog" aria-modal="true" aria-label={`Share ${name}`}
          className="max-h-[90dvh] w-full space-y-4 overflow-y-auto rounded-t-3xl border border-white/70 bg-[#eef0eb] p-5 text-left text-fg shadow-[0_24px_60px_rgba(40,55,50,0.3)] sm:max-w-sm sm:rounded-3xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">share</p>
              <p className="display mt-1 text-xl">{name}{topicLabel ? ` · ${topicLabel}` : ""}</p>
            </div>
            <button className="rounded-full px-2 text-xl leading-none text-muted hover:text-fg" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </div>
          <button className="btn w-full" onClick={copy}>
            {copied ? <Check className="h-4 w-4" /> : <LinkIcon className="h-4 w-4" />}{copied ? "Link copied" : "Copy link"}
          </button>

          <div className="space-y-2">
            <p className="eyebrow">post on x</p>
            {(["a", "b"] as const).map((k) => (
              <button key={k} onClick={() => setWhich(k)}
                className={`block w-full whitespace-pre-line rounded-2xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${which === k ? "border-ink/40 bg-white/80 text-fg" : "border-white/70 bg-white/40 text-muted hover:bg-white/60"}`}>
                {texts[k]}
              </button>
            ))}
            <button className="btn-ghost w-full" onClick={postOnX}>Post on X</button>
          </div>

          <div className="flex items-center gap-3 border-t border-line pt-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card} alt="" className="h-20 w-16 shrink-0 rounded-xl border border-white/70 object-cover" />
            <div className="flex-1 space-y-2">
              <p className="text-xs text-muted">A card for Instagram and Stories.</p>
              <button className="btn-ghost w-full px-3" onClick={shareCard}>{canNative ? "Share card" : "Download card"}</button>
            </div>
          </div>

          {canNative && <button className="w-full text-center text-xs text-muted underline-offset-4 hover:underline" onClick={native}>More ways to share…</button>}

          <p className="text-[11px] leading-relaxed text-muted">
            {ref
              ? `When someone unlocks through your link in the next ${REF_DAYS} days, ${REFERRER_PCT}% of what they pay goes to your wallet.`
              : account
                ? "Anyone who follows your link lands right here."
                : `Connect a wallet first and your link earns you ${REFERRER_PCT}% of every unlock it brings in, for ${REF_DAYS} days.`}
          </p>
        </div>
        </div>,
        document.body,
      )}
    </>
  );
}
