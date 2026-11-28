import { NextResponse } from "next/server";
import { address } from "@solana/kit";
import { getCreateAssociatedTokenIdempotentInstructionAsync } from "@solana-program/token";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { fetchCurator } from "@/lib/curators";
import { attestor, sendAttestorTx } from "@/lib/chain";
import { USDC_DEVNET } from "@/lib/x402";

export const POST = route(async () => {
  const wallet = await requireWallet();
  const c = await fetchCurator(wallet);
  if (!c) return bad("curator account not found on-chain yet", 404);
  const { error } = await db.from("curators").upsert({
    wallet, name: c.name, proof_kind: c.proofKind, human_id: Buffer.from(c.humanId).toString("hex"),
  }, { onConflict: "wallet" });
  if (error) throw error;

  // x402 pays the curator's USDC account directly, so make sure it exists (Humbral sponsors the rent).
  try {
    const signer = await attestor();
    const ix = await getCreateAssociatedTokenIdempotentInstructionAsync({
      payer: signer, owner: address(wallet), mint: address(USDC_DEVNET),
    });
    await sendAttestorTx([ix], signer);
  } catch (e) {
    console.error("create USDC account failed", e);
  }
  return NextResponse.json({ ok: true });
});
