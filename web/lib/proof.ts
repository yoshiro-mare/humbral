import "server-only";
import { createHmac } from "node:crypto";

/** One stable proof code per curator wallet (no storage needed). */
export const proofCode = (wallet: string) =>
  `humbral-${createHmac("sha256", process.env.SESSION_SECRET!).update(`proof:${wallet}`).digest("hex").slice(0, 6)}`;
