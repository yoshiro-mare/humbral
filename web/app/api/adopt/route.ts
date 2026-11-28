// A curator adds another curator's item to their own slice → original curator earns an on-chain "adoption" signal.
import { NextResponse, after } from "next/server";
import { address } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { attestor, sendAttestorTx } from "@/lib/chain";
import { curatorPda, recordSignalIx } from "@/lib/humbral";
import { leafHash } from "@/lib/merkle";
import { getCurator, isLocked } from "@/lib/channels";

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { itemId, note } = await req.json();
  const { data: me } = await db.from("curators").select("wallet").eq("wallet", wallet).maybeSingle();
  if (!me) return bad("only verified curators can adopt", 403);
  const { data: item } = await db.from("items").select("*").eq("id", itemId).maybeSingle();
  if (!item) return bad("item not found", 404);
  if (item.curator_wallet === wallet) return bad("that's already yours");
  // Adopting copies the whole pick, so a locked one can only be adopted by someone who paid for it.
  const owner = await getCurator(item.curator_wallet);
  if (isLocked(item, owner?.free_after_days ?? 7)) {
    const { data: bought } = await db.from("unlocks").select("id").eq("buyer", wallet).eq("curator_wallet", item.curator_wallet)
      .eq("topic", item.topic).gte("created_at", item.imported_at).limit(1);
    if (!bought?.length) return bad("unlock this pick before adopting it", 402);
  }
  const { error } = await db.from("adoptions").insert({ item_id: itemId, by_wallet: wallet });
  if (error) return bad("already adopted", 409);
  await db.from("items").upsert({
    curator_wallet: wallet, section: "slice", platform: item.platform, external_id: item.external_id, url: item.url,
    author: item.author, title: item.title, summary: item.summary, note: note ?? null, thumbnail: item.thumbnail, topic: item.topic,
    views_at_import: item.views_latest, views_latest: item.views_latest, author_median_views: item.author_median_views, item_hash: leafHash(item.url, item.topic, note ?? "").toString("hex"),
  }, { onConflict: "curator_wallet,url", ignoreDuplicates: true });
  after(async () => {
    try {
      const signer = await attestor();
      await sendAttestorTx([await recordSignalIx(signer, await curatorPda(address(item.curator_wallet)), { adoptions: 1 })], signer);
    } catch (e) {
      console.error("adoption signal failed", e);
    }
  });
  return NextResponse.json({ ok: true });
});
