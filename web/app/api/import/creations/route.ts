// Sync a verified creator's own public posts ("Creations") via Alexandria: new posts in, view counts refreshed.
// /me calls this with { stale_only: true } on open, so posts arrive without the curator pressing anything.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { syncCurator } from "@/lib/sync";

export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { stale_only } = await req.json().catch(() => ({}));
  const { count } = await db.from("handles").select("handle", { count: "exact", head: true }).eq("curator_wallet", wallet).eq("verified", true);
  if (!count) return bad("verify at least one handle first");
  return NextResponse.json({ results: await syncCurator(wallet, { staleOnly: !!stale_only }) });
});
