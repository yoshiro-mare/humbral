// The only image a locked pick ever shows: a 24×30 render of its thumbnail, so the browser never gets the original
// image URL (a YouTube thumbnail URL contains the video ID, which would give the pick away for free). The page
// scales it up with a CSS blur: colors and mood, nothing searchable.
import { ImageResponse } from "next/og";
import { db } from "@/lib/db";

const W = 24, H = 30;

async function asDataUrl(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`thumb ${r.status}`);
  const type = r.headers.get("content-type") ?? "image/jpeg";
  if (!/^image\/(jpe?g|png|webp|gif)/.test(type)) throw new Error(`thumb type ${type}`);
  return `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { data } = await db.from("items").select("thumbnail").eq("id", id).maybeSingle();
  let src: string | null = null;
  if (data?.thumbnail) src = await asDataUrl(data.thumbnail).catch(() => null);
  return new ImageResponse(
    src
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={src} width={W} height={H} style={{ width: W, height: H, objectFit: "cover" }} alt="" />
      : <div style={{ width: W, height: H, display: "flex", backgroundImage: "linear-gradient(135deg, #b7c3be, #6f7f79)" }} />,
    { width: W, height: H, headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800" } },
  );
}
