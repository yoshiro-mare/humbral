"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { IDKitRequestWidget, deviceLegacy, type IDKitResult, type RpContext } from "@worldcoin/idkit";
import type { UiWalletAccount } from "@wallet-standard/react";
import { Check, Link as LinkIcon, Phone, Seal, Upload } from "@/components/icons";
import { spaced, TOPIC_LABEL } from "@/components/ui";
import { useSendServerTx, useSignIn, useWallet, waitForConfirm } from "@/components/wallet";
import { BASE_PRICE, creatorPct, PLATFORM_PCT, priceError, REFERRER_PCT, TIERS } from "@/lib/pricing";

const WORLD_ACTION = "register-curator";

async function post(path: string, body?: unknown) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

function Step({ n, title, hint, done, children }: { n: number; title: string; hint?: string; done?: boolean; children?: React.ReactNode }) {
  return (
    <section className={`rise card space-y-5 ${done ? "opacity-90" : ""}`}>
      <div className="flex items-start gap-4">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm ${done ? "bg-sage text-cream-ink" : "border border-ink/15 text-fg/80"}`}>
          {done ? <Check className="h-4 w-4" /> : n}
        </span>
        <div>
          <h2 className="display text-xl">{title}</h2>
          {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
        </div>
      </div>
      {children && <div className="sm:pl-13">{children}</div>}
    </section>
  );
}

function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setMsg(null);
    try {
      const t = await fn();
      if (t) setMsg({ ok: true, text: t });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  const Msg = () => (msg ? <p className={`rounded-2xl px-4 py-3 text-sm ${msg.ok ? "bg-sage/10 text-sage" : "bg-rose/10 text-rose"}`}>{msg.text}</p> : null);
  return { busy, run, Msg };
}

function Register({ account }: { account: UiWalletAccount }) {
  const { refreshMe } = useWallet();
  const sendTx = useSendServerTx(account);
  const { busy, run, Msg } = useAction();
  const [name, setName] = useState("");
  const [rp, setRp] = useState<RpContext | null>(null);
  const [open, setOpen] = useState(false);

  const finish = async (body: unknown) => {
    const { transaction } = await post("/api/register", body);
    const sig = await sendTx(transaction);
    await waitForConfirm(sig);
    await post("/api/register/confirm");
    await refreshMe();
    return "You're a verified Humbral curator. Your account is on Solana.";
  };

  return (
    <div className="space-y-3">
      <input className="input max-w-sm" placeholder="Display name (e.g. María)" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-wrap gap-3">
        <button className="btn" disabled={!name || !!busy} onClick={() => run("world", async () => {
          const r = await fetch("/api/world/rp-signature").then((r) => r.json());
          if (r.error) throw new Error(r.error);
          setRp(r); setOpen(true);
        })}>
          {busy === "world" ? "Opening World ID…" : "Verify with World ID"}
        </button>
        <button className="btn-ghost" disabled={!name || !!busy} onClick={() => run("seeker", () => finish({ proof: "seeker", name }))}>
          {busy === "seeker" ? "Checking Seeker Genesis Token…" : "I own a Seeker (Genesis Token)"}
        </button>
      </div>
      <p className="text-xs text-muted">One human, one curator. The check signs your registration on Solana, so nobody can register twice.</p>
      {rp && (
        <IDKitRequestWidget
          open={open}
          onOpenChange={setOpen}
          app_id={process.env.NEXT_PUBLIC_WORLD_APP_ID as `app_${string}`}
          action={WORLD_ACTION}
          rp_context={rp}
          allow_legacy_proofs={true}
          environment={(process.env.NEXT_PUBLIC_WORLD_ENV as "production" | "staging") ?? "production"}
          preset={deviceLegacy({ signal: account.address })}
          onSuccess={(result: IDKitResult) => run("world", () => finish({ proof: "world", name, result }))}
          onError={(code) => run("world", async () => { throw new Error(`World ID: ${code}`); })}
        />
      )}
      <Msg />
    </div>
  );
}

function Handles() {
  const { me, refreshMe } = useWallet();
  const { busy, run, Msg } = useAction();
  const [code, setCode] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const verified = (me?.handles ?? []).filter((h) => h.verified);
  // Saved checks whose code wasn't in the bio yet: Humbral keeps re-reading them (here on open, and daily).
  const pending = (me?.handles ?? []).filter((h) => !h.verified && h.checked_at);
  const rechecked = useRef(false);
  const PL: Record<string, string> = { x: "X", tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };

  useEffect(() => {
    fetch("/api/handles/code").then((r) => r.json()).then((j) => setCode(j.code ?? null));
  }, []);

  const recheck = async () => {
    const r = await post("/api/handles/recheck");
    await refreshMe();
    return r.results as { platform: string; handle: string; verified: boolean }[];
  };

  useEffect(() => {
    if (!pending.length || rechecked.current) return;
    rechecked.current = true;
    void recheck().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.length]);

  return (
    <div className="space-y-3">
      {verified.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {verified.map((h) => <span key={h.platform + h.handle} className="chip border-good text-good">✓ {PL[h.platform] ?? h.platform} @{h.handle}</span>)}
        </div>
      )}
      {pending.length > 0 && (
        <div className="space-y-1 text-xs text-muted">
          {pending.map((h) => (
            <p key={h.platform + h.handle}>
              Checking {PL[h.platform] ?? h.platform} @{h.handle} for your code on our own (last look {ago(h.checked_at) ?? "just now"}).{" "}
              <button className="text-sand underline-offset-4 hover:underline disabled:opacity-50" disabled={!!busy} onClick={() => run("recheck", async () => {
                const res = await recheck();
                const hit = res.filter((r) => r.verified).map((r) => `@${r.handle}`);
                return hit.length ? `${hit.join(", ")} verified. Your posts are on their way in below.` : "Not there yet. We'll keep checking.";
              })}>{busy === "recheck" ? "Checking…" : "Check now"}</button>
            </p>
          ))}
        </div>
      )}
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>
          Add this code to your <b className="text-fg">bio</b> on TikTok, Instagram, X or YouTube (or post it on X):{" "}
          {code && (
            <button className="ml-1 rounded bg-panel2 px-2 py-0.5 font-mono text-accent" onClick={() => {
              navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
            }}>{code} {copied ? "✓ copied" : "⧉"}</button>
          )}
        </li>
        <li>Paste your <b className="text-fg">profile link</b> (or the post link) and press Verify. Then you can remove the code.</li>
        <li className="list-none text-xs">Free, and no signature here: your accounts go on Solana together the next time you seal.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-lg" placeholder="https://www.tiktok.com/@you  ·  instagram.com/you  ·  x.com/you  ·  or a post link" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn" disabled={!url || !!busy} onClick={() => run("verify", async () => {
          const r = await post("/api/handles/verify", { url });
          if (r.alreadyVerified) return `@${r.handle} is already verified.`;
          await refreshMe();
          if (!r.verified) {
            // TikTok lags by hours (nothing the curator did wrong); elsewhere we read the bio live, so a miss is real.
            if (r.platform === "tiktok") return r.message;
            throw new Error(r.message);
          }
          setUrl("");
          return `${PL[r.platform]} @${r.handle} verified. Your posts are on their way in below. You can remove the code now.`;
        })}>{busy === "verify" ? "Reading your bio…" : "Verify"}</button>
      </div>
      <Msg />
    </div>
  );
}

const PLATFORM: Record<string, string> = { x: "X", tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };
const STALE_MS = 6 * 3_600_000; // keep in sync with lib/sync.ts

function ago(iso?: string | null) {
  if (!iso) return null;
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

type SyncResult = { platform: string; handle: string; added: number; error?: string };

function Imports({ account, shareToken }: { account: UiWalletAccount; shareToken: string }) {
  const { me, refreshMe } = useWallet();
  const sendTx = useSendServerTx(account);
  const { busy, run, Msg } = useAction();
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [phone, setPhone] = useState(false);
  const tried = useRef(new Set<string>());
  const appUrl = typeof window !== "undefined" ? window.location.origin : "";
  const verified = (me?.handles ?? []).filter((h) => h.verified);
  const stats = me?.stats;

  const sync = async (staleOnly: boolean): Promise<SyncResult[]> => {
    setSyncing(true);
    try {
      const r = await post("/api/import/creations", { stale_only: staleOnly });
      await refreshMe();
      return r.results;
    } finally {
      setSyncing(false);
    }
  };

  // What you make comes in on its own: any verified handle that was never synced (or is stale) syncs when you open this.
  useEffect(() => {
    const due = verified
      .filter((h) => h.synced_at !== undefined) // undefined = DB not migrated yet: don't re-sync on every visit
      .filter((h) => !h.synced_at || Date.now() - Date.parse(h.synced_at) > STALE_MS)
      .map((h) => `${h.platform}:${h.handle}`)
      .filter((k) => !tried.current.has(k));
    if (!due.length) return;
    due.forEach((k) => tried.current.add(k));
    void sync(true).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.handles]);

  const addLink = () => run("share", async () => {
    const r = await post("/api/share", { url, note });
    setUrl(""); setNote("");
    await refreshMe();
    return `Added${r.topic ? ` to ${TOPIC_LABEL[r.topic] ?? r.topic}` : ""}.`;
  });

  const importLikes = (file: File) => run("export", async () => {
    const fd = new FormData();
    fd.set("file", file);
    const r = await fetch("/api/import/export", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    await refreshMe();
    return j.added ? `Brought in ${j.added} of your likes.` : `Found ${j.found} liked links, all already in your slice.`;
  });

  const seal = () => run("seal", async () => {
    const b = await post("/api/batch");
    const sig = await sendTx(b.transaction);
    await waitForConfirm(sig);
    await post("/api/batch/confirm", { batches: b.batches, signature: sig });
    await refreshMe();
    const accounts = (b.handles ?? []).map((h: { handle: string }) => `@${h.handle}`);
    return `On Solana: ${[b.count ? `${b.count} item${b.count === 1 ? "" : "s"}` : "", accounts.join(", ")].filter(Boolean).join(" and ")}.`;
  });
  const unlinked = stats?.unlinked ?? 0;
  const toSeal = [
    unlinked ? `${unlinked} account${unlinked === 1 ? "" : "s"}` : "",
    stats?.unsealed ? `${stats.unsealed} new item${stats.unsealed === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" and ");

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-4 rounded-3xl border border-white/60 bg-white/35 p-5 backdrop-blur-xl">
        <p className="eyebrow">{spaced("your content")}</p>
        {verified.length === 0 ? (
          <p className="text-sm text-muted">Connect an account in step 3 and your posts will come in here on their own.</p>
        ) : (
          <>
            <p className="display text-3xl">{stats?.creations ?? 0} <span className="text-sm text-muted">posts</span></p>
            <ul className="space-y-1.5 text-sm">
              {verified.map((h) => (
                <li key={h.platform + h.handle} className="flex items-center justify-between gap-3">
                  <span className="text-fg/85">{PLATFORM[h.platform] ?? h.platform} @{h.handle}</span>
                  <span className="text-xs text-muted">{syncing ? "syncing…" : ago(h.synced_at) ?? "waiting"}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">
              New posts and their views update every day.{" "}
              <button className="text-sand underline-offset-4 hover:underline disabled:opacity-50" disabled={syncing || !!busy} onClick={() => run("sync", async () => {
                const res = await sync(false);
                const added = res.reduce((n, r) => n + r.added, 0);
                const failed = res.filter((r) => r.error).map((r) => `@${r.handle}`);
                return (added ? `${added} new post${added === 1 ? "" : "s"}.` : "You're up to date.") + (failed.length ? ` Couldn't reach ${failed.join(", ")}.` : "");
              })}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>
            </p>
          </>
        )}
      </div>

      <div className="space-y-3 rounded-3xl border border-white/60 bg-white/35 p-5 backdrop-blur-xl">
        <p className="eyebrow">{spaced("your slice")}</p>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (url && !busy) addLink(); }}>
          <div className="flex gap-2">
            <input className="input" placeholder="Paste a link: TikTok, X, Instagram, YouTube, any article" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button className="btn shrink-0" disabled={!url || !!busy}><LinkIcon className="h-4 w-4" />{busy === "share" ? "Reading…" : "Add"}</button>
          </div>
          {url && <input className="input" placeholder="Why it matters (optional)" value={note} maxLength={280} onChange={(e) => setNote(e.target.value)} />}
        </form>
        <p className="text-xs text-muted">It lands in the right channel by itself.</p>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <label className={`btn-ghost cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`} title="The data export from TikTok, X or Instagram (JSON or HTML). We bring in your latest 20.">
            <Upload className="h-4 w-4" />{busy === "export" ? "Bringing in your likes…" : "Upload your likes"}
            <input type="file" accept=".json,.js,.html,.txt,.csv" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) importLikes(f);
            }} />
          </label>
          <button className="btn-ghost" aria-expanded={phone} onClick={() => setPhone((p) => !p)}><Phone className="h-4 w-4" />From your iPhone</button>
        </div>
        <p className="text-xs text-muted">Likes: your TikTok, X or Instagram data export. We bring in your latest 20.</p>
      </div>

      {phone && (
        <div className="rounded-3xl border border-white/60 bg-white/35 p-5 backdrop-blur-xl md:col-span-2">
          <p className="font-medium">Share from your iPhone in one tap</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Open <b className="text-fg">Shortcuts</b> → New Shortcut → tap ⓘ → turn on <b className="text-fg">Show in Share Sheet</b> (input: URLs, Text).</li>
            <li>Add <b className="text-fg">Get Contents of URL</b>: URL <code className="text-accent">{appUrl}/api/share</code>, Method <b className="text-fg">POST</b>.</li>
            <li>Headers: <code className="text-accent">x-humbral-token</code> = <code className="break-all text-accent">{shareToken}</code></li>
            <li>Request Body <b className="text-fg">JSON</b>: key <code className="text-accent">url</code> = <i>Shortcut Input</i>.</li>
            <li>Name it <b className="text-fg">Send to Humbral</b>. In TikTok, X or Instagram tap Share → Send to Humbral.</li>
          </ol>
          <p className="mt-2 text-xs text-muted">Keep the token private: anyone with it can add to your slice.</p>
        </div>
      )}

      {!!toSeal && (
        <div className="flex flex-col gap-3 rounded-3xl border border-white/60 bg-white/35 p-5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between md:col-span-2">
          <div>
            <p className="font-medium">{toSeal} not on Solana yet</p>
            <p className="text-xs text-muted">Sealing puts a tamper-proof record on Solana: which accounts are yours and what you picked first. Free, one signature for all of it.</p>
          </div>
          <button className="btn shrink-0" disabled={!!busy} onClick={seal}><Seal className="h-4 w-4" />{busy === "seal" ? "Sealing…" : "Seal on Solana"}</button>
        </div>
      )}
      <div className="md:col-span-2"><Msg /></div>
      <p className="text-xs text-muted md:col-span-2">Posts and links are read by Firecrawl and kept fresh daily.</p>
    </div>
  );
}

