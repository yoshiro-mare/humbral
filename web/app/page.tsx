"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cover, Empty, Img, TOPICS, TOPIC_LABEL } from "@/components/ui";
import { Arrow, Shield } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { NoiseFlood } from "@/components/noise-flood";

type Row = {
  wallet: string; name: string; signalScore: number; unlocks: number; agentCalls: number; adoptions: number;
  earnedUsdc: number; itemCount: number; proofKind: number; covers: string[];
  profile: { bio: string; price_usdc: number } | null; topics: Record<string, number>;
};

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
          into calm topic channels. Older picks are free. Fresh ones cost a few cents, and the money goes to the person.
        </p>
        <div className="flex flex-wrap gap-3">
          <a href="#people" className="btn-light">Explore people <Arrow className="h-4 w-4" /></a>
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
          <p className="display text-3xl leading-none">{r.name}</p>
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

export default function Discover() {
  const [topic, setTopic] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [heroImgs, setHeroImgs] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    fetch(`/api/curators${topic ? `?topic=${topic}` : ""}`)
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        if (j.error) return setErr(j.error);
        setRows(j.curators);
        if (!topic) setHeroImgs(j.curators.flatMap((c: Row) => c.covers));
      })
      .catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [topic]);

  return (
    <div className="space-y-16">
      <Hero images={heroImgs} />
      <Why />

      <section id="people" className="scroll-mt-24 space-y-6">
        <Reveal>
          <p className="eyebrow">people</p>
          <h2 className="display mt-2 text-3xl sm:text-4xl">Whose internet today?</h2>
        </Reveal>
        <Reveal delay={80} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
          <button onClick={() => { setRows(null); setTopic(null); }} className={`chip shrink-0 px-4 py-2 text-sm ${!topic ? "chip-on" : ""}`}>Everything</button>
          {TOPICS.filter((t) => t !== "other").map((t) => (
            <button key={t} onClick={() => { setRows(null); setTopic(t); }} className={`chip shrink-0 px-4 py-2 text-sm hover:bg-white/70 ${topic === t ? "chip-on" : ""}`}>
              {TOPIC_LABEL[t]}
            </button>
          ))}
        </Reveal>

        {err && <p className="text-sm text-rose">{err}</p>}
        {!rows && !err && (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="aspect-[4/3.6] animate-pulse rounded-[2rem] bg-white/40" />)}
          </div>
        )}
        {rows && rows.length === 0 && (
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

      {rows && rows.length > 0 && (
        <section className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-center">
          <Reveal className="space-y-3">
            <p className="eyebrow">signal</p>
            <h2 className="display text-3xl sm:text-4xl">Taste, measured in public.</h2>
            <p className="text-sm leading-relaxed text-muted">
              Each person&apos;s signal lives on Solana. It grows when people or AI agents unlock their picks, when other
              curators adopt something they found, and when they spot a deep cut before it takes off.
            </p>
          </Reveal>
          <Reveal delay={120} className="card divide-y divide-line p-2">
            {rows.slice(0, 6).map((r, i) => (
              <Link key={r.wallet} href={`/c/${r.wallet}`} className="flex items-center gap-4 rounded-2xl px-4 py-3 transition duration-300 hover:bg-white/60">
                <span className="w-5 text-sm text-faint">{i + 1}</span>
                <Cover images={r.covers.slice(0, 1)} name={r.name} veil={false} className="h-10 w-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.name}</p>
                  <p className="text-xs text-muted">{r.unlocks} unlocks · {r.agentCalls} by agents · ${r.earnedUsdc.toFixed(2)}</p>
                </div>
                <p className="display text-2xl text-sage">{r.signalScore}</p>
              </Link>
            ))}
          </Reveal>
        </section>
      )}
    </div>
  );
}
