// Humbral MCP server: agents discover verified human curators and their topic channels.
// Discovery + previews are free; full fresh channels are paid per call with x402 (USDC, Solana) at the returned URL.
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { db } from "@/lib/db";
import { channelOverview, getCurator } from "@/lib/channels";
import { TOPICS } from "@/lib/topics";
import { risingCreators, risingPicks } from "@/lib/rising";
import { DEFAULT_REGION, LANGS, langOf, regionOf, trendingOverview, TREND_TOPICS } from "@/lib/trending";

const base = () => process.env.NEXT_PUBLIC_APP_URL ?? "https://humbral.vercel.app";
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });

const handler = createMcpHandler((server) => {
  server.registerTool(
    "list_curators",
    {
      title: "List verified human curators",
      description:
        "Humbral curators are verified humans (World ID or Seeker Genesis Token) who share their slice of the internet " +
        `and their own creations, sorted into topic channels: ${TOPICS.join(", ")}. Optionally filter by topic.`,
      inputSchema: z.object({ topic: z.enum(TOPICS).optional() }),
    },
    async ({ topic }) => {
      let q = db.from("items").select("curator_wallet,topic");
      if (topic) q = q.eq("topic", topic);
      const [{ data: items }, { data: curators }] = await Promise.all([q, db.from("curators").select("wallet,name,bio,price_usdc,proof_kind")]);
      const n = new Map<string, number>();
      for (const i of items ?? []) n.set(i.curator_wallet, (n.get(i.curator_wallet) ?? 0) + 1);
      return text(
        (curators ?? [])
          .filter((c) => n.has(c.wallet))
          .map((c) => ({ ...c, verified_by: c.proof_kind === 1 ? "seeker_genesis_token" : "world_id", items: n.get(c.wallet) })),
      );
    },
  );

  server.registerTool(
    "preview_channels",
    {
      title: "Preview a curator's channels",
      description: "Free: topic channels for one curator, their own posts (free), counts of locked picks, and the x402 URL + price to unlock each.",
      inputSchema: z.object({ wallet: z.string() }),
    },
    async ({ wallet }) => {
      const c = await getCurator(wallet);
      if (!c) return text({ error: "curator not found" });
      const o = await channelOverview(c);
      return text({
        curator: { wallet: c.wallet, name: c.name, bio: c.bio },
        channels: o.channels.map((ch) => ({
          topic: ch.topic, total: ch.total, locked_picks: ch.locked_count, free_items: ch.free,
          unlock: { method: "GET", url: `${base()}/api/channel/${wallet}/${ch.topic}`, price_usdc: o.price_usdc, protocol: "x402", network: "solana-devnet" },
        })),
      });
    },
  );

  server.registerTool(
    "search_picks",
    {
      title: "Search curated picks",
      description: "Free: search titles/summaries across curators' own posts (always free). Returns item + curator; their picks are behind each channel's x402 URL.",
      inputSchema: z.object({ query: z.string().min(2), topic: z.enum(TOPICS).optional() }),
    },
    async ({ query, topic }) => {
      // Picks are always paid, so search only ever reads curators' own public posts.
      let q = db.from("items").select("url,title,summary,topic,platform,curator_wallet,imported_at")
        .eq("section", "creation").or(`title.ilike.%${query.replace(/[%,()]/g, "")}%,summary.ilike.%${query.replace(/[%,()]/g, "")}%`).limit(25);
      if (topic) q = q.eq("topic", topic);
      const { data } = await q;
      return text(data ?? []);
    },
  );

  server.registerTool(
    "rising_picks",
    {
      title: "Rising picks",
      description:
        "Free: what verified human curators picked that is now taking off, ranked. Signals per pick: breakout_x (views vs the " +
        "creator's own median), growth_x (views now vs when the curator picked it), adoptions (other verified curators who also " +
        "picked it). View counts are re-read from TikTok/X/Instagram/YouTube daily. Curators' own posts include the link; picks are " +
        "teasers with the x402 URL + price to unlock that curator's channel.",
      inputSchema: z.object({
        topic: z.enum(TOPICS).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        window_days: z.number().int().min(1).max(90).optional().describe("Only picks added in the last N days (default 14)."),
      }),
    },
    async ({ topic, limit, window_days }) => text(await risingPicks({ topic, limit, windowDays: window_days })),
  );

  server.registerTool(
    "rising_creators",
    {
      title: "Rising creators in a niche",
      description:
        "Free: creators (platform + handle) whose posts are outperforming and being picked by several independent verified " +
        "humans. Use it to find who is breaking out in a topic before the algorithms catch up.",
      inputSchema: z.object({
        topic: z.enum(TOPICS).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        window_days: z.number().int().min(1).max(90).optional().describe("Look back N days (default 30)."),
      }),
    },
    async ({ topic, limit, window_days }) => text(await risingCreators({ topic, limit, windowDays: window_days })),
  );

  server.registerTool(
    "trending_picks",
    {
      title: "Top 10 this week, curated by Firecrawl",
      description:
        "Free preview: per topic, the 10 most viewed TikToks (by country), Instagram posts and YouTube videos (by language) " +
        "right now, found by Firecrawl Alexandria. Teasers only (platform, rank, views); the x402 URL + price unlocks a topic's " +
        "links. Platform picks, not verified-human curation: use list_curators / rising_picks for human signal.",
      inputSchema: z.object({
        topic: z.enum(TREND_TOPICS as [string, ...string[]]).optional(),
        region: z.string().length(2).optional().describe("Two-letter country code for the TikTok list (default US)."),
        language: z.enum(LANGS as [string, ...string[]]).optional().describe("Language of the Instagram and YouTube lists (default en)."),
      }),
    },
    async ({ topic, region, language }) => {
      const country = regionOf(region) ?? DEFAULT_REGION;
      const lang = langOf(language);
      const o = await trendingOverview(country, lang, null);
      return text({
        refresh_days: o.refresh_days,
        topics: o.topics.filter((t) => !topic || t.topic === topic).map((t) => ({
          topic: t.topic, picks: t.count, sources: t.sources,
          teasers: Object.fromEntries(Object.entries(t.lists).map(([p, l]) => [p, l.map((x) => ({ rank: x.rank, views: x.views }))])),
          unlock: {
            method: "GET", url: `${base()}/api/trending/${t.topic}?region=${country}&lang=${lang}`,
            price_usdc: o.price_usdc, protocol: "x402", network: "solana-devnet",
          },
        })),
      });
    },
  );
});

export { handler as GET, handler as POST, handler as DELETE };
