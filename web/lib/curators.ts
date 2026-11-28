import "server-only";
import { address, fetchEncodedAccount, getBase64Encoder } from "@solana/kit";
import { rpc } from "./chain";
import { curatorPda, decodeCurator, PROGRAM_ID, CURATOR_ACCOUNT_DISC, type CuratorAccount } from "./humbral";
import bs58 from "bs58";

export async function fetchCurator(wallet: string): Promise<CuratorAccount | null> {
  const acc = await fetchEncodedAccount(rpc, await curatorPda(address(wallet)));
  return acc.exists ? decodeCurator(acc.data) : null;
}

/** All curator accounts on-chain (the leaderboard source of truth). */
export async function fetchAllCurators(): Promise<CuratorAccount[]> {
  const res = await rpc
    .getProgramAccounts(PROGRAM_ID, {
      encoding: "base64",
      filters: [{ memcmp: { offset: 0n, bytes: bs58.encode(Uint8Array.from(CURATOR_ACCOUNT_DISC)) as never, encoding: "base58" } }],
    })
    .send();
  const b64 = getBase64Encoder();
  return (res as unknown as { account: { data: [string, string] } }[]).map((r) => decodeCurator(b64.encode(r.account.data[0]) as Uint8Array));
}

export const serialize = (c: CuratorAccount) => ({
  ...c,
  humanId: Buffer.from(c.humanId).toString("hex"),
  itemCount: Number(c.itemCount), signalScore: Number(c.signalScore), unlocks: Number(c.unlocks), agentCalls: Number(c.agentCalls),
  adoptions: Number(c.adoptions), deepCuts: Number(c.deepCuts), earnedUsdc: Number(c.earnedUsdc) / 1e6, createdAt: Number(c.createdAt),
});
