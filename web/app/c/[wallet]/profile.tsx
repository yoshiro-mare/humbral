"use client";
import { useCallback, useEffect, useState } from "react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { Avatar, ChannelCard, Cover, Empty, Img, MysteryTile, PLATFORM_LABEL, TOPIC_LABEL, Tile, short, type Item, type Locked } from "@/components/ui";
import { Lock, Seal, Shield } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { ShareButton } from "@/components/share";
import { SignInToSee, usePaidFetch, useWallet } from "@/components/wallet";
import { creatorPct, isWalletLike, REF_DAYS, REFERRER_PCT, refCookie } from "@/lib/pricing";

/** The share-link wallet saved for this curator (7-day cookie), if any. The unlock request carries it automatically. */
const savedRef = (curator: string) =>
  typeof document === "undefined" ? null : document.cookie.match(new RegExp(`(?:^|; )${refCookie(curator)}=([^;]+)`))?.[1] ?? null;

type Channel = {
  /** locked_count: picks still locked for whoever is looking. owned_count: picks they already paid for. */
  topic: string; total: number; locked_count: number; owned_count: number; slice_count: number; creation_count: number;
  locked: Locked[]; free: Item[];
};
type Data = {
  curator: { wallet: string; name: string; bio: string; proof_kind: number };
  channels: Channel[]; price_usdc: number;
  onchain: { signalScore: number; unlocks: number; agentCalls: number; adoptions: number; earnedUsdc: number; batchCount: number } | null;
  handles: { platform: string; handle: string }[];
  batches: { batch_index: number; merkle_root: string; item_count: number; tx: string | null }[];
  /** The signed-in curator looking at their own page: nothing is locked. */
  owner?: boolean;
  /** Signed in as this curator (true even while they preview the page as a visitor). */
  is_owner?: boolean;
  /** Profile picture from one of their verified socials. */
  avatar: string | null;
};

function UnlockButton({ account, wallet, topic, price, referred, onItems }: {
  account: UiWalletAccount; wallet: string; topic: string; price: number; referred: boolean; onItems: (i: Item[]) => void;
}) {
  const paidFetch = usePaidFetch(account);
  const { refreshMe } = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-center gap-2">
      <button className="btn-light px-7 py-3 text-[15px]" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          const r = await paidFetch(`/api/channel/${wallet}/${topic}`, { headers: { "x-humbral-client": "web", "x-humbral-buyer": account.address } });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          onItems(j.items);
          void refreshMe(); // paying signed this wallet in: what it bought stays open on the next visit
        } catch (e) {
          setErr(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}>
        <Lock className="h-4 w-4" /> {busy ? "Confirm in your wallet…" : `Unlock for $${price.toFixed(2)}`}
      </button>
      <PaidNote referred={referred} />
      <SignInToSee account={account} className="text-white/85" />
      {err && <p className="rounded-full bg-white/85 px-3 py-1 text-xs text-rose">{err}</p>}
    </div>
  );
}

function PaidNote({ referred }: { referred: boolean }) {
  return (
    <p className="text-xs text-white/75">
      Paid in USDC on Solana · {referred ? `${creatorPct(true)}% goes to them, ${REFERRER_PCT}% to whoever shared this` : `${creatorPct(false)}% goes to them`}
    </p>
  );
}

const Stat = ({ v, l }: { v: string | number; l: string }) => (
  <div className="rounded-2xl border border-white/35 bg-white/15 px-4 py-3 text-center text-white backdrop-blur-xl">
    <p className="display text-2xl leading-none">{v}</p>
    <p className="mt-1.5 text-[9px] uppercase tracking-[0.3em] text-white/70">{l}</p>
  </div>
);

