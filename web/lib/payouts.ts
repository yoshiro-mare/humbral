// Unlock revenue. x402 pays the full price into Humbral's settlement wallet (the attestor): x402's exact scheme allows
// exactly one transfer to one wallet. Right after settlement, one Solana transaction sends every share out:
// creator 90% (80% with a referrer), referrer 10%, platform 10%. Every unlock is a ledger row in `unlocks`.
// A topic pass pays several curators from one payment: one row per curator, all with the same payment_tx, paid out
// together (in chunks of a few curators per transaction to stay under Solana's size limit).
// Payouts are idempotent: the signature is saved before sending and checked on-chain before any retry.
import "server-only";
import { address, type Address, type Instruction, type Signature } from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { attestor, rpc, sendAttestorTx, sendSignedTx, signAttestorTx } from "./chain";
import { db } from "./db";
import { curatorPda, recordSignalIx } from "./humbral";
import { isWalletLike, passSplit, split } from "./pricing";
import { USDC_DEVNET } from "./x402";

const USDC = address(USDC_DEVNET);
const DECIMALS = 6;
/** A blockhash lives ~60-90s. After this long an unconfirmed payout can't land anymore, so it's safe to send again. */
const LEASE_MS = 3 * 60_000;
/** Curators per payout transaction (each leg is an ATA-create + a transfer; ~6 legs fit comfortably in 1232 bytes). */
const CURATORS_PER_TX = 5;

/** x402 pays this wallet; the split goes out from here. */
export const settlementWallet = async () => (await attestor()).address;

/** Where the platform's 10% goes. Unset: it stays in the settlement wallet. */
export async function platformWallet(): Promise<Address> {
  const w = process.env.PLATFORM_WALLET;
  return isWalletLike(w) ? address(w) : settlementWallet();
}

/** The share link's wallet gets 10%, unless it's a curator being paid, the buyer or Humbral itself. */
export async function validReferrer(ref: string | null | undefined, curators: string | string[], buyer: string | null) {
  if (!isWalletLike(ref) || ref === buyer || ([] as string[]).concat(curators).includes(ref)) return null;
  if (ref === (await settlementWallet()) || ref === (await platformWallet())) return null;
  return ref;
}

