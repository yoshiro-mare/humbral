"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { Avatar, Cover, Empty, Img, MysteryTile, PickedBy, SectionHead, TOPICS, TOPIC_LABEL, Tile, type Item, type Locked, type Person } from "@/components/ui";
import { Arrow, Lock, Shield } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { NoiseFlood } from "@/components/noise-flood";
import { ShareButton } from "@/components/share";
import { SignInToSee, usePaidFetch, useWallet } from "@/components/wallet";
import { creatorPct, isWalletLike, REF_DAYS, REFERRER_PCT, refCookie } from "@/lib/pricing";
import { Trending, trendingRefKey } from "./trending";

type Row = {
  wallet: string; name: string; signalScore: number; unlocks: number; agentCalls: number; adoptions: number;
  earnedUsdc: number; itemCount: number; proofKind: number; covers: string[]; avatar: string | null;
  profile: { bio: string; price_usdc: number } | null; topics: Record<string, number>;
};

type Picked = Item & { curator: Person };
type TopicData = {
  /** locked: picks still locked for whoever is looking. owned: picks they already paid for (signed in). */
  topic: string; locked: Locked[]; owned: Picked[]; made: Picked[];
  curators: (Person & { locked: number; total: number; price_usdc: number })[];
  pass: { price_usdc: number; curators: number; picks: number };
};

/** Topic passes are attributed to a share link per topic (cookie set when Discover opens with ?topic=&ref=). */
const topicRefKey = (t: string) => refCookie(`topic_${t}`);
const hasCookie = (name: string) => typeof document !== "undefined" && document.cookie.split("; ").some((c) => c.startsWith(`${name}=`));

function PassButton({ account, topic, price, referred, onItems }: {
  account: UiWalletAccount; topic: string; price: number; referred: boolean; onItems: (i: Picked[]) => void;
}) {
  const paidFetch = usePaidFetch(account);
  const { refreshMe } = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-center gap-2">
      <button className="btn-light px-7 py-3 text-[15px]" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          const r = await paidFetch(`/api/topic/${topic}`, { headers: { "x-humbral-client": "web", "x-humbral-buyer": account.address } });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          onItems(j.items);
          void refreshMe(); // paying signed this wallet in: what it bought stays open on the next visit
        } catch (e) {
          setErr(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}>
        <Lock className="h-4 w-4" /> {busy ? "Confirm in your wallet…" : `Unlock all for $${price.toFixed(2)}`}
      </button>
      <PassNote referred={referred} />
      <SignInToSee account={account} className="text-white/85" />
      {err && <p className="rounded-full bg-white/85 px-3 py-1 text-xs text-rose">{err}</p>}
    </div>
  );
}

const PassNote = ({ referred }: { referred: boolean }) => (
  <p className="max-w-md text-xs text-white/75">
    Paid in USDC on Solana · {creatorPct(referred)}% goes to the people who picked them, each by their own price
    {referred ? ` · ${REFERRER_PCT}% to whoever shared this` : ""}
  </p>
);

