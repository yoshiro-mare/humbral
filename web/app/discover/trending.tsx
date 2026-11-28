"use client";
// Discover → "Top 10 this week · curated by Firecrawl": the most viewed TikToks (visitor's country), Instagram posts and
// YouTube videos (visitor's language) per topic, found by Firecrawl Alexandria. Locked until bought: $0.10 per topic, open until the lists
// refresh. Platform-owned: Humbral 85%, 15% to whoever shared the link.
import { useEffect, useState } from "react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { Img, PLATFORM_LABEL, TOPICS, TOPIC_LABEL, TOPIC_TONE, Veil } from "@/components/ui";
import { Check, Lock, Share } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { SignInToSee, usePaidFetch, useWallet } from "@/components/wallet";
import { refCookie, TRENDING_REFERRER_PCT } from "@/lib/pricing";

type Platform = "tiktok" | "instagram" | "youtube";
const PLATFORMS: Platform[] = ["tiktok", "instagram", "youtube"];
type LockedPick = { id: string; platform: Platform; rank: number; views: number | null; metric: "views" | "likes"; blur: string };
type OpenPick = LockedPick & { url: string; author: string | null; caption: string | null; thumbnail: string | null };
type TopicLists = {
  topic: string; owned: boolean; count: number;
  /** Whose list each row shows: a country (TikTok) or a language (Instagram, YouTube); the default one while theirs loads. */
  sources: Record<Platform, string | null>;
  lists: Record<Platform, (LockedPick | OpenPick)[]>;
};
type Data = { country: string; lang: string; price_usdc: number; refresh_days: number; topics: TopicLists[]; pending: boolean };

const TREND_TOPICS = TOPICS.filter((t) => t !== "other");
export const trendingRefKey = (t: string) => refCookie(`trending_${t}`);
const hasCookie = (name: string) => typeof document !== "undefined" && document.cookie.split("; ").some((c) => c.startsWith(`${name}=`));
const isOpen = (p: LockedPick | OpenPick): p is OpenPick => "url" in p;

