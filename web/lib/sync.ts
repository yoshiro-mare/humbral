// Keep curators fresh without re-uploading: re-pull each verified handle through Alexandria, add new posts,
// refresh view counts (the signal behind rising_picks), and refresh recent slice items' views.
import "server-only";
import { db } from "./db";
import { importCreations, lookupPost, type RawItem } from "./firecrawl";
import { existingUrls, ingestRaw, median } from "./ingest";

/** A handle counts as stale after this long; /me auto-syncs stale handles when the curator opens it. */
export const STALE_MS = 6 * 3_600_000;
/** Parallel Alexandria lookups; kept low so Firecrawl plan rate limits (429) aren't hit. */
export const CONCURRENCY = Number(process.env.FIRECRAWL_CONCURRENCY ?? 2);

type Handle = { curator_wallet: string; platform: RawItem["platform"]; handle: string };

/** Pull one creator feed: insert new posts, update views on the ones we already have. */
export async function syncHandle(h: Handle) {
  const meta: { avatar?: string } = {};
  const raws = (await importCreations(h.platform, h.handle, meta)).slice(0, 30);
  const med = median(raws.map((r) => r.views ?? NaN));
  const have = await existingUrls(h.curator_wallet, raws.map((r) => r.url));
  const fresh = raws.filter((r) => !have.has(r.url));
  const { added } = await ingestRaw(h.curator_wallet, "creation", fresh, undefined, med);
  const old = raws.filter((r) => have.has(r.url) && r.views != null);
  await Promise.all(old.map((r) =>
    db.from("items").update({ views_latest: r.views, author_median_views: med })
      .eq("curator_wallet", h.curator_wallet).eq("url", r.url).eq("section", "creation"),
  ));
  // TikTok/Instagram picture URLs are signed and expire, so each sync stores the current one.
  await db.from("handles").update({ synced_at: new Date().toISOString(), ...(meta.avatar ? { avatar_url: meta.avatar } : {}) })
    .eq("platform", h.platform).eq("handle", h.handle);
  return { platform: h.platform, handle: h.handle, added, refreshed: old.length };
}

/** Sync a curator's verified handles (optionally only stale ones). Never throws per handle. */
export async function syncCurator(wallet: string, opts: { staleOnly?: boolean } = {}) {
  const { data } = await db.from("handles").select("curator_wallet,platform,handle,synced_at").eq("curator_wallet", wallet).eq("verified", true);
  const due = (data ?? []).filter((h) => !opts.staleOnly || !h.synced_at || Date.now() - new Date(h.synced_at).getTime() > STALE_MS);
  return Promise.all(due.map((h) => syncHandle(h as Handle).catch((e) => ({
    platform: h.platform, handle: h.handle, added: 0, refreshed: 0, error: e instanceof Error ? e.message : String(e),
  }))));
}

/**
 * Re-read views for recent social picks in curators' slices (2 Alexandria credits each), oldest-checked first.
 * Capped per run by SLICE_REFRESH_LIMIT so cost stays predictable.
 */
export async function refreshSliceViews(limit = Number(process.env.SLICE_REFRESH_LIMIT ?? 25)) {
  if (limit <= 0) return { refreshed: 0 };
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data } = await db.from("items").select("id,url,views_latest")
    .eq("section", "slice").neq("platform", "web").gte("imported_at", since)
    .order("views_checked_at", { ascending: true, nullsFirst: true }).limit(limit);
  let refreshed = 0;
  for (let i = 0; i < (data ?? []).length; i += CONCURRENCY) {
    await Promise.all(data!.slice(i, i + CONCURRENCY).map(async (it) => {
      const p = await lookupPost(it.url);
      const patch: Record<string, unknown> = { views_checked_at: new Date().toISOString() };
      if (p?.views != null) { patch.views_latest = p.views; refreshed++; }
      await db.from("items").update(patch).eq("id", it.id);
    }));
  }
  return { refreshed, checked: data?.length ?? 0 };
}

/** Cron: sync the stalest handles across all curators within a time budget. */
export async function syncAll(budgetMs: number) {
  const start = Date.now();
  const { data } = await db.from("handles").select("curator_wallet,platform,handle")
    .eq("verified", true).order("synced_at", { ascending: true, nullsFirst: true }).limit(200);
  const results = [];
  for (const h of data ?? []) {
    if (Date.now() - start > budgetMs) break;
    results.push(await syncHandle(h as Handle).catch((e) => ({ ...h, error: e instanceof Error ? e.message : String(e) })));
  }
  return results;
}
