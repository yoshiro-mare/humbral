// Seal unsealed items on Solana: Merkle root of their hashes → commit_batch tx for the curator's wallet to sign.
// Without `section`, seals creations and slice together: two commit_batch instructions (index N, N+1) in ONE tx, so the
// curator signs once. Each instruction reads curator.batch_count, which the previous one already incremented.
import { NextResponse } from "next/server";
import { address, createNoopSigner, type Instruction } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { attestor, buildUserTx } from "@/lib/chain";
import { commitBatchIx } from "@/lib/humbral";
import { fetchCurator } from "@/lib/curators";
import { merkleRoot } from "@/lib/merkle";
import { topicBit, type Topic } from "@/lib/topics";

type Section = "slice" | "creation";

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
  if (!batches.length) return bad("nothing new to seal");
  return NextResponse.json({
    transaction: await buildUserTx(w, ixs),
    batches,
    count: batches.reduce((n, b) => n + b.ids.length, 0),
    ...(batches.length === 1 ? batches[0] : {}), // legacy single-batch shape
  });
});