const usd = (n: number | null) => (n === null ? "no upper limit" : `$${n.toFixed(2)}`);

/** Unlock price: fixed until 10 unlocks, then the curator sets it within their tier's range. */
function Pricing() {
  const { me, refreshMe } = useWallet();
  const { busy, run, Msg } = useAction();
  const [val, setVal] = useState<string | null>(null);
  const p = me?.pricing;
  if (!p) return null;
  const value = val ?? p.price.toFixed(2);
  const toGo = TIERS[1].at - p.unlocks;
  const save = () => run("price", async () => {
    const n = Number(value);
    const err = priceError(n, p.unlocks);
    if (err) throw new Error(err);
    await post("/api/me/price", { price: n });
    await refreshMe();
    setVal(null);
    return `Your price is now $${n.toFixed(2)}. New unlocks pay this.`;
  });
  return (
    <section className="rise card space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{spaced("your price")}</p>
          <p className="display mt-2 text-3xl">${p.price.toFixed(2)} <span className="text-sm text-muted">per fresh unlock</span></p>
        </div>
        <p className="text-sm text-muted">{p.unlocks} unlock{p.unlocks === 1 ? "" : "s"} so far</p>
      </div>
      {p.canSet ? (
        <>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (!busy) save(); }}>
            <div className="relative w-36">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
              <input className="input pl-8" type="number" inputMode="decimal" step={0.01} min={BASE_PRICE} max={p.max ?? undefined}
                aria-label="Unlock price in US dollars" value={value} onChange={(e) => setVal(e.target.value)} />
            </div>
            <button className="btn" disabled={!!busy || Number(value) === p.price}>{busy ? "Saving…" : "Save price"}</button>
            <span className="text-xs text-muted">From ${BASE_PRICE.toFixed(2)} to {usd(p.max)}</span>
          </form>
          {p.next && <p className="text-xs text-muted">At {p.next.at} unlocks you can go {p.next.max === null ? "as high as you like" : `up to ${usd(p.next.max)}`}.</p>}
        </>
      ) : (
        <p className="text-sm text-muted">
          Fixed at ${BASE_PRICE.toFixed(2)} until your {TIERS[1].at}th unlock. {toGo} to go, then you set your own price, up to {usd(TIERS[1].max)} at first.
        </p>
      )}
      <p className="text-xs text-muted">
        You get {creatorPct(false)}% of every unlock in USDC, sent to this wallet seconds after they pay. If someone&apos;s share link brought the buyer,
        you get {creatorPct(true)}% and they get {REFERRER_PCT}%. Humbral keeps {PLATFORM_PCT}% to stay running.
      </p>
      <Msg />
    </section>
  );
}