/** Discover → one topic: everyone's picks in it, not just one person's. */
function TopicView({ topic }: { topic: string }) {
  const { account, me } = useWallet();
  const [data, setData] = useState<TopicData | null>(null);
  const [unlocked, setUnlocked] = useState<Picked[] | null>(null);
  const referred = hasCookie(topicRefKey(topic));

  useEffect(() => {
    let live = true;
    fetch(`/api/topics/${topic}`).then((r) => r.json()).then((j) => live && !j.error && setData(j));
    return () => { live = false; };
    // Signing in (or paying, which signs you in) changes which picks are yours.
  }, [topic, me?.wallet]);

  if (!data) return <div className="h-72 animate-pulse rounded-[2.25rem] bg-white/40" />;
  const { pass } = data;
  const people = data.curators.filter((c) => c.locked > 0);
  const label = TOPIC_LABEL[topic].toLowerCase();
  const picks = data.locked.length + data.owned.length;
  if (!picks && !data.made.length) {
    return <Empty title={`Nothing in ${TOPIC_LABEL[topic]} yet`} body="Be the first verified human to share what's worth watching here."
      action={<Link href="/me" className="btn">Share your slice</Link>} />;
  }
  return (
    <div className="space-y-8">
      <nav className="flex flex-wrap gap-2" aria-label="Sections">
        <a href="#picks" className="chip px-4 py-2 text-sm hover:bg-white/70"><Lock className="h-3.5 w-3.5" /> Their picks · {picks}</a>
        <a href="#made" className="chip px-4 py-2 text-sm hover:bg-white/70">Made by curators · {data.made.length} · free</a>
      </nav>

      <SectionHead id="picks" kind="unlock" title="Their slice of the internet"
        body={`What verified humans found in ${label}, made by other people. Locked until you unlock them; once you do, they stay yours.`} />
      {!unlocked && pass.picks > 0 && (
        <div className="rise relative overflow-hidden rounded-[2.25rem] shadow-[0_24px_60px_rgba(40,55,50,0.15)]">
          <div className="drift absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${Math.min(data.locked.length, 6)}, 1fr)` }}>
            {data.locked.slice(0, 6).map((l) => <div key={l.id} className="h-full overflow-hidden"><Img src={l.blur} className="h-full w-full object-cover" /></div>)}
          </div>
          <div className="absolute inset-0 bg-[#5f736e]/55 backdrop-blur-md" />
          <div className="relative flex flex-col items-center gap-4 px-6 py-12 text-center text-white">
            <p className="eyebrow text-white/80">{TOPIC_LABEL[topic]} pass{data.owned.length ? " · what's new for you" : ""}</p>
            <p className="display text-3xl sm:text-4xl">
              {pass.picks} pick{pass.picks === 1 ? "" : "s"} from {pass.curators} verified human{pass.curators === 1 ? "" : "s"}
            </p>
            <div className="flex -space-x-2">
              {people.slice(0, 8).map((p) => <Avatar key={p.wallet} person={p} className="h-9 w-9 border-2 border-white/70 text-sm" />)}
            </div>
            <p className="max-w-md text-sm text-white/80">
              Everything people you can trust found in {TOPIC_LABEL[topic].toLowerCase()}, in one unlock, and it stays yours.
              Each person&apos;s own price, added up{data.owned.length ? "; people you already unlocked aren't charged again" : ""}.
            </p>
            <p className="text-xs text-white/75">
              {people.slice(0, 6).map((p) => `${p.name} $${p.price_usdc.toFixed(2)}`).join(" + ")}{people.length > 6 ? ` + ${people.length - 6} more` : ""}
            </p>
            {account
              ? <PassButton account={account} topic={topic} price={pass.price_usdc} referred={referred} onItems={setUnlocked} />
              : <div className="flex flex-col items-center gap-2">
                  <p className="btn-veil">Connect a wallet to unlock all for ${pass.price_usdc.toFixed(2)}</p>
                  <PassNote referred={referred} />
                </div>}
          </div>
        </div>
      )}

      {(unlocked?.length || data.locked.length) ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {unlocked
            ? unlocked.map((i, n) => <Tile key={i.id} item={i} index={n} action={<PickedBy person={i.curator} />} />)
            : data.locked.map((l, n) => <MysteryTile key={l.id} item={l} index={n} />)}
        </div>
      ) : !data.owned.length && <p className="text-sm text-muted">No picks in {label} yet.</p>}
      {!unlocked && data.owned.length > 0 && (
        <>
          <p className="eyebrow pt-2">{data.locked.length ? "already yours" : "all yours · unlocked"}</p>
          <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {data.owned.map((i, n) => <Tile key={i.id} item={i} index={n} action={<PickedBy person={i.curator} />} />)}
          </div>
        </>
      )}

      <SectionHead id="made" kind="free" title="Made by curators"
        body={`Their own ${label} posts. Already public on their accounts, so always free here.`} />
      {data.made.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {data.made.map((i, n) => <Tile key={i.id} item={i} index={n} action={<PickedBy person={i.curator} label="Made by" />} />)}
        </div>
      ) : <p className="text-sm text-muted">No curator has posted their own {label} content yet.</p>}
    </div>
  );
}

