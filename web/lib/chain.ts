// Server-side Solana helpers: RPC, attestor signer, sending transactions.
import "server-only";
import {
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  partiallySignTransactionMessageWithSigners,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  getSignatureFromTransaction,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import bs58 from "bs58";

export const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
export const rpc = createSolanaRpc(RPC_URL);
const rpcSubs = createSolanaRpcSubscriptions(RPC_URL.replace("https", "wss").replace("http", "ws"));

let attestorPromise: Promise<KeyPairSigner> | undefined;
export function attestor() {
  if (!attestorPromise) {
    const secret = process.env.ATTESTOR_SECRET;
    if (!secret) throw new Error("ATTESTOR_SECRET missing");
    attestorPromise = createKeyPairSignerFromBytes(bs58.decode(secret));
  }
  return attestorPromise;
}

/** Build a tx the user only needs to sign: Humbral's attestor pays all fees + rent and pre-signs. Base64 wire bytes. */
export async function buildUserTx(_wallet: Address, instructions: Instruction[]) {
  const sponsor = await attestor();
  const { value: blockhash } = await rpc.getLatestBlockhash().send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(sponsor, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const tx = await partiallySignTransactionMessageWithSigners(msg);
  return getBase64EncodedWireTransaction(tx);
}

/** Sign a tx paid and signed by the attestor alone. The signature is known before sending, so callers can save it first. */
export async function signAttestorTx(instructions: Instruction[], signer: KeyPairSigner) {
  const { value: blockhash } = await rpc.getLatestBlockhash().send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const tx = await signTransactionMessageWithSigners(msg);
  return { tx, signature: getSignatureFromTransaction(tx) };
}

export async function sendSignedTx(tx: Awaited<ReturnType<typeof signAttestorTx>>["tx"]) {
  await sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions: rpcSubs })(tx as never, { commitment: "confirmed" });
}

/** Send a tx paid and signed by the attestor alone (e.g. record_signal). */
export async function sendAttestorTx(instructions: Instruction[], signer: KeyPairSigner) {
  const { tx, signature } = await signAttestorTx(instructions, signer);
  await sendSignedTx(tx);
  return signature;
}
