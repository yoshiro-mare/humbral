// iPhone Share Sheet → Shortcut → POST here. Auth with the curator's private share token (or the session).
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { getSessionWallet } from "@/lib/session";
import { ingestLink } from "@/lib/ingest";

export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const token = req.headers.get("x-humbral-token") ?? body.token;
  let wallet = await getSessionWallet();
  if (token) {
    const { data } = await db.from("curators").select("wallet").eq("share_token", token).maybeSingle();
    wallet = data?.wallet ?? null;
  }
  if (!wallet) return bad("unauthorized", 401);
  const url = String(body.url ?? "").match(/https?:\/\/\S+/)?.[0];
  if (!url) return bad("url required");
  const r = await ingestLink(wallet, url, body.note ? String(body.note).slice(0, 280) : undefined);
  return NextResponse.json({ ok: true, ...r });
});