function Hero({ images }: { images: string[] }) {
  return (
    <section className="rise relative overflow-hidden rounded-[2.5rem] shadow-[0_30px_80px_rgba(40,55,50,0.18)]">
      <div className="absolute inset-0 bg-gradient-to-br from-[#b7c3be] via-[#8d9c97] to-[#5d6b66]" />
      {images.length > 0 && (
        <div className="drift absolute inset-0 grid grid-cols-3 opacity-70 blur-2xl saturate-[.55]">
          {images.slice(0, 6).map((s, i) => <Img key={i} src={s} className="h-full w-full object-cover" />)}
        </div>
      )}
      <div className="breathe absolute inset-0 bg-[radial-gradient(70%_55%_at_75%_15%,rgba(255,255,255,0.55),transparent_65%)]" />
      <div className="absolute inset-0 bg-[#6f8580]/35" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#3a4743]/75 via-transparent to-transparent" />

      <div className="relative flex min-h-[540px] flex-col justify-end gap-6 p-7 text-white sm:min-h-[600px] sm:p-12">
        <p className="eyebrow text-white/80">verified humans</p>
        <h1 className="display max-w-4xl text-[42px] leading-[1.02] sm:text-6xl lg:text-7xl">
          The internet, <br className="hidden sm:block" />
          <span className="text-white/70">as people you</span> <span className="whitespace-nowrap">trust see it.</span>
        </h1>
        <p className="max-w-xl text-[15px] leading-relaxed text-white/85 sm:text-base">
          Everyone&apos;s feed is different. Step into the slice of real people: what they watch, save and make, sorted
          into calm topic channels. Their picks cost a few cents, the money goes to the person, and what you unlock stays yours.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/discover" className="btn-light">Explore People&apos;s Portion of The Internet <Arrow className="h-4 w-4" /></Link>
          <Link href="/me" className="btn-veil">Share your slice</Link>
        </div>
      </div>
    </section>
  );
}

const STATS = [
  {
    label: "Data volume", value: "218 ZB → 718 ZB", unit: "data generated per year, 2025 → 2030 (~27% a year)",
    sources: [["IDC Global DataSphere, June 2026", "https://www.idc.com/resource-center/definitions/what-are-the-global-datasphere-and-global-storagesphere/"]],
  },
  {
    label: "AI content", value: "~50%", unit: "of new English articles are primarily AI-written",
    sources: [["Graphite, 2026", "https://graphite.io/research/ai-now-writes-as-many-online-articles-as-humans-do"]],
  },
  {
    label: "Agentic payments", value: "$1.5T–$5T", unit: "in agentic commerce by 2030",
    sources: [
      ["Juniper", "https://fintechmagazine.com/globenewswire/3268824"],
      ["McKinsey", "https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-agentic-commerce-opportunity-how-ai-agents-are-ushering-in-a-new-era-for-consumers-and-merchants"],
    ],
  },
];

