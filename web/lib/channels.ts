import "server-only";
import { db, type ItemRow } from "./db";
import { TOPICS } from "./topics";

export type Curator = { wallet: string; name: string; bio: string; price_usdc: number; free_after_days: number; proof_kind: number };

export async function getCurator(wallet: string) {
  const { data } = await db.from("curators").select("wallet,name,bio,price_usdc,free_after_days,proof_kind").eq("wallet", wallet).maybeSingle();
  return data as Curator | null;
}

export const publicItem = (i: ItemRow) => ({
  id: i.id, section: i.section, platform: i.platform, url: i.url, author: i.author, title: i.title, summary: i.summary,
  note: i.note, thumbnail: i.thumbnail, topic: i.topic, deep_cut: i.deep_cut, views_at_import: i.views_at_import,
  posted_at: i.posted_at, imported_at: i.imported_at, sealed: i.batch_index !== null,
});

/** Time-decay paywall: items older than free_after_days are free; fresher ones are locked previews. */
export async function channelOverview(c: Curator) {
  const { data } = await db.from("items").select("*").eq("curator_wallet", c.wallet).order("imported_at", { ascending: false }).limit(500);
  const items = (data ?? []) as ItemRow[];
  const cutoff = Date.now() - c.free_after_days * 86_400_000;
  const channels = TOPICS.map((topic) => {
    const t = items.filter((i) => i.topic === topic);
    const fresh = t.filter((i) => new Date(i.imported_at).getTime() >= cutoff);
    const free = t.filter((i) => new Date(i.imported_at).getTime() < cutoff);
    return {
      topic,
      total: t.length,
      fresh_count: fresh.length,
      slice_count: t.filter((i) => i.section === "slice").length,
      creation_count: t.filter((i) => i.section === "creation").length,
      locked: fresh.slice(0, 6).map((i) => ({
        id: i.id, platform: i.platform, section: i.section, thumbnail: i.thumbnail, teaser: (i.title ?? "").slice(0, 24) + "…",
      })),
      free: free.slice(0, 20).map(publicItem),
    };
  }).filter((ch) => ch.total > 0);
  return { curator: c, channels, price_usdc: Number(c.price_usdc) };
}

export async function channelItems(wallet: string, topic: string) {
  const { data } = await db.from("items").select("*").eq("curator_wallet", wallet).eq("topic", topic).order("imported_at", { ascending: false }).limit(100);
  return ((data ?? []) as ItemRow[]).map(publicItem);
}
