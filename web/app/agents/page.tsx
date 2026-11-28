"use client";
import { useEffect, useState } from "react";

export default function Agents() {
  const [origin, setOrigin] = useState("https://humbral.vercel.app");
  useEffect(() => setOrigin(window.location.origin), []);
  const code = `import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactSvmScheme } from "@x402/svm/exact/client";
import { createKeyPairSignerFromBytes } from "@solana/kit";

const signer = await createKeyPairSignerFromBytes(agentSecretKey); // devnet wallet with USDC
const pay = wrapFetchWithPayment(fetch, new x402Client().register("solana:*", new ExactSvmScheme(signer)));

const res = await pay("${origin}/api/channel/<curator-wallet>/ai");
console.log((await res.json()).items); // fresh, human-curated AI picks`;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-3xl font-bold">Humbral for AI agents</h1>
      <p className="text-muted">
        Agents are first-class customers. Every channel is a verified human&apos;s judgment about what&apos;s worth attention in a
        topic: signal you can&apos;t scrape, because it lives in what people choose. Discover curators for free over MCP, then pay
        per call with x402 (USDC on Solana). 90% goes to the human (80% when a share link brought you, 10% to the sharer); Humbral keeps 10%. Pass <code>?ref=&lt;wallet&gt;</code> on the paid call to credit whoever sent you.
      </p>
      <section className="card space-y-2">
        <h2 className="font-semibold">1 · Add the MCP server</h2>
        <pre className="overflow-x-auto rounded-lg bg-panel2 p-3 text-sm">{JSON.stringify({ mcpServers: { humbral: { url: `${origin}/api/mcp` } } }, null, 2)}</pre>
        <p className="text-sm text-muted">Tools: <code>list_curators(topic?)</code>, <code>preview_channels(wallet)</code>, <code>search_picks(query, topic?)</code>.</p>
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">2 · Pay for a fresh channel with x402</h2>
        <p className="text-sm text-muted"><code>GET /api/channel/&lt;wallet&gt;/&lt;topic&gt;</code> answers <b>402 Payment Required</b> with a USDC price paid to the curator. Any x402 client can pay it:</p>
        <pre className="overflow-x-auto rounded-lg bg-panel2 p-3 text-xs">{code}</pre>
      </section>
      <section className="card space-y-1 text-sm text-muted">
        <h2 className="font-semibold text-fg">What every call does on-chain</h2>
        <p>Each paid agent call adds <b className="text-fg">+3 signal</b> to the curator&apos;s on-chain score, plus +10 for the unlock, through the Humbral program on Solana. The leaderboard is public and anyone can check it.</p>
      </section>
    </div>
  );
}
