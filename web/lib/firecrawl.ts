// Firecrawl: Alexandria social imports, structured scrape for shared web links, Agent fallback, Monitor (lib/monitor.ts).
import "server-only";
import Firecrawl from "@mendable/firecrawl-js";
import { TOPICS, type Topic } from "./topics";

const API = "https://api.firecrawl.dev/v2";
const key = () => {
  const k = process.env.FIRECRAWL_API_KEY;
  if (!k) throw new Error("FIRECRAWL_API_KEY missing");
  return k;
};

let client: Firecrawl | undefined;
/** SDK client for the async APIs (Agent, Monitor). Plain scrapes use the thin `post` below. */
export const firecrawl = () => (client ??= new Firecrawl({ apiKey: key() }));

/** What we want from any shared web page: shared by the scrape, the Agent fallback and the Monitor. */
export const LINK_PROMPT = "Classify this content into exactly one topic and summarize it in one neutral sentence. Give its title.";
export const LINK_SCHEMA = {
  type: "object",
  properties: { title: { type: "string" }, topic: { type: "string", enum: [...TOPICS] }, summary: { type: "string" } },
  required: ["title", "topic", "summary"],
};
type LinkJson = { title?: string; topic?: string; summary?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** POST to Firecrawl. On 429 (plan rate limit) waits Retry-After (or 2s, 4s, 8s) and retries, up to 3 times. */
async function post<T>(path: string, body: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(API + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", "x-request-id": crypto.randomUUID() },
      body: JSON.stringify(body),
    });
    if (r.status === 429 && attempt < 3) {
      const wait = Number(r.headers.get("retry-after"));
      await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 20) * 1000 : 2000 * 2 ** attempt);
      continue;
    }
    const j = await r.json().catch(() => ({}));
    if (!j.success) throw new Error(`firecrawl ${path}: ${j.code ?? r.status} ${j.error ?? ""}`);
    return j.data as T;
  }
}

/** Call one Alexandria tool and return its provider payload. */
export async function alexandria<T = any>(provider: string, capability: string, options: Record<string, unknown>): Promise<T> {
  const d = await post<{ alexandria: { data: T; error?: unknown }[] }>("/scrape", { alexandria: { provider, capability, options } });
  const res = d.alexandria?.[0];
  if (!res || res.error) throw new Error(`alexandria ${capability}: ${JSON.stringify(res?.error)}`);
  return res.data;
}

export type RawItem = {
  platform: "x" | "tiktok" | "instagram" | "youtube" | "web";
  externalId: string;
  url: string;
  author: string;
  text: string;
  thumbnail?: string;
  postedAt?: string;
  views?: number;
  likes?: number;
};

/** Browsers can't render TikTok's HEIC covers: prefer the JPEG variant in a url_list. */
export const jpeg = (list?: string[]) => list?.find((u) => /\.jpe?g(\?|$)/i.test(u.split("?")[0]) || u.includes(".jpeg")) ?? list?.find((u) => !u.includes(".heic")) ?? list?.[0];

export const iso = (unix?: number) => (unix ? new Date(unix * 1000).toISOString() : undefined);

/**
 * A creator's own public posts — the "Creations" section. `meta.avatar` is filled with the account's profile picture
 * when the feed carries it (TikTok, X, Instagram), so syncing keeps it fresh without hosting any image.
 */
