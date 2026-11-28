-- Humbral schema. Paste into Supabase → SQL Editor → Run.
create table if not exists curators (
  wallet        text primary key,
  name          text not null,
  bio           text default '',
  proof_kind    smallint not null,            -- 0 World ID, 1 Seeker Genesis Token
  human_id      text not null unique,         -- nullifier or SGT mint (hex)
  share_token   text not null unique default encode(gen_random_bytes(16), 'hex'),
  price_usdc    numeric not null default 0.05, -- price per fresh-channel unlock
  free_after_days int not null default 7,      -- time-decay paywall
  created_at    timestamptz not null default now()
);

create table if not exists handles (
  curator_wallet text not null references curators(wallet) on delete cascade,
  platform      text not null,
  handle        text not null,
  verify_code   text,
  verified      boolean not null default false,
  tx            text,
  primary key (platform, handle)
);

create table if not exists items (
  id            uuid primary key default gen_random_uuid(),
  curator_wallet text not null references curators(wallet) on delete cascade,
  section       text not null check (section in ('slice','creation')),
  platform      text not null,
  external_id   text,
  url           text not null,
  author        text,
  title         text,
  summary       text,
  note          text,
  thumbnail     text,
  topic         text not null,
  views_at_import bigint,
  author_median_views bigint,
  views_latest  bigint,
  deep_cut      boolean not null default false,
  posted_at     timestamptz,
  imported_at   timestamptz not null default now(),
  batch_index   int,
  item_hash     text,
  unique (curator_wallet, url)
);
create index if not exists items_channel on items (curator_wallet, topic, imported_at desc);

create table if not exists batches (
  curator_wallet text not null references curators(wallet) on delete cascade,
  batch_index   int not null,
  merkle_root   text not null,
  item_count    int not null,
  tx            text,
  created_at    timestamptz not null default now(),
  primary key (curator_wallet, batch_index)
);

create table if not exists unlocks (
  id            uuid primary key default gen_random_uuid(),
  curator_wallet text not null references curators(wallet) on delete cascade,
  topic         text not null,
  buyer         text,
  kind          text not null check (kind in ('human','agent')),
  amount_usdc   numeric not null,
  payment_tx    text,
  created_at    timestamptz not null default now()
);

create table if not exists adoptions (
  item_id       uuid not null references items(id) on delete cascade,
  by_wallet     text not null references curators(wallet) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (item_id, by_wallet)
);

-- Server uses the secret key; lock tables from the public anon role.
alter table curators enable row level security;
alter table handles  enable row level security;
alter table items    enable row level security;
alter table batches  enable row level security;
alter table unlocks  enable row level security;
alter table adoptions enable row level security;

-- Let the server (secret key = service_role) read/write these tables.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;

-- 2026-11 freshness: Alexandria re-sync + view refresh (lib/sync.ts). Safe to re-run.
alter table handles add column if not exists synced_at timestamptz;
alter table items   add column if not exists views_checked_at timestamptz;
create index if not exists items_rising on items (imported_at desc) where views_latest is not null;

-- 2026-11 handle proof (see migrations-2026-11-handle-proof.sql)
alter table handles add column if not exists checked_at timestamptz;
alter table handles add column if not exists seen_bio   text;
alter table handles add column if not exists created_at timestamptz not null default now();
create index if not exists handles_pending on handles (checked_at) where not verified;

-- 2026-11 revenue (see migrations-2026-11-revenue.sql)
alter table unlocks add column if not exists referrer      text;
alter table unlocks add column if not exists creator_usdc  numeric;
alter table unlocks add column if not exists referrer_usdc numeric not null default 0;
alter table unlocks add column if not exists platform_usdc numeric;
alter table unlocks add column if not exists payout_status text check (payout_status in ('pending', 'paid', 'failed')); -- null: paid directly (before splits)
alter table unlocks add column if not exists payout_tx     text;
alter table unlocks add column if not exists payout_at     timestamptz;
alter table unlocks add column if not exists payout_error  text;
create unique index if not exists unlocks_payment_tx on unlocks (payment_tx) where payment_tx is not null;
create index if not exists unlocks_payout_open on unlocks (created_at) where payout_status in ('pending', 'failed');
create index if not exists unlocks_curator on unlocks (curator_wallet);

-- Platform revenue, for a later admin view. security_invoker keeps it behind unlocks' RLS (server key only).
create or replace view platform_revenue with (security_invoker = true) as
select count(*)                                          as unlocks,
       coalesce(sum(amount_usdc), 0)                     as gross_usdc,
       coalesce(sum(creator_usdc), 0)                    as creators_usdc,
       coalesce(sum(referrer_usdc), 0)                   as referrers_usdc,
       coalesce(sum(platform_usdc), 0)                   as platform_usdc,
       count(*) filter (where payout_status <> 'paid')   as payouts_open
from unlocks where payout_status is not null;

-- 2026-11 discover (see migrations-2026-11-discover.sql)
-- The account's own profile picture, read from the platform (no image hosting). Refreshed on every sync.
alter table handles add column if not exists avatar_url text;

-- Topic passes pay several curators from one payment: one ledger row per curator, all sharing the payment_tx.
alter table unlocks add column if not exists via text not null default 'profile' check (via in ('profile', 'topic'));
drop index if exists unlocks_payment_tx;
create unique index if not exists unlocks_payment_curator on unlocks (payment_tx, curator_wallet) where payment_tx is not null;
create index if not exists unlocks_payment on unlocks (payment_tx);

-- Cross-curator topic views (Discover → a topic): fresh slice picks across everyone.
create index if not exists items_topic_slice on items (topic, imported_at desc) where section = 'slice';

-- 2026-11 trending (see migrations-2026-11-trending.sql)
-- region: TikTok = country code, upper case ('US'); Instagram and YouTube = language code, lower case ('en').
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