/** Why Humbral exists: the problem in three numbers. */
function Why() {
  return (
    <section className="relative isolate space-y-8">
      {/* Full-bleed particle flood: noise rises as you scroll; a clean signal line sits above the closing statement. */}
      <NoiseFlood className="absolute -bottom-10 -top-24 left-1/2 -z-10 w-screen -translate-x-1/2" />
      <Reveal className="max-w-3xl space-y-3">
        <p className="eyebrow">why now</p>
        <h2 data-noise-calm className="display text-3xl leading-tight sm:text-5xl">The internet is drowning in noise.</h2>
        <p data-noise-calm className="text-[15px] leading-relaxed text-muted sm:text-base">
          Agents and people can no longer reliably tell high-signal human sources from AI-generated content. There is
          also no simple way to pay for better signal.
        </p>
      </Reveal>
      <div className="grid gap-4 sm:grid-cols-3">
        {STATS.map((s, i) => (
          <Reveal key={s.label} delay={i * 110} className="card flex h-full flex-col gap-3 transition duration-500 hover:-translate-y-1">
            <p className="eyebrow">{s.label}</p>
            <p className="display text-4xl leading-none sm:text-[2.6rem]">{s.value}</p>
            <p className="text-sm text-muted">{s.unit}</p>
            <p className="mt-auto pt-3 text-[11px] text-faint">
              {s.sources.map(([name, href], j) => (
                <span key={href}>
                  {j > 0 && " / "}
                  <a href={href} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-fg hover:underline">{name} ↗</a>
                </span>
              ))}
            </p>
          </Reveal>
        ))}
      </div>
      {/* The big way in: centered, dark and glowing against the noise, in the page's display type. */}
      <Reveal delay={80} className="relative z-10 flex justify-center pt-6 sm:pt-10">
        <Link href="/discover"
          className="group relative inline-flex items-center gap-4 rounded-full bg-ink py-4 pl-8 pr-4 text-paper shadow-[0_24px_70px_rgba(40,55,50,0.35)] ring-1 ring-white/30 transition duration-500 hover:-translate-y-1 hover:shadow-[0_34px_90px_rgba(40,55,50,0.45)] sm:py-5 sm:pl-10 sm:pr-5">
          <span className="breathe pointer-events-none absolute -inset-3 -z-10 rounded-full bg-[radial-gradient(closest-side,rgba(141,156,151,0.55),transparent)] blur-xl" />
          <span className="display text-balance text-left text-xl leading-tight sm:text-3xl">Explore People&apos;s Portion of The Internet</span>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper text-ink transition duration-500 group-hover:translate-x-1 sm:h-14 sm:w-14">
            <Arrow className="h-5 w-5 sm:h-6 sm:w-6" />
          </span>
        </Link>
      </Reveal>
      <Reveal delay={120} className="flex justify-center py-6 sm:py-10">
        <p data-signal-anchor className="display max-w-4xl text-balance text-center text-2xl leading-snug text-fg/65 sm:text-[2.1rem] sm:leading-[1.25]">
          Human curation gives signal, but only if it is structured for agents, kept fresh, and payable in micropayments
          using x402 on Solana.{" "}
          <span className="text-fg">That&apos;s what Humbral is built for.</span>
        </p>
      </Reveal>
    </section>
  );
}

function PersonCard({ r, rank }: { r: Row; rank: number }) {
  const top = Object.entries(r.topics).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return (
    <Link href={`/c/${r.wallet}`}
      className="group block overflow-hidden rounded-[2rem] bg-white/45 shadow-[0_18px_50px_rgba(40,55,50,0.1)] backdrop-blur-xl transition duration-500 hover:-translate-y-1.5 hover:shadow-[0_30px_70px_rgba(40,55,50,0.18)]">
      <div className="relative overflow-hidden">
        <Cover images={r.covers} name={r.name} className="aspect-[4/3] transition duration-[1.4s] ease-out group-hover:scale-[1.05]" />
        <span className="chip-veil absolute left-4 top-4"><Shield className="h-3.5 w-3.5" /> {r.proofKind === 1 ? "Seeker" : "World ID"}</span>
        <span className="chip-veil absolute right-4 top-4">#{rank}</span>
        <div className="absolute inset-x-0 bottom-0 p-5 text-white">
          <div className="flex items-center gap-3">
            {r.avatar && <Avatar person={r} className="h-10 w-10 border-2 border-white/70 text-base" />}
            <p className="display text-3xl leading-none">{r.name}</p>
          </div>
          <p className="mt-2 text-[10px] uppercase tracking-[0.35em] text-white/75">{r.itemCount} picks · signal {r.signalScore}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 p-4">
        <div className="flex flex-1 flex-wrap gap-1.5">
          {top.map(([t]) => <span key={t} className="chip py-1">{TOPIC_LABEL[t]}</span>)}
          {top.length === 0 && <span className="text-xs text-faint">Just arrived</span>}
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/70 text-ink transition duration-500 group-hover:translate-x-0.5 group-hover:bg-ink group-hover:text-paper">
          <Arrow className="h-4 w-4" />
        </span>
      </div>
    </Link>
  );
}

