import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionWallet } from "@/lib/session";

const count = async (wallet: string, section: "slice" | "creation", unsealed = false) => {
  let q = db.from("items").select("id", { count: "exact", head: true }).eq("curator_wallet", wallet).eq("section", section);
  if (unsealed) q = q.is("batch_index", null);
  return (await q).count ?? 0;
};

export async function GET() {
  const wallet = await getSessionWallet();
  if (!wallet) return NextResponse.json({ wallet: null });
  const [{ data: curator }, h, creations, slice, unsealedCreations, unsealedSlice] = await Promise.all([
    db.from("curators").select("*").eq("wallet", wallet).maybeSingle(),
    db.from("handles").select("platform,handle,verified,verify_code,synced_at").eq("curator_wallet", wallet),
    count(wallet, "creation"), count(wallet, "slice"), count(wallet, "creation", true), count(wallet, "slice", true),
  ]);
  // Before supabase/migrations-2026-11-freshness.sql runs, synced_at doesn't exist: don't lose the handles over it.
  const handles = h.error
    ? (await db.from("handles").select("platform,handle,verified,verify_code").eq("curator_wallet", wallet)).data
    : h.data;
  return NextResponse.json({
    wallet, curator, handles: handles ?? [],
    stats: { creations, slice, unsealed: unsealedCreations + unsealedSlice },
  });
}
