// PAID: a topic pass. This week's fresh picks in one topic from every verified curator, in one x402 payment.
// Price: $0.05 per curator included, capped at $0.50. Once it settles, the curators' share is split by how many of the
// picks each one contributed (platform 10%, referrer 10% when a share link brought the buyer) — lib/payouts.ts.
import { NextRequest, NextResponse, after } from "next/server";
import { withX402 } from "@x402/next";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { x402, NETWORK } from "@/lib/x402";
import { topicPassItems } from "@/lib/channels";
import { TOPICS, type Topic } from "@/lib/topics";
import { recordPassSale, retryPayouts, settlementWallet, validReferrer } from "@/lib/payouts";
import { refCookie } from "@/lib/pricing";

const topicOf = (path: string) => decodeURIComponent(path.split("/")[3] ?? "") as Topic;

async function handler(req: NextRequest): Promise<NextResponse<unknown>> {
  const topic = topicOf(req.nextUrl.pathname);
  if (!TOPICS.includes(topic)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { items } = await topicPassItems(topic);
  if (!items.length) return NextResponse.json({ error: "no fresh picks in this topic right now" }, { status: 404 });
  return NextResponse.json({ topic, items, paid: true });
}

const paid = withX402(
  handler,
  {
    "/api/topic/[topic]": {
      accepts: [
        {
          scheme: "exact",
          network: NETWORK,
          price: async (ctx) => `$${(await topicPassItems(topicOf(ctx.path))).price.toFixed(2)}`,
          payTo: () => settlementWallet(),
          maxTimeoutSeconds: 120,
        },
      ],
      description: "Humbral topic pass: this week's fresh picks in one topic from every verified human curator, with sources. Split among the curators.",
      mimeType: "application/json",
    },
  },
  x402,
);

export async function GET(req: NextRequest) {
  const res = await paid(req);
  const header = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (res.status !== 200 || !header) return res;
  let settled: ReturnType<typeof decodePaymentResponseHeader> | null = null;
  try {
    settled = decodePaymentResponseHeader(header);
  } catch {}
  if (!settled?.success || !settled.transaction) return res;

  const topic = topicOf(req.nextUrl.pathname);
  const buyer = settled.payer ?? req.headers.get("x-humbral-buyer");
  const ref = req.nextUrl.searchParams.get("ref") ?? req.cookies.get(refCookie(`topic_${topic}`))?.value;
  const kind = req.headers.get("x-humbral-client") === "web" ? "human" : "agent";
  const paymentTx = settled.transaction;
  after(async () => {
    try {
      const { picks, price } = await topicPassItems(topic);
      await recordPassSale({
        topic, buyer, kind, price, paymentTx, picks,
        referrer: await validReferrer(ref, [...picks.keys()], buyer),
      });
      await retryPayouts(3);
    } catch (e) {
      console.error("topic pass split failed", paymentTx, e);
    }
  });
  return res;
}
