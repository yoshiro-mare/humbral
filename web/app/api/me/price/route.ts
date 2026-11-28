// A curator sets their unlock price. Fixed at $0.05 until 10 unlocks; each tier raises the cap (lib/pricing.ts).
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { unlockCount } from "@/lib/payouts";
import { priceError } from "@/lib/pricing";

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { price: raw } = await req.json().catch(() => ({}));
  const price = Math.round(Number(raw) * 100) / 100;
  const err = priceError(Number(raw), await unlockCount(wallet));
  if (err) return bad(err);
  const { data, error } = await db.from("curators").update({ price_usdc: price }).eq("wallet", wallet).select("price_usdc").maybeSingle();
  if (error) throw error;
  if (!data) return bad("Register as a curator first", 404);
  return NextResponse.json({ price_usdc: Number(data.price_usdc) });
});
