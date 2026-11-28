// Public curator page data: their channels, mystery previews of locked picks, and (signed in) the picks you paid for.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { channelOverview, getCurator } from "@/lib/channels";
import { fetchCurator, serialize } from "@/lib/curators";
import { db } from "@/lib/db";
import { avatarsFor } from "@/lib/handles";
import { getSessionWallet } from "@/lib/session";

export const GET = route(async (req: Request, ctx: { params: Promise<{ wallet: string }> }) => {
  const { wallet } = await ctx.params;
  const c = await getCurator(wallet);
  if (!c) return bad("curator not found", 404);
  // Everyone sees picks locked, the curator included, so they see their page as visitors do. Only the signed-in curator
  // can reveal their own picks (?reveal=1), and never has to pay for them. A signed-in buyer sees what they paid for.
  const viewer = await getSessionWallet();
  const isOwner = viewer === wallet;
  const owner = isOwner && new URL(req.url).searchParams.get("reveal") === "1";
  const [overview, chain, { data: handles }, { data: batches }, avatars] = await Promise.all([
    channelOverview(c, { owner, buyer: isOwner ? null : viewer }),
    fetchCurator(wallet),
    db.from("handles").select("platform,handle").eq("curator_wallet", wallet).eq("verified", true),
    db.from("batches").select("batch_index,merkle_root,item_count,tx,created_at").eq("curator_wallet", wallet).order("batch_index"),
    avatarsFor([wallet]),
  ]);
  return NextResponse.json({
    ...overview, owner, is_owner: isOwner, avatar: avatars.get(wallet) ?? null,
    onchain: chain ? serialize(chain) : null, handles: handles ?? [], batches: batches ?? [],
  });
});
