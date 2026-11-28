// Public topic view (Discover → a topic): every curator's picks as mystery cards, the people behind them, and the topic
// pass price. Nothing here reveals a locked pick; a signed-in buyer also gets the picks they already paid for.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { topicOverview } from "@/lib/channels";
import { TOPICS, type Topic } from "@/lib/topics";
import { getSessionWallet } from "@/lib/session";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ topic: string }> }) => {
  const { topic } = await ctx.params;
  if (!TOPICS.includes(topic as Topic)) return bad("unknown topic", 404);
  return NextResponse.json(await topicOverview(topic as Topic, await getSessionWallet()));
});
