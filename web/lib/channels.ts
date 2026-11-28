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

/**
 * What's paid is the curator's judgment, not public content. So only the slice (their picks) is ever locked, and only
 * while fresh: picks older than free_after_days are free. Their own posts ("Their content") are public on their
 * platforms already, so they're always free.
 */
export const isLocked = (i: Pick<ItemRow, "section" | "imported_at">, freeAfterDays: number) =>
  i.section === "slice" && new Date(i.imported_at).getTime() >= Date.now() - freeAfterDays * 86_400_000;

export async function channelOverview(c: Curator, { owner = false }: { owner?: boolean } = {}) {
  const { data } = await db.from("items").select("*").eq("curator_wallet", c.wallet).order("imported_at", { ascending: false }).limit(500);
  const items = (data ?? []) as ItemRow[];
  // The owner never pays for their own page: nothing is locked for them.
  const locked = (i: ItemRow) => !owner && isLocked(i, c.free_after_days);
  const channels = TOPICS.map((topic) => {
    const t = items.filter((i) => i.topic === topic);
    const fresh = t.filter(locked);
    const freeSlice = t.filter((i) => i.section === "slice" && !locked(i));
    const creations = t.filter((i) => i.section === "creation");
    return {
      topic,
      total: t.length,
      /** Fresh picks in the slice: exactly what an unlock opens. */
      fresh_count: fresh.length,
      slice_count: t.length - creations.length,
      creation_count: creations.length,
      locked: fresh.slice(0, 6).map((i) => ({
        id: i.id, platform: i.platform, section: i.section, thumbnail: i.thumbnail, teaser: (i.title ?? "").slice(0, 24) + "…",
      })),
      free: [...freeSlice.slice(0, 30), ...creations.slice(0, 30)].map(publicItem),
    };
  }).filter((ch) => ch.total > 0);
  return { curator: c, channels, price_usdc: Number(c.price_usdc) };
}

/** What an unlock returns: the curator's whole slice in this topic, in their order (fresh first). */
export async function channelItems(wallet: string, topic: string) {
  const { data } = await db.from("items").select("*").eq("curator_wallet", wallet).eq("topic", topic).eq("section", "slice")
    .order("imported_at", { ascending: false }).limit(100);
  return ((data ?? []) as ItemRow[]).map(publicItem);
}
