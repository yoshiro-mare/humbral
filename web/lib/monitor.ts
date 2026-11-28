// Firecrawl Monitor: one scheduled watcher over every web link curators have shared. When an article changes in a
// meaningful way (Firecrawl's judge decides), its title/summary in Humbral is updated, so slices stay fresh with no
// re-uploading. Topic is never changed: it's part of the sealed Merkle leaf.
import "server-only";
import type { Monitor, MonitorScrapeTarget } from "@mendable/firecrawl-js";
import { db } from "./db";
import { firecrawl, LINK_PROMPT, LINK_SCHEMA } from "./firecrawl";

const NAME = "humbral-web-links";
const enabled = () => process.env.FIRECRAWL_MONITOR !== "off";
const base = () => process.env.NEXT_PUBLIC_APP_URL;

async function findMonitor(): Promise<Monitor | undefined> {
  const list = await firecrawl().listMonitors({ limit: 100 });
  return list.find((m) => m.name === NAME && m.status !== "deleted");
}

function target(urls: string[], id?: string): MonitorScrapeTarget {
  return { id, type: "scrape", urls, scrapeOptions: { formats: [{ type: "json", prompt: LINK_PROMPT, schema: LINK_SCHEMA }] } };
}

/** Create the monitor, or bring its URL list in line with the web links in the database. */
export async function syncWebMonitor() {
  if (!enabled()) return { skipped: "FIRECRAWL_MONITOR=off" };
  // Each watched URL costs ~180 credits/month (daily JSON scrape + judge), so watch only the most recent links.
  const max = Number(process.env.FIRECRAWL_MONITOR_MAX_URLS ?? 50);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data } = await db.from("items").select("url").eq("platform", "web").gte("imported_at", since)
    .order("imported_at", { ascending: false }).limit(max * 4);
  const urls = [...new Set((data ?? []).map((r) => r.url as string))].slice(0, max).sort();
  if (!urls.length) return { skipped: "no web links yet" };
  const webhook = base() && process.env.CRON_SECRET
    ? { url: `${base()}/api/firecrawl/monitor`, headers: { "x-humbral-secret": process.env.CRON_SECRET } }
    : undefined;

  const m = await findMonitor();
  if (!m) {
    const created = await firecrawl().createMonitor({
      name: NAME,
      schedule: { text: process.env.FIRECRAWL_MONITOR_SCHEDULE ?? "daily at 6:00", timezone: "UTC" },
      targets: [target(urls)],
      webhook,
      goal: "Notice when a shared article or page meaningfully changes: a new headline, an update or correction, or new key facts.",
      judgeEnabled: true,
      retentionDays: 30,
    });
    return { monitorId: created.id, urls: urls.length, created: true, estimatedCreditsPerMonth: created.estimatedCreditsPerMonth ?? null };
  }
  const current = m.targets.find((t): t is MonitorScrapeTarget => t.type === "scrape");
  const same = current && [...current.urls].sort().join("\n") === urls.join("\n");
  if (same) return { monitorId: m.id, urls: urls.length, updated: false, estimatedCreditsPerMonth: m.estimatedCreditsPerMonth ?? null };
  const updated = await firecrawl().updateMonitor(m.id, { targets: [target(urls, current?.id)], ...(webhook ? { webhook } : {}) });
  return { monitorId: m.id, urls: urls.length, updated: true, estimatedCreditsPerMonth: updated.estimatedCreditsPerMonth ?? null };
}

/**
 * Apply the latest finished check: for each page Firecrawl marked "changed" (and its judge called meaningful),
 * copy the fresh title/summary onto every curator's copy of that link. Idempotent, so webhook + cron can both call it.
 */
export async function applyLatestMonitorCheck() {
  if (!enabled()) return { skipped: "FIRECRAWL_MONITOR=off" };
  const m = await findMonitor();
  if (!m) return { skipped: "no monitor yet" };
  const checks = await firecrawl().listMonitorChecks(m.id, { limit: 5 });
  const check = checks.find((c) => c.status === "completed" || c.status === "partial");
  if (!check) return { skipped: "no finished check yet" };
  const detail = await firecrawl().getMonitorCheck(m.id, check.id, { status: "changed", limit: 200 });
  let updated = 0;
  for (const p of detail.pages) {
    if (p.judgment && !p.judgment.meaningful) continue;
    const snap = (p.snapshot?.json ?? {}) as { title?: string; summary?: string };
    if (!snap.title && !snap.summary) continue;
    const patch: Record<string, string> = {};
    if (snap.title) patch.title = snap.title.slice(0, 200);
    if (snap.summary) patch.summary = snap.summary;
    const { count } = await db.from("items").update(patch, { count: "exact" }).eq("platform", "web").eq("url", p.url);
    updated += count ?? 0;
  }
  return { checkId: check.id, changedPages: detail.pages.length, updated };
}
