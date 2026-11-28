// "Top 10 this week · curated by Firecrawl" (Discover). Platform-owned picks, found entirely through Firecrawl Alexandria:
//  - TikTok: ScrapeCreators tiktok/search-videos in the visitor's country (its `region` is honored; videos from that
//    country first), most viewed first. Lists are per country (`region` = "US", "MX"…).
//  - Instagram: ScrapeCreators instagram/search-reels (2 credits; it has no view counts, so reels rank by likes).
//    Per language (`region` = "en", "es"…).
//  - YouTube: ScrapeCreators youtube/search, popular this month. Per language.
//  Neither search filters by language, so both search in the visitor's language and Gemini keeps only results written
//  in it. A language list with fewer than MIN_LOCAL picks falls back to English.
// Every list is the 10 most viewed (liked, on Instagram), at most 2 per creator, no ads: labeled ones by rule, and
// unlabeled brand promotion flagged by Gemini in the same read. Lists refresh every TRENDING_REFRESH_DAYS (cron for
// US/English; other countries and languages the first time someone from there visits).
// FETCHING IS OFF unless TRENDING_FETCH=on: without it, the stored lists are served and no Firecrawl credit is spent.
// One unlock opens a topic's lists until the next refresh: $0.10, Humbral 85% / 15% to whoever shared the link.
import "server-only";
import { createHash } from "node:crypto";
import { address, type Address, type Instruction, type Signature } from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { attestor, rpc, sendSignedTx, signAttestorTx } from "./chain";
import { db } from "./db";
import { alexandria, iso, jpeg } from "./firecrawl";
import { platformWallet } from "./payouts";
import { TRENDING_PRICE, TRENDING_REFERRER_PCT, TRENDING_REFRESH_DAYS } from "./pricing";
import { screenPosts, TOPICS, type Topic } from "./topics";
import { USDC_DEVNET } from "./x402";

export type TrendTopic = Exclude<Topic, "other">;
export const TREND_TOPICS = TOPICS.filter((t): t is TrendTopic => t !== "other");
export type Platform = "tiktok" | "instagram" | "youtube";
export const PLATFORMS: Platform[] = ["tiktok", "instagram", "youtube"];
/** TikTok lists for visitors whose country we don't know (local dev, agents), and the fallback while a country loads. */
export const DEFAULT_REGION = "US";
/** Instagram and YouTube lists for languages we don't search in, and the fallback while a language loads. */
export const DEFAULT_LANG = "en";
/** A language list needs at least this many picks, or that platform shows the English list instead. */
const MIN_LOCAL = 3;
const TOP = 10;
const PER_CREATOR = 2;
const REFRESH_MS = TRENDING_REFRESH_DAYS * 86_400_000;
/** After a failed fetch, try again this much later instead of on every visit. */
const RETRY_MS = 6 * 3_600_000;
const CONCURRENCY = Number(process.env.FIRECRAWL_CONCURRENCY ?? 2);
/** Spending switch: lists are only fetched (cron or visits) when TRENDING_FETCH=on. */
export const fetchingOn = () => process.env.TRENDING_FETCH === "on";

/** What each topic is searched for: TikTok (always in English: its `region` does the localizing) and YouTube. */
const QUERY: Record<string, Record<TrendTopic, string>> = {
  en: { comedy: "comedy", news: "news", technology: "tech", ai: "ai", finance: "finance", personal_growth: "motivation", spirituality: "spirituality", sports: "sports" },
  es: { comedy: "comedia", news: "noticias", technology: "tecnología", ai: "inteligencia artificial", finance: "finanzas", personal_growth: "motivación", spirituality: "espiritualidad", sports: "deportes" },
  pt: { comedy: "humor", news: "notícias", technology: "tecnologia", ai: "inteligência artificial", finance: "finanças", personal_growth: "motivação", spirituality: "espiritualidade", sports: "esportes" },
  fr: { comedy: "humour", news: "actualités", technology: "technologie", ai: "intelligence artificielle", finance: "finance", personal_growth: "motivation", spirituality: "spiritualité", sports: "sport" },
  de: { comedy: "comedy", news: "nachrichten", technology: "technik", ai: "künstliche intelligenz", finance: "finanzen", personal_growth: "motivation", spirituality: "spiritualität", sports: "sport" },
  it: { comedy: "comico", news: "notizie", technology: "tecnologia", ai: "intelligenza artificiale", finance: "finanza", personal_growth: "motivazione", spirituality: "spiritualità", sports: "sport" },
};
export const LANGS = Object.keys(QUERY);
/** Most viewed is often an ad. Drop what says so, in the languages we search in ("Publi.", "#publicidad", "#werbung"…). */
const AD = /#(ad|ads|adv|sponsored|paidpartnership|publi|publicidad|publicidade|pub|sponsorisé|werbung|anzeige|anuncio)(?![\p{L}\d])|paid partnership|\bsponsored\b|^\s*publi\b|\bpublicidad\b|\bwerbung\b/iu;

