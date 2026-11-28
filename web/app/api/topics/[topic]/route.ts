// Public topic view (Discover → a topic): this week's picks from every curator as mystery cards, older picks free,
// the people behind them, and the topic pass price. Nothing here reveals a fresh pick.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { topicOverview } from "@/lib/channels";
import { TOPICS, type Topic } from "@/lib/topics";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ topic: string }> }) => {
  const { topic } = await ctx.params;
  if (!TOPICS.includes(topic as Topic)) return bad("unknown topic", 404);
  return NextResponse.json(await topicOverview(topic as Topic));
});
