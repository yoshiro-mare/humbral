// Seal on Solana, one signature for everything new: link_handle for each proven account not on-chain yet, then
// commit_batch for unsealed items (Merkle root of their hashes). Without `section`, creations and slice are two
// commit_batch instructions (index N, N+1) in the same tx; each reads curator.batch_count, which the previous one
// already incremented.
import { NextResponse } from "next/server";
import { address, createNoopSigner, fetchEncodedAccount, type Instruction } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { attestor, buildUserTx, rpc } from "@/lib/chain";
import { commitBatchIx, handlePda, linkHandleIx, PLATFORMS } from "@/lib/humbral";
import { fetchCurator } from "@/lib/curators";
import { merkleRoot } from "@/lib/merkle";
import { topicBit, type Topic } from "@/lib/topics";

type Section = "slice" | "creation";

/** link_handle instructions per seal; keeps the tx well under Solana's 1232-byte limit. The rest go next time. */
const MAX_HANDLES = 4;

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { section } = (await req.json().catch(() => ({}))) as { section?: Section };
  const chain = await fetchCurator(wallet);
  if (!chain) return bad("register first", 403);
  const sections: Section[] = section ? [section] : ["creation", "slice"];
  const w = address(wallet);
  const payer = await attestor();
  const ixs: Instruction[] = [];
  const batches: { index: number; root: string; ids: string[]; section: Section }[] = [];

  // Proven accounts (verified) without an on-chain record yet. Skip any whose Handle account already exists.
  const handles: { platform: string; handle: string }[] = [];
  if (!section) {
    const { data: unlinked } = await db.from("handles").select("platform,handle")
      .eq("curator_wallet", wallet).eq("verified", true).is("tx", null).limit(MAX_HANDLES);
    for (const h of unlinked ?? []) {
      const p = PLATFORMS.indexOf(h.platform as (typeof PLATFORMS)[number]);
      if (p < 0 || (await fetchEncodedAccount(rpc, await handlePda(p, h.handle))).exists) continue;
      ixs.push(await linkHandleIx(createNoopSigner(w), payer, p, h.handle));
      handles.push(h);
    }
  }
  for (const s of sections) {
    const { data: items } = await db
      .from("items").select("id,item_hash,topic").eq("curator_wallet", wallet).eq("section", s).is("batch_index", null).limit(500);
    if (!items?.length) continue;
    const root = merkleRoot(items.map((i) => Buffer.from(i.item_hash, "hex")));
    const mask = items.reduce((m, i) => m | topicBit(i.topic as Topic), 0);
    const index = chain.batchCount + batches.length;
    ixs.push(await commitBatchIx(createNoopSigner(w), payer, index, root, items.length, mask, s === "creation" ? 1 : 0));
    batches.push({ index, root: root.toString("hex"), ids: items.map((i) => i.id), section: s });
  }
  if (!ixs.length) return bad("nothing new to seal");
  return NextResponse.json({
    transaction: await buildUserTx(w, ixs),
    batches,
    handles,
    count: batches.reduce((n, b) => n + b.ids.length, 0),
    ...(batches.length === 1 ? batches[0] : {}), // legacy single-batch shape
  });
});
