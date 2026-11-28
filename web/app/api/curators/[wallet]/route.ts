// Public curator page data: channels with free (older) items and locked previews of fresh ones.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { channelOverview, getCurator } from "@/lib/channels";
import { fetchCurator, serialize } from "@/lib/curators";
import { db } from "@/lib/db";
import { getSessionWallet } from "@/lib/session";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ wallet: string }> }) => {
  const { wallet } = await ctx.params;
  const c = await getCurator(wallet);
  if (!c) return bad("curator not found", 404);
  // The curator signed in on their own page sees everything; everyone else sees fresh picks locked.
  const owner = (await getSessionWallet()) === wallet;
  const [overview, chain, { data: handles }, { data: batches }] = await Promise.all([
    channelOverview(c, { owner }),
    fetchCurator(wallet),
    db.from("handles").select("platform,handle").eq("curator_wallet", wallet).eq("verified", true),
    db.from("batches").select("batch_index,merkle_root,item_count,tx,created_at").eq("curator_wallet", wallet).order("batch_index"),
  ]);
  return NextResponse.json({ ...overview, owner, onchain: chain ? serialize(chain) : null, handles: handles ?? [], batches: batches ?? [] });
});