export function CuratorProfile({ wallet }: { wallet: string }) {
  const { account, me } = useWallet();
  const signedInAs = me?.wallet ?? null;
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [section, setSection] = useState<"slice" | "creation">("slice");
  const [topic, setTopic] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<Record<string, Item[]>>({});
  const [ref, setRef] = useState<string | null>(null);
  // The owner sees their page as visitors do (picks locked) until they choose to reveal their own picks.
  const [reveal, setReveal] = useState(false);

  // A share link (?ref=wallet) attributes this curator's unlocks to the sharer for 7 days (a cookie the unlock request
  // carries on its own). Declared before `load` so the cookie is in place when the page data arrives.
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("ref");
    if (isWalletLike(r) && r !== wallet) document.cookie = `${refCookie(wallet)}=${r}; Max-Age=${REF_DAYS * 86_400}; Path=/; SameSite=Lax`;
  }, [wallet]);

  const load = useCallback(() => {
    fetch(`/api/curators/${wallet}${reveal ? "?reveal=1" : ""}`).then((r) => r.json()).then((j) => {
      if (j.error) return setErr(j.error);
      setData(j);
      setRef(savedRef(wallet));
      // ?topic= (a shared slice) opens that channel.
      const shared = new URLSearchParams(window.location.search).get("topic");
      const first = (j.channels as Channel[]).find((c) => c.topic === shared)?.topic ?? j.channels[0]?.topic ?? null;
      setTopic((t) => t ?? first);
    });
    // Signing in or out changes what this page shows (the owner sees everything), so reload on it.
  }, [wallet, signedInAs, reveal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  if (err) return <Empty title="We couldn't find this person" body={err} />;
  if (!data) return <div className="h-[480px] animate-pulse rounded-[2.5rem] bg-white/40" />;

  // Each tab only ever shows its own pictures: picks on "their slice", their posts on "their content". Locked picks only
  // ever appear as their blur, so a topic card can't give a locked pick away.
  const imagesOf = (c: Channel, s: "slice" | "creation" = section) =>
    [...c.free.filter((i) => i.section === s).map((i) => i.thumbnail), ...c.locked.filter((l) => l.section === s).map((l) => l.blur)].filter(Boolean) as string[];
  const clearImages = (c: Channel) => c.free.map((i) => i.thumbnail).filter(Boolean) as string[];
  const allImages = [...data.channels.flatMap(clearImages)];
  const channels = data.channels.filter((c) => (section === "slice" ? c.slice_count : c.creation_count) > 0);
  const ch = channels.find((c) => c.topic === topic) ?? channels[0];
  // Only the slice is ever locked; an unlock returns the whole slice for that topic. `free` holds the picks this viewer
  // already owns, then their own posts.
  const items = section === "slice" && ch && unlocked[ch.topic] ? unlocked[ch.topic] : (ch?.free ?? []).filter((i) => i.section === section);
  const lockedHere = ch && section === "slice" ? ch.locked : [];

  return (
    <div className="space-y-12">
      {/* hero */}
      <section className="rise relative overflow-hidden rounded-[2.5rem] shadow-[0_30px_80px_rgba(40,55,50,0.18)]">
        <div className="drift absolute inset-0 blur-2xl saturate-[.55]">
          <Cover images={allImages.slice(0, 4)} name={data.curator.name} veil={false} className="h-full w-full" />
        </div>
        <div className="absolute inset-0 bg-[#6f8580]/40" />
        <div className="breathe absolute inset-0 bg-[radial-gradient(60%_50%_at_80%_10%,rgba(255,255,255,0.45),transparent_65%)]" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#3a4743]/80 via-[#3a4743]/10 to-transparent" />
        <div className="relative grid gap-8 p-7 text-white sm:p-10 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="space-y-5 pt-24 sm:pt-32">
            <span className="chip-veil text-xs"><Shield className="h-3.5 w-3.5" /> {data.curator.proof_kind === 1 ? "Seeker verified human" : "World ID verified human"}</span>
            <div className="flex items-center gap-4 sm:gap-5">
              {data.avatar && <Avatar person={{ name: data.curator.name, avatar: data.avatar }} className="h-14 w-14 border-2 border-white/70 text-xl shadow-xl sm:h-20 sm:w-20" />}
              <h1 className="display text-5xl leading-[0.95] sm:text-7xl">{data.curator.name}</h1>
            </div>
            <p className="eyebrow text-white/70">{short(wallet)}</p>
            {data.curator.bio && <p className="max-w-lg text-white/85">{data.curator.bio}</p>}
            <div className="flex flex-wrap gap-2">
              {data.handles.map((h) => <span key={h.platform + h.handle} className="chip-veil text-xs">{PLATFORM_LABEL[h.platform]} @{h.handle}</span>)}
            </div>
            <ShareButton curator={wallet} name={data.curator.name} onPhoto />
          </div>
          {/* stacked previews that fan out on hover */}
          <div className="fan relative hidden h-60 w-64 lg:block">
            {allImages.slice(0, 3).map((src, i) => (
              <div key={i} className="fan-card absolute inset-0 overflow-hidden rounded-3xl border border-white/40 shadow-2xl" style={{ zIndex: i }}>
                <Img src={src} className="h-full w-full object-cover" />
              </div>
            ))}
          </div>
        </div>
        {data.onchain && (
          <div className="relative grid grid-cols-3 gap-2 px-7 pb-7 sm:max-w-md sm:px-10 sm:pb-10">
            <Stat v={data.onchain.signalScore} l="signal" />
            <Stat v={data.onchain.unlocks} l="unlocks" />
            <Stat v={`$${data.onchain.earnedUsdc.toFixed(2)}`} l="earned" />
            <p className="col-span-3 pt-1 text-[11px] leading-relaxed text-white/70">
              Signal grows when others value their picks: unlocks, AI agent calls, and other curators picking the same thing.
            </p>
          </div>
        )}
      </section>

      {data.is_owner ? (
        <Reveal className="card flex flex-col items-center gap-3 text-center text-sm text-muted sm:flex-row sm:justify-between sm:text-left">
          <p>
            {data.owner
              ? "Only you can see this: your picks are revealed. Visitors still see them locked."
              : "This is your page exactly as visitors see it: your picks are locked until someone unlocks them, your own posts are free."}
          </p>
          <button className="btn-ghost shrink-0" onClick={() => setReveal((v) => !v)}>{reveal ? "Back to visitor view" : "Reveal my picks"}</button>
        </Reveal>
      ) : account?.address === wallet ? (
        <Reveal className="card text-center text-sm text-muted">
          This is your page. <a className="text-sand underline-offset-4 hover:underline" href="/me">Sign in on Curate</a> to see your picks here.
        </Reveal>
      ) : null}

      {/* section toggle */}
      <Reveal className="flex justify-center">
        <div className="glass relative inline-flex rounded-full p-1">
          <span className={`absolute inset-y-1 w-[calc(50%-4px)] rounded-full bg-ink shadow-lg transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)] ${section === "slice" ? "translate-x-0" : "translate-x-full"}`} />
          {([["slice", "Their slice of the internet", "picks · unlock"], ["creation", "Their content", "own posts · free"]] as const).map(([k, l, sub]) => (
            <button key={k} onClick={() => setSection(k)}
              className={`relative z-10 w-[9.75rem] rounded-full px-3 py-2.5 text-[13px] leading-tight transition-colors duration-500 sm:w-56 sm:text-sm ${section === k ? "text-paper" : "text-muted hover:text-fg"}`}>{l}<span className="mt-0.5 block text-[10px] uppercase tracking-[0.2em] opacity-60">{sub}</span></button>
          ))}
        </div>
      </Reveal>

      {channels.length === 0 ? (
        <Empty title={section === "slice" ? "Nothing shared here yet" : "No creations imported yet"}
          body="Check back soon. New picks arrive as they share them." />
      ) : (
        <>
          <Reveal delay={60} className="no-scrollbar -mx-4 -mb-6 flex gap-4 overflow-x-auto px-4 pb-10 pt-1">
            {channels.map((c) => (
              <ChannelCard key={c.topic} topic={c.topic} images={imagesOf(c)} selected={ch?.topic === c.topic}
                count={section === "slice" ? c.slice_count : c.creation_count} fresh={section === "slice" && !unlocked[c.topic] ? c.locked_count : 0}
                onClick={() => setTopic(c.topic)} />
            ))}
          </Reveal>

          {ch && (
            <section key={`${section}-${ch.topic}`} className="space-y-6">
              <div className="rise flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="eyebrow">{section === "slice" ? "their slice of the internet" : "their content"}</p>
                  <h2 className="display mt-2 text-4xl">{TOPIC_LABEL[ch.topic]}</h2>
                </div>
                <ShareButton curator={wallet} name={data.curator.name} topic={ch.topic} topicLabel={TOPIC_LABEL[ch.topic]} />
              </div>

              {!unlocked[ch.topic] && lockedHere.length > 0 && (
                <div className="rise relative overflow-hidden rounded-[2.25rem] shadow-[0_24px_60px_rgba(40,55,50,0.15)]">
                  <div className="drift absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${Math.max(lockedHere.length, 1)}, 1fr)` }}>
                    {lockedHere.map((l) => (
                      <div key={l.id} className="h-full overflow-hidden bg-gradient-to-br from-[#b7c3be] to-[#6f7f79]">
                        <Img src={l.blur} className="h-full w-full object-cover" />
                      </div>
                    ))}
                  </div>
                  <div className="absolute inset-0 bg-[#5f736e]/55 backdrop-blur-md" />
                  <div className="relative flex flex-col items-center gap-4 px-6 py-14 text-center text-white">
                    <p className="eyebrow text-white/80">{ch.owned_count ? "new since you unlocked" : "their picks"}</p>
                    <p className="display text-3xl sm:text-4xl">
                      {ch.locked_count} {ch.owned_count ? "new " : ""}pick{ch.locked_count === 1 ? "" : "s"} in {TOPIC_LABEL[ch.topic]}
                    </p>
                    <p className="max-w-sm text-sm text-white/80">
                      See the exact slice this person is watching. Unlock once and these stay yours; picks they add later are a new unlock.
                    </p>
                    {data.is_owner
                      ? <button className="btn-light px-7 py-3 text-[15px]" onClick={() => setReveal(true)}>These are yours · Reveal my picks</button>
                      : account
                      ? <UnlockButton account={account} wallet={wallet} topic={ch.topic} price={data.price_usdc} referred={!!ref && ref !== account.address}
                          onItems={(its) => { setUnlocked((u) => ({ ...u, [ch.topic]: its })); setTimeout(load, 4000); }} />
                      : <div className="flex flex-col items-center gap-2">
                          <p className="btn-veil">Connect a wallet to unlock for ${data.price_usdc.toFixed(2)}</p>
                          <PaidNote referred={!!ref} />
                        </div>}
                  </div>
                </div>
              )}

              {/* What an unlock opens, as mystery cards, then what's already free. */}
              {(items.length > 0 || (!unlocked[ch.topic] && lockedHere.length > 0)) ? (
                <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                  {!unlocked[ch.topic] && lockedHere.map((l, n) => <MysteryTile key={l.id} item={l} index={n} />)}
                  {items.map((i, n) => <Tile key={i.id} item={i} index={n + lockedHere.length} />)}
                </div>
              ) : (
                <p className="text-center text-sm text-muted">Nothing here yet.</p>
              )}
            </section>
          )}
        </>
      )}

      {data.batches.length > 0 && (
        <Reveal className="card flex flex-wrap items-center gap-5">
          <Seal className="h-8 w-8 text-sage" />
          <div className="flex-1">
            <p className="font-medium">Sealed on Solana</p>
            <p className="text-sm text-muted">Every import is fingerprinted on-chain, so this timeline can&apos;t be faked or backdated.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.batches.map((b) => (
              <a key={b.batch_index} className="chip hover:text-fg" target="_blank" rel="noreferrer"
                href={b.tx ? `https://explorer.solana.com/tx/${b.tx}?cluster=devnet` : undefined}>
                #{b.batch_index} · {b.item_count} items {b.tx ? "↗" : ""}
              </a>
            ))}
          </div>
        </Reveal>
      )}
    </div>
  );
}
