// Re-read this curator's pending handle checks (Curate calls it on open and from "Check now"). At most once a minute
// per handle so a page left open can't burn Firecrawl credits.
import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { recheckPending } from "@/lib/handles";

export const maxDuration = 60;

export const POST = route(async () => {
  const wallet = await requireWallet();
  const results = await recheckPending({ wallet, minAgeMs: 60_000, limit: 4 });
  return NextResponse.json({ results });
});
