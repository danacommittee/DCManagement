"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import Image from "next/image";
import type { Role } from "@/types";

type NavItem = { label: string; href: string };
type NavGroup = { label?: string; items: NavItem[] };

/** Sidebar navigation, grouped by what people are trying to do. */
function navFor(role: Role): NavGroup[] {
  if (role === "member") {
    return [
      {
        items: [
          { label: "Check in", href: "/dashboard/attendance" },
          { label: "Events", href: "/dashboard/events" },
        ],
      },
    ];
  }
  const people: NavItem[] =
    role === "super_admin"
      ? [
          { label: "Members", href: "/dashboard/members" },
          { label: "Teams", href: "/dashboard/teams" },
        ]
      : [{ label: "Teams", href: "/dashboard/teams" }];
  return [
    { items: [{ label: "Today", href: "/dashboard" }] },
    {
      label: "Events",
      items: [
        { label: "Calendar", href: "/dashboard/events" },
        { label: "Attendance", href: "/dashboard/attendance" },
        { label: "Leftovers", href: "/dashboard/leftovers" },
        { label: "Print labels", href: "/dashboard/labels" },
        { label: "Reports", href: "/dashboard/reports" },
      ],
    },
    {
      label: "Messages",
      items: [
        { label: "Send message", href: "/dashboard/messages" },
        { label: "Templates", href: "/dashboard/templates" },
      ],
    },
    { label: "People", items: people },
  ];
}

/** Bottom tab bar on phones: the most-used places plus "More" (opens the full menu). */
function tabsFor(role: Role): NavItem[] {
  if (role === "member") {
    return [
      { label: "Check in", href: "/dashboard/attendance" },
      { label: "Events", href: "/dashboard/events" },
      { label: "Settings", href: "/dashboard/settings" },
    ];
  }
  return [
    { label: "Today", href: "/dashboard" },
    { label: "Attendance", href: "/dashboard/attendance" },
    { label: "Messages", href: "/dashboard/messages" },
  ];
}

const ICON_PATHS: Record<string, string> = {
  Today: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  "Check in": "M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  Attendance: "M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  Messages: "M4 5h16v11H8l-4 4z",
  Events: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  Settings: "M12 8v8M8 12h8M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  More: "M4 6h16M4 12h16M4 18h16",
};

function Icon({ name }: { name: string }) {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.More} />
    </svg>
  );
}

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(href + "/");
}

const roleLabel: Record<Role, string> = {
  super_admin: "Super admin",
  admin: "Team lead",
  member: "Member",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!profile) return null;

  const groups = navFor(profile.role);
  const tabs = tabsFor(profile.role);
  const closeMenu = () => setMenuOpen(false);
  const onSettings = isActive(pathname, "/dashboard/settings");

  return (
    <div className="flex min-h-screen bg-background">
      <button
        type="button"
        aria-label="Close menu"
        tabIndex={menuOpen ? 0 : -1}
        onClick={closeMenu}
        className={`fixed inset-0 z-30 bg-black/50 md:hidden ${menuOpen ? "block" : "hidden"}`}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col border-r border-line bg-surface transition-transform duration-200 ease-out md:sticky md:top-0 md:h-screen md:w-60 md:translate-x-0 ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main menu"
      >
        <div className="flex h-14 shrink-0 items-center gap-2 px-4">
          <Image src="/logo.png" alt="" width={28} height={28} className="rounded" />
          <span className="text-[15px] font-semibold text-foreground">Dana Committee</span>
        </div>
        <nav className="flex-1 overflow-auto px-2 pb-4">
          {groups.map((g, gi) => (
            <div key={g.label ?? gi} className="mt-4 first:mt-1">
              {g.label && <p className="px-3 pb-1 text-[13px] font-medium text-muted">{g.label}</p>}
              {g.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeMenu}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-[40px] items-center rounded-lg px-3 text-[15px] ${
                      active
                        ? "bg-stone-100 font-medium text-foreground dark:bg-stone-800"
                        : "text-muted hover:bg-stone-100 hover:text-foreground dark:hover:bg-stone-800"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-line p-2">
          <Link
            href="/dashboard/settings"
            onClick={closeMenu}
            aria-current={onSettings ? "page" : undefined}
            className={`block rounded-lg px-3 py-2 ${onSettings ? "bg-stone-100 dark:bg-stone-800" : "hover:bg-stone-100 dark:hover:bg-stone-800"}`}
          >
            <span className="block truncate text-[15px] font-medium text-foreground">{profile.name || profile.email}</span>
            <span className="block truncate text-[13px] text-muted">{roleLabel[profile.role]}, settings</span>
          </Link>
          <button
            type="button"
            onClick={() => signOut().then(() => router.push("/login"))}
            className="mt-1 w-full rounded-lg px-3 py-2 text-left text-[15px] text-muted hover:bg-stone-100 hover:text-foreground dark:hover:bg-stone-800"
          >
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-4 md:hidden">
          <Image src="/logo.png" alt="" width={26} height={26} className="rounded" />
          <span className="text-[15px] font-semibold text-foreground">Dana Committee</span>
        </header>
        <main className="flex-1 overflow-x-clip p-4 pb-24 md:p-8 md:pb-8">
          <div className="mx-auto w-full max-w-5xl">{children}</div>
        </main>

        <nav
          className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Quick links"
        >
          {tabs.map((t) => {
            const active = isActive(pathname, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium ${
                  active ? "text-primary" : "text-muted"
                }`}
              >
                <Icon name={t.label} />
                {t.label}
              </Link>
            );
          })}
          {profile.role !== "member" && (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
              className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium text-muted"
            >
              <Icon name="More" />
              More
            </button>
          )}
        </nav>
      </div>
    </div>
  );
}