const compact = (n: number | null) => n == null ? "" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
function displayName(code: string, type: "region" | "language") {
  try {
    return new Intl.DisplayNames(["en"], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}
const countryName = (c: string) => displayName(c, "region");
const languageName = (l: string) => displayName(l, "language");

function PickCard({ pick, topic }: { pick: LockedPick | OpenPick; topic: string }) {
  const open = isOpen(pick);
  const body = (
    <div className={`relative aspect-[4/5] overflow-hidden bg-gradient-to-br ${TOPIC_TONE[topic] ?? TOPIC_TONE.other}`}>
      <Img src={open ? pick.thumbnail : pick.blur} className="absolute inset-0 h-full w-full object-cover transition duration-[1.2s] ease-out group-hover:scale-[1.06]" />
      {open ? <Veil /> : <div className="absolute inset-0 bg-[#4b5c57]/25 backdrop-blur-sm" />}
      <div className="absolute left-2.5 top-2.5 flex gap-1.5">
        <span className="chip-veil">#{pick.rank}</span>
      </div>
      {!open && (
        <span className="absolute inset-0 m-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/50 bg-white/20 text-white backdrop-blur-md">
          <Lock className="h-4 w-4" />
        </span>
      )}
      <div className="absolute inset-x-0 bottom-0 space-y-1 p-3 text-white">
        {open && pick.author && <p className="truncate text-[11px] text-white/70">@{pick.author}</p>}
        {open && <p className="line-clamp-2 text-[13px] font-medium leading-snug">{pick.caption || pick.url}</p>}
        <p className="text-[11px] uppercase tracking-[0.25em] text-white/80">{compact(pick.views)} {pick.metric ?? "views"}</p>
      </div>
    </div>
  );
  const cls = "group block w-40 shrink-0 overflow-hidden rounded-[1.5rem] shadow-[0_14px_40px_rgba(40,55,50,0.12)] transition duration-500 sm:w-44";
  return open
    ? <a href={pick.url} target="_blank" rel="noreferrer" className={`${cls} hover:-translate-y-1`}>{body}</a>
    : <div className={cls}>{body}</div>;
}

function ShareLink({ topic }: { topic: string }) {
  const { account } = useWallet();
  const [done, setDone] = useState(false);
  const share = async () => {
    const qs = new URLSearchParams({ trending: topic });
    if (account) qs.set("ref", account.address);
    const url = `${window.location.origin}/discover?${qs}#trending`;
    const text = `The most viewed ${TOPIC_LABEL[topic].toLowerCase()} on TikTok, Instagram and YouTube right now, curated by Firecrawl on Humbral`;
    try {
      if (navigator.share) await navigator.share({ title: "Top 10 this week · Humbral", text, url });
      else {
        await navigator.clipboard.writeText(url);
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }
    } catch {}
  };
  return (
    <button onClick={share} className="btn-veil px-4 py-2 text-sm"
      title={account ? `Anyone who unlocks through your link sends you ${TRENDING_REFERRER_PCT}% of what they pay` : "Connect a wallet to earn from your link"}>
      {done ? <Check className="h-4 w-4" /> : <Share className="h-4 w-4" />}
      {done ? "Link copied" : account ? `Share · earn ${TRENDING_REFERRER_PCT}%` : "Share"}
    </button>
  );
}

function UnlockButton({ account, topic, price, onPicks }: {
  account: UiWalletAccount; topic: string; price: number; onPicks: (lists: Record<Platform, OpenPick[]>) => void;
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
          const r = await paidFetch(`/api/trending/${topic}`, { headers: { "x-humbral-client": "web", "x-humbral-buyer": account.address } });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          onPicks(j.picks);
          void refreshMe(); // paying signed this wallet in: the lists stay open on the next visit
        } catch (e) {
          setErr(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}>
        <Lock className="h-4 w-4" /> {busy ? "Confirm in your wallet…" : `Unlock for $${price.toFixed(2)}`}
      </button>
      <SignInToSee account={account} className="text-white/85" />
      {err && <p className="rounded-full bg-white/85 px-3 py-1 text-xs text-rose">{err}</p>}
    </div>
  );
}

export function Trending({ topic: pageTopic }: { topic: string | null }) {
  const { account, me } = useWallet();
  const [data, setData] = useState<Data | null | false>(null); // false: unavailable, the section stays out of the way
  const [topic, setTopic] = useState<string>(pageTopic && pageTopic !== "other" ? pageTopic : "comedy");
  const [bought, setBought] = useState<Record<string, Record<Platform, OpenPick[]>>>({});

  // Picking a topic at the top of the page brings this section to the same topic.
  useEffect(() => {
    if (pageTopic && pageTopic !== "other") setTopic(pageTopic); // eslint-disable-line react-hooks/set-state-in-effect
  }, [pageTopic]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (tries: number) => fetch("/api/trending").then((r) => r.json()).then((j: Data) => {
      if (!live) return;
      if (!j.topics) return setData((d) => d || false);
      setData(j);
      // Lists for this visitor are being fetched in the background: look again shortly.
      if (j.pending && tries > 0) timer = setTimeout(() => load(tries - 1), 25_000);
    }).catch(() => live && setData((d) => d || false));
    load(3);
    return () => { live = false; clearTimeout(timer); };
    // Signing in (or paying, which signs you in) changes which topics are open.
  }, [me?.wallet]);

  if (data === false) return null;
  if (!data) return <div className="h-72 animate-pulse rounded-[2.25rem] bg-white/40" />;
  const t = data.topics.find((x) => x.topic === topic) ?? data.topics[0];
  const lists = bought[t.topic] ?? t.lists;
  const owned = t.owned || !!bought[t.topic];
  const referred = hasCookie(trendingRefKey(t.topic)) || hasCookie(refCookie(`topic_${t.topic}`));
  const label = TOPIC_LABEL[t.topic];
  const src = t.sources;
  const sourceOf: Record<Platform, string> = {
    tiktok: `Most viewed in ${countryName(src.tiktok ?? data.country)}`,
    instagram: `Most ${lists.instagram?.[0]?.metric === "likes" ? "liked" : "viewed"} in ${languageName(src.instagram ?? data.lang)}`,
    youtube: `Most popular this month in ${languageName(src.youtube ?? data.lang)}`,
  };
  // Some rows still show the default country/language while the visitor's own lists are being fetched.
  const waiting = data.pending && (
    (src.tiktok && src.tiktok !== data.country) || (src.instagram && src.instagram !== data.lang) || (src.youtube && src.youtube !== data.lang));

  return (
    <section id="trending" className="scroll-mt-24 space-y-6">
      <Reveal className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <p className="eyebrow">found by firecrawl</p>
          <h2 className="display text-3xl sm:text-4xl">Top 10 this week · curated by Firecrawl</h2>
          <p className="text-sm text-muted">
            The most viewed TikToks in {countryName(data.country)}, and Instagram and YouTube in {languageName(data.lang)}, in
            every topic. Firecrawl reads them straight from each platform. New lists every {data.refresh_days} days.
          </p>
        </div>
        <ShareLink topic={t.topic} />
      </Reveal>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
        {TREND_TOPICS.map((x) => (
          <button key={x} onClick={() => setTopic(x)} className={`chip shrink-0 px-4 py-2 text-sm hover:bg-white/70 ${t.topic === x ? "chip-on" : ""}`}>
            {TOPIC_LABEL[x]}
          </button>
        ))}
      </div>

      {!t.count ? (
        <div className="card py-12 text-center text-sm text-muted">Firecrawl is putting the {label.toLowerCase()} lists together. They&apos;ll be here in a minute.</div>
      ) : (
        <>
          {!owned && (
            <div className="relative overflow-hidden rounded-[2.25rem] shadow-[0_24px_60px_rgba(40,55,50,0.15)]">
              <div className="absolute inset-0 bg-gradient-to-br from-[#b7c3be] via-[#8d9c97] to-[#5d6b66]" />
              <div className="breathe absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_10%,rgba(255,255,255,0.45),transparent_65%)]" />
              <div className="relative flex flex-col items-center gap-3 px-6 py-10 text-center text-white">
                <p className="eyebrow text-white/80">{label} · top 10 this week</p>
                <p className="display text-3xl sm:text-4xl">The {t.count} most viewed in {label.toLowerCase()}</p>
                <p className="max-w-md text-sm text-white/80">
                  TikTok, Instagram and YouTube in one unlock. Open until the next lists arrive.
                </p>
                {account
                  ? <UnlockButton account={account} topic={t.topic} price={data.price_usdc}
                      onPicks={(l) => setBought((b) => ({ ...b, [t.topic]: l }))} />
                  : <p className="btn-veil">Connect a wallet to unlock for ${data.price_usdc.toFixed(2)}</p>}
                <p className="text-xs text-white/75">
                  Paid in USDC on Solana{referred ? ` · ${TRENDING_REFERRER_PCT}% to whoever shared this` : ""}
                </p>
              </div>
            </div>
          )}

          {PLATFORMS.map((p) => lists[p]?.length ? (
            <div key={p} className="space-y-3">
              <p className="text-sm"><span className="font-medium">{PLATFORM_LABEL[p]}</span> <span className="text-muted">· {sourceOf[p]}</span></p>
              <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:gap-4">
                {lists[p].map((pick) => <PickCard key={pick.id} pick={pick} topic={t.topic} />)}
              </div>
            </div>
          ) : null)}
          {waiting && (
            <p className="text-xs text-faint">Lists for {countryName(data.country)} and {languageName(data.lang)} are on their way; this is what&apos;s ready now.</p>
          )}
        </>
      )}
    </section>
  );
}
