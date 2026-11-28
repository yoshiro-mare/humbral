import { NextResponse } from "next/server";
import { fetchEncodedAccount } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { rpc } from "@/lib/chain";
import { handlePda, PLATFORMS } from "@/lib/humbral";

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { platform, handle, signature } = await req.json();
  const acc = await fetchEncodedAccount(rpc, await handlePda(PLATFORMS.indexOf(platform), handle));
  if (!acc.exists) return bad("handle account not on-chain yet", 404);
  await db.from("handles").update({ verified: true, tx: signature ?? null }).eq("platform", platform).eq("handle", handle).eq("curator_wallet", wallet);
  return NextResponse.json({ ok: true });
});
