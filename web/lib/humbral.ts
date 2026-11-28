// Client for the on-chain Humbral program (Anchor 1.2, deployed to devnet).
import {
  AccountRole,
  address,
  getAddressEncoder,
  getAddressDecoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

/** An account may be passed as a plain address or as a signer (so kit can collect signatures). */
export type Acc = Address | TransactionSigner;
const addrOf = (a: Acc): Address => (typeof a === "string" ? a : a.address);

export const PROGRAM_ID = address("H2gnbYgQnEfvuUcVZez3rpbe496XxHcWa14iXEg5fgLL");
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");

const DISC = {
  initializeConfig: [208, 127, 21, 1, 194, 190, 196, 70],
  registerCurator: [52, 114, 54, 130, 202, 91, 115, 104],
  linkHandle: [178, 141, 159, 232, 195, 244, 195, 187],
  commitBatch: [27, 234, 100, 224, 134, 31, 168, 142],
  recordSignal: [122, 41, 88, 240, 85, 26, 27, 125],
} as const;
export const CURATOR_ACCOUNT_DISC = [126, 235, 162, 20, 21, 83, 244, 236];

export const PLATFORMS = ["x", "tiktok", "instagram", "youtube", "substack", "web", "pinterest", "threads"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PROOF_WORLD_ID = 0;
export const PROOF_SEEKER_GENESIS = 1;

const enc = new TextEncoder();
const addrEnc = getAddressEncoder();

const u8 = (n: number) => Uint8Array.of(n);
const u16 = (n: number) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const u64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const str = (s: string) => { const d = enc.encode(s); return concat(u32(d.length), d); };
function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function pda(seeds: (string | Uint8Array)[]) {
  const [a] = await getProgramDerivedAddress({
    programAddress: PROGRAM_ID,
    seeds: seeds.map((s) => (typeof s === "string" ? enc.encode(s) : s)),
  });
  return a;
}
export const configPda = () => pda(["config"]);
export const curatorPda = (wallet: Address) => pda(["curator", addrEnc.encode(wallet) as Uint8Array]);
export const humanPda = (humanId: Uint8Array) => pda(["human", humanId]);
export const handlePda = (platform: number, handle: string) => pda(["handle", u8(platform), enc.encode(handle)]);
export const batchPda = (curator: Address, index: number) => pda(["batch", addrEnc.encode(curator) as Uint8Array, u32(index)]);

const W = AccountRole.WRITABLE, R = AccountRole.READONLY, WS = AccountRole.WRITABLE_SIGNER, RS = AccountRole.READONLY_SIGNER;
const ix = (accounts: [Acc, AccountRole][], data: Uint8Array): Instruction => ({
  programAddress: PROGRAM_ID,
  accounts: accounts.map(([a, role]) => (typeof a === "string" ? { address: a, role } : { address: a.address, role, signer: a })),
  data,
});

export async function initializeConfigIx(admin: Acc, attestor: Address) {
  return ix(
    [[admin, WS], [await configPda(), W], [SYSTEM_PROGRAM, R]],
    concat(Uint8Array.from(DISC.initializeConfig), addrEnc.encode(attestor) as Uint8Array),
  );
}

export async function registerCuratorIx(wallet: Acc, attestor: Acc, humanId: Uint8Array, proofKind: number, name: string, payer: Acc = attestor) {
  return ix(
    [[wallet, RS], [payer, WS], [attestor, RS], [await configPda(), W], [await curatorPda(addrOf(wallet)), W], [await humanPda(humanId), W], [SYSTEM_PROGRAM, R]],
    concat(Uint8Array.from(DISC.registerCurator), humanId, u8(proofKind), str(name)),
  );
}

export async function linkHandleIx(wallet: Acc, attestor: Acc, platform: number, handle: string, payer: Acc = attestor) {
  return ix(
    [[wallet, RS], [payer, WS], [attestor, RS], [await configPda(), R], [await curatorPda(addrOf(wallet)), W], [await handlePda(platform, handle), W], [SYSTEM_PROGRAM, R]],
    concat(Uint8Array.from(DISC.linkHandle), u8(platform), str(handle)),
  );
}

export async function commitBatchIx(wallet: Acc, payer: Acc, batchIndex: number, root: Uint8Array, itemCount: number, topicMask: number, section: number) {
  const curator = await curatorPda(addrOf(wallet));
  return ix(
    [[wallet, RS], [payer, WS], [curator, W], [await batchPda(curator, batchIndex), W], [SYSTEM_PROGRAM, R]],
    concat(Uint8Array.from(DISC.commitBatch), root, u32(itemCount), u16(topicMask), u8(section)),
  );
}

export type SignalDelta = { unlocks?: number; agentCalls?: number; adoptions?: number; deepCuts?: number; earnedUsdc?: bigint };
export async function recordSignalIx(attestor: Acc, curator: Address, d: SignalDelta) {
  return ix(
    [[attestor, RS], [await configPda(), R], [curator, W]],
    concat(
      Uint8Array.from(DISC.recordSignal),
      u32(d.unlocks ?? 0), u32(d.agentCalls ?? 0), u32(d.adoptions ?? 0), u32(d.deepCuts ?? 0), u64(d.earnedUsdc ?? 0n),
    ),
  );
}

export type CuratorAccount = {
  wallet: Address; humanId: Uint8Array; proofKind: number; name: string; handleCount: number;
  batchCount: number; itemCount: bigint; signalScore: bigint; unlocks: bigint; agentCalls: bigint;
  adoptions: bigint; deepCuts: bigint; earnedUsdc: bigint; createdAt: bigint;
};

export function decodeCurator(data: Uint8Array): CuratorAccount {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const wallet = getAddressDecoder().decode(data.slice(o, o + 32)); o += 32;
  const humanId = data.slice(o, o + 32); o += 32;
  const proofKind = data[o]; o += 1;
  const nlen = v.getUint32(o, true); o += 4;
  const name = new TextDecoder().decode(data.slice(o, o + nlen)); o += nlen;
  const handleCount = data[o]; o += 1;
  const batchCount = v.getUint32(o, true); o += 4;
  const r64 = () => { const x = v.getBigUint64(o, true); o += 8; return x; };
  const itemCount = r64(), signalScore = r64(), unlocks = r64(), agentCalls = r64(), adoptions = r64(), deepCuts = r64(), earnedUsdc = r64();
  const createdAt = v.getBigInt64(o, true);
  return { wallet, humanId, proofKind, name, handleCount, batchCount, itemCount, signalScore, unlocks, agentCalls, adoptions, deepCuts, earnedUsdc, createdAt };
}
