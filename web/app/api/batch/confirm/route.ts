// After the wallet sends the seal tx: check each on-chain root matches, mark the items sealed, and mark any proven
// handle whose Handle account now exists on-chain (and points at this curator) as linked.
// Accepts { batches: [{ index, root, ids }], signature } or the legacy single { index, root, ids, signature }.
import { NextResponse } from "next/server";
import { address, fetchEncodedAccount, getAddressEncoder } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { rpc } from "@/lib/chain";
import { batchPda, curatorPda, handlePda, PLATFORMS } from "@/lib/humbral";

type B = { index: number; root: string; ids: string[] };

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const body = await req.json();
  const batches: B[] = Array.isArray(body.batches) ? body.batches
    : body.root ? [{ index: body.index, root: body.root, ids: body.ids }] : [];
  const curator = await curatorPda(address(wallet));
  for (const b of batches) {
    const acc = await fetchEncodedAccount(rpc, await batchPda(curator, b.index));
    if (!acc.exists) return bad("batch not on-chain yet", 404);
    // Batch layout: disc(8) curator(32) index(4) merkle_root(32) ...
    const onchainRoot = Buffer.from(acc.data.slice(44, 76)).toString("hex");
    if (onchainRoot !== b.root) return bad("on-chain root does not match", 409);
  }
  for (const b of batches) {
    await db.from("items").update({ batch_index: b.index }).in("id", b.ids).eq("curator_wallet", wallet);
    await db.from("batches").upsert({ curator_wallet: wallet, batch_index: b.index, merkle_root: b.root, item_count: b.ids.length, tx: body.signature ?? null });
  }
  // Handle layout: disc(8) curator(32) ...
  const { data: unlinked } = await db.from("handles").select("platform,handle")
    .eq("curator_wallet", wallet).eq("verified", true).is("tx", null);
  for (const h of unlinked ?? []) {
    const p = PLATFORMS.indexOf(h.platform as (typeof PLATFORMS)[number]);
    if (p < 0) continue;
    const acc = await fetchEncodedAccount(rpc, await handlePda(p, h.handle));
    if (acc.exists && Buffer.from(acc.data.slice(8, 40)).equals(Buffer.from(getAddressEncoder().encode(curator)))) {
      await db.from("handles").update({ tx: body.signature ?? "linked" }).eq("platform", h.platform).eq("handle", h.handle).eq("curator_wallet", wallet);
    }
  }
  return NextResponse.json({ ok: true });
});
