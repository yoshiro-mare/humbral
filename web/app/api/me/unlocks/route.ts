// Your unlocks: every pick the signed-in wallet has paid for (profile unlocks and topic passes), grouped by curator and
// topic, newest unlock first. Uses the same ownership rule as the paywall (lib/channels.ts → owns), so this page never
// shows more, or less, than what's open for you elsewhere.
import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { db, type ItemRow } from "@/lib/db";
import { ownedBy, owns, publicItem } from "@/lib/channels";
import { avatarsFor } from "@/lib/handles";
import { getSessionWallet } from "@/lib/session";

export const GET = route(async () => {
  const wallet = await getSessionWallet();
  if (!wallet) return NextResponse.json({ wallet: null, groups: [], spent_usdc: 0, picks: 0 });

  const [owned, { data: paid }] = await Promise.all([
    ownedBy(wallet),
    db.from("unlocks").select("amount_usdc,payment_tx").eq("buyer", wallet).limit(2000),
  ]);
  const curators = [...new Set([...owned.keys()].map((k) => k.split("|")[0]))];
  if (!curators.length) return NextResponse.json({ wallet, groups: [], spent_usdc: 0, picks: 0 });

  const [{ data: items }, { data: cs }, avatars] = await Promise.all([
    db.from("items").select("*").in("curator_wallet", curators).eq("section", "slice").order("imported_at", { ascending: false }).limit(2000),
    db.from("curators").select("wallet,name").in("wallet", curators),
    avatarsFor(curators),
  ]);
  const names = new Map((cs ?? []).map((c) => [c.wallet as string, c.name as string]));
  const groups = new Map<string, { curator: { wallet: string; name: string; avatar: string | null }; topic: string; unlocked_at: string; items: ReturnType<typeof publicItem>[] }>();
  for (const i of (items ?? []) as ItemRow[]) {
    if (!owns(owned, i)) continue;
    const k = `${i.curator_wallet}|${i.topic}`;
    const g = groups.get(k) ?? {
      curator: { wallet: i.curator_wallet, name: names.get(i.curator_wallet) ?? "A curator", avatar: avatars.get(i.curator_wallet) ?? null },
      topic: i.topic, unlocked_at: new Date(owned.get(k)!).toISOString(), items: [],
    };
    g.items.push(publicItem(i));
    groups.set(k, g);
  }
  const list = [...groups.values()].sort((a, b) => +new Date(b.unlocked_at) - +new Date(a.unlocked_at));
  const spent = (paid ?? []).reduce((s, r) => s + Number(r.amount_usdc ?? 0), 0);
  return NextResponse.json({
    wallet, groups: list, picks: list.reduce((n, g) => n + g.items.length, 0),
    spent_usdc: Math.round(spent * 1e6) / 1e6, payments: new Set((paid ?? []).map((r) => r.payment_tx)).size,
  });
});