/** The leaderboard on its own: who the network values most, with what their signal is made of. */
function Leaderboard({ rows, topic }: { rows: Row[]; topic: string | null }) {
  return (
    <section id="leaderboard" className="scroll-mt-24 space-y-6">
      <Reveal className="max-w-2xl space-y-3">
        <p className="eyebrow">signal{topic ? ` · ${TOPIC_LABEL[topic].toLowerCase()}` : ""}</p>
        <h2 className="display text-3xl sm:text-4xl">Taste, measured in public.</h2>
        <p className="text-sm leading-relaxed text-muted sm:text-[15px]">
          Each person&apos;s signal lives on Solana. It grows when people or AI agents unlock their picks, when other
          curators adopt something they found, and when they spot a deep cut before it takes off.
        </p>
      </Reveal>
      <Reveal delay={120} className="card grid gap-x-6 p-2 lg:grid-cols-2">
        {rows.slice(0, 10).map((r, i) => (
          <Link key={r.wallet} href={`/c/${r.wallet}`} className="flex items-center gap-4 rounded-2xl px-4 py-3 transition duration-300 hover:bg-white/60">
            <span className="w-5 text-sm text-faint">{i + 1}</span>
            {r.avatar
              ? <Avatar person={r} className="h-10 w-10 text-sm" />
              : <Cover images={r.covers.slice(0, 1)} name={r.name} veil={false} className="h-10 w-10 shrink-0 rounded-full" />}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.name}</p>
              <p className="text-xs text-muted">{r.unlocks} unlocks · {r.agentCalls} by agents · {r.adoptions} adoptions · ${r.earnedUsdc.toFixed(2)}</p>
            </div>
            <p className="display text-2xl text-sage">{r.signalScore}</p>
          </Link>
        ))}
      </Reveal>
    </section>
  );
}

/** Closing statement: what Humbral turns human curation into. Full width, in the hero's visual language. */
function Signal() {
  return (
    <Reveal className="relative overflow-hidden rounded-[2.5rem] shadow-[0_30px_80px_rgba(40,55,50,0.18)]">
      <div className="absolute inset-0 bg-gradient-to-br from-[#b7c3be] via-[#8d9c97] to-[#5d6b66]" />
      <div className="breathe absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_10%,rgba(255,255,255,0.5),transparent_65%)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#3a4743]/70 via-transparent to-transparent" />
      <div className="relative flex flex-col gap-7 px-7 py-16 text-white sm:px-12 sm:py-24 lg:px-16">
        <p className="eyebrow text-white/80">signal</p>
        <h2 className="display max-w-4xl text-balance text-[40px] leading-[1.02] sm:text-6xl lg:text-7xl">Taste, measured in public.</h2>
        <div className="max-w-3xl space-y-3 text-lg leading-relaxed text-white/90 sm:text-2xl sm:leading-snug">
          <p>Humbral is where high-signal human curation becomes a scarce and valuable asset.</p>
          <p className="text-white/75">Your monetizable knowledge base on Solana, powered by Firecrawl/Alexandria.</p>
        </div>
        <p className="eyebrow max-w-2xl leading-relaxed text-white/70">
          Verified humans. Their own portion of the internet. Payable in micropayments via x402.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/me" className="btn-light">Start your knowledge base <Arrow className="h-4 w-4" /></Link>
          <Link href="/agents" className="btn-veil">For AI agents</Link>
        </div>
      </div>
    </Reveal>
  );
}

/** The landing page: what Humbral is and why it exists. Discover lives on its own page. */
export function Landing() {
  const [heroImgs, setHeroImgs] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/curators").then((r) => r.json()).then((j) => live && setHeroImgs((j.curators ?? []).flatMap((c: Row) => c.covers))).catch(() => {});
    return () => { live = false; };
  }, []);
  return (
    <div className="space-y-16">
      <Hero images={heroImgs} />
      <Why />
    </div>
  );
}

