// After the wallet sends commit_batch: check each on-chain root matches, then mark the items sealed.
// Accepts { batches: [{ index, root, ids }], signature } or the legacy single { index, root, ids, signature }.
import { NextResponse } from "next/server";
import { address, fetchEncodedAccount } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { rpc } from "@/lib/chain";
import { batchPda, curatorPda } from "@/lib/humbral";

type B = { index: number; root: string; ids: string[] };

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const body = await req.json();
  const batches: B[] = Array.isArray(body.batches) ? body.batches : [{ index: body.index, root: body.root, ids: body.ids }];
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
  return NextResponse.json({ ok: true });
});
