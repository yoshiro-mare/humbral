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
 * Topic pass: this week's fresh picks in one topic from every curator. $0.05 per curator included, capped at $0.50,
 * so each curator earns about what one profile unlock pays and the pass never undercuts buying a single person.
 */
export const PASS_PER_CURATOR = 0.05;
export const PASS_CAP = 0.5;
export const passPrice = (curators: number) => Math.min(Math.max(curators, 1) * PASS_PER_CURATOR, PASS_CAP);

/**
 * Split a pass: platform and referrer as usual; the curators' share by how many of the unlocked picks each one
 * contributed. Integer base units; any rounding remainder goes to the biggest contributor, so parts add up exactly.
 */
export function passSplit(priceUsdc: number, withReferrer: boolean, picks: Map<string, number>) {
  const s = split(priceUsdc, withReferrer);
  const entries = [...picks.entries()].sort((a, b) => b[1] - a[1]);
  const totalPicks = BigInt(entries.reduce((n, [, k]) => n + k, 0));
  const creators = new Map<string, bigint>();
  let given = 0n;
  for (const [w, k] of entries) {
    const part = totalPicks ? (s.creator * BigInt(k)) / totalPicks : 0n;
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
