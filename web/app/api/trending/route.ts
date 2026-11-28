// Discover → "Top 10 this week · curated by Firecrawl": every topic's lists for this visitor, locked unless bought.
// TikTok follows the visitor's country (Vercel geo header); Instagram and YouTube their browser language. Lists that were
// never fetched or are due get fetched after the response, so nobody waits on Firecrawl; `pending` tells the page to
// look again shortly.
import { NextResponse, after } from "next/server";
import { route } from "@/lib/http";
import { getSessionWallet } from "@/lib/session";
import { DEFAULT_REGION, dueForVisitor, langOf, refreshKeys, regionOf, trendingOverview } from "@/lib/trending";

export const maxDuration = 300;

export const GET = route(async (req: Request) => {
  const country = regionOf(req.headers.get("x-vercel-ip-country")) ?? DEFAULT_REGION;
  const lang = langOf(req.headers.get("accept-language"));
  const [overview, due] = await Promise.all([trendingOverview(country, lang, await getSessionWallet()), dueForVisitor(country, lang)]);
  if (due.length) after(() => refreshKeys(due).catch((e) => console.error("trending refresh", e)));
  return NextResponse.json({ ...overview, pending: due.length > 0 });
});
