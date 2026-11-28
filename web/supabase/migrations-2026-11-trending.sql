-- 2026-11 trending: "Top 10 this week · curated by Firecrawl" on Discover.
-- Firecrawl Alexandria finds the most viewed TikToks (per visitor country), Instagram posts and YouTube videos (per visitor
-- language) per topic. Platform-owned: no curator involved. $0.10 per topic, 85% Humbral / 15% to whoever shared the link.
-- Run once in the Supabase SQL editor. Purely additive: no existing table changes.

-- One list = one (topic, platform, region). region: TikTok = country code, upper case ('US', 'MX');
-- Instagram and YouTube = language code, lower case ('en', 'es').
-- fetched_at is when the list was last refreshed, even if it came back empty (so a country isn't re-fetched on every visit).
create table if not exists trending_lists (
  topic       text not null,
  platform    text not null check (platform in ('tiktok', 'instagram', 'youtube')),
  region      text not null,
  fetched_at  timestamptz not null default now(),
  primary key (topic, platform, region)
);

create table if not exists trending_picks (
  id            uuid primary key default gen_random_uuid(),
  topic         text not null,
  platform      text not null check (platform in ('tiktok', 'instagram', 'youtube')),
  region        text not null,
  rank          int not null,
  url           text not null,
  author        text,
  caption       text,
  thumbnail     text,
  views         bigint,
  published_at  timestamptz,
  fetched_at    timestamptz not null default now()
);
create index if not exists trending_picks_list on trending_picks (topic, platform, region, rank);

-- Ledger for trending unlocks (kept apart from `unlocks`, whose rows always belong to a curator).
create table if not exists trending_unlocks (
  id             uuid primary key default gen_random_uuid(),
  topic          text not null,
  region         text not null,
  buyer          text,
  kind           text not null check (kind in ('human', 'agent')),
  amount_usdc    numeric not null,
  payment_tx     text not null unique,
  referrer       text,
  referrer_usdc  numeric not null default 0,
  platform_usdc  numeric not null,
  payout_status  text not null default 'pending' check (payout_status in ('pending', 'paid', 'failed')),
  payout_tx      text,
  payout_at      timestamptz,
  payout_error   text,
  created_at     timestamptz not null default now()
);
create index if not exists trending_unlocks_buyer on trending_unlocks (buyer, topic, created_at desc);
create index if not exists trending_unlocks_payout_open on trending_unlocks (created_at) where payout_status in ('pending', 'failed');

alter table trending_lists   enable row level security;
alter table trending_picks   enable row level security;
alter table trending_unlocks enable row level security;
