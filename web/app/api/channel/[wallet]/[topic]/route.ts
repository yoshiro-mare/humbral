// PAID: a curator's full topic channel. x402 → USDC on Solana devnet, paid directly to the curator's wallet.
import { NextRequest, NextResponse, after } from "next/server";
import { withX402 } from "@x402/next";
import { address } from "@solana/kit";
import { x402, NETWORK } from "@/lib/x402";
import { channelItems, getCurator } from "@/lib/channels";
import { TOPICS } from "@/lib/topics";
import { db } from "@/lib/db";
import { attestor, sendAttestorTx } from "@/lib/chain";
import { curatorPda, recordSignalIx } from "@/lib/humbral";

const parse = (path: string) => {
  const [, , , wallet, topic] = path.split("/");
  return { wallet: decodeURIComponent(wallet ?? ""), topic: decodeURIComponent(topic ?? "") };
};

async function handler(req: NextRequest): Promise<NextResponse<unknown>> {
  const { wallet, topic } = parse(req.nextUrl.pathname);
  const c = await getCurator(wallet);
  if (!c || !TOPICS.includes(topic as never)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const items = await channelItems(wallet, topic);
  const isAgent = req.headers.get("x-humbral-client") !== "web";
  const price = Number(c.price_usdc);

  after(async () => {
    await db.from("unlocks").insert({
      curator_wallet: wallet, topic, kind: isAgent ? "agent" : "human", amount_usdc: price, buyer: req.headers.get("x-humbral-buyer"),
    });
    try {
      const signer = await attestor();
      const ix = await recordSignalIx(signer, await curatorPda(address(wallet)), {
        unlocks: 1, agentCalls: isAgent ? 1 : 0, earnedUsdc: BigInt(Math.round(price * 1e6)),
      });
      await sendAttestorTx([ix], signer);
    } catch (e) {
      console.error("record_signal failed", e);
    }
  });

  return NextResponse.json({ curator: { wallet, name: c.name }, topic, items, paid: true });
}

async function priceFor(path: string) {
  const c = await getCurator(parse(path).wallet);
  return `$${Number(c?.price_usdc ?? 0.05).toFixed(2)}`;
}

export const GET = withX402(
  handler,
  {
    "/api/channel/[wallet]/[topic]": {
      accepts: [
        {
          scheme: "exact",
          network: NETWORK,
          price: (ctx) => priceFor(ctx.path),
          payTo: (ctx) => parse(ctx.path).wallet,
          maxTimeoutSeconds: 120,
        },
      ],
      description: "A verified human curator's full topic channel on Humbral (fresh picks + notes).",
      mimeType: "application/json",
    },
  },
  x402,
);
