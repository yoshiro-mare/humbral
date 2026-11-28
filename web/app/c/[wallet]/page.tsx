// Curator profile. The page itself is client-side (profile.tsx); this server wrapper gives every shared link a rich
// preview on X, iMessage, WhatsApp…: the share card as the image and the share copy as title/description.
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { TOPICS, TOPIC_LABEL, type Topic } from "@/lib/topics";
import { CuratorProfile } from "./profile";

const base = () => process.env.NEXT_PUBLIC_APP_URL ?? "https://humbral.vercel.app";

export async function generateMetadata({ params, searchParams }: PageProps<"/c/[wallet]">): Promise<Metadata> {
  const { wallet } = await params;
  const t = (await searchParams).topic;
  const topic = typeof t === "string" && TOPICS.includes(t as Topic) ? (t as Topic) : null;
  const { data: c } = await db.from("curators").select("name").eq("wallet", wallet).maybeSingle();
  if (!c) return { title: "Humbral" };

  const label = topic ? TOPIC_LABEL[topic] : null;
  const title = `${c.name}${label ? ` · ${label}` : ""} on Humbral`;
  const description = `See the exact portion of the internet ${c.name} is watching right now. A verified human's slice of the internet.`;
  const image = (format: "wide" | "tall") =>
    `${base()}/api/share/card?wallet=${wallet}${topic ? `&topic=${topic}` : ""}&format=${format}`;
  const url = `${base()}/c/${wallet}${topic ? `?topic=${topic}` : ""}`;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, siteName: "Humbral", type: "profile",
      images: [{ url: image("wide"), width: 1200, height: 630, alt: `${c.name} on Humbral` }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image("wide")] },
  };
}

export default async function Page({ params }: PageProps<"/c/[wallet]">) {
  const { wallet } = await params;
  return <CuratorProfile wallet={wallet} />;
}