const usd = (units: bigint) => Number(units) / 1e6;
const units = (usdc: number | string | null) => BigInt(Math.round(Number(usdc ?? 0) * 1e6));
const ata = async (owner: Address) => (await findAssociatedTokenPda({ owner, mint: USDC, tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0];

type Buyer = { buyer: string | null; kind: "human" | "agent"; paymentTx: string; referrer: string | null };

/** Bump each paid curator's on-chain signal (+1 unlock, earnings), all in one attestor transaction. */
async function recordSignals(kind: Buyer["kind"], earned: Map<string, bigint>) {
  try {
    const signer = await attestor();
    const ixs: Instruction[] = [];
    for (const [w, amount] of earned) {
      ixs.push(await recordSignalIx(signer, await curatorPda(address(w)), { unlocks: 1, agentCalls: kind === "agent" ? 1 : 0, earnedUsdc: amount }));
    }
    for (let i = 0; i < ixs.length; i += 6) await sendAttestorTx(ixs.slice(i, i + 6), signer);
  } catch (e) {
    console.error("record_signal failed", e);
  }
}

/** A settled profile unlock: write the ledger row, pay the shares out, bump the curator's on-chain signal. */
export async function recordSale(s: Buyer & { curator: string; topic: string; price: number }) {
  const parts = split(s.price, !!s.referrer);
  const { error } = await db.from("unlocks").insert({
    curator_wallet: s.curator, topic: s.topic, buyer: s.buyer, kind: s.kind, amount_usdc: s.price, payment_tx: s.paymentTx,
    referrer: s.referrer, creator_usdc: usd(parts.creator), referrer_usdc: usd(parts.referrer), platform_usdc: usd(parts.platform),
    payout_status: "pending", via: "profile",
  });
  if (error) {
    if (error.code === "23505") return; // this payment was already recorded
    throw error;
  }
  const payout = await payOut(s.paymentTx).catch((e) => console.error("payout", s.paymentTx, e));
  await recordSignals(s.kind, new Map([[s.curator, parts.creator]]));
  return payout;
}

/** A settled topic pass: one ledger row per curator (the first also carries platform + referrer), then one payout. */
export async function recordPassSale(s: Buyer & { topic: string; price: number; prices: Map<string, number> }) {
  const parts = passSplit(s.price, !!s.referrer, s.prices);
  const rows = [...parts.creators.entries()].map(([w, creator], i) => {
    const platform = i === 0 ? parts.platform : 0n, referrer = i === 0 ? parts.referrer : 0n;
    return {
      curator_wallet: w, topic: s.topic, buyer: s.buyer, kind: s.kind, payment_tx: s.paymentTx, via: "topic",
      amount_usdc: usd(creator + platform + referrer), referrer: s.referrer,
      creator_usdc: usd(creator), referrer_usdc: usd(referrer), platform_usdc: usd(platform), payout_status: "pending",
    };
  });
  if (!rows.length) return;
  const { error } = await db.from("unlocks").insert(rows);
  if (error) {
    if (error.code === "23505") return;
    throw error;
  }
  const payout = await payOut(s.paymentTx).catch((e) => console.error("payout", s.paymentTx, e));
  await recordSignals(s.kind, parts.creators);
  return payout;
}

type Row = {
  id: string; curator_wallet: string; referrer: string | null; creator_usdc: number; referrer_usdc: number; platform_usdc: number;
  payout_tx: string | null;
};

async function onChain(sig: string): Promise<"ok" | "failed" | "missing"> {
  const { value } = await rpc.getSignatureStatuses([sig as Signature], { searchTransactionHistory: true }).send();
  const st = value[0];
  if (!st) return "missing";
  if (st.err) return "failed";
  return st.confirmationStatus === "processed" ? "missing" : "ok";
}

const mark = (ids: string[], patch: Record<string, unknown>) => db.from("unlocks").update(patch).in("id", ids);

/** Pay every open share of one payment. Safe to call again: it never pays the same share twice. */
export async function payOut(paymentTx: string) {
  // Lease the rows so two callers can't pay them at once (and a previous attempt's blockhash has expired).
  const { data: claimed } = await db.from("unlocks").update({ payout_at: new Date().toISOString() })
    .eq("payment_tx", paymentTx).in("payout_status", ["pending", "failed"])
    .or(`payout_at.is.null,payout_at.lt.${new Date(Date.now() - LEASE_MS).toISOString()}`)
    .select("id,curator_wallet,referrer,creator_usdc,referrer_usdc,platform_usdc,payout_tx");
  let rows = (claimed ?? []) as Row[];
  if (!rows.length) return [];

  // Shares whose earlier transaction did land are done.
  const landed = new Set<string>();
  for (const sig of new Set(rows.map((r) => r.payout_tx).filter(Boolean) as string[])) if ((await onChain(sig)) === "ok") landed.add(sig);
  const done = rows.filter((r) => r.payout_tx && landed.has(r.payout_tx));
  if (done.length) await mark(done.map((r) => r.id), { payout_status: "paid", payout_error: null });
  rows = rows.filter((r) => !done.includes(r));

  const signer = await attestor();
  const platform = await platformWallet();
  const source = await ata(signer.address);
  const sigs: string[] = [];
  for (let i = 0; i < rows.length; i += CURATORS_PER_TX) {
    const chunk = rows.slice(i, i + CURATORS_PER_TX);
    const legs = new Map<string, bigint>();
    const add = (w: string | null, amt: number) => { if (w && w !== signer.address && units(amt) > 0n) legs.set(w, (legs.get(w) ?? 0n) + units(amt)); };
    for (const r of chunk) { add(r.curator_wallet, r.creator_usdc); add(r.referrer, r.referrer_usdc); add(platform, r.platform_usdc); }
    const ids = chunk.map((r) => r.id);
    if (!legs.size) { await mark(ids, { payout_status: "paid" }); continue; }

    const ixs: Instruction[] = [];
    for (const [w, amount] of legs) {
      const owner = address(w);
      const destination = await ata(owner);
      ixs.push(getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: destination, owner, mint: USDC }));
      ixs.push(getTransferCheckedInstruction({ source, mint: USDC, destination, authority: signer, amount, decimals: DECIMALS }));
    }
    const { tx, signature } = await signAttestorTx(ixs, signer);
    await mark(ids, { payout_tx: signature });
    try {
      await sendSignedTx(tx);
      await mark(ids, { payout_status: "paid", payout_error: null });
      sigs.push(signature);
    } catch (e) {
      await mark(ids, { payout_status: "failed", payout_error: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
      throw e;
    }
  }
  return sigs;
}

/** Retry payouts that didn't confirm (cron, and opportunistically after each unlock). */
export async function retryPayouts(limit = 20) {
  const { data } = await db.from("unlocks").select("payment_tx").in("payout_status", ["pending", "failed"])
    .not("payment_tx", "is", null).lt("created_at", new Date(Date.now() - LEASE_MS).toISOString()).order("created_at").limit(limit * 5);
  const payments = [...new Set((data ?? []).map((r) => r.payment_tx as string))].slice(0, limit);
  const out = [];
  for (const p of payments) {
    try {
      out.push({ payment: p, txs: await payOut(p) });
    } catch (e) {
      out.push({ payment: p, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** How many people have paid for this curator's judgment (profile unlocks and topic passes). Sets their pricing tier. */
export async function unlockCount(curator: string) {
  const { count } = await db.from("unlocks").select("id", { count: "exact", head: true }).eq("curator_wallet", curator);
  return count ?? 0;
}
