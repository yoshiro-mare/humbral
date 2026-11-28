// Topic taxonomy + classification: free hashtag/keyword rules first, Gemini (free tier) for the rest.
import "server-only";
import { GoogleGenAI, Type } from "@google/genai";

/** Display order ("other" last). */
export const TOPICS = ["comedy", "news", "technology", "ai", "finance", "personal_growth", "spirituality", "sports", "other"] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_LABEL: Record<Topic, string> = {
  comedy: "Comedy", news: "News", technology: "Technology", ai: "AI", finance: "Finance", personal_growth: "Personal growth",
  spirituality: "Spirituality", sports: "Sports", other: "Other",
};
/** On-chain topic bits (commit_batch's u16 mask). Append-only: sealed batches already use the first eight. */
const BIT_ORDER: Topic[] = ["comedy", "news", "technology", "ai", "personal_growth", "spirituality", "sports", "other", "finance"];
export const topicBit = (t: Topic) => 1 << BIT_ORDER.indexOf(t);

const RULES: [Topic, RegExp][] = [
  // Money first: "passive income", "dividend portfolio" etc. used to fall into technology or personal growth.
  // Only unambiguous money phrases ("retire" alone also means a comedian quitting), so other hashtags still win.
  ["finance", /#(finance|investing|stocks|dividends?|passiveincome|personalfinance|realestate|stockmarket)\b|\b(passive income|dividends?|investing|investments?|stock market|stock portfolio|my portfolio|personal finance|retirement (account|savings|plan)|real estate investing|etfs?|index funds?|interest rates?|financial freedom|ingresos pasivos|inversiones|finanzas personales)\b/i],
  ["ai", /\b(ai|a\.i\.|artificial intelligence|chatgpt|gpt-?\d|claude|gemini|llm|openai|anthropic|machine learning|agents?)\b/i],
  ["comedy", /#(comedy|funny|meme|humor|lol|prank|skit)|\b(comedy|hilarious|funny)\b/i],
  ["sports", /#(sports?|football|soccer|nba|nfl|fitness|gym|f1|tennis|ufc)|\b(football|soccer|nba|nfl|premier league|champions league|olympics|marathon)\b/i],
  ["spirituality", /#(spirituality|meditation|mindfulness|faith|prayer|yoga)|\b(meditat\w*|spiritual\w*|god|prayer|soul|consciousness|buddh\w*)\b/i],
  ["personal_growth", /#(motivation|selfimprovement|productivity|mindset|discipline|growth)|\b(habits?|productivity|mindset|self[- ]improvement|discipline|how to get rich)\b/i],
  ["news", /#(news|breaking|politics)|\b(breaking|election|president|government|war|economy|inflation|report(ed|s)?)\b/i],
  ["technology", /#(tech|gadgets|coding|programming)|\b(iphone|android|tech|software|startup|coding|developer|gadget|crypto|blockchain|solana)\b/i],
];

export function ruleTopic(text: string): Topic | null {
  for (const [t, re] of RULES) if (re.test(text)) return t;
  return null;
}

let genai: GoogleGenAI | undefined;
const MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

export type Screened = { lang: string | null; promo: boolean };

/**
 * Read many posts in one Gemini call: the language each is written in (ISO 639-1, lowercase; null where unsure) and
 * whether it's a company promoting itself (product launch, brand campaign, bank or app ad), even when it isn't
 * labeled as an ad. Returns null when Gemini is unavailable, so callers can tell "no" from "couldn't check".
 */
export async function screenPosts(texts: { text: string; author: string }[]): Promise<Screened[] | null> {
  if (!texts.length || !process.env.GEMINI_API_KEY) return null;
  genai ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  try {
    const prompt =
      `For each numbered social post or video (account, then text):\n` +
      `- lang: the ISO 639-1 code of the language it is written in (en, es, pt, fr…). Hashtags, names, brands and emoji ` +
      `don't decide it: judge the actual words. "und" when there are no real words.\n` +
      `- promo: true ONLY when a company is selling or advertising a product or service it makes (a phone or appliance ` +
      `launch, a bank, an app, a brand campaign, a paid partnership), even if it isn't labeled as an ad. False for ` +
      `content people watch for itself: creators, comedians, journalists, news outlets, TV channels, broadcasters, ` +
      `sports leagues and their highlights, shows and their episodes, athletes, educators, even when the account is a ` +
      `big brand. When unsure, false.\n\n` +
      texts.map((t, i) => `${i}. @${t.author}: ${t.text.replace(/\s+/g, " ").slice(0, 300)}`).join("\n");
    const res = await genai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { i: { type: Type.INTEGER }, lang: { type: Type.STRING }, promo: { type: Type.BOOLEAN } },
            required: ["i", "lang", "promo"],
          },
        },
      },
    });
    const out: Screened[] = texts.map(() => ({ lang: null, promo: false }));
    for (const r of JSON.parse(res.text ?? "[]") as { i: number; lang: string; promo: boolean }[]) {
      if (!(r.i >= 0 && r.i < out.length)) continue;
      const l = r.lang?.toLowerCase();
      out[r.i] = { lang: /^[a-z]{2}$/.test(l) ? l : null, promo: !!r.promo };
    }
    return out;
  } catch (e) {
    console.error("gemini screening failed", e);
    return null;
  }
}

/** Classify many texts in one Gemini call. Falls back to rules / "other" on any failure. */
export async function classifyTexts(texts: string[]): Promise<{ topic: Topic; summary: string }[]> {
  const fallback = texts.map((t) => ({ topic: ruleTopic(t) ?? ("other" as Topic), summary: t.slice(0, 140) }));
  if (!texts.length || !process.env.GEMINI_API_KEY) return fallback;
  genai ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  try {
    const prompt =
      `Classify each numbered social post into exactly one topic from: ${TOPICS.join(", ")}. ` +
      `Money, investing, income, markets and personal finance are "finance", not technology or personal_growth. ` +
      `Also write a neutral one-sentence summary (max 20 words). Return one result per post, same order.\n\n` +
      texts.map((t, i) => `${i}. ${t.replace(/\s+/g, " ").slice(0, 600)}`).join("\n");
    const res = await genai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { i: { type: Type.INTEGER }, topic: { type: Type.STRING, enum: [...TOPICS] }, summary: { type: Type.STRING } },
            required: ["i", "topic", "summary"],
          },
        },
      },
    });
    const arr = JSON.parse(res.text ?? "[]") as { i: number; topic: Topic; summary: string }[];
    const out = [...fallback];
    for (const r of arr) if (out[r.i] && TOPICS.includes(r.topic)) out[r.i] = { topic: r.topic, summary: r.summary };
    return out;
  } catch (e) {
    console.error("gemini classify failed", e);
    return fallback;
  }
}
