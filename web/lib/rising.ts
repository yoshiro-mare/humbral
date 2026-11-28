// Rising picks: what verified humans picked that is now outperforming. Signals (all from data Humbral already keeps
// fresh via Alexandria sync):
//   breakout  = views now ÷ the creator's own median views (creations)
//   growth    = views now ÷ views when the curator picked it
//   adoptions = other verified curators who added it to their slice
// Respects the time-decay paywall: fresh picks come back with only their signals and x402 unlock URLs (curator channel
// or topic pass), never the link, title or author.
import "server-only";
import { db, type ItemRow } from "./db";
import type { Topic } from "./topics";
import { isLocked } from "./channels";

const base = () => process.env.NEXT_PUBLIC_APP_URL ?? "https://humbral.vercel.app";
const round = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

type CuratorLite = { wallet: string; name: string; price_usdc: number; free_after_days: number };

export type RisingPick = {
  score: number;
  topic: string; platform: string; section: string; author: string | null; posted_at: string | null;
  signals: { views: number | null; breakout_x: number | null; growth_x: number | null; adoptions: number };
  curator: { wallet: string; name: string };
  item?: { url: string; title: string | null; summary: string | null; note: string | null; thumbnail: string | null };
  locked?: {
    unlock: { method: "GET"; url: string; price_usdc: number; protocol: "x402"; network: "solana-devnet" };
    topic_pass: { method: "GET"; url: string; protocol: "x402"; network: "solana-devnet" };
  };
};

async function candidates(topic: Topic | undefined, windowDays: number) {
  const since = new Date(Date.now() - windowDays * 86_400_000).toISOString();
  let q = db.from("items").select("*").not("views_latest", "is", null).gte("imported_at", since).limit(2000);
  if (topic) q = q.eq("topic", topic);
  const { data: items } = await q;
  const rows = (items ?? []) as ItemRow[];
  const wallets = [...new Set(rows.map((r) => r.curator_wallet))];
  const [{ data: curators }, { data: adoptions }] = await Promise.all([
    wallets.length ? db.from("curators").select("wallet,name,price_usdc,free_after_days").in("wallet", wallets) : Promise.resolve({ data: [] }),
    db.from("adoptions").select("item_id").limit(20000),
  ]);
  const byWallet = new Map((curators ?? []).map((c) => [c.wallet, c as CuratorLite]));
  // Human signal: explicit adoptions of this item + other curators who independently picked the same URL.
  const adopted = new Map<string, number>();
  for (const a of adoptions ?? []) adopted.set(a.item_id, (adopted.get(a.item_id) ?? 0) + 1);
  const holders = new Map<string, Set<string>>();
  for (const r of rows) (holders.get(r.url) ?? holders.set(r.url, new Set()).get(r.url)!).add(r.curator_wallet);
  const humans = (i: ItemRow) => Math.max(adopted.get(i.id) ?? 0, (holders.get(i.url)?.size ?? 1) - 1);
  return { rows, byWallet, humans };
}

function scoreOf(i: ItemRow, adoptions: number) {
  const v = i.views_latest ?? 0;
  const breakout = i.author_median_views ? v / i.author_median_views : null;
  const growth = i.views_at_import ? v / i.views_at_import : null;
  // Multiplicative: outperforming its creator, still climbing, and picked by several humans all compound.
  const score = (breakout ?? 1) * Math.sqrt(growth ?? 1) * (1 + adoptions) * Math.log10(10 + v);
  return { score, breakout, growth };
}

export async function risingPicks({ topic, limit = 10, windowDays = 14 }: { topic?: Topic; limit?: number; windowDays?: number }) {
  const { rows, byWallet, humans } = await candidates(topic, windowDays);
  const best = new Map<string, RisingPick>(); // one entry per URL: the highest-scoring curator copy
  for (const i of rows) {
    const c = byWallet.get(i.curator_wallet);
    if (!c) continue;
    const adoptions = humans(i);
    const { score, breakout, growth } = scoreOf(i, adoptions);
    if (score <= (best.get(i.url)?.score ?? 0)) continue;
    const free = !isLocked(i, c.free_after_days); // only fresh slice picks are paid; creations are public
    best.set(i.url, {
      score: round(score)!,
      // A locked pick carries nothing searchable: no title, no author handle (handle + date would find it).
      topic: i.topic, platform: i.platform, section: i.section, author: free ? i.author : null, posted_at: free ? i.posted_at : null,
      signals: { views: i.views_latest, breakout_x: round(breakout), growth_x: round(growth), adoptions },
      curator: { wallet: c.wallet, name: c.name },
      ...(free
        ? { item: { url: i.url, title: i.title, summary: i.summary, note: i.note, thumbnail: i.thumbnail } }
        : { locked: {
            unlock: { method: "GET" as const, url: `${base()}/api/channel/${c.wallet}/${i.topic}`, price_usdc: Number(c.price_usdc), protocol: "x402" as const, network: "solana-devnet" as const },
            topic_pass: { method: "GET" as const, url: `${base()}/api/topic/${i.topic}`, protocol: "x402" as const, network: "solana-devnet" as const },
          } }),
    });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Creators (by platform handle) whose posts keep showing up as rising and get picked by independent curators. */
export async function risingCreators({ topic, limit = 10, windowDays = 30 }: { topic?: Topic; limit?: number; windowDays?: number }) {
  const { rows, byWallet, humans } = await candidates(topic, windowDays);
  const by = new Map<string, { platform: string; author: string; topics: Map<string, number>; curators: Set<string>; scores: number[]; views: number; posts: Set<string> }>();
  for (const i of rows) {
    const c = byWallet.get(i.curator_wallet);
    // A locked pick must not count here: naming its author would give it away.
    if (!i.author || !c || isLocked(i, c.free_after_days)) continue;
    const k = `${i.platform}:${i.author.toLowerCase()}`;
    const e = by.get(k) ?? { platform: i.platform, author: i.author, topics: new Map<string, number>(), curators: new Set<string>(), scores: [] as number[], views: 0, posts: new Set<string>() };
    if (!e.posts.has(i.url)) { e.views += i.views_latest ?? 0; e.posts.add(i.url); }
    e.topics.set(i.topic, (e.topics.get(i.topic) ?? 0) + 1);
    e.curators.add(i.curator_wallet);
    e.scores.push(scoreOf(i, humans(i)).score);
    by.set(k, e);
  }
  return [...by.values()]
    .map((e) => {
      const avg = e.scores.reduce((a, b) => a + b, 0) / e.scores.length;
      return {
        platform: e.platform, author: e.author,
        main_topic: [...e.topics.entries()].sort((a, b) => b[1] - a[1])[0][0],
        picked_by_curators: e.curators.size, posts_tracked: e.posts.size, recent_views: e.views,
        score: round(avg * Math.sqrt(e.curators.size))!,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
