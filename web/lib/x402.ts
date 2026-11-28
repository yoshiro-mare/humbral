// x402 resource server: USDC on Solana devnet, settled through a public facilitator.
import "server-only";
import { x402ResourceServer } from "@x402/next";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactSvmScheme } from "@x402/svm/exact/server";

export const NETWORK = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1" as const; // devnet
export const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const facilitator = new HTTPFacilitatorClient({ url: process.env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator" });
export const x402 = new x402ResourceServer(facilitator).register(NETWORK, new ExactSvmScheme());
