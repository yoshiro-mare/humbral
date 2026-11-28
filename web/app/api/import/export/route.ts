// Upload a TikTok / X / Instagram data export file: we pull liked/saved URLs and resolve them via Alexandria.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { urlsFromExport } from "@/lib/firecrawl";
import { ingestExport } from "@/lib/ingest";

export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return bad("file required");
  if (file.size > 25_000_000) return bad("file too large (max 25 MB) — upload just the likes file");
  const urls = urlsFromExport(await file.text());
  if (!urls.length) return bad("no TikTok/X/Instagram/YouTube links found in that file");
  const limit = Math.min(Number(form.get("limit") ?? 20), 40);
  return NextResponse.json(await ingestExport(wallet, urls, limit));
});