export async function importCreations(platform: RawItem["platform"], handle: string, meta: { avatar?: string } = {}): Promise<RawItem[]> {
  switch (platform) {
    case "tiktok": {
      const d = await alexandria("scrapecreators", "tiktok/user-videos", { handle });
      const a = (d.aweme_list ?? []).map((v: any) => v.author).find((x: any) => x?.unique_id?.toLowerCase() === handle.toLowerCase());
      meta.avatar = jpeg(a?.avatar_300x300?.url_list) ?? jpeg(a?.avatar_medium?.url_list) ?? jpeg(a?.avatar_thumb?.url_list);
      return (d.aweme_list ?? []).map((v: any) => ({
        platform, externalId: v.aweme_id, url: `https://www.tiktok.com/@${handle}/video/${v.aweme_id}`,
        author: handle, text: v.desc ?? "", thumbnail: jpeg(v.video?.cover?.url_list) ?? jpeg(v.video?.origin_cover?.url_list), postedAt: iso(v.create_time),
        views: v.statistics?.play_count, likes: v.statistics?.digg_count,
      }));
    }
    case "x": {
      const d = await alexandria("scrapecreators", "x/user-posts", { handle });
      const u = (d.tweets ?? []).map((t: any) => t.core?.user_results?.result)
        .find((r: any) => (r?.legacy?.screen_name ?? r?.core?.screen_name)?.toLowerCase() === handle.toLowerCase());
      const pic: string | undefined = u?.legacy?.profile_image_url_https ?? u?.avatar?.image_url;
      meta.avatar = pic?.replace("_normal.", "_400x400.");
      return (d.tweets ?? []).map((t: any) => ({
        platform, externalId: t.rest_id, url: `https://x.com/${handle}/status/${t.rest_id}`, author: handle,
        text: t.legacy?.full_text ?? "", postedAt: t.legacy?.created_at ? new Date(t.legacy.created_at).toISOString() : undefined,
        views: Number(t.views?.count) || undefined, likes: t.legacy?.favorite_count,
      }));
    }
    case "youtube": {
      const d = await alexandria("scrapecreators", "youtube/channel-videos", { handle });
      return (d.videos ?? []).map((v: any) => ({
        platform, externalId: v.id, url: v.url, author: handle, text: `${v.title}\n${v.description ?? ""}`,
        thumbnail: v.thumbnail, views: v.viewCountInt,
      }));
    }
    case "instagram": {
      const d = await alexandria("scrapecreators", "instagram/user-posts", { handle });
      meta.avatar = d.items?.[0]?.user?.profile_pic_url ?? d.items?.[0]?.owner?.profile_pic_url;
      return (d.items ?? []).map((p: any) => ({
        platform, externalId: p.code, url: `https://www.instagram.com/p/${p.code}/`, author: handle,
        text: p.caption?.text ?? "", thumbnail: p.image_versions2?.candidates?.[0]?.url, postedAt: iso(p.taken_at),
        views: p.play_count ?? undefined, likes: p.like_count,
      }));
    }
    default:
      return [];
  }
}

/**
 * Agent fallback: when a plain scrape can't read a page (blocked, JS-heavy, login wall, empty JSON), Firecrawl's Agent
 * navigates it like a person would. Constrained to this one URL and capped in credits and time.
 */
async function agentRead(url: string): Promise<LinkJson | null> {
  try {
    const r = await firecrawl().agent({
      urls: [url],
      strictConstrainToURLs: true,
      prompt: `Open ${url}. ${LINK_PROMPT} If the page is a social post or video, describe the post itself, not the site.`,
      schema: LINK_SCHEMA,
      effort: "low",
      maxCredits: Number(process.env.FIRECRAWL_AGENT_MAX_CREDITS ?? 100),
      timeout: 35,
      pollInterval: 2,
    });
    if (r.status !== "completed") return null;
    return (r.data ?? null) as LinkJson | null;
  } catch (e) {
    console.error("firecrawl agent fallback", url, e);
    return null;
  }
}

/** A curator shares any link (iPhone Shortcut / paste): Firecrawl scrapes + classifies in one call, Agent if that fails. */
export async function scrapeLink(url: string): Promise<{ title: string; text: string; topic: Topic; summary: string; thumbnail?: string; via: "scrape" | "agent" | "none" }> {
  let j: LinkJson = {};
  type Meta = { title?: string; ogImage?: string; "og:title"?: string; "og:image"?: string };
  let m: Meta = {};
  try {
    const d = await post<{ json?: LinkJson; metadata?: Meta }>("/scrape",{ url, formats: [{ type: "json", prompt: LINK_PROMPT, schema: LINK_SCHEMA }] });
    j = d.json ?? {};
    m = d.metadata ?? {};
  } catch (e) {
    console.error("firecrawl scrape", url, e);
  }
  let via: "scrape" | "agent" | "none" = j.title && j.summary ? "scrape" : "none";
  if (via === "none") {
    const a = await agentRead(url);
    if (a?.title || a?.summary) { j = { ...j, ...a }; via = "agent"; }
  }
  const topic = (TOPICS as readonly string[]).includes(j.topic ?? "") ? (j.topic as Topic) : "other";
  return {
    title: j.title || m.title || m["og:title"] || url,
    text: j.summary ?? "",
    topic,
    summary: j.summary ?? "",
    thumbnail: m["og:image"] ?? m.ogImage,
    via,
  };
}

