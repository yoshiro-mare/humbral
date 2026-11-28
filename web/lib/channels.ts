import "server-only";
import { db, type ItemRow } from "./db";
import { TOPICS, type Topic } from "./topics";
import { avatarsFor } from "./handles";
import { passPrice } from "./pricing";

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
 * A locked pick, as anyone who hasn't paid sees it: where it's from and when it was picked. No title, author, note,
 * URL or thumbnail URL (a YouTube thumbnail URL contains the video ID). The only image is the 24px blur.
 */
export const lockedItem = (i: ItemRow) => ({
  id: i.id, platform: i.platform, section: i.section, topic: i.topic, picked_at: i.imported_at, deep_cut: i.deep_cut,
  blur: `/api/blur/${i.id}`,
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
      locked: fresh.slice(0, 12).map(lockedItem),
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

type Person = { wallet: string; name: string; avatar: string | null; price_usdc: number; free_after_days: number };

/** Everyone's slice picks in one topic (newest first), with who picked each. Shared by the free view and the paid pass. */
async function topicSlice(topic: Topic) {
  const { data } = await db.from("items").select("*").eq("topic", topic).eq("section", "slice")
    .order("imported_at", { ascending: false }).limit(400);
  const items = (data ?? []) as ItemRow[];
  const wallets = [...new Set(items.map((i) => i.curator_wallet))];
  const [{ data: cs }, avatars] = await Promise.all([
    wallets.length ? db.from("curators").select("wallet,name,price_usdc,free_after_days").in("wallet", wallets) : Promise.resolve({ data: [] }),
    avatarsFor(wallets),
  ]);
  const people = new Map<string, Person>(
    ((cs ?? []) as Omit<Person, "avatar">[]).map((c) => [c.wallet, { ...c, avatar: avatars.get(c.wallet) ?? null }]),
  );
  const known = items.filter((i) => people.has(i.curator_wallet));
  const fresh = known.filter((i) => isLocked(i, people.get(i.curator_wallet)!.free_after_days));
  const older = known.filter((i) => !fresh.includes(i));
  return { people, fresh, older };
}

const who = (p: Person) => ({ wallet: p.wallet, name: p.name, avatar: p.avatar });

/** What curators themselves posted in a topic: already public on their platforms, so always free. One each in turn. */
async function topicCreations(topic: Topic) {
  const { data } = await db.from("items").select("*").eq("topic", topic).eq("section", "creation")
    .order("posted_at", { ascending: false, nullsFirst: false }).limit(200);
  const items = (data ?? []) as ItemRow[];
  const wallets = [...new Set(items.map((i) => i.curator_wallet))];
  if (!wallets.length) return [];
  const [{ data: cs }, avatars] = await Promise.all([db.from("curators").select("wallet,name").in("wallet", wallets), avatarsFor(wallets)]);
  const names = new Map((cs ?? []).map((c) => [c.wallet as string, c.name as string]));
  const queues = wallets.filter((w) => names.has(w)).map((w) => items.filter((i) => i.curator_wallet === w));
  const out: ItemRow[] = [];
  for (let n = 0; out.length < 24 && queues.some((q) => n < q.length); n++) for (const q of queues) if (q[n] && out.length < 24) out.push(q[n]);
  return out.map((i) => ({ ...publicItem(i), curator: { wallet: i.curator_wallet, name: names.get(i.curator_wallet)!, avatar: avatars.get(i.curator_wallet) ?? null } }));
}

/**
 * Discover → a topic: this week's picks from every curator (as mystery cards), older picks free, the people behind
 * them, and the topic pass that unlocks all the fresh ones at once.
 */
export async function topicOverview(topic: Topic) {
  const [{ people, fresh, older }, made] = await Promise.all([topicSlice(topic), topicCreations(topic)]);
  const byCurator = new Map<string, number>();
  for (const i of fresh) byCurator.set(i.curator_wallet, (byCurator.get(i.curator_wallet) ?? 0) + 1);
  const curators = [...people.values()].map((p) => ({
    ...who(p), price_usdc: Number(p.price_usdc),
    fresh: byCurator.get(p.wallet) ?? 0,
    total: fresh.filter((i) => i.curator_wallet === p.wallet).length + older.filter((i) => i.curator_wallet === p.wallet).length,
  })).sort((a, b) => b.fresh - a.fresh || b.total - a.total);
  return {
    topic,
    fresh: fresh.slice(0, 48).map((i) => ({ ...lockedItem(i), curator: who(people.get(i.curator_wallet)!) })),
    free: older.slice(0, 48).map((i) => ({ ...publicItem(i), curator: who(people.get(i.curator_wallet)!) })),
    made,
    curators,
    pass: { price_usdc: passPrice([...byCurator.keys()].map((w) => Number(people.get(w)!.price_usdc))), curators: byCurator.size, picks: fresh.length },
  };
}

/** What a topic pass returns and who gets paid: every fresh pick in the topic, and each included curator's own price. */
export async function topicPassItems(topic: Topic) {
  const { people, fresh } = await topicSlice(topic);
  const prices = new Map<string, number>();
  for (const i of fresh) prices.set(i.curator_wallet, Number(people.get(i.curator_wallet)!.price_usdc));
  return {
    items: fresh.map((i) => ({ ...publicItem(i), curator: who(people.get(i.curator_wallet)!) })),
    prices,
    price: passPrice([...prices.values()]),
  };
}
