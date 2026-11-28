// PAID: a topic pass. Every pick in one topic from every verified curator, in one x402 payment, and they stay yours.
// Price: the own price of each curator whose picks it opens (curators whose picks you already own aren't charged again).
// The buyer is whoever is signed in (a settled payment signs the payer in), so the price and delivery agree. Once it settles, the amount actually paid is split: platform 10%,
// referrer 10% when a share link brought the buyer, the rest in proportion to each curator's price (lib/payouts.ts).
import { NextRequest, NextResponse, after } from "next/server";
import { withX402 } from "@x402/next";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { x402, NETWORK, takeSettledUsdc } from "@/lib/x402";
import { topicPassItems } from "@/lib/channels";
import { TOPICS, type Topic } from "@/lib/topics";
import { recordPassSale, retryPayouts, settlementWallet, validReferrer } from "@/lib/payouts";
import { refCookie } from "@/lib/pricing";
import { setSessionOn, walletFromCookieHeader } from "@/lib/session";

const topicOf = (path: string) => decodeURIComponent(path.split("/")[3] ?? "") as Topic;

/** Who was in the pass when it was delivered: those curators get paid, whatever changes a second later. */
const delivered = new WeakMap<NextRequest, { prices: Map<string, number>; price: number }>();

const viewerOf = (cookie: string | null | undefined) => walletFromCookieHeader(cookie);
const NOTHING = "nothing left to unlock in this topic";

async function handler(req: NextRequest): Promise<NextResponse<unknown>> {
  const topic = topicOf(req.nextUrl.pathname);
  if (!TOPICS.includes(topic)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { items, prices, price } = await topicPassItems(topic, viewerOf(req.headers.get("cookie")));
  if (!prices.size) return NextResponse.json({ error: NOTHING }, { status: 404 });
  delivered.set(req, { prices, price });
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
          price: async (ctx) => `$${(await topicPassItems(topicOf(ctx.path), viewerOf(ctx.adapter.getHeader("cookie")))).price.toFixed(2)}`,
          payTo: () => settlementWallet(),
          maxTimeoutSeconds: 120,
        },
      ],
      description: "Humbral topic pass: every pick in one topic from every verified human curator, with sources. Costs each included curator's own price.",
      mimeType: "application/json",
    },
  },
  x402,
);

export async function GET(req: NextRequest) {
  // Nothing to sell: say so before asking anyone to pay.
  const asked = topicOf(req.nextUrl.pathname);
  if (!TOPICS.includes(asked)) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (!(await topicPassItems(asked, viewerOf(req.headers.get("cookie")))).prices.size) return NextResponse.json({ error: NOTHING }, { status: 404 });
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
  const sold = delivered.get(req);
  if (kind === "human" && buyer) setSessionOn(res, buyer);
  const paidUsdc = takeSettledUsdc(paymentTx) ?? sold?.price;
  after(async () => {
    try {
      if (!sold || paidUsdc === undefined) throw new Error("no record of what this payment bought");
      await recordPassSale({
        topic, buyer, kind, price: paidUsdc, paymentTx, prices: sold.prices,
        referrer: await validReferrer(ref, [...sold.prices.keys()], buyer),
      });
      await retryPayouts(3);
    } catch (e) {
      console.error("topic pass split failed", paymentTx, e);
    }
  });
  return res;
}
