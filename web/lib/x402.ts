// x402 resource server: USDC on Solana devnet, settled through a public facilitator.
import "server-only";
import { x402ResourceServer } from "@x402/next";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactSvmScheme } from "@x402/svm/exact/server";

export const NETWORK = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1" as const; // devnet
export const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const facilitator = new HTTPFacilitatorClient({ url: process.env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator" });
/** What each settled payment actually moved (USDC base units, from the server's own requirements), by transaction. */
const settledAmounts = new Map<string, bigint>();
export const x402 = new x402ResourceServer(facilitator).register(NETWORK, new ExactSvmScheme())
  .onAfterSettle(async ({ requirements, result }) => {
    if (result.success && result.transaction) settledAmounts.set(result.transaction, BigInt(result.amount ?? requirements.amount));
  });

/** The USDC a settled payment moved. Payouts split this, never a price looked up again later. Reads once. */
export function takeSettledUsdc(transaction: string): number | null {
  const units = settledAmounts.get(transaction);
  settledAmounts.delete(transaction);
  return units === undefined ? null : Number(units) / 1e6;
}
