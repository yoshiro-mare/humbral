// Verify a human (World ID or Seeker Genesis Token) and return a register_curator tx pre-signed by the attestor.
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { address, createNoopSigner, createSolanaRpc, fetchEncodedAccount, getAddressEncoder } from "@solana/kit";
import { getSeekerGenesisTokens } from "@solana-mobile/skr-genesis-token";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { attestor, buildUserTx, rpc } from "@/lib/chain";
import { humanPda, registerCuratorIx, PROOF_SEEKER_GENESIS, PROOF_WORLD_ID } from "@/lib/humbral";
import { WORLD_ACTION } from "@/lib/world";

const mainnet = createSolanaRpc(process.env.SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com");

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const body = await req.json();
  const name = String(body.name ?? "").trim().slice(0, 32);
  if (!name) return bad("name required");

  let humanId: Uint8Array;
  let proofKind: number;
  if (body.proof === "seeker") {
    const tokens = await getSeekerGenesisTokens(mainnet as never, address(wallet));
    if (!tokens.length) return bad("No Seeker Genesis Token in this wallet (mainnet)", 403);
    humanId = getAddressEncoder().encode(tokens[0].mint) as Uint8Array;
    proofKind = PROOF_SEEKER_GENESIS;
  } else {
    const env = process.env.WORLD_ENV ?? "production";
    const v = await fetch(`https://developer.world.org/api/v4/verify/${process.env.WORLD_RP_ID}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body.result, action: body.result?.action ?? WORLD_ACTION, environment: env }),
    }).then((r) => r.json());
    if (v?.success !== true) return bad(`World ID verification failed: ${v?.code ?? ""} ${v?.detail ?? ""}`, 403);
    const nullifier = String(v.nullifier ?? v.results?.[0]?.nullifier ?? body.result?.responses?.[0]?.nullifier);
    humanId = createHash("sha256").update(`world:${WORLD_ACTION}:${BigInt(nullifier).toString()}`).digest();
    proofKind = PROOF_WORLD_ID;
  }

  if ((await fetchEncodedAccount(rpc, await humanPda(humanId))).exists) return bad("This human already has a Humbral curator", 409);
  const w = address(wallet);
  const ix = await registerCuratorIx(createNoopSigner(w), await attestor(), humanId, proofKind, name);
  return NextResponse.json({ transaction: await buildUserTx(w, [ix]) });
});
