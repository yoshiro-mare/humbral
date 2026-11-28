-- 2026-11 revenue: every unlock is a ledger row with its split (lib/payouts.ts). Safe to re-run.
-- x402 pays Humbral's settlement wallet; one Solana tx then pays creator 90% (80% + referrer 10%) and platform 10%.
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
