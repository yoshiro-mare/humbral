// Unlock revenue. x402 pays the full price into Humbral's settlement wallet (the attestor): x402's exact scheme allows
// exactly one transfer to one wallet. Right after settlement, one Solana transaction sends every share out:
// creator 90% (80% with a referrer), referrer 10%, platform 10%. Every unlock is a ledger row in `unlocks`.
// Payouts are idempotent: the signature is saved before sending and checked on-chain before any retry.
import "server-only";
import { address, type Address, type Signature } from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { attestor, rpc, sendAttestorTx, sendSignedTx, signAttestorTx } from "./chain";
import { db } from "./db";
import { curatorPda, recordSignalIx } from "./humbral";
import { isWalletLike, split } from "./pricing";
import { USDC_DEVNET } from "./x402";

const USDC = address(USDC_DEVNET);
const DECIMALS = 6;
/** A blockhash lives ~60-90s. After this long an unconfirmed payout can't land anymore, so it's safe to send again. */
const LEASE_MS = 3 * 60_000;

/** x402 pays this wallet; the split goes out from here. */
export const settlementWallet = async () => (await attestor()).address;

/** Where the platform's 10% goes. Unset: it stays in the settlement wallet. */
export async function platformWallet(): Promise<Address> {
  const w = process.env.PLATFORM_WALLET;
  return isWalletLike(w) ? address(w) : settlementWallet();
}

/** The share link's wallet gets 10%, unless it's the curator, the buyer or Humbral itself. */
export async function validReferrer(ref: string | null | undefined, curator: string, buyer: string | null) {
  if (!isWalletLike(ref) || ref === curator || ref === buyer) return null;
  if (ref === (await settlementWallet()) || ref === (await platformWallet())) return null;
  return ref;
}

const usd = (units: bigint) => Number(units) / 1e6;
const units = (usdc: number | string | null) => BigInt(Math.round(Number(usdc ?? 0) * 1e6));
const ata = async (owner: Address) => (await findAssociatedTokenPda({ owner, mint: USDC, tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0];

type Sale = { curator: string; topic: string; buyer: string | null; kind: "human" | "agent"; price: number; paymentTx: string; referrer: string | null };

/** A settled x402 payment: write the ledger row, pay the shares out, bump the curator's on-chain signal. */
export async function recordSale(s: Sale) {
  const parts = split(s.price, !!s.referrer);
  const { data, error } = await db.from("unlocks").insert({
    curator_wallet: s.curator, topic: s.topic, buyer: s.buyer, kind: s.kind, amount_usdc: s.price, payment_tx: s.paymentTx,
    referrer: s.referrer, creator_usdc: usd(parts.creator), referrer_usdc: usd(parts.referrer), platform_usdc: usd(parts.platform),
    payout_status: "pending",
  }).select("id").single();
  if (error) {
    if (error.code === "23505") return; // this payment was already recorded
    throw error;
  }
  const payout = await payOut(data.id).catch((e) => console.error("payout", data.id, e));
  try {
    const signer = await attestor();
    const ix = await recordSignalIx(signer, await curatorPda(address(s.curator)), {
      unlocks: 1, agentCalls: s.kind === "agent" ? 1 : 0, earnedUsdc: parts.creator,
    });
    await sendAttestorTx([ix], signer);
  } catch (e) {
    console.error("record_signal failed", e);
  }
  return payout;
}

type Row = {
  id: string; curator_wallet: string; referrer: string | null; creator_usdc: number; referrer_usdc: number; platform_usdc: number;
  payout_tx: string | null; payout_status: string | null;
};

async function onChain(sig: string): Promise<"ok" | "failed" | "missing"> {
  const { value } = await rpc.getSignatureStatuses([sig as Signature], { searchTransactionHistory: true }).send();
  const st = value[0];
  if (!st) return "missing";
  if (st.err) return "failed";
  return st.confirmationStatus === "processed" ? "missing" : "ok";
}

/** Pay one unlock's shares in a single transaction. Safe to call again: it never pays the same unlock twice. */
export async function payOut(id: string) {
  // Lease the row so two callers can't pay it at once (and a previous attempt's blockhash has expired).
  const { data: claimed } = await db.from("unlocks").update({ payout_at: new Date().toISOString() })
    .eq("id", id).in("payout_status", ["pending", "failed"])
    .or(`payout_at.is.null,payout_at.lt.${new Date(Date.now() - LEASE_MS).toISOString()}`)
    .select("id,curator_wallet,referrer,creator_usdc,referrer_usdc,platform_usdc,payout_tx,payout_status");
  const u = (claimed as Row[] | null)?.[0];
  if (!u) return null;

  if (u.payout_tx && (await onChain(u.payout_tx)) === "ok") {
    await db.from("unlocks").update({ payout_status: "paid", payout_error: null }).eq("id", id);
    return u.payout_tx;
  }

  const signer = await attestor();
  const legs = ([[u.curator_wallet, u.creator_usdc], [u.referrer, u.referrer_usdc], [await platformWallet(), u.platform_usdc]] as const)
    .map(([w, amt]) => ({ owner: w, amount: units(amt) }))
    .filter((l): l is { owner: string; amount: bigint } => !!l.owner && l.amount > 0n && l.owner !== signer.address);
  if (legs.length === 0) {
    await db.from("unlocks").update({ payout_status: "paid" }).eq("id", id);
    return null;
  }

  const source = await ata(signer.address);
  const ixs = [];
  for (const l of legs) {
    const owner = address(l.owner);
    const destination = await ata(owner);
    ixs.push(getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: destination, owner, mint: USDC }));
    ixs.push(getTransferCheckedInstruction({ source, mint: USDC, destination, authority: signer, amount: l.amount, decimals: DECIMALS }));
  }
  const { tx, signature } = await signAttestorTx(ixs, signer);
  await db.from("unlocks").update({ payout_tx: signature }).eq("id", id);
  try {
    await sendSignedTx(tx);
    await db.from("unlocks").update({ payout_status: "paid", payout_error: null }).eq("id", id);
    return signature;
  } catch (e) {
    await db.from("unlocks").update({ payout_status: "failed", payout_error: (e instanceof Error ? e.message : String(e)).slice(0, 500) }).eq("id", id);
    throw e;
  }
}

/** Retry payouts that didn't confirm (cron, and opportunistically after each unlock). */
export async function retryPayouts(limit = 20) {
  const { data } = await db.from("unlocks").select("id").in("payout_status", ["pending", "failed"])
    .lt("created_at", new Date(Date.now() - LEASE_MS).toISOString()).order("created_at").limit(limit);
  const out = [];
  for (const { id } of data ?? []) {
    try {
      out.push({ id, tx: await payOut(id) });
    } catch (e) {
      out.push({ id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** How many people have paid for this curator's judgment. Sets their pricing tier. */
export async function unlockCount(curator: string) {
  const { count } = await db.from("unlocks").select("id", { count: "exact", head: true }).eq("curator_wallet", curator);
  return count ?? 0;
}
