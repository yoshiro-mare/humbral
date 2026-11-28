// Shared display pieces: image-first tiles, people covers built from their own content, stacked topic cards.
import { Lock, Seal } from "./icons";

export const TOPICS = ["comedy", "news", "technology", "ai", "personal_growth", "spirituality", "sports", "other"] as const;
export const TOPIC_LABEL: Record<string, string> = {
  comedy: "Comedy", news: "News", technology: "Technology", ai: "AI", personal_growth: "Personal growth",
  spirituality: "Spirituality", sports: "Sports", other: "Other",
};
/** Misty tone per topic, used behind images and when there is no image. */
export const TOPIC_TONE: Record<string, string> = {
  comedy: "from-[#c9b994] to-[#7d7158]",
  news: "from-[#a9b3bb] to-[#5f6a72]",
  technology: "from-[#a6bab3] to-[#5b6f69]",
  ai: "from-[#b4b1c4] to-[#67647a]",
  personal_growth: "from-[#b6c39f] to-[#66754f]",
  spirituality: "from-[#c9bdb2] to-[#7b6f66]",
  sports: "from-[#c7aa95] to-[#7b5f4e]",
  other: "from-[#bcbab0] to-[#6f6d64]",
};
export const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", x: "X", instagram: "Instagram", youtube: "YouTube", web: "Web" };

export type Item = {
  id: string; section: "slice" | "creation"; platform: string; url: string; author: string | null; title: string | null;
  summary: string | null; note: string | null; thumbnail: string | null; topic: string; deep_cut: boolean;
  views_at_import: number | null; imported_at: string; sealed: boolean;
};

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** Wide-tracked labels come from CSS letter-spacing; keep words readable. */
export const spaced = (s: string) => s;

/* eslint-disable @next/next/no-img-element */
export function Img({ src, className = "" }: { src?: string | null; className?: string }) {
  if (!src) return null;
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={className}
    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />;
}

/** Soft sage veil that keeps white text readable on any photo. */
export const Veil = ({ strong = false }: { strong?: boolean }) => (
  <div className={`absolute inset-0 bg-gradient-to-t ${strong ? "from-[#2b3532]/90 via-[#56686180]" : "from-[#2b3532]/80 via-[#56686140]"} to-transparent`} />
);

/** Image-first content tile. `index` staggers the cascade-in. */
export function Tile({ item, action, index = 0 }: { item: Item; action?: React.ReactNode; index?: number }) {
  return (
    <div className="rise group overflow-hidden rounded-[1.75rem] bg-white/50 shadow-[0_18px_50px_rgba(40,55,50,0.12)] transition duration-500 hover:-translate-y-1 hover:shadow-[0_26px_60px_rgba(40,55,50,0.18)]"
      style={{ animationDelay: `${Math.min(index, 12) * 70}ms` }}>
      <a href={item.url} target="_blank" rel="noreferrer" className={`relative block aspect-[4/5] overflow-hidden bg-gradient-to-br ${TOPIC_TONE[item.topic] ?? TOPIC_TONE.other}`}>
        <Img src={item.thumbnail} className="absolute inset-0 h-full w-full object-cover transition duration-[1.2s] ease-out group-hover:scale-[1.06]" />
        <Veil />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="chip-veil">{PLATFORM_LABEL[item.platform] ?? item.platform}</span>
          {item.deep_cut && <span className="chip-veil">Deep cut</span>}
        </div>
        {item.sealed && <Seal className="absolute right-3 top-3 h-5 w-5 text-white/85" />}
        <div className="absolute inset-x-0 bottom-0 p-4">
          {item.author && <p className="mb-1 text-[11px] text-white/70">@{item.author}</p>}
          <p className="line-clamp-3 text-[15px] font-medium leading-snug text-white">{item.title || item.url}</p>
        </div>
      </a>
      {(item.note || action) && (
        <div className="space-y-2 p-4">
          {item.note && <p className="text-sm italic text-fg/80">“{item.note}”</p>}
          {action}
        </div>
      )}
    </div>
  );
}

/** A person's cover: a soft mosaic of what they share; falls back to mist with their initial. */
export function Cover({ images, name, className = "", veil = true }: { images: string[]; name: string; className?: string; veil?: boolean }) {
  const imgs = images.slice(0, 4);
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-[#c3ccc6] via-[#9aa8a2] to-[#6e7c76] ${className}`}>
      {imgs.length > 0 ? (
        <div className={`absolute inset-0 grid ${imgs.length > 1 ? "grid-cols-2" : ""} gap-0.5`}>
          {imgs.map((s, i) => <Img key={i} src={s} className="h-full w-full object-cover" />)}
        </div>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-7xl font-light text-white/45">{name.slice(0, 1)}</span>
      )}
      {veil && <Veil />}
    </div>
  );
}

/** Stacked card for a topic channel; the layers fan out on hover. */
export function ChannelCard({ topic, count, fresh, images, selected, onClick }: {
  topic: string; count: number; fresh: number; images: string[]; selected?: boolean; onClick?: () => void;
}) {
  return (
    <button onClick={onClick} className={`group relative w-44 shrink-0 pt-5 text-left transition duration-500 ${selected ? "" : "opacity-85 hover:opacity-100"}`}>
      <div className={`absolute inset-x-6 top-0 h-10 overflow-hidden rounded-2xl bg-gradient-to-br ${TOPIC_TONE[topic]} opacity-50 transition duration-500 group-hover:-translate-y-1.5 group-hover:-rotate-3`}>
        <Img src={images[2]} className="h-full w-full object-cover" />
      </div>
      <div className={`absolute inset-x-3 top-2.5 h-10 overflow-hidden rounded-2xl bg-gradient-to-br ${TOPIC_TONE[topic]} opacity-75 transition duration-500 group-hover:-translate-y-1 group-hover:rotate-2`}>
        <Img src={images[1]} className="h-full w-full object-cover" />
      </div>
      <div className={`relative h-52 overflow-hidden rounded-3xl bg-gradient-to-br ${TOPIC_TONE[topic] ?? TOPIC_TONE.other} shadow-[0_18px_40px_rgba(40,55,50,0.18)] ring-2 transition duration-500 group-hover:-translate-y-1 ${selected ? "ring-ink" : "ring-transparent"}`}>
        <Img src={images[0]} className="absolute inset-0 h-full w-full object-cover transition duration-[1.2s] group-hover:scale-105" />
        <Veil />
        {fresh > 0 && (
          <span className="chip-veil absolute right-3 top-3"><Lock className="h-3 w-3" />{fresh}</span>
        )}
        <div className="absolute inset-x-0 bottom-0 p-4">
          <p className="display text-xl leading-tight text-white">{TOPIC_LABEL[topic]}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.3em] text-white/70">{count} {count === 1 ? "pick" : "picks"}</p>
        </div>
      </div>
    </button>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 py-12 text-center">
      <p className="display text-2xl">{title}</p>
      {body && <p className="max-w-md text-sm text-muted">{body}</p>}
      {action}
    </div>
  );
}
