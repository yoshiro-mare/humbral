// Landing: what Humbral is and why it exists. Discover (people, topics, leaderboard) lives at /discover.
import { redirect } from "next/navigation";
import { Landing } from "./discover/discover";
import { Intro } from "@/components/intro";

export default async function Page({ searchParams }: PageProps<"/">) {
  // Topic links shared before Discover had its own page (/?topic=comedy&ref=…) still land on that topic.
  const q = await searchParams;
  if (typeof q.topic === "string") {
    const qs = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    redirect(`/discover?${qs}`);
  }
  return (
    <>
      <Intro />
      <Landing />
    </>
  );
}
