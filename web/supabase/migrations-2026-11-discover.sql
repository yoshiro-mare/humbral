-- 2026-11 discover: profile pictures from verified socials + topic passes. Safe to re-run.

-- The account's own profile picture, read from the platform (no image hosting). Refreshed on every sync.
alter table handles add column if not exists avatar_url text;

-- Topic passes pay several curators from one payment: one ledger row per curator, all sharing the payment_tx.
alter table unlocks add column if not exists via text not null default 'profile' check (via in ('profile', 'topic'));
drop index if exists unlocks_payment_tx;
create unique index if not exists unlocks_payment_curator on unlocks (payment_tx, curator_wallet) where payment_tx is not null;
create index if not exists unlocks_payment on unlocks (payment_tx);

-- Cross-curator topic views (Discover → a topic): fresh slice picks across everyone.
create index if not exists items_topic_slice on items (topic, imported_at desc) where section = 'slice';
