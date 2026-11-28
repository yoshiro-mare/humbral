// Handle proof: the curator's code must appear in the account's bio (or in one of its posts).
// Only the bio field is checked, never the whole payload. YouTube, Instagram and X bios are read live with a fresh
// Firecrawl scrape (seconds after saving). TikTok has no live read: its bio comes from Alexandria's creator feed, which
// the provider caches for hours. So a miss is saved as a pending check that Humbral re-reads on its own.
import "server-only";
import { db } from "./db";
import { alexandria, freshMeta, type RawItem } from "./firecrawl";

export type Platform = Exclude<RawItem["platform"], "web">;
export const PLATFORM_NAME: Record<Platform, string> = { x: "X", tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };

/** Pending checks stop after this long; the curator can always press Verify again. */
const PENDING_TTL_MS = 7 * 86_400_000;

/** If the URL is a profile page (not a single post), return the handle. */
export function profileHandle(url: string): string | null {
  const u = new URL(url);
  const parts = u.pathname.split("/").filter(Boolean);
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (host.endsWith("tiktok.com")) return parts.length === 1 && parts[0].startsWith("@") ? parts[0].slice(1) : null;
  if (host === "x.com" || host === "twitter.com") return parts.length === 1 ? parts[0] : null;
  if (host === "instagram.com") return parts.length === 1 && !["p", "reel", "reels", "stories"].includes(parts[0]) ? parts[0] : null;
  if (host === "youtube.com") return parts.length >= 1 && parts[0].startsWith("@") && ["about", "featured", "videos", "shorts", "streams", undefined].includes(parts[1]) ? parts[0].slice(1) : null;
  return null;
}

const str = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : null);

/** The account's bio as the platform shows it to us right now (TikTok: as of Alexandria's cached feed). */
export async function readBio(platform: Platform, handle: string): Promise<string | null> {
  return (await readProfile(platform, handle)).bio;
}

/** Bio plus profile picture, from the same single read. */
export async function readProfile(platform: Platform, handle: string): Promise<{ bio: string | null; avatar: string | null }> {
  const h = handle.toLowerCase();
  if (platform === "tiktok") {
    const meta: { avatar?: string } = {};
    const d = await alexandria("scrapecreators", "tiktok/user-videos", { handle });
    const author = (d.aweme_list ?? []).map((v: { author?: { unique_id?: string; signature?: string } }) => v.author)
      .find((a: { unique_id?: string } | undefined) => a?.unique_id?.toLowerCase() === h) as
      { signature?: string; avatar_300x300?: { url_list?: string[] }; avatar_thumb?: { url_list?: string[] } } | undefined;
    const pics = author?.avatar_300x300?.url_list ?? author?.avatar_thumb?.url_list ?? [];
    meta.avatar = pics.find((u) => !u.includes(".heic")) ?? pics[0];
    return { bio: author?.signature ?? null, avatar: meta.avatar ?? null };
  }
  const url = platform === "youtube" ? `https://www.youtube.com/@${handle}/about`
    : platform === "instagram" ? `https://www.instagram.com/${handle}/` : `https://x.com/${handle}`;
  let avatar: string | null = null;
  try {
    const m = await freshMeta(url);
    // On a profile page the share image is the account's picture (YouTube channel avatar, X/Instagram profile photo).
    avatar = str(m["og:image"]) ?? str(m.ogImage);
    const bio = str(m.description) ?? str(m["og:description"]) ?? str(m.ogDescription);
    if (bio) return { bio, avatar };
  } catch (e) {
    console.error("readBio fresh", platform, handle, e);
  }
  if (platform === "x") {
    // Fallback: the bio on the account's own posts in the Alexandria feed (may lag).
    const d = await alexandria("scrapecreators", "x/user-posts", { handle });
    for (const t of d.tweets ?? []) {
      const u = t.core?.user_results?.result?.legacy;
      if (u?.screen_name?.toLowerCase() === h && typeof u.description === "string") {
        return { bio: u.description, avatar: avatar ?? u.profile_image_url_https?.replace("_normal.", "_400x400.") ?? null };
      }
    }
  }
  return { bio: null, avatar };
}

export const hasCode = (text: string | null | undefined, code: string) => !!text && text.toLowerCase().includes(code.toLowerCase());