function Dashboard({ account }: { account: UiWalletAccount }) {
  const { me } = useWallet();
  const signIn = useSignIn(account);
  const { busy, run, Msg } = useAction();
  const signedIn = me?.wallet === account.address;
  const curator = signedIn ? (me?.curator as { name: string; share_token: string } | null) : null;
  const verified = (me?.handles ?? []).some((h) => h.verified);
  const brought = (me?.stats?.creations ?? 0) + (me?.stats?.slice ?? 0) > 0;
  const done = [signedIn, !!curator, verified, brought].filter(Boolean).length;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 px-1">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-ink/10">
          <div className="h-full rounded-full bg-cream transition-all duration-700" style={{ width: `${(done / 4) * 100}%` }} />
        </div>
        <span className="text-xs text-muted">{done}/4</span>
      </div>
      <Step n={1} title="Say hi with your wallet" hint={signedIn ? undefined : "A free signature, no transaction. It just proves this wallet is yours."} done={signedIn}>
        {!signedIn && <><button className="btn" disabled={!!busy} onClick={() => run("in", signIn)}>{busy ? "Check your wallet…" : "Sign in"}</button><Msg /></>}
      </Step>
      {signedIn && (
        <Step n={2} title="Show you're a real person" done={!!curator}
          hint={curator ? undefined : "One person, one curator. We never see who you are, only that you're unique."}>
          {curator
            ? <p className="text-sm text-muted">Welcome, <b className="text-fg">{curator.name}</b>. <Link className="text-sand underline-offset-4 hover:underline" href={`/c/${account.address}`}>See your page</Link></p>
            : <Register account={account} />}
        </Step>
      )}
      {curator && (
        <Step n={3} title="Connect your accounts" done={verified}
          hint="Prove a TikTok, Instagram, X or YouTube account is yours. Free, and it takes a few seconds.">
          <Handles />
        </Step>
      )}
      {curator && (
        <Step n={4} title="Bring your internet in" done={brought} hint="Your posts come in on their own and stay up to date. Add what you love with a link, your likes, or your phone.">
          <Imports account={account} shareToken={curator.share_token} />
        </Step>
      )}
      {curator && <Pricing />}
    </div>
  );
}

export default function Me() {
  const { account } = useWallet();
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="rise space-y-3 pt-4">
        <p className="eyebrow">{spaced("curate")}</p>
        <h1 className="display text-5xl leading-[1] sm:text-6xl">Share your slice<br />of the internet.</h1>
        <p className="max-w-xl text-muted">What you already watch, save and make becomes calm topic channels that people and AI agents can follow. You keep 90% of what they pay.</p>
      </div>
      {account ? <Dashboard account={account} /> : (
        <div className="card flex flex-col items-start gap-4">
          <p className="display text-xl">Start with a Solana wallet</p>
          <p className="text-sm text-muted">Phantom, Solflare, Backpack or any Solana wallet. Set it to devnet while Humbral is in beta. You won&apos;t need any SOL: Humbral covers the fees.</p>
          <p className="text-sm text-fg/80">Tap <b>Connect</b> at the top to begin.</p>
        </div>
      )}
    </div>
  );
}
