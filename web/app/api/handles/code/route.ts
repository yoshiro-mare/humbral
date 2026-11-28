// The curator's proof code: post it anywhere (X, TikTok, Instagram, YouTube) and paste the post link.
import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { proofCode } from "@/lib/proof";

export const GET = route(async () => {
  const wallet = await requireWallet();
  return NextResponse.json({ code: proofCode(wallet) });
});
