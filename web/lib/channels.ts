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
 * What's paid is the curator's judgment, not public content. So their picks (the slice) are always locked, however old,
 * until someone pays. Their own posts ("Their content") are public on their platforms already, so they're always free.
 */
export const isLocked = (i: Pick<ItemRow, "section">) => i.section === "slice";

/** What a buyer has paid for: per curator + topic, the moment of their latest unlock (profile unlock or topic pass). */
export type Owned = Map<string, number>;
const ownKey = (curator: string, topic: string) => `${curator}|${topic}`;

export async function ownedBy(buyer: string | null | undefined): Promise<Owned> {
  const owned: Owned = new Map();
  if (!buyer) return owned;
  const { data } = await db.from("unlocks").select("curator_wallet,topic,created_at").eq("buyer", buyer).limit(2000);
  for (const r of data ?? []) {
    const k = ownKey(r.curator_wallet, r.topic), t = new Date(r.created_at).getTime();
    if (t > (owned.get(k) ?? 0)) owned.set(k, t);
  }
  return owned;
}

/**
 * An unlock opens everything the curator had picked in that topic when it was paid for, and it stays open. Picks they
 * add afterwards are locked again until the next unlock.
 */
export const owns = (owned: Owned, i: Pick<ItemRow, "curator_wallet" | "topic" | "imported_at">) =>
  new Date(i.imported_at).getTime() <= (owned.get(ownKey(i.curator_wallet, i.topic)) ?? 0);

/** Who's looking: the curator revealing their own page sees everything; a signed-in buyer sees what they paid for. */
export async function channelOverview(c: Curator, { owner = false, buyer = null }: { owner?: boolean; buyer?: string | null } = {}) {
  const [{ data }, owned] = await Promise.all([
    db.from("items").select("*").eq("curator_wallet", c.wallet).order("imported_at", { ascending: false }).limit(500),
    owner ? Promise.resolve<Owned>(new Map()) : ownedBy(buyer),
  ]);
  const items = (data ?? []) as ItemRow[];
  const locked = (i: ItemRow) => !owner && isLocked(i) && !owns(owned, i);
  const channels = TOPICS.map((topic) => {
    const t = items.filter((i) => i.topic === topic);
    const closed = t.filter(locked);
    const open = t.filter((i) => i.section === "slice" && !locked(i));
    const creations = t.filter((i) => i.section === "creation");
    return {
      topic,
      total: t.length,
      /** Picks still locked for this viewer: exactly what an unlock opens. */
      locked_count: closed.length,
      /** Picks this viewer already paid for (or all of them, for the owner revealing their page). */
      owned_count: open.length,
      slice_count: t.length - creations.length,
      creation_count: creations.length,
      locked: closed.slice(0, 12).map(lockedItem),
      free: [...open.slice(0, 60), ...creations.slice(0, 30)].map(publicItem),
    };
  }).filter((ch) => ch.total > 0);
  return { curator: c, channels, price_usdc: Number(c.price_usdc) };
}

/** What an unlock returns: the curator's whole slice in this topic, in their order (newest first). */
export async function channelItems(wallet: string, topic: string) {
  const { data } = await db.from("items").select("*").eq("curator_wallet", wallet).eq("topic", topic).eq("section", "slice")
    .order("imported_at", { ascending: false }).limit(100);
  return ((data ?? []) as ItemRow[]).map(publicItem);
}

type Person = { wallet: string; name: string; avatar: string | null; price_usdc: number };

/** Everyone's slice picks in one topic (newest first), with who picked each, split by what this buyer already owns. */
async function topicSlice(topic: Topic, buyer: string | null) {
  const [{ data }, owned] = await Promise.all([
    db.from("items").select("*").eq("topic", topic).eq("section", "slice").order("imported_at", { ascending: false }).limit(400),
    ownedBy(buyer),
  ]);
  const items = (data ?? []) as ItemRow[];
  const wallets = [...new Set(items.map((i) => i.curator_wallet))];
  const [{ data: cs }, avatars] = await Promise.all([
    wallets.length ? db.from("curators").select("wallet,name,price_usdc").in("wallet", wallets) : Promise.resolve({ data: [] }),
    avatarsFor(wallets),
  ]);
  const people = new Map<string, Person>(
    ((cs ?? []) as Omit<Person, "avatar">[]).map((c) => [c.wallet, { ...c, avatar: avatars.get(c.wallet) ?? null }]),
  );
  // A curator's own picks are never sold back to them.
  const known = items.filter((i) => people.has(i.curator_wallet));
  const open = known.filter((i) => i.curator_wallet === buyer || owns(owned, i));
  const locked = known.filter((i) => !open.includes(i));
  return { people, locked, open };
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

/** Each curator with picks this buyer doesn't own yet, at their own price: who a pass pays, and what it costs. */
function passOf(people: Map<string, Person>, locked: ItemRow[]) {
  const prices = new Map<string, number>();
  for (const i of locked) prices.set(i.curator_wallet, Number(people.get(i.curator_wallet)!.price_usdc));
  return { prices, price: passPrice([...prices.values()]) };
}

/**
 * Discover → a topic: every curator's picks in it, as mystery cards (or open, for what this buyer already paid for),
 * the people behind them, and the topic pass that unlocks the rest at once.
 */
export async function topicOverview(topic: Topic, buyer: string | null = null) {
  const [{ people, locked, open }, made] = await Promise.all([topicSlice(topic, buyer), topicCreations(topic)]);
  const count = (list: ItemRow[], w: string) => list.filter((i) => i.curator_wallet === w).length;
  const curators = [...people.values()].map((p) => ({
    ...who(p), price_usdc: Number(p.price_usdc), locked: count(locked, p.wallet), total: count(locked, p.wallet) + count(open, p.wallet),
  })).sort((a, b) => b.locked - a.locked || b.total - a.total);
  const { prices, price } = passOf(people, locked);
  return {
    topic,
    locked: locked.slice(0, 48).map((i) => ({ ...lockedItem(i), curator: who(people.get(i.curator_wallet)!) })),
    owned: open.slice(0, 96).map((i) => ({ ...publicItem(i), curator: who(people.get(i.curator_wallet)!) })),
    made,
    curators,
    pass: { price_usdc: price, curators: prices.size, picks: locked.length },
  };
}

/**
 * What a topic pass delivers and who gets paid: every pick in the topic (the ones this buyer already owns too), paid
 * to each curator whose picks it opens, at their own price.
 */
export async function topicPassItems(topic: Topic, buyer: string | null = null) {
  const { people, locked, open } = await topicSlice(topic, buyer);
  const all = [...locked, ...open].sort((a, b) => +new Date(b.imported_at) - +new Date(a.imported_at));
  return { items: all.map((i) => ({ ...publicItem(i), curator: who(people.get(i.curator_wallet)!) })), ...passOf(people, locked) };
}
