// PAID: one topic's "Top 10 this week · curated by Firecrawl" lists (TikTok for the buyer's country, Instagram and
// YouTube worldwide), $0.10 over x402. Platform-owned: Humbral 85%, 15% to whoever shared the link (lib/trending.ts).
// A purchase stays open until the lists are refreshed. Agents can pass ?region=XX (TikTok country) and ?lang=xx
// (Instagram and YouTube language); people get theirs from the geo header and their browser language.
import { NextRequest, NextResponse, after } from "next/server";
import { withX402 } from "@x402/next";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { x402, NETWORK, takeSettledUsdc } from "@/lib/x402";
import { settlementWallet, validReferrer } from "@/lib/payouts";
import { refCookie, TRENDING_PRICE } from "@/lib/pricing";
import { setSessionOn } from "@/lib/session";
import { countPicks, DEFAULT_REGION, langOf, recordTrendingSale, regionOf, topicPicks, TREND_TOPICS, type TrendTopic } from "@/lib/trending";

export const maxDuration = 60;

const topicOf = (path: string) => decodeURIComponent(path.split("/")[3] ?? "") as TrendTopic;
const regionFor = (req: NextRequest) =>
  regionOf(req.nextUrl.searchParams.get("region")) ?? regionOf(req.headers.get("x-vercel-ip-country")) ?? DEFAULT_REGION;
const langFor = (req: NextRequest) => langOf(req.nextUrl.searchParams.get("lang") ?? req.headers.get("accept-language"));

async function handler(req: NextRequest): Promise<NextResponse<unknown>> {
  const topic = topicOf(req.nextUrl.pathname);
  const region = regionFor(req), lang = langFor(req);
  return NextResponse.json({ topic, region, lang, picks: await topicPicks(topic, region, lang), paid: true });
}

const paid = withX402(
  handler,
  {
    "/api/trending/[topic]": {
      accepts: [{ scheme: "exact", network: NETWORK, price: `$${TRENDING_PRICE.toFixed(2)}`, payTo: () => settlementWallet(), maxTimeoutSeconds: 120 }],
      description: "Humbral · Top 10 this week, curated by Firecrawl: the most viewed TikToks (your country), Instagram posts and YouTube videos in one topic, with links.",
      mimeType: "application/json",
    },
  },
  x402,
);

export async function GET(req: NextRequest) {
  const topic = topicOf(req.nextUrl.pathname);
  if (!TREND_TOPICS.includes(topic)) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Nothing to sell yet: say so before asking anyone to pay.
  if (!(await countPicks(topic, regionFor(req), langFor(req)))) {
    return NextResponse.json({ error: "This list is still being put together. Try again in a minute." }, { status: 404 });
  }
  const res = await paid(req);
  const header = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (res.status !== 200 || !header) return res;
  let settled: ReturnType<typeof decodePaymentResponseHeader> | null = null;
  try {
    settled = decodePaymentResponseHeader(header);
  } catch {}
  if (!settled?.success || !settled.transaction) return res;

  const buyer = settled.payer ?? req.headers.get("x-humbral-buyer");
  const kind = req.headers.get("x-humbral-client") === "web" ? "human" : "agent";
  // A trending share link, or a share link for the same topic, credits the sharer.
  const ref = req.nextUrl.searchParams.get("ref")
    ?? req.cookies.get(refCookie(`trending_${topic}`))?.value ?? req.cookies.get(refCookie(`topic_${topic}`))?.value;
  const paymentTx = settled.transaction;
  if (kind === "human" && buyer) setSessionOn(res, buyer);
  const price = takeSettledUsdc(paymentTx) ?? TRENDING_PRICE;
  const region = `${regionFor(req)}/${langFor(req)}`; // what was delivered, for the ledger
  after(async () => {
    try {
      await recordTrendingSale({ topic, region, buyer, kind, paymentTx, price, referrer: await validReferrer(ref, [], buyer) });
    } catch (e) {
      console.error("trending sale split failed", paymentTx, e);
    }
  });
  return res;
}
