// Sign-in with Solana: the wallet signs a short message; we set an HMAC-signed cookie.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { address, getPublicKeyFromAddress, signatureBytes, verifySignature } from "@solana/kit";

const COOKIE = "humbral_session";
const secret = () => process.env.SESSION_SECRET!;
const mac = (v: string) => createHmac("sha256", secret()).update(v).digest("base64url");

export function loginMessage(wallet: string, nonce: string) {
  return `Sign in to Humbral\nWallet: ${wallet}\nNonce: ${nonce}`;
}

export async function verifyLogin(wallet: string, nonce: string, sigB64: string) {
  const ts = Number(nonce.split(".")[0]);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 10 * 60_000) return false;
  const key = await getPublicKeyFromAddress(address(wallet));
  const msg = new TextEncoder().encode(loginMessage(wallet, nonce));
  return verifySignature(key, signatureBytes(Uint8Array.from(Buffer.from(sigB64, "base64"))), msg);
}

export async function setSession(wallet: string) {
  const v = `${wallet}.${Date.now()}`;
  (await cookies()).set(COOKIE, `${v}.${mac(v)}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
}

export async function getSessionWallet(): Promise<string | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const i = raw.lastIndexOf(".");
  const v = raw.slice(0, i), sig = raw.slice(i + 1);
  const a = Buffer.from(sig), b = Buffer.from(mac(v));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return v.split(".")[0];
}

export async function requireWallet() {
  const w = await getSessionWallet();
  if (!w) throw new Response(JSON.stringify({ error: "sign in first" }), { status: 401 });
  return w;
}
