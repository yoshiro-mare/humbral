// PAID: a curator's whole topic channel (every pick so far, and they stay the buyer's), for humans (the page) and agents (JSON) alike. x402 → USDC on Solana
// devnet, paid into Humbral's settlement wallet; once the payment settles, one Solana tx splits it: creator 90%
// (80% + 10% to whoever shared the link) and platform 10% (lib/payouts.ts).
import { NextRequest, NextResponse, after } from "next/server";
import { withX402 } from "@x402/next";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { x402, NETWORK, takeSettledUsdc } from "@/lib/x402";
import { channelItems, getCurator } from "@/lib/channels";
import { TOPICS } from "@/lib/topics";
import { recordSale, retryPayouts, settlementWallet, validReferrer } from "@/lib/payouts";
import { refCookie } from "@/lib/pricing";
import { setSessionOn } from "@/lib/session";

const parse = (path: string) => {
  const [, , , wallet, topic] = path.split("/");
  return { wallet: decodeURIComponent(wallet ?? ""), topic: decodeURIComponent(topic ?? "") };
};

async function handler(req: NextRequest): Promise<NextResponse<unknown>> {
  const { wallet, topic } = parse(req.nextUrl.pathname);
  const c = await getCurator(wallet);
  if (!c || !TOPICS.includes(topic as never)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const items = await channelItems(wallet, topic);
  return NextResponse.json({ curator: { wallet, name: c.name }, topic, items, paid: true });
}

async function priceFor(path: string) {
  const c = await getCurator(parse(path).wallet);
  return `$${Number(c?.price_usdc ?? 0.05).toFixed(2)}`;
}

const paid = withX402(
  handler,
  {
    "/api/channel/[wallet]/[topic]": {
      accepts: [
        {
          scheme: "exact",
          network: NETWORK,
          price: (ctx) => priceFor(ctx.path),
          payTo: () => settlementWallet(),
          maxTimeoutSeconds: 120,
        },
      ],
      description: "A verified human curator's topic channel on Humbral: every pick so far, in their order, with sources. 90% goes to the curator.",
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

  // Settled: the money is in Humbral's wallet. Split it after the response goes out.
  const { wallet, topic } = parse(req.nextUrl.pathname);
  const buyer = settled.payer ?? req.headers.get("x-humbral-buyer");
  const ref = req.nextUrl.searchParams.get("ref") ?? req.cookies.get(refCookie(wallet))?.value;
  const kind = req.headers.get("x-humbral-client") === "web" ? "human" : "agent";
  const paymentTx = settled.transaction;
  const paidUsdc = takeSettledUsdc(paymentTx); // split what was actually paid, even if the price changes meanwhile
  // The payer is now signed in on this browser, so the picks they bought stay open when they come back.
  if (kind === "human" && buyer) setSessionOn(res, buyer);
  after(async () => {
    try {
      const c = await getCurator(wallet);
      if (!c) return;
      await recordSale({
        curator: wallet, topic, buyer, kind, price: paidUsdc ?? Number(c.price_usdc), paymentTx,
        referrer: await validReferrer(ref, wallet, buyer),
      });
      await retryPayouts(3);
    } catch (e) {
      console.error("unlock split failed", paymentTx, e);
    }
  });
  return res;
}
