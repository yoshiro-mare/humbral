// Unlock pricing and revenue split. Shared by the server (enforcement) and the Curate page (what to show).
// A curator earns the right to set their own price with unlocks: the more people pay for their judgment, the higher
// they can go. Every unlock: platform 10%. With a referrer: referrer 10%, creator 80%. Without: creator 90%.

export const BASE_PRICE = 0.05;
export const MIN_PRICE = 0.05;

/** From `at` unlocks on, the curator can charge up to `max` (null = no upper limit). */
export const TIERS = [
  { at: 0, max: 0.05 },
  { at: 10, max: 0.25 },
  { at: 50, max: 1 },
  { at: 100, max: null },
] as const;

export function tierFor(unlocks: number) {
  const i = TIERS.findLastIndex((t) => unlocks >= t.at);
  const tier = TIERS[i];
  const next = TIERS[i + 1] ?? null;
  return { max: tier.max as number | null, canSet: tier.at > 0, next: next ? { at: next.at, max: next.max as number | null } : null };
}

/** Why `price` isn't allowed at this many unlocks, or null when it is. */
export function priceError(price: number, unlocks: number): string | null {
  if (!Number.isFinite(price)) return "Enter a price in dollars, like 0.10";
  if (Math.round(price * 100) !== Math.round(price * 1e6) / 1e4) return "Use whole cents, like 0.10";
  const { max, canSet } = tierFor(unlocks);
  if (!canSet && price !== BASE_PRICE) return `The price stays at $${BASE_PRICE.toFixed(2)} until your 10th unlock`;
  if (price < MIN_PRICE) return `The lowest price is $${MIN_PRICE.toFixed(2)}`;
  if (max !== null && price > max) return `Up to $${max.toFixed(2)} for now`;
  return null;
}

export const PLATFORM_PCT = 10;
export const REFERRER_PCT = 10;

/** Split a price into USDC base units (6 decimals). Integer math so the parts always add up to the price. */
export function split(priceUsdc: number, withReferrer: boolean) {
  const total = BigInt(Math.round(priceUsdc * 1e6));
  const platform = (total * BigInt(PLATFORM_PCT)) / 100n;
  const referrer = withReferrer ? (total * BigInt(REFERRER_PCT)) / 100n : 0n;
  return { total, creator: total - platform - referrer, referrer, platform };
}

export const creatorPct = (withReferrer: boolean) => 100 - PLATFORM_PCT - (withReferrer ? REFERRER_PCT : 0);

/**
 * Topic pass: every pick in one topic from every curator. It costs each included curator's own price added
 * up (no cap), so a pass never sells anyone's picks for less than they charge on their profile.
 */
export const passPrice = (prices: number[]) => prices.reduce((c, p) => c + Math.round(p * 100), 0) / 100;

/**
 * Split a pass: platform and referrer as usual; the curators' share in proportion to each one's own price, so each
 * gets what a profile unlock would pay them. Integer base units; the rounding remainder goes to the highest-priced
 * curator, so the parts always add up to exactly what was paid.
 */
export function passSplit(paidUsdc: number, withReferrer: boolean, prices: Map<string, number>) {
  const s = split(paidUsdc, withReferrer);
  const entries = [...prices.entries()].map(([w, p]) => [w, BigInt(Math.round(p * 100))] as const).sort((a, b) => Number(b[1] - a[1]));
  const sum = entries.reduce((n, [, c]) => n + c, 0n);
  const creators = new Map<string, bigint>();
  let given = 0n;
  for (const [w, c] of entries) {
    const part = sum ? (s.creator * c) / sum : 0n;
    creators.set(w, part);
    given += part;
  }
  if (entries.length) creators.set(entries[0][0], creators.get(entries[0][0])! + (s.creator - given));
  return { total: s.total, platform: s.platform, referrer: s.referrer, creators };
}

/** Share links carry the sharer's wallet for this long. */
export const REF_DAYS = 7;
export const refCookie = (curator: string) => `humbral_ref_${curator}`;
export const isWalletLike = (s: string | null | undefined): s is string => !!s && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

/**
 * "Top 10 this week · curated by Firecrawl" (Discover): platform-owned picks, no curator. One price per topic for all
 * of its lists (TikTok, Instagram, YouTube). Humbral 85%, or 85/15 with whoever shared the link. A purchase opens the
 * lists until they are next refreshed (every TRENDING_REFRESH_DAYS).
 */
export const TRENDING_PRICE = 0.1;
export const TRENDING_REFERRER_PCT = 15;
export const TRENDING_REFRESH_DAYS = 30;