/** Record a check. Never downgrades a verified row (callers only save misses for unverified handles). */
export async function saveCheck(wallet: string, platform: Platform, handle: string, code: string, verified: boolean, bio: string | null, avatar?: string | null) {
  const row: Record<string, unknown> = {
    curator_wallet: wallet, platform, handle, verify_code: code, verified, checked_at: new Date().toISOString(), seen_bio: bio?.slice(0, 500) ?? null,
  };
  if (avatar) row.avatar_url = avatar;
  const { error } = await db.from("handles").upsert(row, { onConflict: "platform,handle" });
  if (error) throw error;
}

/** Which verified account's picture represents a curator: stable CDNs first (X, YouTube), expiring ones last. */
const AVATAR_ORDER: Platform[] = ["x", "youtube", "instagram", "tiktok"];
export async function avatarsFor(wallets: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!wallets.length) return out;
  const { data, error } = await db.from("handles").select("curator_wallet,platform,avatar_url")
    .in("curator_wallet", wallets).eq("verified", true).not("avatar_url", "is", null);
  if (error) return out; // before the 2026-11-discover migration
  const rows = (data ?? []) as { curator_wallet: string; platform: Platform; avatar_url: string }[];
  rows.sort((a, b) => AVATAR_ORDER.indexOf(a.platform) - AVATAR_ORDER.indexOf(b.platform));
  for (const r of rows) if (!out.has(r.curator_wallet)) out.set(r.curator_wallet, r.avatar_url);
  return out;
}

/** What to tell the curator when the code isn't in the bio we read. */
export function missMessage(platform: Platform, handle: string, code: string, bio: string | null) {
  const seen = bio ? ` The bio we see: “${bio.length > 160 ? bio.slice(0, 160) + "…" : bio}”` : "";
  if (platform === "tiktok") {
    return `TikTok can take a few hours to show us a bio change, so we'll keep checking @${handle} on our own. You can close this page.${seen}` +
      ` Want it now? Paste the link to one of your TikToks with ${code} in its caption.`;
  }
  if (!bio) return `We couldn't read @${handle}'s ${PLATFORM_NAME[platform]} bio just now. We'll keep checking on our own, or press Verify again in a minute.`;
  return `We just read @${handle}'s ${PLATFORM_NAME[platform]} bio and ${code} isn't in it yet.${seen} Save the bio with the code and press Verify again. We'll also keep checking on our own.`;
}

type Pending = { curator_wallet: string; platform: Platform; handle: string; verify_code: string };

/**
 * Re-read pending handles (oldest check first). Used by the daily cron (all curators) and when a curator opens Curate
 * (their own, at most every `minAgeMs`). A hit becomes verified with no action from the curator; its link_handle goes
 * on-chain with their next seal.
 */
export async function recheckPending(opts: { wallet?: string; minAgeMs?: number; limit?: number } = {}) {
  let q = db.from("handles").select("curator_wallet,platform,handle,verify_code")
    .eq("verified", false).not("verify_code", "is", null)
    .gt("created_at", new Date(Date.now() - PENDING_TTL_MS).toISOString())
    .order("checked_at", { ascending: true, nullsFirst: true }).limit(opts.limit ?? 50);
  if (opts.wallet) q = q.eq("curator_wallet", opts.wallet);
  if (opts.minAgeMs) q = q.lt("checked_at", new Date(Date.now() - opts.minAgeMs).toISOString());
  const { data, error } = await q;
  if (error) throw error;
  const results = [];
  for (const h of (data ?? []) as Pending[]) {
    try {
      const { bio, avatar } = await readProfile(h.platform, h.handle);
      const verified = hasCode(bio, h.verify_code);
      await db.from("handles").update({ verified, checked_at: new Date().toISOString(), seen_bio: bio?.slice(0, 500) ?? null, ...(avatar ? { avatar_url: avatar } : {}) })
        .eq("platform", h.platform).eq("handle", h.handle).eq("curator_wallet", h.curator_wallet).eq("verified", false);
      results.push({ platform: h.platform, handle: h.handle, verified });
    } catch (e) {
      results.push({ platform: h.platform, handle: h.handle, verified: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
