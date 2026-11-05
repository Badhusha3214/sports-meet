"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useMeet } from "@/components/meet-context";
import { supabase } from "@/lib/supabase/client";
import { roleLabel, type Role } from "@/lib/types";
import { cx } from "@/lib/util";

const ENTRY: Role[] = ["admin", "entry"];
const SCORERS: Role[] = [...ENTRY, "running", "shot_put", "long_jump"];

/** `roles` = who sees the page (all logins when left out); `admin` pages are grouped at the bottom. */
const NAV: { href: string; label: string; icon: string; admin?: boolean; roles?: Role[] }[] = [
  { href: "/", label: "Dashboard", icon: "🏠", roles: ENTRY },
  { href: "/schedule", label: "Schedule", icon: "🕒" },
  { href: "/callroom", label: "Call Room", icon: "📣", roles: [...ENTRY, "call_room"] },
  { href: "/heats", label: "Heats & Scoring", icon: "⏱", roles: SCORERS },
  { href: "/results", label: "Prize Entry", icon: "🏅", roles: ENTRY },
  { href: "/certificates", label: "Certificates", icon: "📜", roles: ENTRY },
  { href: "/athletes", label: "Athletes", icon: "🏃", roles: ENTRY },
  { href: "/import", label: "Excel Import", icon: "📥", roles: ENTRY },
  { href: "/events", label: "Start Lists", icon: "📋" },
  { href: "/relays", label: "Relay Teams", icon: "🔁", roles: ENTRY },
  { href: "/points", label: "Points Table", icon: "🏆" },
  { href: "/bibs", label: "Bib Numbers", icon: "🔢", admin: true, roles: ["admin"] },
  { href: "/setup", label: "Meet Setup", icon: "⚙️", admin: true, roles: ["admin"] },
  { href: "/users", label: "Users", icon: "👥", admin: true, roles: ["admin"] },
  { href: "/backup", label: "Backup", icon: "💾", admin: true, roles: ["admin"] },
];

/** Where a station login lands when it opens a page it doesn't use (e.g. the dashboard). */
const homeFor = (role: Role) => (role === "call_room" ? "/callroom" : ENTRY.includes(role) ? "/" : "/heats");

export function Shell({ children }: { children: ReactNode }) {
  const { profile, settings } = useMeet();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const signOut = async () => {
    await supabase().auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  const items = NAV.filter((n) => !n.roles || n.roles.includes(profile.role));
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const page = [...NAV].sort((a, b) => b.href.length - a.href.length).find((n) => active(n.href));
  const allowed = !page?.roles || page.roles.includes(profile.role);

  useEffect(() => {
    if (!allowed) router.replace(homeFor(profile.role));
  }, [allowed, profile.role, router]);

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <aside
        className={cx(
          "z-40 w-full shrink-0 bg-[#123b68] text-white print:hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-60 lg:overflow-y-auto",
        )}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <Link href="/" className="block leading-tight" onClick={() => setOpen(false)}>
            <div className="text-xs uppercase tracking-widest text-blue-200">Sports Meet</div>
            <div className="text-sm font-bold">{settings?.meet_name || "Interschool Sports Meet"}</div>
          </Link>
          <button className="rounded-md px-2 py-1 text-2xl lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            ☰
          </button>
        </div>
        <nav className={cx("px-2 pb-4", open ? "block" : "hidden lg:block")}>
          {items.map((n, i) => (
            <div key={n.href}>
              {n.admin && !items[i - 1]?.admin && (
                <div className="mt-4 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-blue-300">Admin</div>
              )}
              <Link
                href={n.href}
                onClick={() => setOpen(false)}
                className={cx(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium",
                  active(n.href) ? "bg-white text-[#123b68]" : "text-blue-50 hover:bg-white/10",
                )}
              >
                <span aria-hidden>{n.icon}</span>
                {n.label}
              </Link>
            </div>
          ))}
          <a
            href="/live"
            target="_blank"
            className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-blue-100 hover:bg-white/10"
          >
            <span aria-hidden>📺</span> Public results ↗
          </a>
          <div className="mt-4 border-t border-white/15 px-3 pt-3 text-xs text-blue-200">
            <div className="truncate font-semibold text-white">{profile.full_name || profile.email}</div>
            <div>{profile.role === "admin" ? "Administrator" : roleLabel(profile.role)}</div>
            <button onClick={signOut} className="mt-2 rounded-md bg-white/10 px-3 py-1.5 font-semibold text-white hover:bg-white/20">
              Sign out
            </button>
          </div>
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 print:p-0">
        {allowed ? (
          children
        ) : (
          <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <p className="mb-4 text-slate-700">
              This page is not part of the <b>{roleLabel(profile.role)}</b> login.
            </p>
            <Link href={homeFor(profile.role)} className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
              Go to {NAV.find((n) => n.href === homeFor(profile.role))?.label}
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
