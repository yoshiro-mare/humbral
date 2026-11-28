// Firecrawl Monitor webhook: a check finished → pull its changed pages and refresh those links' title/summary.
// Payload-agnostic on purpose: we re-read the latest finished check through the API, which is idempotent.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { applyLatestMonitorCheck } from "@/lib/monitor";

export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("x-humbral-secret") !== secret) return bad("unauthorized", 401);
  return NextResponse.json(await applyLatestMonitorCheck());
});