export function Discover() {
  const [topic, setTopic] = useState<string | null>(null);
  const [trendingTopic, setTrendingTopic] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // A shared topic link (/discover?topic=comedy&ref=wallet) opens that topic and credits the sharer for 7 days.
  // A shared "Top 10 this week" link (/discover?trending=comedy&ref=wallet) opens that topic there and credits the sharer.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("trending"), r = q.get("ref");
    if (!t || !(TOPICS as readonly string[]).includes(t)) return;
    if (isWalletLike(r)) document.cookie = `${trendingRefKey(t)}=${r}; Max-Age=${REF_DAYS * 86_400}; Path=/; SameSite=Lax`;
    setTrendingTopic(t); // eslint-disable-line react-hooks/set-state-in-effect
    const timer = setTimeout(() => document.getElementById("trending")?.scrollIntoView({ behavior: "smooth" }), 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("topic"), r = q.get("ref");
    if (!t || !(TOPICS as readonly string[]).includes(t)) return;
    if (isWalletLike(r)) document.cookie = `${topicRefKey(t)}=${r}; Max-Age=${REF_DAYS * 86_400}; Path=/; SameSite=Lax`;
    setTopic(t); // eslint-disable-line react-hooks/set-state-in-effect
    document.getElementById("people")?.scrollIntoView();
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`/api/curators${topic ? `?topic=${topic}` : ""}`)
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        if (j.error) return setErr(j.error);
        setRows(j.curators);
      })
      .catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [topic]);

  return (
    <div className="space-y-20 pt-6 sm:space-y-24">
      <section id="people" className="scroll-mt-24 space-y-6">
        <Reveal className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{topic ? "topic" : "discover"}</p>
            <h1 className="display mt-2 text-4xl sm:text-5xl">{topic ? `${TOPIC_LABEL[topic]}, as people see it` : "Whose internet today?"}</h1>
            <p className="mt-2 max-w-xl text-sm text-muted">
              {topic
                ? `Picks from every verified human in ${TOPIC_LABEL[topic].toLowerCase()}, then the people behind them.`
                : "Follow one person across everything they pick, or choose a topic to see what everyone found in it."}
            </p>
          </div>
          {topic && <ShareButton key={topic} name={TOPIC_LABEL[topic]} topic={topic} />}
        </Reveal>
        <Reveal delay={80} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
          <button onClick={() => { setRows(null); setTopic(null); }} className={`chip shrink-0 px-4 py-2 text-sm ${!topic ? "chip-on" : ""}`}>Everything</button>
          {TOPICS.filter((t) => t !== "other").map((t) => (
            <button key={t} onClick={() => { setRows(null); setTopic(t); }} className={`chip shrink-0 px-4 py-2 text-sm hover:bg-white/70 ${topic === t ? "chip-on" : ""}`}>
              {TOPIC_LABEL[t]}
            </button>
          ))}
        </Reveal>

        {topic && <TopicView key={topic} topic={topic} />}
        {topic && rows && rows.length > 0 && <p className="eyebrow pt-6">people in {TOPIC_LABEL[topic].toLowerCase()}</p>}

        {err && <p className="text-sm text-rose">{err}</p>}
        {!rows && !err && (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="aspect-[4/3.6] animate-pulse rounded-[2rem] bg-white/40" />)}
          </div>
        )}
        {rows && rows.length === 0 && !topic && (
          <Empty
            title={topic ? `No one in ${TOPIC_LABEL[topic]} yet` : "The first slices are being shared"}
            body="Be one of the first verified humans on Humbral. It takes two minutes and costs nothing."
            action={<Link href="/me" className="btn">Share your slice</Link>}
          />
        )}
        {rows && rows.length > 0 && (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((r, i) => <Reveal key={r.wallet} delay={(i % 3) * 110}><PersonCard r={r} rank={i + 1} /></Reveal>)}
          </div>
        )}
      </section>

      <Trending topic={topic ?? trendingTopic} />

      {rows && rows.length > 0 && <Leaderboard rows={rows} topic={topic} />}

      <Signal />
    </div>
  );
}
