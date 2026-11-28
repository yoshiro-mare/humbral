-- Run once in Supabase → SQL Editor (also appended to schema.sql). Safe to re-run.
-- Handle proof without waiting on the user: a row with verified = false is a pending check (the code wasn't in the bio
-- yet). Humbral re-reads it on its own; seen_bio is what we last saw, so the curator can tell a stale read from a typo.
-- verified = true with tx null means proven but not on Solana yet: link_handle rides along in the next seal.
alter table handles add column if not exists checked_at timestamptz;
alter table handles add column if not exists seen_bio   text;
alter table handles add column if not exists created_at timestamptz not null default now();
create index if not exists handles_pending on handles (checked_at) where not verified;
