// Shared display pieces: image-first tiles, people covers built from their own content, stacked topic cards.
import { Lock, Seal } from "./icons";

export const TOPICS = ["comedy", "news", "technology", "ai", "finance", "personal_growth", "spirituality", "sports", "other"] as const;
export const TOPIC_LABEL: Record<string, string> = {
  comedy: "Comedy", news: "News", technology: "Technology", ai: "AI", finance: "Finance", personal_growth: "Personal growth",
  spirituality: "Spirituality", sports: "Sports", other: "Other",
};
/** Misty tone per topic, used behind images and when there is no image. */
export const TOPIC_TONE: Record<string, string> = {
  comedy: "from-[#c9b994] to-[#7d7158]",
  news: "from-[#a9b3bb] to-[#5f6a72]",
  technology: "from-[#a6bab3] to-[#5b6f69]",
  ai: "from-[#b4b1c4] to-[#67647a]",
  finance: "from-[#b9c2a8] to-[#5e6b55]",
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
  // A locked pick's only image is a 24px render (/api/blur): always shown as a soft blur, never sharp.
  const mystery = src.startsWith("/api/blur/") ? " scale-125 blur-xl saturate-[1.15]" : "";
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={className + mystery}
    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />;
}

export function ago(iso: string) {
  const s = Math.max(1, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.round(s / 60) || 1}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

export type Person = { wallet: string; name: string; avatar: string | null };

/** A curator's face: their verified social's profile picture, or their initial on sage. */
export function Avatar({ person, className = "h-7 w-7" }: { person: Pick<Person, "name" | "avatar">; className?: string }) {
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#b7c3be] to-[#6f7f79] text-[0.7em] font-medium text-white ${className}`}>
      <span aria-hidden>{person.name.slice(0, 1).toUpperCase()}</span>
      {person.avatar && <Img src={person.avatar} className="absolute inset-0 h-full w-full object-cover" />}
    </span>
  );
}

export type Locked = { id: string; platform: string; section: string; topic: string; picked_at: string; deep_cut: boolean; blur: string; curator?: Person };

/**
 * A fresh pick before it's paid for: mood, not content. Its colors (from a 24px blur), where it lives and when it was
 * picked, and by whom. No title, author or image that could be searched for.
 */
export function MysteryTile({ item, index = 0 }: { item: Locked; index?: number }) {
  return (
    <div className="rise overflow-hidden rounded-[1.75rem] shadow-[0_18px_50px_rgba(40,55,50,0.12)]" style={{ animationDelay: `${Math.min(index, 12) * 70}ms` }}>
      <div className={`relative aspect-[4/5] overflow-hidden bg-gradient-to-br ${TOPIC_TONE[item.topic] ?? TOPIC_TONE.other}`}>
        <Img src={item.blur} className="absolute inset-0 h-full w-full object-cover opacity-90" />
        <div className="absolute inset-0 bg-[#4b5c57]/25 backdrop-blur-sm" />
        <div className="breathe absolute inset-0 bg-[radial-gradient(60%_45%_at_50%_42%,rgba(255,255,255,0.35),transparent_70%)]" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="chip-veil">{PLATFORM_LABEL[item.platform] ?? item.platform}</span>
          {item.deep_cut && <span className="chip-veil">Deep cut</span>}
        </div>
        <span className="absolute inset-0 m-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/50 bg-white/20 text-white backdrop-blur-md">
          <Lock className="h-5 w-5" />
        </span>
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-4 text-white">
          <p className="text-[11px] uppercase tracking-[0.3em] text-white/75">Picked {ago(item.picked_at)}</p>
          {item.curator && (
            <a href={`/c/${item.curator.wallet}`} className="flex items-center gap-2 text-sm font-medium hover:underline">
              <Avatar person={item.curator} className="h-6 w-6 text-xs" /> {item.curator.name}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** Who picked a free item, under its tile (cross-curator views). */
export const PickedBy = ({ person, label = "Picked by" }: { person: Person; label?: string }) => (
  <a href={`/c/${person.wallet}`} className="flex items-center gap-2 text-xs text-muted hover:text-fg">
    <Avatar person={person} className="h-5 w-5 text-[10px]" /> {label} <span className="font-medium text-fg/85">{person.name}</span>
  </a>
);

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

/** Heads the two kinds of content everywhere: picks (paid while fresh) and what curators made themselves (always free). */
export function SectionHead({ id, kind, title, body }: { id?: string; kind: "unlock" | "free"; title: string; body: string }) {
  return (
    <div id={id} className="scroll-mt-28 space-y-2 border-t border-line pt-8">
      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ${kind === "unlock" ? "bg-ink text-paper" : "bg-sage/15 text-sage"}`}>
        {kind === "unlock" && <Lock className="h-3 w-3" />}{kind === "unlock" ? "Unlock" : "Free"}
      </span>
      <h3 className="display text-2xl sm:text-3xl">{title}</h3>
      <p className="max-w-xl text-sm text-muted">{body}</p>
    </div>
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
