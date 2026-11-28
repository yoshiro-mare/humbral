import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionWallet } from "@/lib/session";
import { unlockCount } from "@/lib/payouts";
import { tierFor } from "@/lib/pricing";

const count = async (wallet: string, section: "slice" | "creation", unsealed = false) => {
  let q = db.from("items").select("id", { count: "exact", head: true }).eq("curator_wallet", wallet).eq("section", section);
  if (unsealed) q = q.is("batch_index", null);
  return (await q).count ?? 0;
};

export async function GET() {
  const wallet = await getSessionWallet();
  if (!wallet) return NextResponse.json({ wallet: null });
  const [{ data: curator }, h, creations, slice, unsealedCreations, unsealedSlice, unlocks] = await Promise.all([
    db.from("curators").select("*").eq("wallet", wallet).maybeSingle(),
    db.from("handles").select("platform,handle,verified,verify_code,synced_at,checked_at,seen_bio,tx").eq("curator_wallet", wallet),
    count(wallet, "creation"), count(wallet, "slice"), count(wallet, "creation", true), count(wallet, "slice", true),
    unlockCount(wallet),
  ]);
  // Before the supabase/migrations-2026-11-*.sql files run, newer columns don't exist: don't lose the handles over it.
  const handles = h.error
    ? (await db.from("handles").select("platform,handle,verified,verify_code,tx").eq("curator_wallet", wallet)).data
    : h.data;
  // tx stays server-side: the page only needs to know whether the account is on Solana yet.
  const out = (handles ?? []).map(({ tx, ...rest }: { tx?: string | null }) => ({ ...rest, on_chain: !!tx }));
  const unlinked = out.filter((x) => (x as { verified?: boolean }).verified && !x.on_chain).length;
  return NextResponse.json({
    wallet, curator, handles: out,
    stats: { creations, slice, unsealed: unsealedCreations + unsealedSlice, unlinked },
    pricing: curator ? { price: Number(curator.price_usdc), unlocks, ...tierFor(unlocks) } : null,
  });
}