/**
 * Read a page live (maxAge 0 skips Firecrawl's cache) and return only its metadata. For YouTube, Instagram and X
 * profiles, `description` is the bio: this is how handle proofs see a bio seconds after it's saved.
 */
export async function freshMeta(url: string): Promise<Record<string, unknown>> {
  const d = await post<{ metadata?: Record<string, unknown> }>("/scrape", { url, formats: ["markdown"], maxAge: 0 });
  return d.metadata ?? {};
}

/** Pull every social/web URL out of a platform data export (TikTok/X/Instagram JSON, HTML or txt). */
export function urlsFromExport(text: string): string[] {
  const re = /https?:\/\/(?:www\.|m\.|vm\.)?(?:tiktok(?:v)?\.com|x\.com|twitter\.com|instagram\.com|youtube\.com|youtu\.be)\/[^\s"'<>\\)]+/gi;
  const seen = new Set<string>();
  for (const m of text.matchAll(re)) seen.add(m[0].replace(/[.,]+$/, ""));
  return [...seen];
}

export function platformOf(url: string): RawItem["platform"] {
  const h = new URL(url).hostname.replace(/^(www|m|vm)\./, "");
  if (h.endsWith("tiktok.com")) return "tiktok";
  if (h === "x.com" || h === "twitter.com") return "x";
  if (h === "instagram.com") return "instagram";
  if (h === "youtube.com" || h === "youtu.be") return "youtube";
  return "web";
}

/** Look up one shared/liked social post through Alexandria (2 credits). Web links go through scrapeLink. */
export async function lookupPost(url: string, opts: { fullText?: boolean } = {}): Promise<RawItem | null> {
  const platform = platformOf(url);
  try {
    if (platform === "tiktok") {
      const v = (await alexandria("scrapecreators", "tiktok/video", { url })).aweme_detail;
      if (!v) return null;
      return { platform, externalId: v.aweme_id, url, author: v.author?.unique_id ?? "", text: v.desc ?? "",
        thumbnail: jpeg(v.video?.cover?.url_list) ?? jpeg(v.video?.origin_cover?.url_list), postedAt: iso(v.create_time), views: v.statistics?.play_count, likes: v.statistics?.digg_count };
    }
    if (platform === "x") {
      const t = await alexandria("scrapecreators", "x/post", { url });
      return { platform, externalId: t.rest_id ?? url, url, author: t.core?.user_results?.result?.core?.screen_name ?? "",
        text: t.legacy?.full_text ?? "", postedAt: t.legacy?.created_at ? new Date(t.legacy.created_at).toISOString() : undefined,
        views: Number(t.views?.count) || undefined, likes: t.legacy?.favorite_count };
    }
    if (platform === "youtube") {
      const v = await alexandria("scrapecreators", "youtube/video", { url });
      return { platform, externalId: v.id, url, author: v.channel?.handle ?? "", text: `${v.title}\n${opts.fullText ? v.description ?? "" : (v.description ?? "").slice(0, 400)}`,
        thumbnail: v.thumbnail, postedAt: v.publishDate ?? undefined, views: Number(v.viewCountInt) || undefined };
    }
    if (platform === "instagram") {
      const m = (await alexandria("scrapecreators", "instagram/post", { url })).data?.xdt_shortcode_media;
      if (!m) return null;
      return { platform, externalId: m.shortcode, url, author: m.owner?.username ?? "",
        text: m.edge_media_to_caption?.edges?.[0]?.node?.text ?? "", thumbnail: m.display_url, postedAt: iso(m.taken_at_timestamp),
        views: m.video_view_count ?? undefined };
    }
  } catch (e) {
    console.error("lookupPost", url, e);
  }
  return null;
}
