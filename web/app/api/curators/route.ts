// Public leaderboard: on-chain signal scores joined with profile data. ?topic= filters to curators with that channel.
import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { db } from "@/lib/db";
import { fetchAllCurators, serialize } from "@/lib/curators";
import { avatarsFor } from "@/lib/handles";
import { isLocked } from "@/lib/channels";

export const GET = route(async (req: Request) => {
  const topic = new URL(req.url).searchParams.get("topic");
  const [chain, { data: rows }, { data: items }] = await Promise.all([
    fetchAllCurators(),
    db.from("curators").select("wallet,name,bio,price_usdc,proof_kind,free_after_days"),
    db.from("items").select("curator_wallet,topic,section,thumbnail,imported_at").order("imported_at", { ascending: false }).limit(2000),
  ]);
  const byWallet = new Map((rows ?? []).map((r) => [r.wallet, r]));
  const counts = new Map<string, Record<string, number>>();
  const covers = new Map<string, string[]>();
  for (const i of items ?? []) {
    const m = counts.get(i.curator_wallet) ?? {};
    m[i.topic] = (m[i.topic] ?? 0) + 1;
    counts.set(i.curator_wallet, m);
    // Covers never use a fresh (paid) pick: its thumbnail would give it away.
    const locked = isLocked(i as never, byWallet.get(i.curator_wallet)?.free_after_days ?? 7);
    const c = covers.get(i.curator_wallet) ?? [];
    if (!locked && i.thumbnail && !i.thumbnail.includes(".heic") && c.length < 4 && (!topic || i.topic === topic)) c.push(i.thumbnail);
    covers.set(i.curator_wallet, c);
  }
  const avatars = await avatarsFor([...byWallet.keys()]);
  const list = chain
    .map((c) => ({
      ...serialize(c), name: byWallet.get(c.wallet)?.name ?? c.name, profile: byWallet.get(c.wallet) ?? null,
      avatar: avatars.get(c.wallet) ?? null, topics: counts.get(c.wallet) ?? {}, covers: covers.get(c.wallet) ?? [],
    }))
    .filter((c) => c.profile && (!topic || (c.topics[topic] ?? 0) > 0))
    .sort((a, b) => b.signalScore - a.signalScore);
  return NextResponse.json({ curators: list });
});
