// Daily freshness job (Vercel Cron → GET with `Authorization: Bearer $CRON_SECRET`):
//  0. re-read pending handle proofs (code wasn't in the bio yet, e.g. TikTok's lagging feed); hits become verified
//  1. re-pull every verified handle through Alexandria (new posts + fresh view counts)
//  2. re-read views on recent social picks in slices (feeds rising_picks)
//  3. keep the Firecrawl Monitor's URL list in sync with shared web links, and apply its latest changes
//  4. retry unlock payouts that did not confirm (lib/payouts.ts, and trending ones in lib/trending.ts)
//  5. refresh the "Top 10 this week · curated by Firecrawl" lists when they're due (every 14 days, lib/trending.ts)
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { syncAll, refreshSliceViews } from "@/lib/sync";
import { recheckPending } from "@/lib/handles";
import { applyLatestMonitorCheck, syncWebMonitor } from "@/lib/monitor";
import { retryPayouts } from "@/lib/payouts";
import { refreshTrending, retryTrendingPayouts } from "@/lib/trending";

export const maxDuration = 300;

const settle = async <T,>(p: Promise<T>) => p.catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));

export const GET = route(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return bad("unauthorized", 401);
  const started = Date.now();
  const proofs = await settle(recheckPending({ limit: 30 }));
  const handles = await settle(syncAll(150_000));
  const slice = await settle(refreshSliceViews());
  const monitor = await settle(syncWebMonitor());
  const changes = await settle(applyLatestMonitorCheck());
  const payouts = await settle(retryPayouts(50));
  const trendingPayouts = await settle(retryTrendingPayouts(20));
  // Whatever time is left before the 300 s limit; lists that don't fit are picked up the next day.
  const trending = await settle(refreshTrending(Math.max(0, 260_000 - (Date.now() - started))));
  return NextResponse.json({ proofs, handles, slice, monitor, changes, payouts, trendingPayouts, trending });
});
