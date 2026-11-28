-- Run once in Supabase → SQL Editor (also appended to schema.sql). Safe to re-run.
alter table handles add column if not exists synced_at timestamptz;
alter table items   add column if not exists views_checked_at timestamptz;
create index if not exists items_rising on items (imported_at desc) where views_latest is not null;
