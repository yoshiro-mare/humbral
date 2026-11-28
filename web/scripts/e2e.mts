// End-to-end backend test with a throwaway curator keypair. Usage: tsx scripts/e2e.mts <baseUrl>
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createSolanaRpc, createSolanaRpcSubscriptions,
  createTransactionMessage, generateKeyPairSigner, getSignatureFromTransaction, pipe, sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
  getTransactionDecoder, partiallySignTransaction, getBase64EncodedWireTransaction, lamports, signBytes,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import bs58 from "bs58";
import { registerCuratorIx } from "../lib/humbral.ts";

const BASE = process.argv[2] ?? "http://localhost:3100";
const rpc = createSolanaRpc("https://api.devnet.solana.com");
const subs = createSolanaRpcSubscriptions("wss://api.devnet.solana.com");
const send = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions: subs });
const env = Object.fromEntries(readFileSync("/Users/carloshcano/Documents/Humbral /.env.local", "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

const admin = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"))));
const attestor = await createKeyPairSignerFromBytes(bs58.decode(env.ATTESTOR_SECRET));
const curator = await generateKeyPairSigner();
console.log("test curator", curator.address);

async function sendIxs(payer: typeof admin, ixs: any[]) {
  const { value: bh } = await rpc.getLatestBlockhash().send();
  const m = pipe(createTransactionMessage({ version: 0 }), (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m), (m) => appendTransactionMessageInstructions(ixs, m));
  const tx = await signTransactionMessageWithSigners(m);
  await send(tx as never, { commitment: "confirmed" });
  return getSignatureFromTransaction(tx);
}
async function signServerTx(b64: string) {
  const tx = getTransactionDecoder().decode(Buffer.from(b64, "base64"));
  const signed = await partiallySignTransaction([curator.keyPair], tx);
  const sig = await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: "base64" }).send();
  for (let i = 0; i < 30; i++) {
    const s = (await rpc.getSignatureStatuses([sig]).send()).value[0];
    if (s?.err) throw new Error("tx failed " + JSON.stringify(s.err));
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return sig;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("timeout");
}

let cookie = "";
async function api(path: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await fetch(BASE + path, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", cookie, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const text = await r.text();
  let j: any; try { j = JSON.parse(text); } catch { j = text.slice(0, 300); }
  return { status: r.status, j, headers: r.headers };
}
const step = (n: string, v: unknown) => console.log(`\n## ${n}\n`, typeof v === "string" ? v : JSON.stringify(v).slice(0, 700));

// fund
step("fund", await sendIxs(admin, [getTransferSolInstruction({ source: admin, destination: curator.address, amount: lamports(50_000_000n) })]));

// login
const { j: n } = await api(`/api/auth/nonce?wallet=${curator.address}`);
const sig = await signBytes(curator.keyPair.privateKey, new TextEncoder().encode(n.message));
step("login", (await api("/api/auth/login", { wallet: curator.address, nonce: n.nonce, signature: Buffer.from(sig).toString("base64") })).j);
step("me", (await api("/api/auth/me")).j);

// register (test-only: attestor co-signs directly instead of World ID)
const human = crypto.getRandomValues(new Uint8Array(32));
step("register on-chain", await sendIxs(curator as any, [await registerCuratorIx(curator, attestor, human, 0, "E2E Test", curator)]));
step("register confirm", (await api("/api/register/confirm", {})).j);

// share links → Firecrawl/Alexandria + Gemini + DB
for (const url of ["https://www.tiktok.com/@khaby.lame/video/7709194461913419038", "https://x.com/naval/status/1002103360646823936", "https://www.youtube.com/watch?v=ZvqYNSnsIDY", "https://www.solana.com/news"]) {
  const t0 = Date.now(); const r = await api("/api/share", { url, note: "e2e" }); step(`share ${url} (${Date.now() - t0}ms)`, r.j);
}

// seal batch
const b = await api("/api/batch", { section: "slice" });
step("batch prepare", { status: b.status, index: b.j.index, root: b.j.root, n: b.j.ids?.length, err: b.j.error });
if (b.j.transaction) {
  const s = await signServerTx(b.j.transaction);
  step("batch confirm", (await api("/api/batch/confirm", { index: b.j.index, root: b.j.root, ids: b.j.ids, signature: s })).j);
}

// public reads
step("leaderboard", (await api("/api/curators")).j);
step("profile", (await api(`/api/curators/${curator.address}`)).j);

// x402 challenge
const ch = await fetch(`${BASE}/api/channel/${curator.address}/comedy`);
step(`x402 challenge status ${ch.status}`, { header: (ch.headers.get("payment-required") ?? "").slice(0, 80), body: (await ch.text()).slice(0, 400) });
const pr = ch.headers.get("payment-required");
if (pr) step("decoded requirements", JSON.parse(Buffer.from(pr, "base64").toString()).accepts);
console.log("\nCURATOR", curator.address);
