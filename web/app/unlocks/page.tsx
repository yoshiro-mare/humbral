"use client";
// Unlocks: everything you've paid for, in one place. Signed in = the wallet that paid (paying signs you in).
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, Empty, TOPIC_LABEL, Tile, ago, type Item, type Person } from "@/components/ui";
import { Arrow, Lock } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { SignInToSee, useWallet } from "@/components/wallet";

type Group = { curator: Person; topic: string; unlocked_at: string; items: Item[] };
type Data = { wallet: string | null; groups: Group[]; picks: number; spent_usdc: number; payments?: number };

function Nothing({ action }: { action?: React.ReactNode }) {
  return (
    <Empty title="Unlock human signal" body="Start building a quality knowledge base today."
      action={action ?? <Link href="/discover" className="btn">Discover people <Arrow className="h-4 w-4" /></Link>} />
  );
}

export default function UnlocksPage() {
  const { account, me } = useWallet();
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/me/unlocks").then((r) => r.json()).then((j) => live && setData(j)).catch(() => live && setData({ wallet: null, groups: [], picks: 0, spent_usdc: 0 }));
    return () => { live = false; };
  }, [me?.wallet]);

  return (
    <div className="space-y-10 pt-6">
      <Reveal className="space-y-3">
        <p className="eyebrow">your unlocks</p>
        <h1 className="display text-4xl sm:text-5xl">What you&apos;ve unlocked</h1>
        <p className="max-w-xl text-sm text-muted">
          Every pick you&apos;ve paid for stays yours, sorted by the person and topic you unlocked. New picks they add later are a new unlock.
        </p>
      </Reveal>

      {!data ? (
        <div className="h-72 animate-pulse rounded-[2.25rem] bg-white/40" />
      ) : !data.wallet ? (
        <Nothing action={
          <div className="flex flex-col items-center gap-3">
            <Link href="/discover" className="btn">Discover people <Arrow className="h-4 w-4" /></Link>
            {account
              ? <SignInToSee account={account} className="text-muted" />
              : <p className="text-xs text-faint">Already unlocked something? Connect the wallet you paid with.</p>}
          </div>
        } />
      ) : data.groups.length === 0 ? (
        <Nothing />
      ) : (
        <>
          <Reveal delay={60} className="grid grid-cols-3 gap-3 sm:max-w-lg">
            {[[data.picks, "picks"], [data.groups.length, data.groups.length === 1 ? "channel" : "channels"], [`$${data.spent_usdc.toFixed(2)}`, "to curators & humbral"]].map(([v, l]) => (
              <div key={String(l)} className="card px-4 py-3 text-center">
                <p className="display text-2xl leading-none">{v}</p>
                <p className="mt-1.5 text-[9px] uppercase tracking-[0.25em] text-muted">{l}</p>
              </div>
            ))}
          </Reveal>
          {data.groups.map((g) => (
            <section key={`${g.curator.wallet}-${g.topic}`} className="space-y-5">
              <Reveal className="flex flex-wrap items-center justify-between gap-3">
                <Link href={`/c/${g.curator.wallet}?topic=${g.topic}`} className="group flex items-center gap-3">
                  <Avatar person={g.curator} className="h-11 w-11 text-base" />
                  <div>
                    <p className="display text-2xl leading-tight">{g.curator.name} · {TOPIC_LABEL[g.topic] ?? g.topic}</p>
                    <p className="text-xs text-muted"><Lock className="mr-1 inline h-3 w-3" />{g.items.length} pick{g.items.length === 1 ? "" : "s"} · unlocked {ago(g.unlocked_at)}</p>
                  </div>
                </Link>
                <Link href={`/c/${g.curator.wallet}?topic=${g.topic}`} className="btn-ghost text-sm">Their page <Arrow className="h-4 w-4" /></Link>
              </Reveal>
              <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                {g.items.map((i, n) => <Tile key={i.id} item={i} index={n} />)}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
