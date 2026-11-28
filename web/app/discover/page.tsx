// Discover. The page itself is client-side (discover.tsx); this server wrapper gives shared topic links
// (/discover?topic=comedy&ref=…) a rich preview on X, iMessage, WhatsApp: the topic card and the share copy.
import type { Metadata } from "next";
import { TOPICS, TOPIC_LABEL, type Topic } from "@/lib/topics";
import { Discover } from "./discover";

const base = () => process.env.NEXT_PUBLIC_APP_URL ?? "https://humbral.vercel.app";

export async function generateMetadata({ searchParams }: PageProps<"/discover">): Promise<Metadata> {
  const t = (await searchParams).topic;
  if (typeof t !== "string" || !TOPICS.includes(t as Topic)) return { title: "Discover · Humbral" };
  const label = TOPIC_LABEL[t as Topic];
  const title = `${label}, as verified humans see it · Humbral`;
  const description = `See exactly what verified humans in ${label.toLowerCase()} are watching right now. Verified human signal on Humbral.`;
  const image = `${base()}/api/share/card?topic=${t}&format=wide`;
  const url = `${base()}/discover?topic=${t}`;
  return {
    title, description,
    openGraph: { title, description, url, siteName: "Humbral", type: "website", images: [{ url: image, width: 1200, height: 630, alt: `${label} on Humbral` }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default function Page() {
  return <Discover />;
}
