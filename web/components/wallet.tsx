"use client";
// Wallet Standard connection (Phantom, Solflare, Backpack…), sign-in, and helpers to send server-built txs.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useConnect, useDisconnect, useWallets, type UiWallet, type UiWalletAccount } from "@wallet-standard/react";
import { useSignAndSendTransaction, useSignMessage, useWalletAccountTransactionSigner } from "@solana/react";
import { getBase58Decoder } from "@solana/kit";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactSvmScheme } from "@x402/svm/exact/client";

export const CHAIN = "solana:devnet" as const;
const KEY = "humbral-wallet";

type Me = {
  wallet: string | null; curator: Record<string, unknown> | null;
  handles: {
    platform: string; handle: string; verified: boolean; verify_code: string | null; synced_at?: string | null;
    /** Last time Humbral read the bio for a pending check, and what it saw. */
    checked_at?: string | null; seen_bio?: string | null;
    /** Proven handles go on Solana with the next seal (one signature for all accounts). */
    on_chain?: boolean;
  }[];
  stats?: { creations: number; slice: number; unsealed: number; unlinked?: number };
  pricing?: { price: number; unlocks: number; max: number | null; canSet: boolean; next: { at: number; max: number | null } | null } | null;
};
type Ctx = {
  account?: UiWalletAccount;
  setAccount: (a?: UiWalletAccount) => void;
  wallets: readonly UiWallet[];
  me: Me | null;
  refreshMe: () => Promise<void>;
};
const WalletCtx = createContext<Ctx | null>(null);
export const useWallet = () => {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("WalletProvider missing");
  return c;
};

export function WalletProvider({ children }: { children: ReactNode }) {
  const wallets = useWallets();
  const solana = useMemo(() => wallets.filter((w) => w.chains.some((c) => c.startsWith("solana:"))), [wallets]);
  const [account, setAccountState] = useState<UiWalletAccount>();
  const [me, setMe] = useState<Me | null>(null);

  const refreshMe = useCallback(async () => {
    setMe(await fetch("/api/auth/me").then((r) => r.json()));
  }, []);
  useEffect(() => { void refreshMe(); }, [refreshMe]);

  // restore last account
  useEffect(() => {
    if (account) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    if (!saved) return;
    for (const w of solana) for (const a of w.accounts) if (`${w.name}:${a.address}` === saved) setAccountState(a);
  }, [solana, account]);

  const setAccount = useCallback((a?: UiWalletAccount) => {
    setAccountState(a);
    try {
      if (!a) localStorage.removeItem(KEY);
      else {
        const w = solana.find((w) => w.accounts.some((x) => x.address === a.address));
        if (w) localStorage.setItem(KEY, `${w.name}:${a.address}`);
      }
    } catch {}
  }, [solana]);

  return <WalletCtx.Provider value={{ account, setAccount, wallets: solana, me, refreshMe }}>{children}</WalletCtx.Provider>;
}

function WalletOption({ wallet, onPick }: { wallet: UiWallet; onPick: (a: UiWalletAccount) => void }) {
  const [busy, connect] = useConnect(wallet);
  return (
    <button
      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-ink/5"
      disabled={busy}
      onClick={async () => {
        const accounts = await connect();
        if (accounts[0]) onPick(accounts[0]);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={wallet.icon} alt="" className="h-6 w-6 rounded" />
      <span>{busy ? "Connecting…" : wallet.name}</span>
    </button>
  );
}

function Disconnect({ wallet }: { wallet: UiWallet }) {
  const { setAccount, refreshMe } = useWallet();
  const [, disconnect] = useDisconnect(wallet);
  return (
    <button
      className="hidden pr-2 text-xs text-muted hover:text-fg sm:inline"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        await disconnect().catch(() => {});
        setAccount(undefined);
        await refreshMe();
      }}
    >
      Disconnect
    </button>
  );
}

export function WalletButton() {
  const { account, setAccount, wallets, me } = useWallet();
  const [open, setOpen] = useState(false);
  const current = wallets.find((w) => account && w.accounts.some((a) => a.address === account.address));
  if (account && current) {
    return (
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-2 rounded-full bg-white/60 px-3 py-1.5 text-xs text-fg/85">
          <span className={`h-1.5 w-1.5 rounded-full ${me?.wallet === account.address ? "bg-sage" : "bg-sand"}`} />
          {account.address.slice(0, 4)}…{account.address.slice(-4)}
        </span>
        <Disconnect wallet={current} />
      </div>
    );
  }
  return (
    <div className="relative">
      <button className="btn py-2" onClick={() => setOpen((o) => !o)}>Connect</button>
      {open && (
        <div className="absolute right-0 z-40 mt-3 w-72 space-y-2 rounded-3xl border border-line bg-white/90 p-3 shadow-2xl backdrop-blur-xl">
          {wallets.map((w) => (
            <WalletOption key={w.name} wallet={w} onPick={(a) => { setAccount(a); setOpen(false); }} />
          ))}
          <MoreWallets installed={wallets.map((w) => w.name.toLowerCase())} />
        </div>
      )}
    </div>
  );
}

