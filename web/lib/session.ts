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

const MAX_AGE = 60 * 60 * 24 * 7;
const cookieValue = (wallet: string) => { const v = `${wallet}.${Date.now()}`; return `${v}.${mac(v)}`; };
const cookieOpts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE };

export async function setSession(wallet: string) {
  (await cookies()).set(COOKIE, cookieValue(wallet), cookieOpts);
}

/**
 * Sign in the wallet that just paid (on the response that delivers what they bought). Settling an x402 payment proves
 * they hold that wallet's key as surely as signing the login message does, and it's what lets them see their
 * purchases again later.
 */
export function setSessionOn(res: { cookies: { set: (name: string, value: string, opts: typeof cookieOpts) => unknown } }, wallet: string) {
  res.cookies.set(COOKIE, cookieValue(wallet), cookieOpts);
}

/** The wallet a raw session cookie value proves, or null when it's missing or forged. */
export function walletFromSession(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const i = raw.lastIndexOf(".");
  if (i < 0) return null;
  const v = raw.slice(0, i), sig = raw.slice(i + 1);
  const a = Buffer.from(sig), b = Buffer.from(mac(v));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return v.split(".")[0];
}

/** Same, from a raw Cookie header (where only headers are at hand, like x402's price callback). */
export function walletFromCookieHeader(header: string | null | undefined): string | null {
  const m = header?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return walletFromSession(m ? decodeURIComponent(m[1]) : null);
}

export async function getSessionWallet(): Promise<string | null> {
  return walletFromSession((await cookies()).get(COOKIE)?.value);
}

export async function requireWallet() {
  const w = await getSessionWallet();
  if (!w) throw new Response(JSON.stringify({ error: "sign in first" }), { status: 401 });
  return w;
}
