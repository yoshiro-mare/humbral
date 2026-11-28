// Handle proof. Profile link → read the bio field (live for YouTube/Instagram/X, Alexandria's cached feed for TikTok).
// Post link → read that one post fresh; the handle comes from the post's author. No signature here: a proven handle is
// verified right away (posts start coming in) and its link_handle goes on Solana with the curator's next seal, so one
// signature covers every account. A miss is saved as a pending check that Humbral keeps re-reading on its own.
import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { requireWallet } from "@/lib/session";
import { db } from "@/lib/db";
import { lookupPost, platformOf } from "@/lib/firecrawl";
import { hasCode, missMessage, profileHandle, readProfile, saveCheck, type Platform } from "@/lib/handles";
import { proofCode } from "@/lib/proof";

export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const wallet = await requireWallet();
  const { url: raw } = await req.json();
  let input = String(raw ?? "").trim();
  if (/^@?[\w.]{2,32}$/.test(input)) return bad("Paste your full profile link, e.g. https://www.tiktok.com/@yourname");
  if (!/^https?:\/\//.test(input)) input = `https://${input}`;
  const url = input.match(/https?:\/\/\S+/)?.[0];
  if (!url) return bad("Paste your profile link or a post link");
  const p = platformOf(url);
  if (p === "web") return bad("Use a link from X, TikTok, Instagram or YouTube");
  const platform = p as Platform;
  const code = proofCode(wallet);

  const claimed = async (handle: string) => {
    const { data } = await db.from("handles").select("curator_wallet,verified").eq("platform", platform).eq("handle", handle).maybeSingle();
    if (data?.verified && data.curator_wallet !== wallet) return bad(`@${handle} is already claimed by another curator`, 409);
    if (data?.verified) return NextResponse.json({ platform, handle, verified: true, alreadyVerified: true });
    return null;
  };

  const profile = profileHandle(url);
  if (profile) {
    const handle = profile.toLowerCase().slice(0, 32);
    const stop = await claimed(handle);
    if (stop) return stop;
    const { bio, avatar } = await readProfile(platform, profile).catch((e) => { console.error("readBio", e); return { bio: null, avatar: null }; });
    const verified = hasCode(bio, code);
    await saveCheck(wallet, platform, handle, code, verified, bio, avatar);
    if (verified) return NextResponse.json({ platform, handle, verified: true });
    return NextResponse.json({ platform, handle, verified: false, pending: true, bio, message: missMessage(platform, handle, code, bio) });
  }

  const post = await lookupPost(url, { fullText: true });
  if (!post) return bad("Couldn't read that post. Is it public?", 404);
  const handle = post.author.replace(/^@/, "").toLowerCase().slice(0, 32);
  if (!handle) return bad("Couldn't find the account handle", 404);
  const stop = await claimed(handle);
  if (stop) return stop;
  if (!hasCode(post.text, code)) return bad(`That post doesn't contain ${code}. Add it to the caption and try again.`, 404);
  await saveCheck(wallet, platform, handle, code, true, null);
  return NextResponse.json({ platform, handle, verified: true });
});