/** Two-letter country code from Vercel's geo header (or an explicit one); null when unknown. */
export const regionOf = (v: string | null | undefined) => (v && /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : null);
/** The visitor's language from Accept-Language ("es-MX,es;q=0.9,en;q=0.8" → "es"): the first one we search in, else English. */
export function langOf(v: string | null | undefined) {
  for (const part of (v ?? "").split(",")) {
    const l = part.trim().split(/[-;_]/)[0].toLowerCase();
    if (LANGS.includes(l)) return l;
  }
  return DEFAULT_LANG;
}

/** `views` is the ranking count: plays on TikTok and YouTube, likes on Instagram (its reel search has no view counts). */
type Found = { url: string; author: string; caption: string; thumbnail?: string; views?: number; publishedAt?: string; country?: string };

/**
 * Gemini reads the candidates that could make the list (labeled ads already dropped): brand promotion goes, and with
 * `lang`, so does anything not written in it. If Gemini couldn't check, the candidates pass as they are.
 */
async function screen(found: Found[], lang: string | null) {
  const pool = [...found].filter((f) => !AD.test(f.caption)).sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 40);
  const s = await screenPosts(pool.map((f) => ({ text: f.caption, author: f.author })));
  if (!s) return pool;
  return pool.filter((_, i) => !s[i].promo && (!lang || s[i].lang === lang));
}

/** The 10 most viewed, newest-first window, at most 2 per creator, no ads, no duplicates. */
function best(found: Found[], maxAgeDays: number): Found[] {
  const since = Date.now() - maxAgeDays * 86_400_000;
  const urls = new Set<string>();
  const perCreator = new Map<string, number>();
  const out: Found[] = [];
  for (const f of [...found].sort((a, b) => (b.views ?? 0) - (a.views ?? 0))) {
    if (!f.url || urls.has(f.url) || AD.test(f.caption)) continue;
    if (f.publishedAt && Date.parse(f.publishedAt) < since) continue;
    const who = f.author.toLowerCase();
    if ((perCreator.get(who) ?? 0) >= PER_CREATOR) continue;
    urls.add(f.url);
    perCreator.set(who, (perCreator.get(who) ?? 0) + 1);
    out.push(f);
    if (out.length === TOP) break;
  }
  return out;
}
/** Prefer the last 30 days; widen to 90 when that leaves fewer than 10. */
const bestRecent = (found: Found[]) => {
  const recent = best(found, 30);
  return recent.length >= TOP ? recent : best(found, 90);
};

/* eslint-disable @typescript-eslint/no-explicit-any -- provider payloads */
async function fetchTiktok(topic: TrendTopic, region: string): Promise<Found[]> {
  const found: Found[] = [];
  let cursor: number | undefined;
  for (let page = 0; page < 2; page++) {
    const d = await alexandria("scrapecreators", "tiktok/search-videos", { query: QUERY.en[topic], region, ...(cursor ? { cursor } : {}) });
    for (const it of d.search_item_list ?? []) {
      const v = it.aweme_info ?? it;
      const author = v.author?.unique_id;
      if (!v.aweme_id || !author) continue;
      found.push({
        url: `https://www.tiktok.com/@${author}/video/${v.aweme_id}`, author, caption: v.desc ?? "",
        thumbnail: jpeg(v.video?.cover?.url_list) ?? jpeg(v.video?.origin_cover?.url_list), views: v.statistics?.play_count,
        publishedAt: iso(v.create_time), country: v.region,
      });
    }
    if (!d.has_more || !d.cursor) break;
    cursor = d.cursor;
  }
  // A country's search still mixes in viral videos from elsewhere: keep the ones from there when there are enough.
  const local = found.filter((f) => f.country?.toUpperCase() === region);
  return bestRecent(await screen(local.length >= TOP ? local : found, null));
}

