// Daily freshness job (Vercel Cron → GET with `Authorization: Bearer $CRON_SECRET`):
//  1. re-pull every verified handle through Alexandria (new posts + fresh view counts)
//  2. re-read views on recent social picks in slices (feeds rising_picks)
//  3. keep the Firecrawl Monitor's URL list in sync with shared web links, and apply its latest changes
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { syncAll, refreshSliceViews } from "@/lib/sync";
import { applyLatestMonitorCheck, syncWebMonitor } from "@/lib/monitor";

export const maxDuration = 300;

const settle = async <T,>(p: Promise<T>) => p.catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));

export const GET = route(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return bad("unauthorized", 401);
  const handles = await settle(syncAll(180_000));
  const slice = await settle(refreshSliceViews());
  const monitor = await settle(syncWebMonitor());
  const changes = await settle(applyLatestMonitorCheck());
  return NextResponse.json({ handles, slice, monitor, changes });
});
