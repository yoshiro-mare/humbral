// Handle proof by post link: Alexandria reads that single post (fresh, uncached), the author handle comes from the
// post itself, and if it contains the curator's code we return an attestor-signed link_handle tx.
import { NextResponse } from "next/server";
import { address, createNoopSigner } from "@solana/kit";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { alexandria, lookupPost, platformOf } from "@/lib/firecrawl";
import { attestor, buildUserTx } from "@/lib/chain";
import { linkHandleIx, PLATFORMS } from "@/lib/humbral";
import { proofCode } from "@/lib/proof";

export const maxDuration = 30;

const FEED: Record<string, string> = {
  tiktok: "tiktok/user-videos", x: "x/user-posts", youtube: "youtube/channel-videos", instagram: "instagram/user-posts",
};

/** If the URL is a profile page (not a single post), return the handle. */
function profileHandle(url: string): string | null {
  const u = new URL(url);
  const parts = u.pathname.split("/").filter(Boolean);
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (host.endsWith("tiktok.com")) return parts.length === 1 && parts[0].startsWith("@") ? parts[0].slice(1) : null;
  if (host === "x.com" || host === "twitter.com") return parts.length === 1 ? parts[0] : null;
  if (host === "instagram.com") return parts.length === 1 && !["p", "reel", "reels", "stories"].includes(parts[0]) ? parts[0] : null;
  if (host === "youtube.com") return parts.length === 1 && parts[0].startsWith("@") ? parts[0].slice(1) : null;
  return null;
}

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { url: raw } = await req.json();
  let input = String(raw ?? "").trim();
  if (/^@?[\w.]{2,32}$/.test(input)) return bad("Paste your full profile link, e.g. https://www.tiktok.com/@yourname");
  if (!/^https?:\/\//.test(input)) input = `https://${input}`;
  const url = input.match(/https?:\/\/\S+/)?.[0];
  if (!url) return bad("Paste your profile link or a post link");
  const platform = platformOf(url);
  if (platform === "web") return bad("Use a link from X, TikTok, Instagram or YouTube");
  const code = proofCode(wallet);

  let handle: string;
  const profile = profileHandle(url);
  if (profile) {
    // Bio check: the creator feed payload includes the profile bio.
    const payload = await alexandria("scrapecreators", FEED[platform], { handle: profile });
    if (!JSON.stringify(payload).toLowerCase().includes(code)) {
      return bad(`${code} isn't in @${profile}'s bio yet. Save the bio, wait a few seconds and try again.`, 404);
    }
    handle = profile.toLowerCase();
  } else {
    const post = await lookupPost(url);
    if (!post) return bad("Couldn't read that post. Is it public?", 404);
    if (!post.text.toLowerCase().includes(code)) return bad(`That post doesn't contain ${code}`, 404);
    handle = post.author.replace(/^@/, "").toLowerCase().slice(0, 32);
  }
  if (!handle) return bad("Couldn't find the account handle", 404);

  const { data: existing } = await db.from("handles").select("curator_wallet,verified").eq("platform", platform).eq("handle", handle).maybeSingle();
  if (existing?.verified && existing.curator_wallet !== wallet) return bad(`@${handle} is already claimed by another curator`, 409);
  if (existing?.verified) return NextResponse.json({ platform, handle, alreadyVerified: true });
  const { error } = await db.from("handles").upsert(
    { curator_wallet: wallet, platform, handle, verify_code: code, verified: false },
    { onConflict: "platform,handle" },
  );
  if (error) throw error;

  const w = address(wallet);
  const ix = await linkHandleIx(createNoopSigner(w), await attestor(), PLATFORMS.indexOf(platform), handle);
  return NextResponse.json({ platform, handle, transaction: await buildUserTx(w, [ix]) });
});
