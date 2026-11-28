import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;
function get() {
  client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  return client;
}
/** Lazily created so builds don't need secrets. */
export const db = new Proxy({} as SupabaseClient, { get: (_t, k) => Reflect.get(get(), k) });

export type ItemRow = {
  id: string; curator_wallet: string; section: "slice" | "creation"; platform: string; url: string; author: string | null;
  title: string | null; summary: string | null; note: string | null; thumbnail: string | null; topic: string;
  views_at_import: number | null; author_median_views: number | null; views_latest: number | null; deep_cut: boolean;
  posted_at: string | null; imported_at: string; batch_index: number | null; item_hash: string | null;
};
