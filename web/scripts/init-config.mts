import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createSolanaRpc, createSolanaRpcSubscriptions,
  createTransactionMessage, getSignatureFromTransaction, pipe, sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners, address,
} from "@solana/kit";
import { initializeConfigIx, configPda } from "../lib/humbral.ts";

const rpc = createSolanaRpc("https://api.devnet.solana.com");
const subs = createSolanaRpcSubscriptions("wss://api.devnet.solana.com");
const admin = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"))));
const attestor = address(process.argv[2]);
const cfg = await configPda();
const existing = await rpc.getAccountInfo(cfg).send();
if (existing.value) { console.log("config already exists", cfg); process.exit(0); }
const { value: bh } = await rpc.getLatestBlockhash().send();
const msg = pipe(createTransactionMessage({ version: 0 }), (m) => setTransactionMessageFeePayerSigner(admin, m),
  (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m), async (m) => appendTransactionMessageInstructions([await initializeConfigIx(admin, attestor)], m));
const tx = await signTransactionMessageWithSigners(await msg);
await sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions: subs })(tx as never, { commitment: "confirmed" });
console.log("config", cfg, "tx", getSignatureFromTransaction(tx));