/** Unix seconds, milliseconds or an ISO string → ISO. */
const when = (t: unknown) => typeof t === "number" ? new Date(t < 1e12 ? t * 1000 : t).toISOString()
  : typeof t === "string" && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : undefined;

async function fetchInstagram(topic: TrendTopic, lang: string): Promise<Found[]> {
  const found: Found[] = [];
  for (const page of [1, 2]) { // two pages: the language filter leaves fewer
    const d = await alexandria("scrapecreators", "instagram/search-reels", { query: QUERY[lang][topic], date_posted: "last-month", page });
    const reels: any[] = d.reels ?? [];
    for (const r of reels) {
      if (r.is_ad || r.is_paid_partnership) continue;
      const code = r.shortcode ?? r.code;
      const url = r.url ?? (code ? `https://www.instagram.com/reel/${code}/` : null);
      if (!url) continue;
      found.push({
        url, author: r.owner?.username ?? "", caption: typeof r.caption === "string" ? r.caption : r.caption?.text ?? "",
        thumbnail: r.thumbnail_src ?? r.display_url, views: Number(r.like_count) || undefined, publishedAt: when(r.taken_at),
      });
    }
    if (!reels.length) break;
  }
  return bestRecent(await screen(found, lang));
}

async function fetchYoutube(topic: TrendTopic, lang: string): Promise<Found[]> {
  const found: Found[] = [];
  let continuationToken: string | undefined;
  for (let page = 0; page < 2; page++) { // two pages: the language filter leaves fewer
    const d = await alexandria("scrapecreators", "youtube/search", {
      query: QUERY[lang][topic], sortBy: "popular", uploadDate: "this_month", ...(continuationToken ? { continuationToken } : {}),
    });
    for (const v of d.videos ?? []) {
      found.push({
        url: v.url, author: v.channel?.handle ?? v.channel?.title ?? "", caption: v.title ?? "",
        // The search's own thumbnail links are signed and sometimes AVIF; this one is always a plain, stable JPEG.
        thumbnail: v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : v.thumbnail,
        views: Number(v.viewCountInt) || undefined, publishedAt: v.publishedTime,
      });
    }
    if (!d.continuationToken) break;
    continuationToken = d.continuationToken;
  }
  return best(await screen(found, lang), 45);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * TikTok and Instagram image URLs are signed and expire within hours, so those thumbnails are copied into Supabase
 * Storage. YouTube's hqdefault.jpg is stable and stays as it is.
 */
const BUCKET = "trending";
let bucket: Promise<unknown> | undefined;
async function stashFolder(folder: string, thumbs: (string | undefined)[]) {
  bucket ??= db.storage.createBucket(BUCKET, { public: true }).catch(() => null);
  await bucket;
  const store = db.storage.from(BUCKET);
  const { data: old } = await store.list(folder);
  if (old?.length) await store.remove(old.map((o) => `${folder}/${o.name}`));
  return Promise.all(thumbs.map(async (url) => {
    if (!url) return null;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !/^image\/(jpe?g|png|webp)/.test(type)) return null;
      const key = `${folder}/${createHash("sha256").update(url).digest("hex").slice(0, 24)}.${type.split("/")[1].replace("jpeg", "jpg")}`;
      const { error } = await store.upload(key, await r.arrayBuffer(), { contentType: type, upsert: true });
      return error ? null : store.getPublicUrl(key).data.publicUrl;
    } catch {
      return null;
    }
  }));
}

type ListKey = { topic: TrendTopic; platform: Platform; region: string };
const keyOf = (k: ListKey) => `${k.topic}|${k.platform}|${k.region}`;
const inflight = new Set<string>();