/** Sign-in-with-Solana. */
export function useSignIn(account: UiWalletAccount) {
  const signMessage = useSignMessage(account);
  const { refreshMe } = useWallet();
  return useCallback(async () => {
    const { nonce, message } = await fetch(`/api/auth/nonce?wallet=${account.address}`).then((r) => r.json());
    const { signature } = await signMessage({ message: new TextEncoder().encode(message) });
    const r = await fetch("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet: account.address, nonce, signature: btoa(String.fromCharCode(...signature)) }),
    });
    if (!r.ok) throw new Error((await r.json()).error);
    await refreshMe();
  }, [account, signMessage, refreshMe]);
}

/**
 * For a connected wallet that isn't signed in: what it unlocked before stays hidden until it proves it's theirs.
 * (Paying signs you in on its own; this is for coming back later or on another browser.)
 */
export function SignInToSee({ account, className = "" }: { account: UiWalletAccount; className?: string }) {
  const { me } = useWallet();
  const signIn = useSignIn(account);
  const [busy, setBusy] = useState(false);
  if (me?.wallet === account.address) return null;
  return (
    <button className={`text-xs underline-offset-4 hover:underline ${className}`} disabled={busy}
      onClick={async () => { setBusy(true); try { await signIn(); } catch {} finally { setBusy(false); } }}>
      {busy ? "Confirm in your wallet…" : "Unlocked these before? Sign in to see them"}
    </button>
  );
}

/** Sign + send a base64 transaction that the server pre-built (and pre-signed as attestor). Returns the signature. */
export function useSendServerTx(account: UiWalletAccount) {
  const send = useSignAndSendTransaction(account, CHAIN);
  return useCallback(async (b64: string) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const { signature } = await send({ transaction: bytes });
    return getBase58Decoder().decode(signature);
  }, [send]);
}

/** fetch() that pays x402 challenges with the connected wallet (USDC on devnet). */
export function usePaidFetch(account: UiWalletAccount) {
  const signer = useWalletAccountTransactionSigner(account, CHAIN);
  return useMemo(() => {
    const client = new x402Client().register("solana:*", new ExactSvmScheme(signer, { rpcUrl: "https://api.devnet.solana.com" }));
    return wrapFetchWithPayment(fetch, client);
  }, [signer]);
}

/** Wait until a devnet signature is confirmed (simple polling). */
export async function waitForConfirm(signature: string) {
  for (let i = 0; i < 30; i++) {
    const r = await fetch("https://api.devnet.solana.com", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature]] }),
    }).then((r) => r.json());
    const s = r.result?.value?.[0];
    if (s?.err) throw new Error("transaction failed on-chain");
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return;
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error("timed out waiting for confirmation");
}

const KNOWN = [
  { name: "Phantom", install: "https://phantom.com/download", mobile: (u: string) => `https://phantom.app/ul/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(u)}` },
  { name: "Solflare", install: "https://solflare.com/download", mobile: (u: string) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(u)}` },
  { name: "Jupiter", install: "https://jup.ag/mobile", mobile: null },
  { name: "Backpack", install: "https://backpack.app/download", mobile: null },
];

/** Any Wallet Standard wallet appears above automatically; this lists popular ones that aren't installed, plus
 *  "open in app" links for phones (mobile browsers have no extensions). */
function MoreWallets({ installed }: { installed: string[] }) {
  const isMobile = typeof navigator !== "undefined" && /iPhone|iPad|Android/i.test(navigator.userAgent);
  const here = typeof window !== "undefined" ? window.location.href : "";
  const missing = KNOWN.filter((k) => !installed.some((n) => n.includes(k.name.toLowerCase())));
  if (!missing.length) return null;
  return (
    <div className="space-y-1 border-t border-line pt-2">
      <p className="text-xs text-muted">{isMobile ? "Open Humbral inside your wallet app:" : "Other Solana wallets (install, then reload):"}</p>
      {missing.map((k) => {
        const href = isMobile && k.mobile ? k.mobile(here) : k.install;
        return (
          <a key={k.name} href={href} target="_blank" rel="noreferrer" className="block rounded-2xl px-3 py-2 text-sm text-muted transition hover:bg-ink/5 hover:text-fg">
            {k.name} ↗
          </a>
        );
      })}
    </div>
  );
}
