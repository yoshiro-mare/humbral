// Turn raw posts/links into classified, stored items for a curator.
import "server-only";
import { db } from "./db";
import { classifyTexts, ruleTopic, type Topic } from "./topics";
import { lookupPost, platformOf, scrapeLink, type RawItem } from "./firecrawl";
import { leafHash } from "./merkle";

type Section = "slice" | "creation";
const CONCURRENCY = Number(process.env.FIRECRAWL_CONCURRENCY ?? 2);

export const median = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

/**
 * Store raw social items: rules first (free), Gemini batch for the rest.
 * `authorMedian` lets a sync pass the median of the creator's whole feed, not just the new posts.
 */
export async function ingestRaw(wallet: string, section: Section, raws: RawItem[], note?: string, authorMedian?: number | null) {
  if (!raws.length) return { added: 0, topics: [] as Topic[] };
  const topics: (Topic | null)[] = raws.map((r) => ruleTopic(r.text));
  const need = raws.map((r, i) => ({ r, i })).filter(({ i }) => topics[i] === null);
  const summaries: string[] = raws.map((r) => r.text.replace(/\s+/g, " ").slice(0, 160));
  for (let k = 0; k < need.length; k += 40) {
    const chunk = need.slice(k, k + 40);
    const res = await classifyTexts(chunk.map(({ r }) => r.text || r.url));
    chunk.forEach(({ i }, j) => { topics[i] = res[j].topic; if (res[j].summary) summaries[i] = res[j].summary; });
  }
  const med = authorMedian !== undefined ? authorMedian : median(raws.map((r) => r.views ?? NaN));
  const rows = raws.map((r, i) => {
    const topic = topics[i] ?? "other";
    return {
      curator_wallet: wallet, section, platform: r.platform, external_id: r.externalId, url: r.url, author: r.author,
      title: r.text.split("\n")[0].slice(0, 140) || r.url, summary: summaries[i], note: note ?? null, thumbnail: r.thumbnail ?? null,
      topic, views_at_import: r.views ?? null, views_latest: r.views ?? null,
      author_median_views: section === "creation" ? med : null, posted_at: r.postedAt ?? null,
      item_hash: leafHash(r.url, topic, note ?? "").toString("hex"),
    };
  });
  const { error, count } = await db.from("items").upsert(rows, { onConflict: "curator_wallet,url", ignoreDuplicates: true, count: "exact" });
  if (error) throw error;
  return { added: count ?? rows.length, topics: rows.map((r) => r.topic) };
}

/** URLs from `urls` this curator already has. */
export async function existingUrls(wallet: string, urls: string[]) {
  if (!urls.length) return new Set<string>();
  const { data } = await db.from("items").select("url").eq("curator_wallet", wallet).in("url", urls);
  return new Set((data ?? []).map((r) => r.url as string));
}

/** One shared link (iPhone Shortcut / paste). Social → Alexandria lookup, otherwise Firecrawl scrape (+ Agent fallback). */
export async function ingestLink(wallet: string, url: string, note?: string) {
  if (platformOf(url) !== "web") {
    const raw = await lookupPost(url);
    if (raw) {
      const r = await ingestRaw(wallet, "slice", [raw], note);
      return { added: r.added, topic: r.topics[0], via: "alexandria" as const };
    }
  }
  const s = await scrapeLink(url);
  if (s.via === "none" && s.title === url) throw new Error("Couldn't read that link. Is it public?");
  const row = {
    curator_wallet: wallet, section: "slice", platform: platformOf(url), url, title: s.title, summary: s.summary, note: note ?? null,
    thumbnail: s.thumbnail ?? null, topic: s.topic, item_hash: leafHash(url, s.topic, note ?? "").toString("hex"),
  };
  const { error } = await db.from("items").upsert(row, { onConflict: "curator_wallet,url", ignoreDuplicates: true });
  if (error) throw error;
  return { added: 1, topic: s.topic as Topic, via: s.via };
}

/** Likes/saves from a platform data export: resolve the most recent N URLs we don't already have. */
export async function ingestExport(wallet: string, urls: string[], limit = 25) {
  const have = await existingUrls(wallet, urls.slice(0, limit * 3));
  const pick = urls.filter((u) => !have.has(u)).slice(0, limit);
  const raws: RawItem[] = [];
  for (let i = 0; i < pick.length; i += CONCURRENCY) {
    const got = await Promise.all(pick.slice(i, i + CONCURRENCY).map((u) => lookupPost(u)));
    for (const g of got) if (g) raws.push(g);
  }
  const { added } = await ingestRaw(wallet, "slice", raws);
  return { found: urls.length, added };
}