/** Re-fetch one list. Keeps the previous picks when the new fetch comes back empty or fails. */
async function refreshList(k: ListKey) {
  const id = keyOf(k);
  if (!fetchingOn()) return { ...k, skipped: "TRENDING_FETCH is off" };
  if (inflight.has(id)) return { ...k, skipped: true };
  inflight.add(id);
  const startedAt = new Date().toISOString();
  // Claim the list first, so other visitors and instances don't fetch it at the same time.
  await db.from("trending_lists").upsert({ topic: k.topic, platform: k.platform, region: k.region, fetched_at: startedAt });
  try {
    const found = k.platform === "tiktok" ? await fetchTiktok(k.topic, k.region)
      : k.platform === "instagram" ? await fetchInstagram(k.topic, k.region) : await fetchYoutube(k.topic, k.region);
    if (!found.length) return { ...k, picks: 0 };
    const thumbs = k.platform !== "youtube"
      ? await stashFolder(`${k.platform}/${k.region}/${k.topic}`, found.map((f) => f.thumbnail))
      : found.map((f) => f.thumbnail ?? null);
    const rows = found.map((f, i) => ({
      topic: k.topic, platform: k.platform, region: k.region, rank: i + 1, url: f.url, author: f.author || null,
      caption: f.caption.slice(0, 500), thumbnail: thumbs[i], views: f.views ?? null, published_at: f.publishedAt ?? null, fetched_at: startedAt,
    }));
    const { error } = await db.from("trending_picks").insert(rows);
    if (error) throw error;
    await db.from("trending_picks").delete().eq("topic", k.topic).eq("platform", k.platform).eq("region", k.region).lt("fetched_at", startedAt);
    return { ...k, picks: rows.length };
  } catch (e) {
    await db.from("trending_lists").update({ fetched_at: new Date(Date.now() - REFRESH_MS + RETRY_MS).toISOString() })
      .eq("topic", k.topic).eq("platform", k.platform).eq("region", k.region);
    return { ...k, error: e instanceof Error ? e.message : String(e) };
  } finally {
    inflight.delete(id);
  }
}

async function refreshMany(keys: ListKey[], budgetMs = Infinity) {
  const start = Date.now();
  const out = [];
  for (let i = 0; i < keys.length; i += CONCURRENCY) {
    if (Date.now() - start > budgetMs) break;
    out.push(...(await Promise.all(keys.slice(i, i + CONCURRENCY).map(refreshList))));
  }
  return out;
}

async function listTimes() {
  const { data } = await db.from("trending_lists").select("topic,platform,region,fetched_at");
  return new Map((data ?? []).map((r) => [`${r.topic}|${r.platform}|${r.region}`, Date.parse(r.fetched_at)]));
}

/** The lists a visitor sees: TikTok for their country, Instagram and YouTube in their language. */
const visitorKeys = (country: string, lang: string): ListKey[] => TREND_TOPICS.flatMap((topic) => [
  { topic, platform: "tiktok" as const, region: country },
  { topic, platform: "instagram" as const, region: lang },
  { topic, platform: "youtube" as const, region: lang },
]);

/** Cron: refresh the US TikTok and English Instagram/YouTube lists once they're TRENDING_REFRESH_DAYS old. */
export async function refreshTrending(budgetMs: number) {
  if (!fetchingOn()) return { off: "TRENDING_FETCH is not on: serving stored lists, spending no credits" };
  const times = await listTimes();
  const due = visitorKeys(DEFAULT_REGION, DEFAULT_LANG).filter((k) => Date.now() - (times.get(keyOf(k)) ?? 0) > REFRESH_MS);
  if (!due.length) return { due: 0 };
  return { due: due.length, lists: await refreshMany(due, budgetMs) };
}

/** Lists this visitor needs that were never fetched or are due (run after the response, see /api/trending). */
export async function dueForVisitor(country: string, lang: string) {
  if (!fetchingOn()) return [];
  const times = await listTimes();
  return visitorKeys(country, lang).filter((k) => Date.now() - (times.get(keyOf(k)) ?? 0) > REFRESH_MS && !inflight.has(keyOf(k)));
}
export const refreshKeys = (keys: ListKey[]) => refreshMany(keys);

type PickRow = {
  id: string; topic: TrendTopic; platform: Platform; region: string; rank: number; url: string; author: string | null;
  caption: string | null; thumbnail: string | null; views: number | null; published_at: string | null; fetched_at: string;
};

/**
 * Every pick this visitor would see, per topic and platform: their country's TikToks and their language's Instagram and
 * YouTube lists, each falling back to US / English while it's missing or too short.
 */
