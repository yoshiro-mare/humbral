"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Feather, Lock, Mark, Spark } from "./icons";
import { WalletButton } from "./wallet";

// The logo goes to the landing page; Discover has its own page.
const LINKS = [
  { href: "/discover", label: "Discover", Icon: Compass },
  { href: "/unlocks", label: "Unlocks", Icon: Lock },
  { href: "/me", label: "Curate", Icon: Feather },
  { href: "/agents", label: "Agents", Icon: Spark },
];

const active = (path: string, href: string) => (href === "/discover" ? path.startsWith("/discover") || path.startsWith("/c/") : path.startsWith(href));

export function TopBar() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 px-3 pt-3 sm:px-4">
      <nav className="glass mx-auto flex max-w-6xl items-center gap-2 rounded-full py-2 pl-4 pr-2">
        <Link href="/" className="mr-2 flex items-center gap-2 text-fg">
          <Mark className="h-6 w-6" />
          <span className="text-[15px] font-medium tracking-tight">humbral</span>
        </Link>
        <div className="hidden items-center gap-1 sm:flex">
          {LINKS.map(({ href, label }) => (
            <Link key={href} href={href}
              className={`rounded-full px-4 py-1.5 text-sm transition ${active(path, href) ? "bg-white/75 text-fg shadow-sm" : "text-muted hover:text-fg"}`}>
              {label}
            </Link>
          ))}
        </div>
        <div className="ml-auto"><WalletButton /></div>
      </nav>
    </header>
  );
}

/** Floating icon dock for phones, like a native app tab bar. */
export function Dock() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-4 z-30 flex justify-center sm:hidden">
      <div className="glass flex items-center gap-1 rounded-full p-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.45)]">
        {LINKS.map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-label={label}
            className={`flex h-12 items-center gap-2 rounded-full px-4 text-sm transition ${active(path, href) ? "bg-cream text-cream-ink" : "text-muted"}`}>
            <Icon className="h-5 w-5" />
            {active(path, href) && <span>{label}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}
