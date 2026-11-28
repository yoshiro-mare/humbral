// Share card (1080×1350, Instagram portrait): curator name + topic + one value line + Humbral branding. Generated
// on request with next/og; reads only public profile data.
import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { TOPICS, TOPIC_LABEL, type Topic } from "@/lib/topics";

const INK = "#1d2420";
const SAGE = "#4f6e5a";

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  const t = req.nextUrl.searchParams.get("topic");
  const topic = TOPICS.includes(t as Topic) ? (t as Topic) : null;
  const { data: c } = await db.from("curators").select("name,proof_kind,free_after_days").eq("wallet", wallet).maybeSingle();
  if (!c) return new Response("not found", { status: 404 });

  let fresh = 0;
  if (topic) {
    const since = new Date(Date.now() - (c.free_after_days ?? 7) * 86_400_000).toISOString();
    const { count } = await db.from("items").select("id", { count: "exact", head: true })
      .eq("curator_wallet", wallet).eq("topic", topic).gte("imported_at", since);
    fresh = count ?? 0;
  }
  const name = String(c.name).slice(0, 40);
  const big = name.length > 16 ? 96 : 132;

  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 88, color: INK,
        backgroundColor: "#e3e5df",
        backgroundImage: "radial-gradient(900px 700px at 0% 0%, rgba(184,199,192,1), transparent 70%), radial-gradient(900px 800px at 100% 100%, rgba(214,207,190,1), transparent 70%)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 32 32" fill="none">
            <path d="M7 27V15a9 9 0 0 1 18 0v12" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
            <path d="M11.5 27V15.5a4.5 4.5 0 0 1 9 0V27" stroke={INK} strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
            <path d="M4 27h24" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div style={{ fontSize: 30, letterSpacing: 14, textTransform: "uppercase" }}>Humbral</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 36 }}>
          <div style={{ fontSize: 22, letterSpacing: 6, textTransform: "uppercase", color: "#59625d" }}>A verified human&apos;s portion of the internet</div>
          <div style={{ fontSize: big, lineHeight: 1, letterSpacing: -4, fontWeight: 600 }}>{name}</div>
          {topic && (
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <div style={{ display: "flex", fontSize: 40, padding: "16px 34px", borderRadius: 999, backgroundColor: INK, color: "#f7f6f1" }}>{TOPIC_LABEL[topic]}</div>
              {fresh > 0 && <div style={{ display: "flex", fontSize: 34, color: "#59625d" }}>{`${fresh} fresh pick${fresh === 1 ? "" : "s"} this week`}</div>}
            </div>
          )}
          <div style={{ fontSize: 44, lineHeight: 1.25, maxWidth: 820, color: "#2c3530" }}>
            See the exact slice of the internet they&apos;re watching right now.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 28 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, color: SAGE }}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={SAGE} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" /><path d="m9 12 2 2 4-4" />
            </svg>
            Verified human signal
          </div>
          <div style={{ color: "#59625d" }}>humbral.vercel.app</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350, headers: { "Cache-Control": "public, max-age=600" } },
  );
}
