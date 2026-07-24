"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "@/app/(app)/sign-out-button";

const NAV_LINKS = [
  { href: "/queue", label: "Queue" },
  { href: "/intake", label: "New intake" },
] as const;

export function NavHeader({
  userEmail,
  clinicName,
}: {
  userEmail: string | null;
  clinicName: string | null;
}) {
  const pathname = usePathname();

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[.12] px-4 py-3 sm:px-8 dark:border-white/[.15]">
      <div className="flex items-center gap-2 sm:gap-4">
        <Link href="/queue" className="px-1 text-sm font-semibold">
          Setu
        </Link>
        <nav className="flex items-center gap-1">
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href || pathname?.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded px-3 py-2.5 text-sm font-medium ${
                  active
                    ? "bg-foreground text-background"
                    : "text-black/70 hover:bg-black/[.06] dark:text-white/70 dark:hover:bg-white/[.08]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-3 text-xs text-black/60 dark:text-white/60">
        <div className="hidden flex-col items-end sm:flex">
          {clinicName && <span>{clinicName}</span>}
          {userEmail && <span>{userEmail}</span>}
        </div>
        <SignOutButton />
      </div>
    </header>
  );
}