async function picksFor(country: string, lang: string, topic?: TrendTopic) {
  let q = db.from("trending_picks").select("*").in("region", [...new Set([country, DEFAULT_REGION, lang, DEFAULT_LANG])]).order("rank");
  if (topic) q = q.eq("topic", topic);
  const { data } = await q;
  const rows = (data ?? []) as PickRow[];
  const out: PickRow[] = [];
  const shown = new Map<string, string>(); // `${topic}|${platform}` → the region whose list is shown
  for (const t of TREND_TOPICS) {
    for (const p of PLATFORMS) {
      const [mine, fallback] = p === "tiktok" ? [country, DEFAULT_REGION] : [lang, DEFAULT_LANG];
      const local = rows.filter((r) => r.topic === t && r.platform === p && r.region === mine);
      const use = local.length >= MIN_LOCAL || mine === fallback ? local : rows.filter((r) => r.topic === t && r.platform === p && r.region === fallback);
      if (use.length) shown.set(`${t}|${p}`, use[0].region);
      out.push(...use);
    }
  }
  return { rows: out, shown };
}

/** When each topic's current lists started: a purchase after this opens them until the next refresh. */
async function editions() {
  const { data } = await db.from("trending_lists").select("topic,platform,region,fetched_at").in("region", [DEFAULT_REGION, DEFAULT_LANG]);
  const m = new Map<string, number>();
  for (const r of data ?? []) m.set(r.topic, Math.max(m.get(r.topic) ?? 0, Date.parse(r.fetched_at)));
  return m;
}

/** Topics this wallet has open right now. */
export async function ownedTopics(buyer: string | null): Promise<Set<TrendTopic>> {
  if (!buyer) return new Set();
  const [{ data }, ed] = await Promise.all([
    db.from("trending_unlocks").select("topic,created_at").eq("buyer", buyer).gte("created_at", new Date(Date.now() - REFRESH_MS * 2).toISOString()),
    editions(),
  ]);
  return new Set((data ?? []).filter((u) => Date.parse(u.created_at) >= (ed.get(u.topic) ?? 0)).map((u) => u.topic as TrendTopic));
}

/** What `views` counts: Instagram reels (from the reel search) carry likes, everything else plays/views. */
const metricOf = (r: PickRow) => (r.platform === "instagram" && r.url.includes("/reel/") ? "likes" : "views");
export const fullPick = (r: PickRow) => ({
  id: r.id, platform: r.platform, rank: r.rank, url: r.url, author: r.author, caption: r.caption, thumbnail: r.thumbnail,
  views: r.views, metric: metricOf(r), published_at: r.published_at, region: r.region,
});
/** A locked pick shows nothing searchable: platform, rank, views and a 24px blur. */
export const lockedPick = (r: PickRow) => ({
  id: r.id, platform: r.platform, rank: r.rank, views: r.views, metric: metricOf(r), blur: `/api/trending/blur/${r.id}`,
});

/** Discover: every topic's lists for this visitor, open where they bought them, locked otherwise. */
export async function trendingOverview(country: string, lang: string, buyer: string | null) {
  const [{ rows, shown }, owned] = await Promise.all([picksFor(country, lang), ownedTopics(buyer)]);
  return {
    country, lang, price_usdc: TRENDING_PRICE, referrer_pct: TRENDING_REFERRER_PCT, refresh_days: TRENDING_REFRESH_DAYS,
    topics: TREND_TOPICS.map((topic) => {
      const mine = rows.filter((r) => r.topic === topic);
      const open = owned.has(topic);
      return {
        topic, owned: open, count: mine.length,
        /** Whose list each platform shows: a country (TikTok) or a language (Instagram, YouTube). */
        sources: Object.fromEntries(PLATFORMS.map((p) => [p, shown.get(`${topic}|${p}`) ?? null])) as Record<Platform, string | null>,
        lists: Object.fromEntries(PLATFORMS.map((p) => {
          const list = mine.filter((r) => r.platform === p);
          return [p, open ? list.map(fullPick) : list.map(lockedPick)];
        })) as Record<Platform, (ReturnType<typeof fullPick> | ReturnType<typeof lockedPick>)[]>,
      };
    }),
  };
}

/** What one unlock delivers. */
export async function topicPicks(topic: TrendTopic, country: string, lang: string) {
  const { rows } = await picksFor(country, lang, topic);
  return Object.fromEntries(PLATFORMS.map((p) => [p, rows.filter((r) => r.platform === p).map(fullPick)]));
}
export const countPicks = async (topic: TrendTopic, country: string, lang: string) => (await picksFor(country, lang, topic)).rows.length;

// ── Revenue: Humbral 85%, the sharer 15%. x402 pays the settlement wallet; one transaction sends the shares on. ──

const USDC = address(USDC_DEVNET);
const LEASE_MS = 3 * 60_000;
const usd = (u: bigint) => Number(u) / 1e6;
const units = (v: number | string | null) => BigInt(Math.round(Number(v ?? 0) * 1e6));
const ata = async (owner: Address) => (await findAssociatedTokenPda({ owner, mint: USDC, tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0];

export async function recordTrendingSale(s: {
  topic: TrendTopic; region: string; buyer: string | null; kind: "human" | "agent"; paymentTx: string; price: number; referrer: string | null;
}) {
  const total = units(s.price);
  const referrer = s.referrer ? (total * BigInt(TRENDING_REFERRER_PCT)) / 100n : 0n;
  const { error } = await db.from("trending_unlocks").insert({
    topic: s.topic, region: s.region, buyer: s.buyer, kind: s.kind, amount_usdc: s.price, payment_tx: s.paymentTx,
    referrer: s.referrer, referrer_usdc: usd(referrer), platform_usdc: usd(total - referrer),
  });
  if (error) {
    if (error.code === "23505") return; // already recorded
    throw error;
  }
  return payOutTrending(s.paymentTx);
}

async function landed(sig: string) {
  const { value } = await rpc.getSignatureStatuses([sig as Signature], { searchTransactionHistory: true }).send();
  const st = value[0];
  return !!st && !st.err && st.confirmationStatus !== "processed";
}

/** Send one sale's shares on. Idempotent: leased, and a saved signature is checked on-chain before any resend. */
export async function payOutTrending(paymentTx: string) {
  const mark = (patch: Record<string, unknown>) => db.from("trending_unlocks").update(patch).eq("payment_tx", paymentTx);
  const { data } = await db.from("trending_unlocks").update({ payout_at: new Date().toISOString() })
    .eq("payment_tx", paymentTx).in("payout_status", ["pending", "failed"])
    .or(`payout_at.is.null,payout_at.lt.${new Date(Date.now() - LEASE_MS).toISOString()}`)
    .select("referrer,referrer_usdc,platform_usdc,payout_tx").maybeSingle();
  if (!data) return null;
  if (data.payout_tx && (await landed(data.payout_tx))) return mark({ payout_status: "paid", payout_error: null });

  const signer = await attestor();
  const legs = new Map<string, bigint>();
  const add = (w: string | null, amt: number) => { if (w && w !== signer.address && units(amt) > 0n) legs.set(w, (legs.get(w) ?? 0n) + units(amt)); };
  add(data.referrer, data.referrer_usdc);
  add(await platformWallet(), data.platform_usdc); // unset PLATFORM_WALLET: Humbral's share stays in the settlement wallet
  if (!legs.size) return mark({ payout_status: "paid" });

  const source = await ata(signer.address);
  const ixs: Instruction[] = [];
  for (const [w, amount] of legs) {
    const owner = address(w);
    const destination = await ata(owner);
    ixs.push(getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: destination, owner, mint: USDC }));
    ixs.push(getTransferCheckedInstruction({ source, mint: USDC, destination, authority: signer, amount, decimals: 6 }));
  }
  const { tx, signature } = await signAttestorTx(ixs, signer);
  await mark({ payout_tx: signature });
  try {
    await sendSignedTx(tx);
    return mark({ payout_status: "paid", payout_error: null });
  } catch (e) {
    await mark({ payout_status: "failed", payout_error: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
    throw e;
  }
}

/** Cron: retry trending payouts that didn't confirm. */
export async function retryTrendingPayouts(limit = 20) {
  const { data } = await db.from("trending_unlocks").select("payment_tx").in("payout_status", ["pending", "failed"])
    .lt("created_at", new Date(Date.now() - LEASE_MS).toISOString()).order("created_at").limit(limit);
  const out = [];
  for (const { payment_tx } of data ?? []) {
    try {
      await payOutTrending(payment_tx);
      out.push({ payment: payment_tx, ok: true });
    } catch (e) {
      out.push({ payment: payment_tx, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
